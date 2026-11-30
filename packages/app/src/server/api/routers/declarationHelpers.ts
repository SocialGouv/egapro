import {
	and,
	desc,
	eq,
	getTableColumns,
	gt,
	lt,
	max,
	ne,
	or,
} from "drizzle-orm";
import { computeIndicatorPercentages } from "~/modules/declaration-remuneration/shared/computeIndicatorPercentages";
// Submodule import, not the barrel: the barrel re-exports `shared/lock/types`,
// which derives from this router's own module — going through it would close a
// type cycle that today only stays open because this import asks for one symbol.
import type { GipMdsRow } from "~/modules/declaration-remuneration/shared/gipMdsMapping";
import {
	type DeclarationEventType,
	isJointEvaluationFileTransmitted,
} from "~/modules/domain";
import {
	cseAnswerForYear,
	notCancelledCondition,
	submittedDeclarationCondition,
} from "~/server/db/declarationConditions";
import {
	companies,
	cseOpinionFiles,
	cseOpinions,
	declarationStatusHistory,
	declarations,
	employeeCategories,
	files,
	gipMdsData,
	jobCategories,
	users,
} from "~/server/db/schema";

type DeclarationRow = typeof declarations.$inferSelect;

export function activeDeclarationFilter(siren: string, year: number) {
	return and(
		eq(declarations.siren, siren),
		eq(declarations.year, year),
		notCancelledCondition(),
	);
}

/** Minimal structural contract for `select().from(table)…limit(n)` on a single table. */
type SelectTx<Table, Row> = {
	select: () => {
		from: (table: Table) => {
			where: (predicate: ReturnType<typeof and>) => {
				limit: (n: number) => Promise<Row[]>;
			};
		};
	};
};

type GipTx = SelectTx<typeof gipMdsData, GipMdsRow>;

type PercentagesTx = SelectTx<typeof declarations, DeclarationRow> &
	GipTx & {
		update: (table: typeof declarations) => {
			set: (values: Record<string, unknown>) => {
				where: (predicate: ReturnType<typeof and>) => Promise<unknown>;
			};
		};
	};

type DraftPurgeTx = PercentagesTx;

export async function applyPercentagesAfterUpdate(
	tx: PercentagesTx,
	siren: string,
	year: number,
): Promise<void> {
	const [fresh] = await tx
		.select()
		.from(declarations)
		.where(activeDeclarationFilter(siren, year))
		.limit(1);
	if (!fresh) return;
	const gipTx: GipTx = tx;
	const [gip] = await gipTx
		.select()
		.from(gipMdsData)
		.where(and(eq(gipMdsData.siren, siren), eq(gipMdsData.year, year)))
		.limit(1);
	const percentages = computeIndicatorPercentages(fresh, gip ?? null);
	const percentagesForDb = Object.fromEntries(
		Object.entries(percentages).map(([k, v]) => [
			k,
			v === null ? null : v.toString(),
		]),
	);
	await tx
		.update(declarations)
		.set(percentagesForDb)
		.where(activeDeclarationFilter(siren, year));
}

/**
 * Build a transient, zero-value declaration row used to satisfy the read-only
 * UI when an admin impersonates a company that has not started a declaration
 * yet (issue #3230). The row is never persisted — it only exists in memory
 * to let layouts and step pages render their empty state without
 * short-circuiting on a missing record.
 *
 * All columns default to `null`; the identifying / non-null-in-schema fields
 * (id, siren, year, declarantId, currentStep, status, timestamps) are
 * overridden explicitly so TypeScript enforces the shape.
 */
export function buildPlaceholderDeclaration({
	siren,
	year,
	declarantId,
}: {
	siren: string;
	year: number;
	declarantId: string;
}): DeclarationRow {
	const allNull = Object.fromEntries(
		Object.keys(getTableColumns(declarations)).map((key) => [key, null]),
	);
	const now = new Date();
	return {
		...allNull,
		id: "",
		siren,
		year,
		declarantId,
		currentStep: 0,
		status: "draft",
		createdAt: now,
		updatedAt: now,
	} as DeclarationRow;
}

export type Tx = Parameters<
	Parameters<import("~/server/db").DB["transaction"]>[0]
>[0];

type DbOrTx = Tx | import("~/server/db").DB;

type EmployeeCategoryData = {
	womenCount?: number;
	menCount?: number;
	hourlyWomenCount?: number;
	hourlyMenCount?: number;
	annualBaseWomen?: string;
	annualBaseMen?: string;
	annualVariableWomen?: string;
	annualVariableMen?: string;
	hourlyBaseWomen?: string;
	hourlyBaseMen?: string;
	hourlyVariableWomen?: string;
	hourlyVariableMen?: string;
};

