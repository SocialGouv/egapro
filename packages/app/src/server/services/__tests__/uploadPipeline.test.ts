import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DeclarationFsmStatus, LastTransmission } from "~/modules/domain";

const mocks = vi.hoisted(() => ({
	handleStreamingUpload: vi.fn(),
	deleteFile: vi.fn(),
	dbSelect: vi.fn(),
	dbTransaction: vi.fn(),
	dbUpdate: vi.fn(),
	getRequiredContentTypes: vi.fn(),
	isFormalNoticeAvailableFor: vi.fn(),
	loadLastTransmission: vi.fn(),
}));

vi.mock("../fileUpload", () => ({
	handleStreamingUpload: mocks.handleStreamingUpload,
}));

vi.mock("~/server/api/routers/statusHistoryHelpers", () => ({
	loadLastTransmission: mocks.loadLastTransmission,
}));

vi.mock("../cseRequiredContentTypes", () => ({
	getRequiredContentTypes: mocks.getRequiredContentTypes,
}));

vi.mock("../formalNoticeExposure", () => ({
	isFormalNoticeAvailableFor: mocks.isFormalNoticeAvailableFor,
}));

vi.mock("../s3", () => ({
	deleteFile: mocks.deleteFile,
}));

vi.mock("~/server/db", () => ({
	db: {
		select: mocks.dbSelect,
		transaction: mocks.dbTransaction,
		update: mocks.dbUpdate,
	},
}));

vi.mock("~/server/db/schema", () => ({
	declarations: {
		id: "declarations.id",
		siren: "declarations.siren",
		year: "declarations.year",
		status: "declarations.status",
		draft: "declarations.draft",
		draftUpdatedAt: "declarations.draftUpdatedAt",
	},
	files: {
		id: "files.id",
		declarationId: "files.declarationId",
		filePath: "files.filePath",
		fileName: "files.fileName",
		type: "files.type",
	},
}));

vi.mock("drizzle-orm", () => ({
	and: (...args: unknown[]) => ({ op: "and", args }),
	eq: (...args: unknown[]) => ({ op: "eq", args }),
	count: () => ({ op: "count" }),
	desc: (column: unknown) => ({ op: "desc", column }),
	isNull: (column: unknown) => ({ op: "isNull", column }),
	ne: (...args: unknown[]) => ({ op: "ne", args }),
	sql: (...args: unknown[]) => ({ op: "sql", args }),
}));

function createStream(): ReadableStream<Uint8Array> {
	return new ReadableStream<Uint8Array>({
		start(controller) {
			controller.enqueue(new Uint8Array([1]));
			controller.close();
		},
	});
}

/**
 * Mocks the fluent select chain used by `findCurrentDeclaration`,
 * `readDeclarationStatus` and `countFilesByType`. Each `db.select()` call
 * consumes one step, in call order.
 */
type Step =
	| {
			kind: "declaration";
			id?: string;
			status?: string;
			draft?: unknown;
			draftUpdatedAt?: Date | null;
	  }
	| { kind: "status"; value: DeclarationFsmStatus }
	| { kind: "count"; value: number };

function primeDbSelect(steps: Step[]) {
	const queue = [...steps];
	mocks.dbSelect.mockImplementation(() => {
		const step = queue.shift();
		return {
			from: () => ({
				where: (..._args: unknown[]) => {
					// `count()` path is awaited directly from `.where()` (no `.limit()`)
					if (step?.kind === "count") {
						return Promise.resolve([{ value: step.value }]);
					}
					if (step?.kind === "status") {
						return { limit: () => Promise.resolve([{ status: step.value }]) };
					}
					// Declaration lookup path chains `.orderBy().limit(1)` before
					// await. `.limit()` is deliberately unreachable without
					// `.orderBy()`: an unordered lookup here would resolve a
					// different row than the lock guard, and must break loudly.
					const rows =
						step?.kind === "declaration" && step.id !== undefined
							? [
									{
										id: step.id,
										status: step.status,
										draft: step.draft ?? null,
										draftUpdatedAt: step.draftUpdatedAt ?? null,
									},
								]
							: [];
					return {
						orderBy: () => ({ limit: () => Promise.resolve(rows) }),
					};
				},
			}),
		};
	});
}

/**
 * Mocks the joint-evaluation transactions: the staging `FOR UPDATE` read of
 * the draft (taken first), then — when the démarche is not closed at commit
 * time — `commitFileRow`'s row lock, deposit-window re-read and existing
 * report lookup feeding the upsert. Returns the write spies for assertions.
 */
