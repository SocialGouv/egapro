import "server-only";

import { and, count, eq, sql } from "drizzle-orm";

import { MAX_CSE_FILES } from "~/modules/cseOpinion/types";
import type { StagedJointUpload } from "~/modules/declaration-remuneration/shared/draft/staged";
import {
	type DeclarationFsmStatus,
	isJointEvaluationWritable,
} from "~/modules/domain";
import {
	ALLOWED_UPLOAD_MIME_TYPES,
	type FlowType,
	UPLOAD_REQUEST_TIMEOUT_MS,
} from "~/modules/shared/uploadConfig";
import { loadLastTransmission } from "~/server/api/routers/statusHistoryHelpers";
import { db } from "~/server/db";
import {
	type CurrentDeclarationForWrite,
	resolveCurrentDeclarationForWrite,
} from "~/server/db/declarationConditions";
import { declarations, files } from "~/server/db/schema";

import { getRequiredContentTypes } from "./cseRequiredContentTypes";
import { writeStagedJointUpload } from "./declarationDraftStaging";
import { handleStreamingUpload, type UploadFailureReason } from "./fileUpload";
import { isFormalNoticeAvailableFor } from "./formalNoticeExposure";
import { deleteFile as deleteS3File } from "./s3";

export type { FlowType };

export type PipelineFailureReason =
	| UploadFailureReason
	| "not_found"
	| "max_files"
	| "formal_notice_unavailable"
	| "joint_evaluation_unavailable"
	| "server_error";

type SuccessResult = {
	ok: true;
	fileId: string;
	fileName: string;
	filePath: string;
};

type FailureResult = {
	ok: false;
	reason: PipelineFailureReason;
	error: string;
	virusName?: string;
	/**
	 * Indicates whether a compensating delete of the newly-committed S3 object
	 * was needed (DB insert failed after the stream), and whether it succeeded.
	 * Omitted when no S3 object was committed.
	 */
	s3Cleanup?: "ok" | "failed";
};

export type UploadPipelineResult = SuccessResult | FailureResult;

export type UploadPipelineInput = {
	siren: string;
	year: number;
	fileName: string;
	contentType: string;
	stream: ReadableStream<Uint8Array>;
	flowType: FlowType;
	/**
	 * Abort signal from the HTTP request. Combined with a pipeline-level
	 * timeout and forwarded to clamd + S3 so a client disconnect or hung
	 * socket aborts the whole stream instead of tying up the request.
	 */
	signal?: AbortSignal;
};

/**
 * Server-side atomic upload pipeline.
 *
 * Runs, in order:
 *   1. Resolve the current declaration for `(siren, year)` (404 on miss).
 *   2. Pre-validate flow-specific constraints (`cse_opinion` → max 4 files).
 *   3. Stream the file through {@link handleStreamingUpload} (magic bytes,
 *      ClamAV INSTREAM in parallel with S3 multipart).
 *   4. On a clean scan, insert the `files` row in a transaction that also
 *      applies the flow-specific write semantics:
 *        - `cse_opinion`: re-check the file count inside the tx, then insert.
 *        - `joint_evaluation`: re-check the deposit window under the row lock,
 *          then delete any existing row and insert (upsert).
 *   5. If the DB write fails *after* the S3 commit, best-effort
 *      {@link deleteS3File} the newly-committed object so no orphan blob is
 *      left behind, and surface the failure as `server_error` with a
 *      `s3Cleanup` status.
 *   6. For joint evaluation only: after a successful commit, best-effort
 *      delete the replaced S3 object (outside the tx) so the previous file is
 *      cleaned up.
 *
 * This function is the single source of truth for upload correctness. The
 * HTTP route handler is intentionally thin — it only maps the result to an
 * HTTP status code and writes one audit row.
 */