export function buildEmployeeCategoryValues(
	jobCategoryId: string,
	declarationType: "initial" | "correction",
	data: EmployeeCategoryData,
) {
	return {
		jobCategoryId,
		declarationType: declarationType as typeof declarationType,
		womenCount: data.womenCount ?? null,
		menCount: data.menCount ?? null,
		hourlyWomenCount: data.hourlyWomenCount ?? null,
		hourlyMenCount: data.hourlyMenCount ?? null,
		annualBaseWomen: data.annualBaseWomen ?? null,
		annualBaseMen: data.annualBaseMen ?? null,
		annualVariableWomen: data.annualVariableWomen ?? null,
		annualVariableMen: data.annualVariableMen ?? null,
		hourlyBaseWomen: data.hourlyBaseWomen ?? null,
		hourlyBaseMen: data.hourlyBaseMen ?? null,
		hourlyVariableWomen: data.hourlyVariableWomen ?? null,
		hourlyVariableMen: data.hourlyVariableMen ?? null,
	};
}

export async function deleteJobAndEmployeeCategories(
	tx: Tx,
	declarationId: string,
) {
	const jobs = await tx
		.select({ id: jobCategories.id })
		.from(jobCategories)
		.where(eq(jobCategories.declarationId, declarationId));
	for (const job of jobs) {
		await tx
			.delete(employeeCategories)
			.where(eq(employeeCategories.jobCategoryId, job.id));
	}
	if (jobs.length > 0) {
		await tx
			.delete(jobCategories)
			.where(eq(jobCategories.declarationId, declarationId));
	}
}

// The correction rows are the transmitted second declaration: they are only
// rewritten from the step-2 mutation while the funnel is open, or from
// `submitSecondDeclaration` when a staged edit is transmitted.
export async function replaceCorrectionCategories(
	tx: Tx,
	declarationId: string,
	categories: ReadonlyArray<{ data: EmployeeCategoryData }>,
): Promise<void> {
	const jobs = await tx
		.select()
		.from(jobCategories)
		.where(eq(jobCategories.declarationId, declarationId));

	for (const job of jobs) {
		const cat = categories[job.categoryIndex];
		if (!cat) continue;

		await tx
			.delete(employeeCategories)
			.where(
				and(
					eq(employeeCategories.jobCategoryId, job.id),
					eq(employeeCategories.declarationType, "correction"),
				),
			);

		await tx
			.insert(employeeCategories)
			.values(buildEmployeeCategoryValues(job.id, "correction", cat.data));
	}
}

export async function fetchAllCategories(tx: Tx, declarationId: string) {
	const jobs = await tx
		.select()
		.from(jobCategories)
		.where(eq(jobCategories.declarationId, declarationId));

	const jobIds = jobs.map((j) => j.id);
	let empCategories: (typeof employeeCategories.$inferSelect)[] = [];
	if (jobIds.length > 0) {
		const results = await Promise.all(
			jobIds.map((id) =>
				tx
					.select()
					.from(employeeCategories)
					.where(eq(employeeCategories.jobCategoryId, id)),
			),
		);
		empCategories = results.flat();
	}

	return {
		jobCategories: jobs,
		employeeCategories: empCategories,
	};
}

export async function fetchPreviousYearJobCategories(
	tx: DbOrTx,
	siren: string,
	currentYear: number,
) {
	// Find the most recent submitted declaration (strictly before currentYear)
	// that actually contains indicator 7 — i.e. has at least one row in
	// app_job_category. The inner join filters empty declarations out; ordering
	// by year desc + limit 1 keeps this to a single bounded round-trip, so a
	// company with no indicator 7 on N-1 falls back to N-2 / N-3 automatically.
	const [previousDeclaration] = await tx
		.select({ id: declarations.id })
		.from(declarations)
		.innerJoin(jobCategories, eq(jobCategories.declarationId, declarations.id))
		.where(
			and(
				eq(declarations.siren, siren),
				lt(declarations.year, currentYear),
				submittedDeclarationCondition(),
			),
		)
		.orderBy(desc(declarations.year))
		.limit(1);

	if (!previousDeclaration) return null;

	const jobs = await tx
		.select({
			name: jobCategories.name,
			source: jobCategories.source,
			categoryIndex: jobCategories.categoryIndex,
		})
		.from(jobCategories)
		.where(eq(jobCategories.declarationId, previousDeclaration.id));

	const sorted = [...jobs].sort((a, b) => a.categoryIndex - b.categoryIndex);
	const source = sorted[0]?.source ?? "";

	return {
		source,
		categories: sorted.map((j) => ({
			name: j.name,
		})),
	};
}

type JobCategoryRow = Pick<
	typeof jobCategories.$inferSelect,
	"id" | "name" | "categoryIndex"