function primeJointEvaluationTx(options: {
	/** Status read by `commitFileRow` when the staging pass falls through. */
	status: DeclarationFsmStatus;
	/** Row returned by the staging transaction's lock; defaults to `status`. */
	locked?: {
		status: DeclarationFsmStatus;
		draft?: unknown;
		draftUpdatedAt?: Date | null;
	};
	existingRow?: { id: string; filePath: string }[];
}) {
	const insertValues = vi.fn().mockResolvedValue(undefined);
	const insert = vi.fn().mockReturnValue({ values: insertValues });
	const deleteWhere = vi.fn().mockResolvedValue(undefined);
	const del = vi.fn().mockReturnValue({ where: deleteWhere });
	const updateWhere = vi.fn().mockResolvedValue(undefined);
	const updateSet = vi.fn().mockReturnValue({ where: updateWhere });
	const update = vi.fn().mockReturnValue({ set: updateSet });
	const existingRow = options.existingRow ?? [];
	const locked = {
		status: options.locked?.status ?? options.status,
		draft: options.locked?.draft ?? null,
		draftUpdatedAt: options.locked?.draftUpdatedAt ?? null,
	};
	const txSelect = vi
		.fn()
		.mockImplementation((selection: Record<string, unknown>) => {
			// Staging lock: `{ status, draft, draftUpdatedAt }` with `.for("update")`.
			if ("draft" in selection) {
				return {
					from: () => ({
						where: () => ({
							for: () => ({ limit: () => Promise.resolve([locked]) }),
						}),
					}),
				};
			}
			if ("status" in selection) {
				return {
					from: () => ({
						where: () => ({
							limit: () => Promise.resolve([{ status: options.status }]),
						}),
					}),
				};
			}
			if (selection.id === "declarations.id") {
				return {
					from: () => ({
						where: () => ({
							for: () => ({ limit: () => Promise.resolve([{ id: "decl-1" }]) }),
						}),
					}),
				};
			}
			return {
				from: () => ({
					where: () => ({
						limit: () => Promise.resolve(existingRow),
					}),
				}),
			};
		});
	mocks.dbTransaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
		fn({ select: txSelect, insert, delete: del, update }),
	);
	return { insertValues, del, updateSet };
}