export async function runUploadPipeline(
	input: UploadPipelineInput,
): Promise<UploadPipelineResult> {
	const declaration = await findCurrentDeclaration(input.siren, input.year);
	if (!declaration) {
		return {
			ok: false,
			reason: "not_found",
			error: "Déclaration introuvable pour l'année en cours.",
		};
	}

	// Pre-validate flow-specific constraints BEFORE streaming. Cheap DB read
	// that saves bandwidth when the constraint is already violated.
	if (
		input.flowType === "formal_notice_joint_evaluation" &&
		!(await isFormalNoticeAvailableFor(db, declaration.id))
	) {
		return {
			ok: false,
			reason: "formal_notice_unavailable",
			error:
				"Le dépôt du rapport de l'évaluation conjointe suite à une mise en demeure n'est pas ouvert pour cette démarche.",
		};
	}

	if (input.flowType === "joint_evaluation") {
		const [status, lastTransmission] = await Promise.all([
			readDeclarationStatus(db, declaration.id),
			loadLastTransmission(db, declaration.id),
		]);
		if (!isJointEvaluationWritable(status, lastTransmission)) {
			return jointEvaluationUnavailable();
		}
	}

	if (input.flowType === "cse_opinion") {
		const [existingCount, quota] = await Promise.all([
			countFilesByType(declaration.id, "cse_opinion"),
			getCseFileQuota(db, declaration.id),
		]);
		if (existingCount >= quota) {
			return {
				ok: false,
				reason: "max_files",
				error: formatMaxFilesError(quota),
			};
		}
	}

	const pipelineSignal = combineSignals(input.signal);

	const streamResult = await handleStreamingUpload(input.stream, {
		siren: input.siren,
		year: input.year,
		fileName: input.fileName,
		contentType: input.contentType,
		allowedMimeTypes: ALLOWED_UPLOAD_MIME_TYPES,
		signal: pipelineSignal,
	});

	if (!streamResult.ok) {
		return {
			ok: false,
			reason: streamResult.reason,
			error: streamResult.error,
			virusName: streamResult.virusName,
		};
	}

	// S3 object is now committed. Any failure from here on must trigger a
	// compensating delete to avoid orphan blobs.
	try {
		// A closed démarche keeps its transmitted report readable until the
		// déposant transmits again: the re-upload is staged in the draft and only
		// promoted by `submitJointEvaluation`.
		//
		// The status and the draft are re-read under the row lock: the snapshot
		// resolved before the stream is stale by now (the démarche can be
		// re-opened, or another tab can save the second-declaration draft or the
		// CSE opinion during a slow upload), and merging into it would silently
		// drop that concurrent save.
		const staging =
			input.flowType === "joint_evaluation"
				? await stageJointUploadUnderLock({
						declarationId: declaration.id,
						upload: {
							fileId: streamResult.fileId,
							fileName: input.fileName,
							filePath: streamResult.key,
							uploadedAt: new Date().toISOString(),
						},
					})
				: ({ staged: false } as const);
		if (staging.staged) {
			const replacedStagedPath = staging.replacedStagedPath;
			if (replacedStagedPath) {
				void deleteS3File(replacedStagedPath).catch((err) => {
					console.error(
						"[uploadPipeline] best-effort delete of replaced staged file failed",
						{ filePath: replacedStagedPath, err },
					);
				});
			}
			return {
				ok: true,
				fileId: streamResult.fileId,
				fileName: input.fileName,
				filePath: streamResult.key,
			};
		}

		const { fileId, replacedFilePath } = await commitFileRow({
			declarationId: declaration.id,
			flowType: input.flowType,
			fileId: streamResult.fileId,
			fileName: input.fileName,
			filePath: streamResult.key,
		});

		// Best-effort cleanup of the file that was replaced by the upsert.
		// A failure here does not fail the upload — the new file is already
		// the source of truth and the old blob becomes a harmless orphan.
		if (replacedFilePath) {
			void deleteS3File(replacedFilePath).catch((err) => {
				console.error(
					"[uploadPipeline] best-effort delete of replaced file failed",
					{ filePath: replacedFilePath, err },
				);
			});
		}

		return {
			ok: true,
			fileId,
			fileName: input.fileName,
			filePath: streamResult.key,
		};
	} catch (dbError) {
		if (dbError instanceof MaxFilesReachedError) {
			const s3Cleanup = await compensateS3Commit(streamResult.key);
			return {
				ok: false,
				reason: "max_files",
				error: formatMaxFilesError(dbError.quota),
				s3Cleanup,
			};
		}

		if (dbError instanceof JointEvaluationUnavailableError) {
			const s3Cleanup = await compensateS3Commit(streamResult.key);
			return { ...jointEvaluationUnavailable(), s3Cleanup };
		}

		console.error("[uploadPipeline] DB write failed after S3 commit", dbError);
		const s3Cleanup = await compensateS3Commit(streamResult.key);

		return {
			ok: false,
			reason: "server_error",
			error: "Erreur lors de l'enregistrement du fichier.",
			s3Cleanup,
		};
	}
}

function formatMaxFilesError(quota: number): string {
	return `Vous avez atteint la limite de ${quota} fichier${quota > 1 ? "s" : ""}. Supprimez-en un avant d'en ajouter un nouveau.`;
}