>;
type EmployeeCategoryDbRow = Pick<
	typeof employeeCategories.$inferSelect,
	| "jobCategoryId"
	| "declarationType"
	| "womenCount"
	| "menCount"
	| "hourlyWomenCount"
	| "hourlyMenCount"
	| "annualBaseWomen"
	| "annualBaseMen"
	| "annualVariableWomen"
	| "annualVariableMen"
	| "hourlyBaseWomen"
	| "hourlyBaseMen"
	| "hourlyVariableWomen"
	| "hourlyVariableMen"
>;

export function mapToEmployeeCategoryRows(
	jobs: JobCategoryRow[],
	empCats: EmployeeCategoryDbRow[],
	declarationType: "initial" | "correction",
) {
	return jobs
		.sort((a, b) => a.categoryIndex - b.categoryIndex)
		.map((job) => {
			const emp = empCats.find(
				(e) =>
					e.jobCategoryId === job.id && e.declarationType === declarationType,
			);
			return {
				name: job.name,
				womenCount: emp?.womenCount ?? null,
				menCount: emp?.menCount ?? null,
				hourlyWomenCount: emp?.hourlyWomenCount ?? null,
				hourlyMenCount: emp?.hourlyMenCount ?? null,
				annualBaseWomen: emp?.annualBaseWomen ?? null,
				annualBaseMen: emp?.annualBaseMen ?? null,
				annualVariableWomen: emp?.annualVariableWomen ?? null,
				annualVariableMen: emp?.annualVariableMen ?? null,
				hourlyBaseWomen: emp?.hourlyBaseWomen ?? null,
				hourlyBaseMen: emp?.hourlyBaseMen ?? null,
				hourlyVariableWomen: emp?.hourlyVariableWomen ?? null,
				hourlyVariableMen: emp?.hourlyVariableMen ?? null,
			};
		});
}

export async function purgePreparedCseOpinions(
	tx: Tx,
	declarationId: string,
	siren: string,
	year: number,
): Promise<string[]> {
	const preparedFiles = await tx
		.select({ filePath: files.filePath })
		.from(files)
		.where(
			and(
				eq(files.declarationId, declarationId),
				eq(files.type, "cse_opinion"),
			),
		);

	await tx
		.delete(cseOpinionFiles)
		.where(eq(cseOpinionFiles.declarationId, declarationId));
	await tx
		.delete(files)
		.where(
			and(
				eq(files.declarationId, declarationId),
				eq(files.type, "cse_opinion"),
			),
		);
	await tx
		.delete(cseOpinions)
		.where(eq(cseOpinions.declarationId, declarationId));
	await tx
		.update(declarations)
		.set({ cseOpinionDraftUpdatedAt: null })
		.where(eq(declarations.id, declarationId));

	// The CSE form rehydrates from this draft slice, not from the rows above.
	await purgeDraftSlice(tx, siren, year, "cse");

	return preparedFiles.map((file) => file.filePath);
}

export async function purgeDraftSlice(
	tx: DraftPurgeTx,
	siren: string,
	year: number,
	kind: string,
): Promise<void> {
	const [row] = await tx
		.select()
		.from(declarations)
		.where(activeDeclarationFilter(siren, year))
		.limit(1);

	if (!row?.draft) return;

	const current = row.draft as Record<string, unknown>;
	const { [kind]: _removed, ...remaining } = current;
	const isEmpty = Object.keys(remaining).length === 0;

	await tx
		.update(declarations)
		.set({
			draft: isEmpty ? null : remaining,
			draftUpdatedAt: isEmpty ? null : new Date(),
		})
		.where(activeDeclarationFilter(siren, year));
}

// The single report row outlives the choice it was uploaded for: one predating the
// latest departure from the joint evaluation belongs to an abandoned choice.
export async function findJointEvaluationFile(
	database: DbOrTx,
	declarationId: string,
) {
	const [departure] = await database
		.select({ at: max(declarationStatusHistory.createdAt) })
		.from(declarationStatusHistory)
		.where(
			and(
				eq(declarationStatusHistory.declarationId, declarationId),
				or(
					eq(declarationStatusHistory.eventType, "second_declaration_submit"),
					and(
						eq(declarationStatusHistory.eventType, "path_choice"),
						ne(declarationStatusHistory.value, "joint_evaluation"),
					),
				),
			),
		);
	const departedAt = departure?.at ?? null;

	const [file] = await database
		.select({
			id: files.id,
			fileName: files.fileName,
			uploadedAt: files.uploadedAt,
		})
		.from(files)
		.where(
			and(
				eq(files.declarationId, declarationId),
				eq(files.type, "joint_evaluation"),
				departedAt === null ? undefined : gt(files.uploadedAt, departedAt),
			),
		)
		.limit(1);
	return file ?? null;
}