describe("runUploadPipeline", () => {
	beforeEach(() => {
		// Four required content types: the quota then matches MAX_CSE_FILES,
		// which is what most cases here exercise.
		mocks.getRequiredContentTypes.mockReturnValue([
			{ declarationNumber: 1, type: "accuracy" },
			{ declarationNumber: 1, type: "gap" },
			{ declarationNumber: 2, type: "accuracy" },
			{ declarationNumber: 2, type: "gap" },
		]);
		vi.clearAllMocks();
		mocks.loadLastTransmission.mockResolvedValue(null);
	});

	const baseInput = {
		siren: "123456789",
		year: 2027,
		fileName: "avis-cse.pdf",
		contentType: "application/pdf",
		stream: createStream(),
	} as const;

	it("returns not_found when no declaration exists for siren/year", async () => {
		primeDbSelect([{ kind: "declaration", id: undefined }]);

		const { runUploadPipeline } = await import("../uploadPipeline");
		const result = await runUploadPipeline({
			...baseInput,
			stream: createStream(),
			flowType: "cse_opinion",
		});

		expect(result).toEqual({
			ok: false,
			reason: "not_found",
			error: expect.stringContaining("Déclaration introuvable"),
		});
		expect(mocks.handleStreamingUpload).not.toHaveBeenCalled();
	});

	it("rejects CSE upload with max_files BEFORE streaming when quota is reached", async () => {
		primeDbSelect([
			{ kind: "declaration", id: "decl-1" },
			{ kind: "count", value: 4 },
		]);

		const { runUploadPipeline } = await import("../uploadPipeline");
		const result = await runUploadPipeline({
			...baseInput,
			stream: createStream(),
			flowType: "cse_opinion",
		});

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.reason).toBe("max_files");
		}
		expect(mocks.handleStreamingUpload).not.toHaveBeenCalled();
	});

	it("caps the CSE quota at the number of required content types (#4299)", async () => {
		mocks.getRequiredContentTypes.mockReturnValue([
			{ declarationNumber: 1, type: "accuracy" },
			{ declarationNumber: 2, type: "accuracy" },
		]);
		primeDbSelect([
			{ kind: "declaration", id: "decl-1" },
			{ kind: "count", value: 2 },
		]);

		const { runUploadPipeline } = await import("../uploadPipeline");
		const result = await runUploadPipeline({
			...baseInput,
			stream: createStream(),
			flowType: "cse_opinion",
		});

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.reason).toBe("max_files");
			expect(result.error).toContain("limite de 2 fichiers");
		}
		expect(mocks.handleStreamingUpload).not.toHaveBeenCalled();
	});

	it("propagates a virus verdict without attempting any DB write or S3 cleanup", async () => {
		primeDbSelect([
			{ kind: "declaration", id: "decl-1" },
			{ kind: "count", value: 0 },
		]);
		mocks.handleStreamingUpload.mockResolvedValue({
			ok: false,
			reason: "virus",
			error: "Fichier rejeté : virus détecté",
			virusName: "Eicar-Signature",
		});

		const { runUploadPipeline } = await import("../uploadPipeline");
		const result = await runUploadPipeline({
			...baseInput,
			stream: createStream(),
			flowType: "cse_opinion",
		});

		expect(result).toEqual({
			ok: false,
			reason: "virus",
			error: "Fichier rejeté : virus détecté",
			virusName: "Eicar-Signature",
		});
		expect(mocks.dbTransaction).not.toHaveBeenCalled();
		expect(mocks.deleteFile).not.toHaveBeenCalled();
	});

	it("propagates scan_unavailable without DB write or S3 cleanup", async () => {
		primeDbSelect([
			{ kind: "declaration", id: "decl-1" },
			{ kind: "status", value: "joint_evaluation_chosen" },
			{ kind: "count", value: 0 },
		]);
		mocks.handleStreamingUpload.mockResolvedValue({
			ok: false,
			reason: "scan_unavailable",
			error: "Antivirus indisponible",
		});

		const { runUploadPipeline } = await import("../uploadPipeline");
		const result = await runUploadPipeline({
			...baseInput,
			stream: createStream(),
			flowType: "joint_evaluation",
		});

		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.reason).toBe("scan_unavailable");
		}
		expect(mocks.dbTransaction).not.toHaveBeenCalled();
		expect(mocks.deleteFile).not.toHaveBeenCalled();
	});

	it("commits a CSE file row on clean scan and does not touch S3 cleanup", async () => {
		primeDbSelect([
			{ kind: "declaration", id: "decl-1" },
			{ kind: "count", value: 0 },
		]);
		mocks.handleStreamingUpload.mockResolvedValue({
			ok: true,
			key: "123456789/2027/new-file.pdf",
			fileId: "new-file",
		});

		const insertValues = vi.fn().mockResolvedValue(undefined);
		const insert = vi.fn().mockReturnValue({ values: insertValues });
		const updateSet = vi
			.fn()
			.mockReturnValue({ where: () => Promise.resolve() });
		// First tx.select() locks the declaration row via `.for("update").limit(1)`
		// Second tx.select() counts existing CSE files via `.where(...)` directly.
		let txSelectCallCount = 0;
		const txSelect = vi.fn().mockImplementation(() => {
			txSelectCallCount++;
			if (txSelectCallCount === 1) {
				return {
					from: () => ({
						where: () => ({
							for: () => ({ limit: () => Promise.resolve([{ id: "decl-1" }]) }),
						}),
					}),
				};
			}
			return {
				from: () => ({
					where: () => Promise.resolve([{ value: 0 }]),
				}),
			};
		});
		mocks.dbTransaction.mockImplementation(
			async (fn: (tx: unknown) => unknown) =>
				fn({
					execute: vi.fn().mockResolvedValue(undefined),
					select: txSelect,
					insert,
					delete: vi.fn(),
					update: () => ({ set: updateSet }),
				}),
		);

		const { runUploadPipeline } = await import("../uploadPipeline");
		const result = await runUploadPipeline({
			...baseInput,
			stream: createStream(),
			flowType: "cse_opinion",
		});

		expect(result).toEqual({
			ok: true,
			fileId: "new-file",
			fileName: "avis-cse.pdf",
			filePath: "123456789/2027/new-file.pdf",
		});
		expect(insertValues).toHaveBeenCalledWith(
			expect.objectContaining({
				id: "new-file",
				declarationId: "decl-1",
				fileName: "avis-cse.pdf",
				filePath: "123456789/2027/new-file.pdf",
				type: "cse_opinion",
			}),
		);
		expect(updateSet).toHaveBeenCalledWith({
			cseOpinionDraftUpdatedAt: expect.any(Date),
		});
		expect(mocks.deleteFile).not.toHaveBeenCalled();
	});

	it("replaces an existing joint_evaluation file and best-effort deletes the old S3 object", async () => {
		primeDbSelect([
			{ kind: "declaration", id: "decl-1" },
			{ kind: "status", value: "joint_evaluation_chosen" },
		]);
		mocks.handleStreamingUpload.mockResolvedValue({
			ok: true,
			key: "123456789/2027/new-file.pdf",
			fileId: "new-file",
		});

		const { insertValues, del } = primeJointEvaluationTx({
			status: "joint_evaluation_chosen",
			existingRow: [
				{ id: "old-file", filePath: "123456789/2027/old-file.pdf" },
			],
		});
		mocks.deleteFile.mockResolvedValue(undefined);
		const { runUploadPipeline } = await import("../uploadPipeline");
		const result = await runUploadPipeline({
			...baseInput,
			stream: createStream(),
			flowType: "joint_evaluation",
		});

		expect(result.ok).toBe(true);
		expect(del).toHaveBeenCalled();
		expect(insertValues).toHaveBeenCalledWith(
			expect.objectContaining({ type: "joint_evaluation" }),
		);
		// Wait a microtask so the fire-and-forget best-effort delete can run.
		await new Promise<void>((resolve) => setImmediate(resolve));
		expect(mocks.deleteFile).toHaveBeenCalledWith(
			"123456789/2027/old-file.pdf",
		);
	});

	it("stages a joint-evaluation upload on a closed démarche instead of replacing the transmitted file", async () => {
		primeDbSelect([
			{
				kind: "declaration",
				id: "decl-1",
				status: "demarche_completed",
				draft: null,
				draftUpdatedAt: null,
			},
			{ kind: "status", value: "demarche_completed" },
		]);
		mocks.handleStreamingUpload.mockResolvedValue({
			ok: true,
			key: "123456789/2027/staged-file.pdf",
			fileId: "staged-file",
		});
		mocks.loadLastTransmission.mockResolvedValue("joint_evaluation");
		const { insertValues, updateSet } = primeJointEvaluationTx({
			status: "demarche_completed",
		});

		const { runUploadPipeline } = await import("../uploadPipeline");
		const result = await runUploadPipeline({
			...baseInput,
			stream: createStream(),
			flowType: "joint_evaluation",
		});

		expect(result.ok).toBe(true);
		expect(insertValues).not.toHaveBeenCalled();
		expect(updateSet).toHaveBeenCalledWith(
			expect.objectContaining({
				draft: {
					joint: {
						upload: expect.objectContaining({
							fileId: "staged-file",
							filePath: "123456789/2027/staged-file.pdf",
						}),
					},
				},
				draftUpdatedAt: expect.any(Date),
			}),
		);
	});

	it("merges the staged upload into the draft re-read under the row lock, not the pre-stream snapshot", async () => {
		// The snapshot resolved before the stream has no second-declaration
		// draft; a concurrent tab saves one while the upload streams. Merging
		// the stale snapshot would wipe it.
		primeDbSelect([
			{
				kind: "declaration",
				id: "decl-1",
				status: "demarche_completed",
				draft: null,
				draftUpdatedAt: null,
			},
			{ kind: "status", value: "demarche_completed" },
		]);
		mocks.handleStreamingUpload.mockResolvedValue({
			ok: true,
			key: "123456789/2027/staged-file.pdf",
			fileId: "staged-file",
		});
		mocks.loadLastTransmission.mockResolvedValue("joint_evaluation");
		const { updateSet } = primeJointEvaluationTx({
			status: "demarche_completed",
			locked: {
				status: "demarche_completed",
				draft: { second: { categories: { saved: true } } },
				draftUpdatedAt: new Date(),
			},
		});

		const { runUploadPipeline } = await import("../uploadPipeline");
		await runUploadPipeline({
			...baseInput,
			stream: createStream(),
			flowType: "joint_evaluation",
		});

		expect(updateSet).toHaveBeenCalledWith(
			expect.objectContaining({
				draft: {
					second: { categories: { saved: true } },
					joint: {
						upload: expect.objectContaining({ fileId: "staged-file" }),
					},
				},
			}),
		);
	});

	it("commits the transmitted file when the démarche was re-opened during the stream", async () => {
		// The pre-stream snapshot says `demarche_completed`, so the pipeline
		// intended to stage. The row lock re-reads a writable status that is no
		// longer `demarche_completed`: the démarche was re-opened meanwhile, so
		// the upload must replace the transmitted file instead of landing in a
		// draft nobody promotes.
		primeDbSelect([
			{
				kind: "declaration",
				id: "decl-1",
				status: "demarche_completed",
				draft: null,
				draftUpdatedAt: null,
			},
			{ kind: "status", value: "joint_evaluation_chosen" },
		]);
		mocks.handleStreamingUpload.mockResolvedValue({
			ok: true,
			key: "123456789/2027/new-file.pdf",
			fileId: "new-file",
		});
		mocks.loadLastTransmission.mockResolvedValue(null);
		const { insertValues } = primeJointEvaluationTx({
			status: "joint_evaluation_chosen",
			locked: { status: "joint_evaluation_chosen" },
		});

		const { runUploadPipeline } = await import("../uploadPipeline");
		const result = await runUploadPipeline({
			...baseInput,
			stream: createStream(),
			flowType: "joint_evaluation",
		});

		expect(result).toEqual({
			ok: true,
			fileId: "new-file",
			fileName: "avis-cse.pdf",
			filePath: "123456789/2027/new-file.pdf",
		});
		expect(insertValues).toHaveBeenCalledWith(
			expect.objectContaining({ type: "joint_evaluation" }),
		);
	});

	it("refuses the joint evaluation deposit when the CSE opinion landed during the stream", async () => {
		primeDbSelect([
			{ kind: "declaration", id: "decl-1" },
			{ kind: "status", value: "joint_evaluation_chosen" },
		]);
		mocks.handleStreamingUpload.mockResolvedValue({
			ok: true,
			key: "123456789/2027/new-file.pdf",
			fileId: "new-file",
		});
		// Open before the stream, closed once the staging lock re-reads it.
		mocks.loadLastTransmission
			.mockResolvedValueOnce("joint_evaluation")
			.mockResolvedValueOnce("cse_opinion");
		const { insertValues } = primeJointEvaluationTx({
			status: "demarche_completed",
		});
		mocks.deleteFile.mockResolvedValue(undefined);

		const { runUploadPipeline } = await import("../uploadPipeline");
		const result = await runUploadPipeline({
			...baseInput,
			stream: createStream(),
			flowType: "joint_evaluation",
		});

		expect(result).toEqual({
			ok: false,
			reason: "joint_evaluation_unavailable",
			error: expect.stringContaining("n'est pas ouvert"),
			s3Cleanup: "ok",
		});
		expect(insertValues).not.toHaveBeenCalled();
		expect(mocks.deleteFile).toHaveBeenCalledWith(
			"123456789/2027/new-file.pdf",
		);
	});

	it("compensates with deleteFile when DB insert fails after the S3 commit", async () => {
		primeDbSelect([
			{ kind: "declaration", id: "decl-1" },
			{ kind: "count", value: 0 },
		]);
		mocks.handleStreamingUpload.mockResolvedValue({
			ok: true,
			key: "123456789/2027/new-file.pdf",
			fileId: "new-file",
		});
		mocks.dbTransaction.mockRejectedValue(new Error("DB down"));
		mocks.deleteFile.mockResolvedValue(undefined);

		const { runUploadPipeline } = await import("../uploadPipeline");
		const result = await runUploadPipeline({
			...baseInput,
			stream: createStream(),
			flowType: "cse_opinion",
		});

		expect(result).toEqual({
			ok: false,
			reason: "server_error",
			error: "Erreur lors de l'enregistrement du fichier.",
			s3Cleanup: "ok",
		});
		expect(mocks.deleteFile).toHaveBeenCalledWith(
			"123456789/2027/new-file.pdf",
		);
	});

	it("classifies the concurrent CSE quota race as max_files and compensates the S3 commit", async () => {
		// Pre-check passes (currentCount = 3 < MAX_CSE_FILES = 4) so we enter the
		// streaming path and the pipeline commits the S3 multipart. Inside the
		// tx, a concurrent upload has meanwhile pushed the count to 4, so the
		// in-tx recount throws MaxFilesReachedError. Since the S3 object has
		// already been committed, the compensating delete must run, and the
		// caller must still see the actionable quota message (not a generic
		// server_error) so the client maps it to HTTP 400, not 500.
		primeDbSelect([
			{ kind: "declaration", id: "decl-1" },
			{ kind: "count", value: 3 },
		]);
		mocks.handleStreamingUpload.mockResolvedValue({
			ok: true,
			key: "123456789/2027/new-file.pdf",
			fileId: "new-file",
		});

		const insertValues = vi.fn().mockResolvedValue(undefined);
		const insert = vi.fn().mockReturnValue({ values: insertValues });
		let txSelectCallCount = 0;
		const txSelect = vi.fn().mockImplementation(() => {
			txSelectCallCount++;
			if (txSelectCallCount === 1) {
				// Declaration lock
				return {
					from: () => ({
						where: () => ({
							for: () => ({
								limit: () => Promise.resolve([{ id: "decl-1" }]),
							}),
						}),
					}),
				};
			}
			// In-tx CSE recount — race has now pushed it to MAX_CSE_FILES.
			return {
				from: () => ({
					where: () => Promise.resolve([{ value: 4 }]),
				}),
			};
		});
		mocks.dbTransaction.mockImplementation(
			async (fn: (tx: unknown) => unknown) =>
				fn({
					execute: vi.fn().mockResolvedValue(undefined),
					select: txSelect,
					insert,
					delete: vi.fn(),
				}),
		);
		mocks.deleteFile.mockResolvedValue(undefined);

		vi.spyOn(console, "error").mockImplementation(() => {});

		const { runUploadPipeline } = await import("../uploadPipeline");
		const result = await runUploadPipeline({
			...baseInput,
			stream: createStream(),
			flowType: "cse_opinion",
		});

		expect(result).toEqual({
			ok: false,
			reason: "max_files",
			error:
				"Vous avez atteint la limite de 4 fichiers. Supprimez-en un avant d'en ajouter un nouveau.",
			s3Cleanup: "ok",
		});
		// No row inserted because the in-tx recount threw before the insert.
		expect(insertValues).not.toHaveBeenCalled();
		// Compensating delete of the just-committed S3 object.
		expect(mocks.deleteFile).toHaveBeenCalledWith(
			"123456789/2027/new-file.pdf",
		);
	});

	it("re-reads the quota inside the transaction when the required types shrink (#4299)", async () => {
		// Pre-check sees four required content types (quota 4) and two files, so
		// the upload streams. Meanwhile the declaration loses two required types
		// — the in-tx quota is now 2 and the same two files fill it.
		mocks.getRequiredContentTypes
			.mockReturnValueOnce([
				{ declarationNumber: 1, type: "accuracy" },
				{ declarationNumber: 1, type: "gap" },
				{ declarationNumber: 2, type: "accuracy" },
				{ declarationNumber: 2, type: "gap" },
			])
			.mockReturnValue([
				{ declarationNumber: 1, type: "accuracy" },
				{ declarationNumber: 2, type: "accuracy" },
			]);
		primeDbSelect([
			{ kind: "declaration", id: "decl-1" },
			{ kind: "count", value: 2 },
		]);
		mocks.handleStreamingUpload.mockResolvedValue({
			ok: true,
			key: "123456789/2027/new-file.pdf",
			fileId: "new-file",
		});

		const insertValues = vi.fn().mockResolvedValue(undefined);
		const insert = vi.fn().mockReturnValue({ values: insertValues });
		let txSelectCallCount = 0;
		const txSelect = vi.fn().mockImplementation(() => {
			txSelectCallCount++;
			if (txSelectCallCount === 1) {
				return {
					from: () => ({
						where: () => ({
							for: () => ({
								limit: () => Promise.resolve([{ id: "decl-1" }]),
							}),
						}),
					}),
				};
			}
			return {
				from: () => ({
					where: () => Promise.resolve([{ value: 2 }]),
				}),
			};
		});
		mocks.dbTransaction.mockImplementation(
			async (fn: (tx: unknown) => unknown) =>
				fn({
					execute: vi.fn().mockResolvedValue(undefined),
					select: txSelect,
					insert,
					delete: vi.fn(),
				}),
		);
		mocks.deleteFile.mockResolvedValue(undefined);

		vi.spyOn(console, "error").mockImplementation(() => {});

		const { runUploadPipeline } = await import("../uploadPipeline");
		const result = await runUploadPipeline({
			...baseInput,
			stream: createStream(),
			flowType: "cse_opinion",
		});

		expect(result.ok).toBe(false);
		expect(insertValues).not.toHaveBeenCalled();
		expect(mocks.deleteFile).toHaveBeenCalledWith(
			"123456789/2027/new-file.pdf",
		);
	});

	it("reports s3Cleanup=failed when the compensating delete also fails", async () => {
		primeDbSelect([
			{ kind: "declaration", id: "decl-1" },
			{ kind: "count", value: 0 },
		]);
		mocks.handleStreamingUpload.mockResolvedValue({
			ok: true,
			key: "123456789/2027/new-file.pdf",
			fileId: "new-file",
		});
		mocks.dbTransaction.mockRejectedValue(new Error("DB down"));
		mocks.deleteFile.mockRejectedValue(new Error("S3 down"));

		vi.spyOn(console, "error").mockImplementation(() => {});

		const { runUploadPipeline } = await import("../uploadPipeline");
		const result = await runUploadPipeline({
			...baseInput,
			stream: createStream(),
			flowType: "cse_opinion",
		});

		expect(result).toEqual({
			ok: false,
			reason: "server_error",
			error: "Erreur lors de l'enregistrement du fichier.",
			s3Cleanup: "failed",
		});
	});

	describe("formal_notice_joint_evaluation flow", () => {
		function primeReplacementTransaction(existingRow: unknown[]) {
			const insertValues = vi.fn().mockResolvedValue(undefined);
			const insert = vi.fn().mockReturnValue({ values: insertValues });
			const deleteWhere = vi.fn().mockResolvedValue(undefined);
			const del = vi.fn().mockReturnValue({ where: deleteWhere });
			const existingFileWhere = vi.fn().mockReturnValue({
				limit: () => Promise.resolve(existingRow),
			});
			let txSelectCallCount = 0;
			const txSelect = vi.fn().mockImplementation(() => {
				txSelectCallCount++;
				if (txSelectCallCount === 1) {
					return {
						from: () => ({
							where: () => ({
								for: () => ({
									limit: () => Promise.resolve([{ id: "decl-1" }]),
								}),
							}),
						}),
					};
				}
				return { from: () => ({ where: existingFileWhere }) };
			});
			mocks.dbTransaction.mockImplementation(
				async (fn: (tx: unknown) => unknown) =>
					fn({ select: txSelect, insert, delete: del }),
			);
			return { insertValues, del, deleteWhere, existingFileWhere, txSelect };
		}

		const formalNoticeInput = {
			...baseInput,
			fileName: "evaluation-mise-en-demeure.pdf",
			flowType: "formal_notice_joint_evaluation",
		} as const;

		it("refuses the upload before streaming when the démarche is not exposed", async () => {
			primeDbSelect([{ kind: "declaration", id: "decl-1" }]);
			mocks.isFormalNoticeAvailableFor.mockResolvedValue(false);

			const { runUploadPipeline } = await import("../uploadPipeline");
			const result = await runUploadPipeline({
				...formalNoticeInput,
				stream: createStream(),
			});

			expect(result).toEqual({
				ok: false,
				reason: "formal_notice_unavailable",
				error:
					"Le dépôt du rapport de l'évaluation conjointe suite à une mise en demeure n'est pas ouvert pour cette démarche.",
			});
			expect(mocks.isFormalNoticeAvailableFor).toHaveBeenCalledWith(
				expect.anything(),
				"decl-1",
			);
			expect(mocks.handleStreamingUpload).not.toHaveBeenCalled();
			expect(mocks.dbTransaction).not.toHaveBeenCalled();
			expect(mocks.deleteFile).not.toHaveBeenCalled();
		});

		it("returns not_found before checking the exposure when no declaration exists", async () => {
			primeDbSelect([{ kind: "declaration", id: undefined }]);

			const { runUploadPipeline } = await import("../uploadPipeline");
			const result = await runUploadPipeline({
				...formalNoticeInput,
				stream: createStream(),
			});

			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.reason).toBe("not_found");
			}
			expect(mocks.isFormalNoticeAvailableFor).not.toHaveBeenCalled();
		});

		it("replaces the previous report of the same type without entering the CSE quota", async () => {
			primeDbSelect([{ kind: "declaration", id: "decl-1" }]);
			mocks.isFormalNoticeAvailableFor.mockResolvedValue(true);
			mocks.handleStreamingUpload.mockResolvedValue({
				ok: true,
				key: "123456789/2027/new-file.pdf",
				fileId: "new-file",
			});
			mocks.deleteFile.mockResolvedValue(undefined);
			const { insertValues, del, existingFileWhere } =
				primeReplacementTransaction([
					{ id: "old-file", filePath: "123456789/2027/old-file.pdf" },
				]);

			const { runUploadPipeline } = await import("../uploadPipeline");
			const result = await runUploadPipeline({
				...formalNoticeInput,
				stream: createStream(),
			});

			expect(result).toEqual({
				ok: true,
				fileId: "new-file",
				fileName: "evaluation-mise-en-demeure.pdf",
				filePath: "123456789/2027/new-file.pdf",
			});
			expect(existingFileWhere).toHaveBeenCalledWith({
				op: "and",
				args: [
					{ op: "eq", args: ["files.declarationId", "decl-1"] },
					{
						op: "eq",
						args: ["files.type", "formal_notice_joint_evaluation"],
					},
				],
			});
			expect(del).toHaveBeenCalled();
			expect(insertValues).toHaveBeenCalledWith({
				id: "new-file",
				declarationId: "decl-1",
				fileName: "evaluation-mise-en-demeure.pdf",
				filePath: "123456789/2027/new-file.pdf",
				type: "formal_notice_joint_evaluation",
			});
			expect(mocks.getRequiredContentTypes).not.toHaveBeenCalled();
			await vi.waitFor(() =>
				expect(mocks.deleteFile).toHaveBeenCalledWith(
					"123456789/2027/old-file.pdf",
				),
			);
		});

		it("inserts the first report without deleting anything", async () => {
			primeDbSelect([{ kind: "declaration", id: "decl-1" }]);
			mocks.isFormalNoticeAvailableFor.mockResolvedValue(true);
			mocks.handleStreamingUpload.mockResolvedValue({
				ok: true,
				key: "123456789/2027/new-file.pdf",
				fileId: "new-file",
			});
			const { insertValues, del } = primeReplacementTransaction([]);

			const { runUploadPipeline } = await import("../uploadPipeline");
			const result = await runUploadPipeline({
				...formalNoticeInput,
				stream: createStream(),
			});

			expect(result.ok).toBe(true);
			expect(del).not.toHaveBeenCalled();
			expect(insertValues).toHaveBeenCalledWith(
				expect.objectContaining({ type: "formal_notice_joint_evaluation" }),
			);
			expect(mocks.deleteFile).not.toHaveBeenCalled();
		});

		it("never checks the formal notice exposure for the other flows", async () => {
			primeDbSelect([
				{ kind: "declaration", id: "decl-1" },
				{ kind: "status", value: "joint_evaluation_chosen" },
			]);
			mocks.handleStreamingUpload.mockResolvedValue({
				ok: false,
				reason: "scan_unavailable",
				error: "Antivirus indisponible",
			});

			const { runUploadPipeline } = await import("../uploadPipeline");
			await runUploadPipeline({
				...baseInput,
				stream: createStream(),
				flowType: "joint_evaluation",
			});

			expect(mocks.isFormalNoticeAvailableFor).not.toHaveBeenCalled();
		});
	});

	describe("joint evaluation deposit tied to the FSM (#4982)", () => {
		beforeEach(() => {
			mocks.handleStreamingUpload.mockResolvedValue({
				ok: false,
				reason: "scan_unavailable",
				error: "Antivirus indisponible",
			});
		});

		it.each<{
			status: DeclarationFsmStatus;
			lastTransmission: LastTransmission | null;
			open: boolean;
		}>([
			{
				status: "joint_evaluation_chosen",
				lastTransmission: "path_choice_round_1",
				open: true,
			},
			{
				status: "revised_joint_evaluation_chosen",
				lastTransmission: "path_choice_round_2",
				open: true,
			},
			{
				status: "awaiting_cse_opinion",
				lastTransmission: "joint_evaluation",
				open: true,
			},
			{
				status: "awaiting_cse_opinion",
				lastTransmission: "path_choice_round_2",
				open: false,
			},
			{
				status: "awaiting_cse_opinion",
				lastTransmission: "cse_opinion",
				open: false,
			},
			{
				status: "demarche_completed",
				lastTransmission: "joint_evaluation",
				open: true,
			},
			{
				status: "awaiting_compliance_path_choice",
				lastTransmission: "first_declaration",
				open: false,
			},
		])("$status / $lastTransmission: deposit $open", async ({
			status,
			lastTransmission,
			open,
		}) => {
			primeDbSelect([
				{ kind: "declaration", id: "decl-1" },
				{ kind: "status", value: status },
			]);
			mocks.loadLastTransmission.mockResolvedValue(lastTransmission);

			const { runUploadPipeline } = await import("../uploadPipeline");
			const result = await runUploadPipeline({
				...baseInput,
				stream: createStream(),
				flowType: "joint_evaluation",
			});

			if (open) {
				// The guard let it through: the stream (mocked to fail) ran.
				expect(result).toMatchObject({ reason: "scan_unavailable" });
				expect(mocks.handleStreamingUpload).toHaveBeenCalledTimes(1);
				return;
			}

			expect(result).toEqual({
				ok: false,
				reason: "joint_evaluation_unavailable",
				error: expect.stringContaining("n'est pas ouvert"),
			});
			expect(mocks.handleStreamingUpload).not.toHaveBeenCalled();
		});

		it("leaves the formal notice flow untouched by the deposit guard", async () => {
			primeDbSelect([{ kind: "declaration", id: "decl-1" }]);
			mocks.isFormalNoticeAvailableFor.mockResolvedValue(true);
			mocks.loadLastTransmission.mockResolvedValue("cse_opinion");

			const { runUploadPipeline } = await import("../uploadPipeline");
			const result = await runUploadPipeline({
				...baseInput,
				stream: createStream(),
				flowType: "formal_notice_joint_evaluation",
			});

			expect(result).toMatchObject({ reason: "scan_unavailable" });
			expect(mocks.loadLastTransmission).not.toHaveBeenCalled();
		});
	});
});