function jointEvaluationUnavailable(): FailureResult {
	return {
		ok: false,
		reason: "joint_evaluation_unavailable",
		error:
			"Le dépôt du rapport de l'évaluation conjointe n'est pas ouvert pour cette démarche.",
	};
}

// The S3 object was already committed before the failure, so every failure
// path from here on must best-effort delete it to avoid an orphan blob.
async function compensateS3Commit(key: string): Promise<"ok" | "failed"> {
	try {
		await deleteS3File(key);
		return "ok";
	} catch (deleteError) {
		console.error(
			"[uploadPipeline] compensating delete failed — S3 object orphaned",
			{ key, err: deleteError },
		);
		return "failed";
	}
}

async function findCurrentDeclaration(
	siren: string,
	year: number,
): Promise<CurrentDeclarationForWrite | null> {
	return resolveCurrentDeclarationForWrite(db, siren, year);
}

type StageJointUploadInput = {
	declarationId: string;
	upload: StagedJointUpload;
};

type StageJointUploadResult =
	| { staged: true; replacedStagedPath: string | null }
	| { staged: false };

/**
 * Stages a joint-evaluation report only if the démarche is still closed *at
 * commit time*, and merges into the draft read under the row lock.
 *
 * The declaration row resolved before the stream cannot be reused: a slow
 * upload gives a concurrent tab time to save the second-declaration draft or
 * the CSE opinion, and to re-open or finalize the démarche. Merging the stale
 * snapshot would overwrite that save. When the status is no longer
 * `demarche_completed`, the caller falls back to the transmitted-file upsert.
 */
async function stageJointUploadUnderLock(
	input: StageJointUploadInput,
): Promise<StageJointUploadResult> {
	return db.transaction(async (tx) => {
		const [locked] = await tx
			.select({
				status: declarations.status,
				draft: declarations.draft,
				draftUpdatedAt: declarations.draftUpdatedAt,
			})
			.from(declarations)
			.where(eq(declarations.id, input.declarationId))
			.for("update")
			.limit(1);

		if (!locked || locked.status !== "demarche_completed") {
			return { staged: false };
		}

		// The deposit window is re-read under the same lock: a concurrent CSE
		// opinion finalization during the stream closes it, and the report must
		// not land in the draft after the deadline (#4982).
		const lastTransmission = await loadLastTransmission(
			tx,
			input.declarationId,
		);
		if (!isJointEvaluationWritable(locked.status, lastTransmission)) {
			throw new JointEvaluationUnavailableError();
		}

		const replacedStagedPath = await writeStagedJointUpload(
			tx,
			input.declarationId,
			locked,
			input.upload,
		);
		return { staged: true, replacedStagedPath };
	});
}

async function readDeclarationStatus(
	client: Pick<typeof db, "select">,
	declarationId: string,
): Promise<DeclarationFsmStatus | null> {
	const [row] = await client
		.select({ status: declarations.status })
		.from(declarations)
		.where(eq(declarations.id, declarationId))
		.limit(1);
	return row?.status ?? null;
}

async function countFilesByType(
	declarationId: string,
	type: FlowType,
): Promise<number> {
	const rows = await db
		.select({ value: count() })
		.from(files)
		.where(and(eq(files.declarationId, declarationId), eq(files.type, type)));
	return rows[0]?.value ?? 0;
}

/**
 * How many CSE-opinion files a declaration may hold: one per required content
 * type, capped by {@link MAX_CSE_FILES}. Depositing more files than there are
 * avis to justify is what the parcours forbids — the Step 2 dropzone closes on
 * the same number (#4299).
 */
async function getCseFileQuota(
	client: Pick<typeof db, "select">,
	declarationId: string,
): Promise<number> {
	const requiredTypes = await getRequiredContentTypes(client, declarationId);
	return Math.min(MAX_CSE_FILES, requiredTypes.length);
}

type CommitFileInput = {
	declarationId: string;
	flowType: FlowType;
	fileId: string;
	fileName: string;
	filePath: string;
};

type CommitFileResult = {
	fileId: string;
	/** S3 key of the previously-stored file that was replaced by the upsert. */
	replacedFilePath: string | null;
};