export async function findLatestStatusEvent(
	database: DbOrTx,
	declarationId: string,
	eventType: DeclarationEventType,
) {
	const [event] = await database
		.select({
			createdAt: declarationStatusHistory.createdAt,
			round: declarationStatusHistory.round,
		})
		.from(declarationStatusHistory)
		.where(
			and(
				eq(declarationStatusHistory.declarationId, declarationId),
				eq(declarationStatusHistory.eventType, eventType),
			),
		)
		.orderBy(desc(declarationStatusHistory.createdAt))
		.limit(1);
	return event ?? null;
}

export async function findTransmittedJointEvaluation(
	database: DbOrTx,
	declarationId: string,
) {
	const [submission, file] = await Promise.all([
		findLatestStatusEvent(database, declarationId, "joint_evaluation_submit"),
		findJointEvaluationFile(database, declarationId),
	]);
	if (
		!submission ||
		!file ||
		!isJointEvaluationFileTransmitted({
			fileUploadedAt: file.uploadedAt,
			latestSubmitAt: submission.createdAt,
		})
	) {
		return null;
	}
	return { submission, file };
}

// One snapshot: an edit commits the revision marker and the opinion rows together.
export async function findTransmittedCseOpinions(
	executor: import("~/server/db").DB,
	declarationId: string,
) {
	return executor.transaction(
		async (tx) => {
			const submission = await findLatestStatusEvent(
				tx,
				declarationId,
				"cse_opinion_submit",
			);
			if (!submission) return null;

			const [identity] = await tx
				.select({
					year: declarations.year,
					secondDeclReferencePeriodStart:
						declarations.secondDeclReferencePeriodStart,
					secondDeclReferencePeriodEnd:
						declarations.secondDeclReferencePeriodEnd,
					cseOpinionDraftUpdatedAt: declarations.cseOpinionDraftUpdatedAt,
					company: {
						name: companies.name,
						siren: companies.siren,
						address: companies.address,
						countryCode: companies.countryCode,
						countryLabel: companies.countryLabel,
						departmentLabel: companies.departmentLabel,
						nafCode: companies.nafCode,
						nafLabel: companies.nafLabel,
						hasCse: cseAnswerForYear(),
					},
					declarant: {
						firstName: users.firstName,
						lastName: users.lastName,
						email: users.email,
						phone: users.phone,
					},
				})
				.from(declarations)
				.innerJoin(companies, eq(declarations.siren, companies.siren))
				.innerJoin(users, eq(declarations.declarantId, users.id))
				.where(eq(declarations.id, declarationId))
				.limit(1);
			if (!identity || identity.cseOpinionDraftUpdatedAt) return null;

			const [opinions, associations, secondSubmission, [gip]] =
				await Promise.all([
					tx
						.select({
							declarationNumber: cseOpinions.declarationNumber,
							type: cseOpinions.type,
							gapConsulted: cseOpinions.gapConsulted,
							opinion: cseOpinions.opinion,
							opinionDate: cseOpinions.opinionDate,
						})
						.from(cseOpinions)
						.where(eq(cseOpinions.declarationId, declarationId)),
					tx
						.select({
							declarationNumber: cseOpinionFiles.declarationNumber,
							type: cseOpinionFiles.type,
							fileId: files.id,
							fileName: files.fileName,
							filePath: files.filePath,
							uploadedAt: files.uploadedAt,
						})
						.from(cseOpinionFiles)
						.innerJoin(
							files,
							and(
								eq(cseOpinionFiles.fileId, files.id),
								eq(files.declarationId, declarationId),
								eq(files.type, "cse_opinion"),
							),
						)
						.where(eq(cseOpinionFiles.declarationId, declarationId)),
					findLatestStatusEvent(tx, declarationId, "second_declaration_submit"),
					tx
						.select({ workforceEma: gipMdsData.workforceEma })
						.from(gipMdsData)
						.where(
							and(
								eq(gipMdsData.siren, identity.company.siren),
								eq(gipMdsData.year, identity.year),
							),
						)
						.limit(1),
				]);

			const { cseOpinionDraftUpdatedAt: _draftRevision, ...transmitted } =
				identity;
			return {
				...transmitted,
				submittedAt: submission.createdAt,
				workforceEma: gip?.workforceEma ?? null,
				hasSubmittedSecondDeclaration: secondSubmission !== null,
				opinions,
				associations,
			};
		},
		{ isolationLevel: "repeatable read" },
	);
}

export type TransmittedCseOpinions = NonNullable<
	Awaited<ReturnType<typeof findTransmittedCseOpinions>>
>;