async function commitFileRow(
	input: CommitFileInput,
): Promise<CommitFileResult> {
	return db.transaction(async (tx) => {
		// Serialize CSE uploads with opinion edits and finalization, which use
		// the same transaction-scoped declaration advisory lock.
		if (input.flowType === "cse_opinion") {
			await tx.execute(
				sql`SELECT pg_advisory_xact_lock(hashtextextended(${input.declarationId}, 0))`,
			);
		}
		// Lock the declaration row for the duration of the transaction. Any
		// concurrent upload targeting the same declaration blocks here until
		// this tx commits — closing the TOCTOU race where two parallel CSE
		// uploads could both observe `count < cseFileQuota` and both insert.
		// Joint evaluation already has a partial unique index at the DB level
		// (`file_joint_eval_unique`), but the CSE quota has no such guard.
		await tx
			.select({ id: declarations.id })
			.from(declarations)
			.where(eq(declarations.id, input.declarationId))
			.for("update")
			.limit(1);

		// The deposit window is re-read under the same lock: the pre-check ran
		// before the stream, which can take minutes, and a concurrent CSE
		// finalization (or any FSM transition) may have closed it since (#4982).
		if (input.flowType === "joint_evaluation") {
			const [status, lastTransmission] = await Promise.all([
				readDeclarationStatus(tx, input.declarationId),
				loadLastTransmission(tx, input.declarationId),
			]);
			if (!isJointEvaluationWritable(status, lastTransmission)) {
				throw new JointEvaluationUnavailableError();
			}
		}

		let replacedFilePath: string | null = null;

		if (input.flowType !== "cse_opinion") {
			// Upsert: one file per declaration. Capture the previous path so the
			// caller can best-effort delete it from S3 after the tx commits.
			const existing = await tx
				.select({ id: files.id, filePath: files.filePath })
				.from(files)
				.where(
					and(
						eq(files.declarationId, input.declarationId),
						eq(files.type, input.flowType),
					),
				)
				.limit(1);
			if (existing[0]) {
				replacedFilePath = existing[0].filePath;
				await tx.delete(files).where(eq(files.id, existing[0].id));
			}
		} else {
			// Re-check the count under the same transaction — another concurrent
			// upload could have raced past the pre-validation.
			const rows = await tx
				.select({ value: count() })
				.from(files)
				.where(
					and(
						eq(files.declarationId, input.declarationId),
						eq(files.type, "cse_opinion"),
					),
				);
			const currentCount = rows[0]?.value ?? 0;
			// Quota re-read under the same lock: the required content types can
			// change between the pre-check and the commit (the user edits the
			// avis in another tab), and the count alone would then be measured
			// against a stale ceiling.
			const quota = await getCseFileQuota(tx, input.declarationId);
			if (currentCount >= quota) {
				throw new MaxFilesReachedError(quota);
			}
		}

		await tx.insert(files).values({
			id: input.fileId,
			declarationId: input.declarationId,
			fileName: input.fileName,
			filePath: input.filePath,
			type: input.flowType,
		});
		if (input.flowType === "cse_opinion") {
			await tx
				.update(declarations)
				.set({ cseOpinionDraftUpdatedAt: new Date() })
				.where(eq(declarations.id, input.declarationId));
		}

		return { fileId: input.fileId, replacedFilePath };
	});
}

/**
 * Thrown inside the DB transaction when a concurrent upload has already filled
 * the CSE-opinion quota between the pre-check and the tx. Carries the quota so
 * the caller can surface it as `max_files` with the same actionable message as
 * the pre-check, after compensating the already-committed S3 object.
 */
export class MaxFilesReachedError extends Error {
	readonly quota: number;

	constructor(quota: number) {
		super("Max files reached (race condition)");
		this.quota = quota;
	}
}

/**
 * Thrown inside the DB transaction when the joint-evaluation deposit window
 * closed between the pre-check and the commit — the stream outlived the state
 * it started in. The caller compensates the already-committed S3 object and
 * surfaces the same refusal as the pre-check.
 */
class JointEvaluationUnavailableError extends Error {
	constructor() {
		super("Joint evaluation deposit is not writable anymore");
	}
}

/**
 * Combine the incoming request signal with a pipeline-level timeout. Either
 * one firing aborts the clamd + S3 streams. Requires Node 20+ (native
 * AbortSignal.any + AbortSignal.timeout).
 */
function combineSignals(requestSignal: AbortSignal | undefined): AbortSignal {
	const timeoutSignal = AbortSignal.timeout(UPLOAD_REQUEST_TIMEOUT_MS);
	if (!requestSignal) return timeoutSignal;
	return AbortSignal.any([requestSignal, timeoutSignal]);
}
