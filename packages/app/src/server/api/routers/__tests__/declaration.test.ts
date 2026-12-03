import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	getDefaultCampaignDeadlines,
	type SubmissionHistoryEvent,
	type TransmissionHistoryEvent,
} from "~/modules/domain";
import { isUserLinkedToSiren } from "~/server/auth/companyLink";
import {
	createCaller,
	mockDeclaration,
} from "./helpers/declarationTestHelpers";
import {
	withLockMiddleware,
	withTxGuardHistory,
} from "./helpers/lockTestHelpers";

// The 9 write mutations run through `declarationLockedWriteProcedure`, whose
// middleware issues two extra `ctx.db.select` calls (declaration resolution +
// active-lock lookup) before the handler. `withLockMiddleware` answers both
// with the current user holding the lock so the handler logic under test runs.
function createLockedCaller(
	mockDb: unknown,
	siret?: string | null,
	impersonation?: { siren: string; name: string } | null,
	email?: string,
) {
	return createCaller(withLockMiddleware(mockDb), siret, impersonation, email);
}

vi.mock("~/server/auth", () => ({
	auth: vi.fn(),
}));

vi.mock("~/server/db", () => ({
	db: {},
}));

const { mockDeleteS3File } = vi.hoisted(() => ({
	mockDeleteS3File: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("~/server/services/s3", () => ({
	deleteFile: (...args: unknown[]) => mockDeleteS3File(...args),
}));

const { mockEnqueueReceipt } = vi.hoisted(() => ({
	mockEnqueueReceipt: vi.fn().mockResolvedValue(undefined),
}));

// submitDeclaration and submitJointEvaluation enqueue their confirmation
// receipt themselves, after their transaction commits — mock the dynamic
// import so it can be asserted without touching the real queue. Most tests
// below don't pass a session email, so the guarded call never fires and this
// mock stays untouched (issue #4300).
vi.mock("~/modules/mail/server", () => ({
	enqueueReceipt: mockEnqueueReceipt,
}));

const { mockGetCampaignDeadlines } = vi.hoisted(() => ({
	mockGetCampaignDeadlines: vi.fn(),
}));

vi.mock("~/server/db/getCampaignDeadlines", () => ({
	getCampaignDeadlines: mockGetCampaignDeadlines,
}));

vi.mock("../declarationHelpers", async (importOriginal) => {
	const original =
		await importOriginal<typeof import("../declarationHelpers")>();
	return {
		...original,
		fetchAllCategories: vi.fn().mockResolvedValue({
			jobCategories: [],
			employeeCategories: [],
		}),
		deleteJobAndEmployeeCategories: vi.fn().mockResolvedValue(undefined),
		fetchPreviousYearJobCategories: vi.fn().mockResolvedValue(null),
	};
});

const mockLimit = vi.fn();
const mockWhere = vi.fn();
const mockFrom = vi.fn();
const mockSelect = vi.fn();
const mockUpdate = vi.fn();
const mockSet = vi.fn();
const mockUpdateWhere = vi.fn();
const mockDelete = vi.fn();
const mockDeleteWhere = vi.fn();
const mockInsert = vi.fn();
const mockValues = vi.fn();
const mockOnConflictDoNothing = vi.fn();
const mockReturning = vi.fn();
const mockTransaction = vi.fn();

function createMockTx(selectRows: unknown[] = []) {
	mockLimit.mockResolvedValue(selectRows);
	mockWhere.mockReturnValue({ limit: mockLimit });
	mockFrom.mockReturnValue({ where: mockWhere });
	mockSelect.mockReturnValue({ from: mockFrom });

	mockUpdateWhere.mockResolvedValue(undefined);
	mockSet.mockReturnValue({ where: mockUpdateWhere });
	mockUpdate.mockReturnValue({ set: mockSet });

	mockDeleteWhere.mockResolvedValue(undefined);
	mockDelete.mockReturnValue({ where: mockDeleteWhere });

	mockReturning.mockResolvedValue(selectRows);
	mockOnConflictDoNothing.mockReturnValue({ returning: mockReturning });
	mockValues.mockReturnValue({ onConflictDoNothing: mockOnConflictDoNothing });
	mockInsert.mockReturnValue({ values: mockValues });

	return {
		execute: vi.fn().mockResolvedValue(undefined),
		select: withTxGuardHistory(mockSelect),
		update: mockUpdate,
		delete: mockDelete,
		insert: mockInsert,
	};
}

function createMockDb(selectRows: unknown[] = []) {
	const tx = createMockTx(selectRows);

	mockTransaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
		fn(tx),
	);

	return {
		select: mockSelect,
		update: mockUpdate,
		delete: mockDelete,
		insert: mockInsert,
		transaction: mockTransaction,
	} as unknown;
}

type DeclarationStateRow = {
	id: string;
	siren: string;
	year: number;
	status: string;
	rulesVersion: string;
	cseRequired: boolean;
	firstDeclarationPathChoice:
		| "justify"
		| "corrective_action"
		| "joint_evaluation"
		| null;
	secondDeclarationPathChoice:
		| "justify"
		| "corrective_action"
		| "joint_evaluation"
		| null;
	indicatorAAnnualWomen?: string | null;
	indicatorAAnnualMen?: string | null;
	indicatorAHourlyWomen?: string | null;
	indicatorAHourlyMen?: string | null;
	indicatorBAnnualWomen?: string | null;
	indicatorBAnnualMen?: string | null;
	indicatorBHourlyWomen?: string | null;
	indicatorBHourlyMen?: string | null;
	indicatorCAnnualWomen?: string | null;
	indicatorCAnnualMen?: string | null;
	indicatorCHourlyWomen?: string | null;
	indicatorCHourlyMen?: string | null;
	indicatorDAnnualWomen?: string | null;
	indicatorDAnnualMen?: string | null;
	indicatorDHourlyWomen?: string | null;
	indicatorDHourlyMen?: string | null;
	indicatorEWomen?: string | null;
	indicatorEMen?: string | null;
	indicatorFAnnualWomen1?: number | null;
	indicatorFAnnualWomen2?: number | null;
	indicatorFAnnualWomen3?: number | null;
	indicatorFAnnualWomen4?: number | null;
	indicatorFAnnualMen1?: number | null;
	indicatorFAnnualMen2?: number | null;
	indicatorFAnnualMen3?: number | null;
	indicatorFAnnualMen4?: number | null;
	indicatorFHourlyWomen1?: number | null;
	indicatorFHourlyWomen2?: number | null;
	indicatorFHourlyWomen3?: number | null;
	indicatorFHourlyWomen4?: number | null;
	indicatorFHourlyMen1?: number | null;
	indicatorFHourlyMen2?: number | null;
	indicatorFHourlyMen3?: number | null;
	indicatorFHourlyMen4?: number | null;
	draft?: Record<string, unknown> | null;
	draftUpdatedAt?: Date | null;
};

type CompanyRow = {
	siren: string;
	workforce: number | null;
	hasCse: boolean | null;
};

const INDICATOR_FIELDS_WITHOUT_GAP: Record<string, string | number | null> = {
	indicatorAAnnualWomen: "100",
	indicatorAAnnualMen: "110",
	indicatorAHourlyWomen: "20",
	indicatorAHourlyMen: "22",
	indicatorBAnnualWomen: "50",
	indicatorBAnnualMen: "55",
	indicatorBHourlyWomen: "10",
	indicatorBHourlyMen: "11",
	indicatorCAnnualWomen: "95",
	indicatorCAnnualMen: "105",
	indicatorCHourlyWomen: "18",
	indicatorCHourlyMen: "20",
	indicatorDAnnualWomen: "45",
	indicatorDAnnualMen: "50",
	indicatorDHourlyWomen: "9",
	indicatorDHourlyMen: "10",
	indicatorEWomen: "30",
	indicatorEMen: "70",
	indicatorFAnnualWomen1: 10,
	indicatorFAnnualWomen2: 20,
	indicatorFAnnualWomen3: 30,
	indicatorFAnnualWomen4: 40,
	indicatorFAnnualMen1: 90,
	indicatorFAnnualMen2: 80,
	indicatorFAnnualMen3: 70,
	indicatorFAnnualMen4: 60,
	indicatorFHourlyWomen1: 5,
	indicatorFHourlyWomen2: 15,
	indicatorFHourlyWomen3: 25,
	indicatorFHourlyWomen4: 35,
	indicatorFHourlyMen1: 95,
	indicatorFHourlyMen2: 85,
	indicatorFHourlyMen3: 75,
	indicatorFHourlyMen4: 65,
};

function buildDeclaration(
	overrides: Partial<DeclarationStateRow> = {},
): DeclarationStateRow {
	return {
		id: "decl-1",
		siren: "339787277",
		year: 2027,
		status: "draft",
		rulesVersion: "2027.1",
		cseRequired: false,
		firstDeclarationPathChoice: null,
		secondDeclarationPathChoice: null,
		...INDICATOR_FIELDS_WITHOUT_GAP,
		...overrides,
	};
}

function buildCompany(overrides: Partial<CompanyRow> = {}): CompanyRow {
	return {
		siren: "339787277",
		workforce: 80,
		hasCse: false,
		...overrides,
	};
}

function createSubmitMockDb(
	declaration: DeclarationStateRow,
	company: CompanyRow,
	employeeCategories: Array<Record<string, unknown>> = [],
	gipWorkforceEma: string | null = null,
) {
	const gipRows =
		gipWorkforceEma === null ? [] : [{ workforceEma: gipWorkforceEma }];
	return createUnderLockDb([
		[declaration],
		[company],
		gipRows,
		employeeCategories.map((ec) => ({ employee_category: ec })),
		[declaration],
		gipRows,
		[declaration],
	]);
}

// A read on the outer db would bypass the declaration lock, so it fails the test.
function createUnderLockDb(
	reads: unknown[][],
	subsequentEvents: SubmissionHistoryEvent[] = [],
	transmissionEvents: TransmissionHistoryEvent[] = [],
) {
	const steps: Array<"lock" | "read"> = [];
	const pending = [...reads];
	const where = vi.fn().mockImplementation(() => {
		steps.push("read");
		const rows = Promise.resolve(pending.shift() ?? []);
		return Object.assign(rows, { limit: vi.fn().mockReturnValue(rows) });
	});
	const from = vi.fn().mockReturnValue({
		where,
		innerJoin: vi.fn().mockReturnValue({ where }),
	});
	const txSelect = withTxGuardHistory(
		vi.fn().mockReturnValue({ from }),
		subsequentEvents,
		transmissionEvents,
	);

	const updateWhere = vi.fn().mockResolvedValue(undefined);
	const set = vi.fn().mockReturnValue({ where: updateWhere });
	const update = vi.fn().mockReturnValue({ set });
	const deleteWhere = vi.fn().mockResolvedValue(undefined);
	const deleteFrom = vi.fn().mockReturnValue({ where: deleteWhere });
	const insertValues = vi.fn().mockResolvedValue(undefined);
	const insert = vi.fn().mockReturnValue({ values: insertValues });
	const execute = vi.fn().mockImplementation(async () => {
		steps.push("lock");
	});

	const transaction = vi
		.fn()
		.mockImplementation(async (fn: (tx: unknown) => unknown) =>
			fn({
				execute,
				select: txSelect,
				insert,
				update,
				delete: deleteFrom,
			}),
		);

	return {
		db: {
			select: () => {
				throw new Error("read outside the declaration lock");
			},
			transaction,
		} as unknown,
		set,
		insertValues,
		deleteFrom,
		deleteWhere,
		steps,
	};
}

function createOneRowSelectDb(
	declaration: DeclarationStateRow | null,
	correctionCategories: Array<Record<string, unknown>> = [],
	txRows: unknown[] = [],
	transmissionEvents: TransmissionHistoryEvent[] = [],
) {
	return createUnderLockDb(
		[
			declaration ? [declaration] : [],
			correctionCategories.map((ec) => ({ employee_category: ec })),
			txRows,
		],
		[],
		transmissionEvents,
	);
}

function createSimpleSelectDb(
	declaration: DeclarationStateRow | null,
	historyForLock: SubmissionHistoryEvent[] = [],
	txRows: unknown[] = [],
	transmissionEvents: TransmissionHistoryEvent[] = [],
) {
	return createUnderLockDb(
		[declaration ? [declaration] : [], txRows],
		historyForLock,
		transmissionEvents,
	);
}

const JOINT_EVALUATION_FILE = { id: "file-joint-evaluation-1" };

const GAP_FREE_CATEGORY = {
	annualBaseWomen: "100",
	annualBaseMen: "100",
};

function createJointEvaluationDb(
	declaration: DeclarationStateRow | null,
	jointEvaluationFiles: unknown[] = [JOINT_EVALUATION_FILE],
	txRows: unknown[] = [],
	transmissionEvents: TransmissionHistoryEvent[] = [],
) {
	return createUnderLockDb(
		[
			declaration ? [declaration] : [],
			[{ at: null }],
			jointEvaluationFiles,
			txRows,
		],
		[],
		transmissionEvents,
	);
}

describe("declarationRouter", () => {
	beforeEach(() => {
		vi.resetAllMocks();
		mockEnqueueReceipt.mockResolvedValue(undefined);
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	describe("getOrCreate", () => {
		function createGetOrCreateTx(
			existingRows: unknown[],
			insertReturns: unknown[] | null = null,
			retryRows: unknown[] | null = null,
		) {
			let selectCallCount = 0;
			const txSelect = vi.fn().mockImplementation(() => ({
				from: vi.fn().mockReturnValue({
					where: vi.fn().mockReturnValue({
						limit: vi.fn().mockImplementation(() => {
							selectCallCount++;
							if (selectCallCount === 1) return Promise.resolve(existingRows);
							if (retryRows && selectCallCount === 2)
								return Promise.resolve(retryRows);
							return Promise.resolve([]);
						}),
					}),
				}),
			}));

			const txInsert = vi.fn().mockReturnValue({
				values: vi.fn().mockReturnValue({
					onConflictDoNothing: vi.fn().mockReturnValue({
						returning: vi.fn().mockResolvedValue(insertReturns ?? []),
					}),
				}),
			});

			return { select: txSelect, insert: txInsert, delete: mockDelete };
		}

		function gipSelect() {
			return {
				from: vi.fn().mockReturnValue({
					where: vi.fn().mockReturnValue(
						Object.assign(Promise.resolve([]), {
							limit: vi.fn().mockResolvedValue([]),
						}),
					),
				}),
			};
		}

		it("returns existing declaration when found", async () => {
			const tx = createGetOrCreateTx([mockDeclaration]);
			mockTransaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
				fn(tx),
			);
			const mockDb = {
				select: vi.fn().mockImplementation(gipSelect),
				transaction: mockTransaction,
			} as unknown;
			const caller = await createCaller(mockDb);

			const result = await caller.getOrCreate();

			expect(result.declaration).toBeDefined();
			expect(mockTransaction).toHaveBeenCalled();
		});

		it("counts only second declaration submissions in the event history", async () => {
			const tx = createGetOrCreateTx([mockDeclaration]);
			mockTransaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
				fn(tx),
			);
			const mockDb = {
				select: vi
					.fn()
					.mockImplementationOnce(gipSelect)
					.mockReturnValue({
						from: () => ({
							where: () =>
								Promise.resolve([
									{
										eventType: "second_declaration_submit",
										round: 2,
										createdAt: new Date("2027-06-01T10:00:00Z"),
									},
									{
										eventType: "step_change",
										round: 5,
										createdAt: new Date("2027-06-01T11:00:00Z"),
									},
									{
										eventType: "second_declaration_submit",
										round: 2,
										createdAt: new Date("2027-06-02T10:00:00Z"),
									},
								]),
						}),
					}),
				transaction: mockTransaction,
			} as unknown;
			const caller = await createCaller(mockDb);

			const result = await caller.getOrCreate();

			expect(result.secondDeclarationSubmissionCount).toBe(2);
			expect(result.hasSubmittedSecondDeclaration).toBe(true);
		});

		it.each([
			{
				events: [
					{
						eventType: "submit",
						round: null,
						createdAt: new Date("2027-03-01T10:00:00Z"),
					},
				],
				expected: {
					hasSubmittedSecondDeclaration: false,
					hasSubmittedJointEvaluation: false,
					hasSubmittedCseOpinion: false,
					isFirstDeclarationLocked: false,
					lastTransmission: "first_declaration",
				},
			},
			{
				events: [
					{
						eventType: "joint_evaluation_submit",
						round: 1,
						createdAt: new Date("2027-05-01T10:00:00Z"),
					},
				],
				expected: {
					hasSubmittedSecondDeclaration: false,
					hasSubmittedJointEvaluation: true,
					hasSubmittedCseOpinion: false,
					isFirstDeclarationLocked: true,
					lastTransmission: "joint_evaluation",
				},
			},
			{
				events: [
					{
						eventType: "cse_opinion_submit",
						round: null,
						createdAt: new Date("2027-06-01T10:00:00Z"),
					},
				],
				expected: {
					hasSubmittedSecondDeclaration: false,
					hasSubmittedJointEvaluation: false,
					hasSubmittedCseOpinion: true,
					isFirstDeclarationLocked: true,
					lastTransmission: "cse_opinion",
				},
			},
		])("derives the downstream submission flags and the first-declaration lock from $events.0.eventType", async ({
			events,
			expected,
		}) => {
			const tx = createGetOrCreateTx([mockDeclaration]);
			mockTransaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
				fn(tx),
			);
			const mockDb = {
				select: vi
					.fn()
					.mockImplementationOnce(gipSelect)
					.mockReturnValue({
						from: () => ({ where: () => Promise.resolve(events) }),
					}),
				transaction: mockTransaction,
			} as unknown;
			const caller = await createCaller(mockDb);

			const result = await caller.getOrCreate();

			expect(result).toMatchObject(expected);
		});

		it("creates new declaration when none exists", async () => {
			const tx = createGetOrCreateTx([], [mockDeclaration]);
			mockTransaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
				fn(tx),
			);
			const mockDb = {
				select: vi.fn().mockImplementation(gipSelect),
				transaction: mockTransaction,
			} as unknown;
			const caller = await createCaller(mockDb);

			const result = await caller.getOrCreate();

			expect(result.declaration).toBeDefined();
			expect(result.jobCategories).toEqual([]);
			expect(result.employeeCategories).toEqual([]);
		});

		it("retries select after concurrent insert (onConflictDoNothing returns empty)", async () => {
			const tx = createGetOrCreateTx([], [], [mockDeclaration]);
			mockTransaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
				fn(tx),
			);
			const mockDb = {
				select: vi.fn().mockImplementation(gipSelect),
				transaction: mockTransaction,
			} as unknown;
			const caller = await createCaller(mockDb);

			const result = await caller.getOrCreate();

			expect(result.declaration).toBeDefined();
		});

		it("throws NOT_FOUND when existing row is unexpectedly undefined", async () => {
			const tx = createGetOrCreateTx([undefined]);
			mockTransaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
				fn(tx),
			);
			const mockDb = { transaction: mockTransaction } as unknown;
			const caller = await createCaller(mockDb);

			await expect(caller.getOrCreate()).rejects.toThrow(
				"Declaration introuvable",
			);
		});

		it("throws INTERNAL_SERVER_ERROR when retry also fails", async () => {
			const tx = createGetOrCreateTx([], [], []);
			mockTransaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
				fn(tx),
			);
			const mockDb = { transaction: mockTransaction } as unknown;
			const caller = await createCaller(mockDb);

			await expect(caller.getOrCreate()).rejects.toThrow(
				"Erreur lors de la création",
			);
		});

		it("throws when siret is missing", async () => {
			const mockDb = createMockDb();
			const caller = await createCaller(mockDb, null as never);

			await expect(caller.getOrCreate()).rejects.toThrow(
				"SIRET manquant ou invalide dans la session",
			);
		});
	});

	describe("submit (rules engine)", () => {
		it("transitions draft → demarche_completed for small company without CSE (S1)", async () => {
			const declaration = buildDeclaration({ status: "draft" });
			const company = buildCompany({ workforce: 80, hasCse: false });
			const ctx = createSubmitMockDb(declaration, company, [GAP_FREE_CATEGORY]);
			const caller = await createLockedCaller(ctx.db);

			const result = await caller.submit();

			expect(result).toEqual({ success: true });
			expect(ctx.set).toHaveBeenCalledWith(
				expect.objectContaining({
					status: "demarche_completed",
					currentStep: 6,
				}),
			);
			const insertedEvents = ctx.insertValues.mock.calls[0]?.[0] as Array<{
				eventType: string;
			}>;
			expect(insertedEvents.map((e) => e.eventType)).toEqual([
				"submit",
				"demarche_complete",
			]);
		});

		it("transitions draft → awaiting_cse_opinion for 120-employee with CSE without gap (S3)", async () => {
			const declaration = buildDeclaration({ status: "draft" });
			const company = buildCompany({ workforce: 120, hasCse: true });
			const employeeCategories = [
				{ annualBaseWomen: "100", annualBaseMen: "100" },
			];
			const ctx = createSubmitMockDb(
				declaration,
				company,
				employeeCategories,
				"120.00",
			);
			const caller = await createLockedCaller(ctx.db);

			await caller.submit();

			const setCall = ctx.set.mock.calls[0]?.[0] as Record<string, unknown>;
			expect(setCall.status).toBe("awaiting_cse_opinion");
			const insertedEvents = ctx.insertValues.mock.calls[0]?.[0] as Array<{
				eventType: string;
			}>;
			expect(insertedEvents.map((e) => e.eventType)).toEqual(["submit"]);
		});

		it("transitions draft → awaiting_compliance_path_choice when gap detected and workforce >= 100 (S8)", async () => {
			const declaration = buildDeclaration({ status: "draft" });
			const company = buildCompany({ workforce: 130, hasCse: true });
			const employeeCategories = [
				{ annualBaseWomen: "85", annualBaseMen: "100" },
			];
			const ctx = createSubmitMockDb(
				declaration,
				company,
				employeeCategories,
				"130.00",
			);
			const caller = await createLockedCaller(ctx.db);

			await caller.submit();

			const setCall = ctx.set.mock.calls[0]?.[0] as Record<string, unknown>;
			expect(setCall.status).toBe("awaiting_compliance_path_choice");
			const insertedEvents = ctx.insertValues.mock.calls[0]?.[0] as Array<{
				eventType: string;
			}>;
			expect(insertedEvents.map((e) => e.eventType)).toEqual(["submit"]);
		});

		it("drives the FSM from the GIP workforce, not from the Weez company workforce (#3929)", async () => {
			const declaration = buildDeclaration({ status: "draft" });
			const company = buildCompany({ workforce: 82, hasCse: true });
			const employeeCategories = [
				{ annualBaseWomen: "85", annualBaseMen: "100" },
			];
			const ctx = createSubmitMockDb(
				declaration,
				company,
				employeeCategories,
				"70.00",
			);
			const caller = await createLockedCaller(ctx.db);

			await caller.submit();

			const setCall = ctx.set.mock.calls[0]?.[0] as Record<string, unknown>;
			expect(setCall.status).toBe("demarche_completed");
			expect(setCall.cseRequired).toBe(false);
		});

		it("treats a company absent from the GIP file as not subject, whatever the Weez workforce says", async () => {
			const declaration = buildDeclaration({ status: "draft" });
			const company = buildCompany({ workforce: 1183, hasCse: true });
			const employeeCategories = [
				{ annualBaseWomen: "85", annualBaseMen: "100" },
			];
			const ctx = createSubmitMockDb(
				declaration,
				company,
				employeeCategories,
				null,
			);
			const caller = await createLockedCaller(ctx.db);

			await caller.submit();

			const setCall = ctx.set.mock.calls[0]?.[0] as Record<string, unknown>;
			expect(setCall.status).toBe("demarche_completed");
			expect(setCall.cseRequired).toBe(false);
		});

		it("does not duplicate submit events when called from a non-draft state", async () => {
			const declaration = buildDeclaration({ status: "awaiting_cse_opinion" });
			const company = buildCompany();
			const ctx = createSubmitMockDb(declaration, company, []);
			const caller = await createLockedCaller(ctx.db);
			await expect(caller.submit()).rejects.toMatchObject({
				code: "PRECONDITION_FAILED",
				message:
					"La déclaration ne peut pas être transmise à cette étape de la démarche.",
			});
			expect(ctx.insertValues).not.toHaveBeenCalled();
			expect(ctx.set).not.toHaveBeenCalled();
		});

		it("snapshots the year's CSE answer on submission (#4228)", async () => {
			const declaration = buildDeclaration({ status: "draft" });
			const company = buildCompany({ workforce: 120, hasCse: true });
			const employeeCategories = [
				{ annualBaseWomen: "100", annualBaseMen: "100" },
			];
			const ctx = createSubmitMockDb(
				declaration,
				company,
				employeeCategories,
				"120.00",
			);
			const caller = await createLockedCaller(ctx.db);

			await caller.submit();

			// The answer seen at submission is what the campaign owed; a later
			// correction must not rewrite it through `companies.has_cse`.
			const setCall = ctx.set.mock.calls[0]?.[0] as Record<string, unknown>;
			expect(setCall.hasCse).toBe(true);
		});

		it("persists computed percentage columns on submit", async () => {
			const declaration = buildDeclaration({ status: "draft" });
			const company = buildCompany();
			const ctx = createSubmitMockDb(declaration, company, [GAP_FREE_CATEGORY]);
			const caller = await createLockedCaller(ctx.db);

			await caller.submit();

			const setCalls = ctx.set.mock.calls.map(
				(c) => c[0] as Record<string, unknown>,
			);
			const percentageSet = setCalls.find((c) => "globalAnnualMeanGap" in c);
			expect(percentageSet).toBeDefined();
			const expectedGlobalAnnualMeanGap = (110 - 100) / 110;
			expect(Number(percentageSet?.globalAnnualMeanGap)).toBeCloseTo(
				expectedGlobalAnnualMeanGap,
			);
		});

		it("throws NOT_FOUND when declaration is missing", async () => {
			const ctx = createUnderLockDb([[]]);
			const caller = await createLockedCaller(ctx.db);

			await expect(caller.submit()).rejects.toMatchObject({
				code: "NOT_FOUND",
			});
		});

		it("throws NOT_FOUND when company is missing", async () => {
			const ctx = createUnderLockDb([
				[buildDeclaration({ status: "draft" })],
				[],
			]);
			const caller = await createLockedCaller(ctx.db);

			await expect(caller.submit()).rejects.toThrow("Entreprise introuvable");
		});

		it("throws when siret is missing", async () => {
			const mockDb = createMockDb();
			const caller = await createLockedCaller(mockDb, null as never);

			await expect(caller.submit()).rejects.toThrow(
				"SIRET manquant ou invalide dans la session",
			);
		});

		it("purges the main draft slice and keeps other slices after submit", async () => {
			const declaration = buildDeclaration({
				status: "draft",
				draft: { main: { step1: { foo: "bar" } }, cse: { step1: {} } },
			});
			const company = buildCompany();
			const ctx = createSubmitMockDb(declaration, company, [GAP_FREE_CATEGORY]);
			const caller = await createLockedCaller(ctx.db);

			await caller.submit();

			const setCalls = ctx.set.mock.calls.map(
				(c) => c[0] as Record<string, unknown>,
			);
			const purgeCall = setCalls.find((c) => "draft" in c);
			expect(purgeCall).toBeDefined();
			expect(purgeCall?.draft).toEqual({ cse: { step1: {} } });
			expect(purgeCall?.draftUpdatedAt).toBeInstanceOf(Date);
		});

		it("sets draft to null when main was the only slice after submit", async () => {
			const declaration = buildDeclaration({
				status: "draft",
				draft: { main: { step1: { foo: "bar" } } },
			});
			const company = buildCompany();
			const ctx = createSubmitMockDb(declaration, company, [GAP_FREE_CATEGORY]);
			const caller = await createLockedCaller(ctx.db);

			await caller.submit();

			const setCalls = ctx.set.mock.calls.map(
				(c) => c[0] as Record<string, unknown>,
			);
			const purgeCall = setCalls.find((c) => "draft" in c);
			expect(purgeCall).toBeDefined();
			expect(purgeCall?.draft).toBeNull();
			expect(purgeCall?.draftUpdatedAt).toBeNull();
		});

		it("does not call draft update when draft is null after submit", async () => {
			const declaration = buildDeclaration({ status: "draft", draft: null });
			const company = buildCompany();
			const ctx = createSubmitMockDb(declaration, company, [GAP_FREE_CATEGORY]);
			const caller = await createLockedCaller(ctx.db);

			await caller.submit();

			const setCalls = ctx.set.mock.calls.map(
				(c) => c[0] as Record<string, unknown>,
			);
			const purgeCall = setCalls.find((c) => "draft" in c);
			expect(purgeCall).toBeUndefined();
		});
	});

	describe("submit — indicator G required by the same rule as the funnel's step 5 (#4757)", () => {
		const INDICATOR_G_MISSING_ERROR =
			"L'indicateur par catégorie d'emplois doit être renseigné avant la transmission de la déclaration.";

		async function submitWith(options: {
			gipWorkforceEma: string;
			year: number;
			employeeCategories: Array<Record<string, unknown>>;
		}) {
			const ctx = createSubmitMockDb(
				buildDeclaration({ status: "draft", year: options.year }),
				buildCompany({ hasCse: false }),
				options.employeeCategories,
				options.gipWorkforceEma,
			);
			const caller = await createLockedCaller(
				ctx.db,
				undefined,
				undefined,
				"user@example.com",
			);
			return { ctx, submission: caller.submit() };
		}

		it.each([
			{ tier: "150+ in 2027", gipWorkforceEma: "200.00", year: 2027 },
			{ tier: "50–99 in 2030", gipWorkforceEma: "75.00", year: 2030 },
			{
				tier: "< 50, whose funnel always asks for it",
				gipWorkforceEma: "30.00",
				year: 2027,
			},
		])("refuses a declaration without indicator G data for $tier, recording nothing", async ({
			gipWorkforceEma,
			year,
		}) => {
			const { ctx, submission } = await submitWith({
				gipWorkforceEma,
				year,
				employeeCategories: [],
			});

			await expect(submission).rejects.toMatchObject({
				code: "PRECONDITION_FAILED",
				message: INDICATOR_G_MISSING_ERROR,
			});
			expect(ctx.insertValues).not.toHaveBeenCalled();
			expect(ctx.set).not.toHaveBeenCalled();
			expect(mockEnqueueReceipt).not.toHaveBeenCalled();
		});

		it("accepts a 150+ declaration in 2027 that carries indicator G", async () => {
			const { ctx, submission } = await submitWith({
				gipWorkforceEma: "200.00",
				year: 2027,
				employeeCategories: [GAP_FREE_CATEGORY],
			});

			await expect(submission).resolves.toEqual({ success: true });
			expect(ctx.set).toHaveBeenCalledWith(
				expect.objectContaining({ status: "demarche_completed" }),
			);
		});

		it("accepts a 50–99 declaration in 2027 without indicator G, which is not owed that year", async () => {
			const { ctx, submission } = await submitWith({
				gipWorkforceEma: "75.00",
				year: 2027,
				employeeCategories: [],
			});

			await expect(submission).resolves.toEqual({ success: true });
			expect(ctx.set).toHaveBeenCalledWith(
				expect.objectContaining({ status: "demarche_completed" }),
			);
		});
	});

	describe("submit — cseRequired snapshot", () => {
		async function submitAndReadSnapshot(
			gipWorkforceEma: string | null,
			hasCse: boolean | null,
		): Promise<boolean> {
			const declaration = buildDeclaration({ status: "draft" });
			const company = buildCompany({ hasCse });
			const ctx = createSubmitMockDb(
				declaration,
				company,
				[GAP_FREE_CATEGORY],
				gipWorkforceEma,
			);
			const caller = await createLockedCaller(ctx.db);
			await caller.submit();
			const projectionCall = ctx.set.mock.calls
				.map((c) => c[0] as Record<string, unknown>)
				.find((c) => "cseRequired" in c);
			return projectionCall?.cseRequired as boolean;
		}

		it("snapshots true for >= 100 GIP employees with a CSE", async () => {
			expect(await submitAndReadSnapshot("100.00", true)).toBe(true);
		});

		it("snapshots false just below the 100-employee threshold", async () => {
			expect(await submitAndReadSnapshot("99.00", true)).toBe(false);
		});

		it("snapshots false for a fractional GIP workforce just below 100", async () => {
			expect(await submitAndReadSnapshot("99.97", true)).toBe(false);
		});

		it("snapshots false for >= 100 GIP employees without a CSE", async () => {
			expect(await submitAndReadSnapshot("120.00", false)).toBe(false);
		});

		it("snapshots false when hasCse is null", async () => {
			expect(await submitAndReadSnapshot("250.00", null)).toBe(false);
		});

		it("snapshots false when the company is absent from the GIP file", async () => {
			expect(await submitAndReadSnapshot(null, true)).toBe(false);
		});
	});

	describe("submitSecondDeclaration (rules engine)", () => {
		it("transitions corrective_actions_chosen → awaiting_revision_choice when gap persists (S15)", async () => {
			const declaration = buildDeclaration({
				status: "corrective_actions_chosen",
				firstDeclarationPathChoice: "corrective_action",
				cseRequired: true,
			});
			const employeeCategories = [
				{ annualBaseWomen: "80", annualBaseMen: "100" },
			];
			const ctx = createOneRowSelectDb(declaration, employeeCategories);
			const caller = await createLockedCaller(ctx.db);

			const result = await caller.submitSecondDeclaration();

			expect(result).toEqual({ success: true });
			const setCall = ctx.set.mock.calls[0]?.[0] as Record<string, unknown>;
			expect(setCall.status).toBe("awaiting_revision_choice");
			const insertedEvents = ctx.insertValues.mock.calls[0]?.[0] as Array<{
				eventType: string;
				round: number | null;
			}>;
			expect(insertedEvents).toEqual([
				expect.objectContaining({
					eventType: "second_declaration_submit",
					round: 2,
				}),
			]);
		});

		it("transitions corrective_actions_chosen → demarche_completed when gap resolved without CSE (S13)", async () => {
			const declaration = buildDeclaration({
				status: "corrective_actions_chosen",
				firstDeclarationPathChoice: "corrective_action",
				cseRequired: false,
			});
			const employeeCategories = [
				{ annualBaseWomen: "100", annualBaseMen: "100" },
			];
			const ctx = createOneRowSelectDb(declaration, employeeCategories);
			const caller = await createLockedCaller(ctx.db);

			await caller.submitSecondDeclaration();

			const setCall = ctx.set.mock.calls[0]?.[0] as Record<string, unknown>;
			expect(setCall.status).toBe("demarche_completed");
			const insertedEvents = ctx.insertValues.mock.calls[0]?.[0] as Array<{
				eventType: string;
			}>;
			expect(insertedEvents.map((e) => e.eventType)).toEqual([
				"second_declaration_submit",
				"demarche_complete",
			]);
		});

		it("transitions corrective_actions_chosen → awaiting_cse_opinion when gap resolved with CSE (S14)", async () => {
			const declaration = buildDeclaration({
				status: "corrective_actions_chosen",
				firstDeclarationPathChoice: "corrective_action",
				cseRequired: true,
			});
			const employeeCategories = [
				{ annualBaseWomen: "100", annualBaseMen: "100" },
			];
			const ctx = createOneRowSelectDb(declaration, employeeCategories);
			const caller = await createLockedCaller(ctx.db);

			await caller.submitSecondDeclaration();

			const setCall = ctx.set.mock.calls[0]?.[0] as Record<string, unknown>;
			expect(setCall.status).toBe("awaiting_cse_opinion");
		});

		it("re-submit from awaiting_revision_choice stays awaiting_revision_choice when the gap still persists", async () => {
			const declaration = buildDeclaration({
				status: "awaiting_revision_choice",
				firstDeclarationPathChoice: "corrective_action",
				cseRequired: true,
			});
			const employeeCategories = [
				{ annualBaseWomen: "80", annualBaseMen: "100" },
			];
			const ctx = createOneRowSelectDb(declaration, employeeCategories);
			const caller = await createLockedCaller(ctx.db);

			const result = await caller.submitSecondDeclaration();

			expect(result).toEqual({ success: true });
			const setCall = ctx.set.mock.calls[0]?.[0] as Record<string, unknown>;
			expect(setCall.status).toBe("awaiting_revision_choice");
			const insertedEvents = ctx.insertValues.mock.calls[0]?.[0] as Array<{
				eventType: string;
				round: number | null;
			}>;
			expect(insertedEvents).toEqual([
				expect.objectContaining({
					eventType: "second_declaration_submit",
					round: 2,
				}),
			]);
		});

		it("re-submit from awaiting_revision_choice reaches awaiting_cse_opinion when the gap is resolved with CSE", async () => {
			const declaration = buildDeclaration({
				status: "awaiting_revision_choice",
				firstDeclarationPathChoice: "corrective_action",
				cseRequired: true,
			});
			const employeeCategories = [
				{ annualBaseWomen: "100", annualBaseMen: "100" },
			];
			const ctx = createOneRowSelectDb(declaration, employeeCategories);
			const caller = await createLockedCaller(ctx.db);

			await caller.submitSecondDeclaration();

			const setCall = ctx.set.mock.calls[0]?.[0] as Record<string, unknown>;
			expect(setCall.status).toBe("awaiting_cse_opinion");
		});

		it("re-submit from awaiting_revision_choice completes the démarche when the gap is resolved without CSE", async () => {
			const declaration = buildDeclaration({
				status: "awaiting_revision_choice",
				firstDeclarationPathChoice: "corrective_action",
				cseRequired: false,
			});
			const employeeCategories = [
				{ annualBaseWomen: "100", annualBaseMen: "100" },
			];
			const ctx = createOneRowSelectDb(declaration, employeeCategories);
			const caller = await createLockedCaller(ctx.db);

			await caller.submitSecondDeclaration();

			const setCall = ctx.set.mock.calls[0]?.[0] as Record<string, unknown>;
			expect(setCall.status).toBe("demarche_completed");
			const insertedEvents = ctx.insertValues.mock.calls[0]?.[0] as Array<{
				eventType: string;
			}>;
			expect(insertedEvents.map((e) => e.eventType)).toEqual([
				"second_declaration_submit",
				"demarche_complete",
			]);
		});

		it("re-submit from awaiting_cse_opinion stays awaiting_cse_opinion and sends a new receipt when the gap is resolved", async () => {
			const declaration = buildDeclaration({
				status: "awaiting_cse_opinion",
				firstDeclarationPathChoice: "corrective_action",
				cseRequired: true,
			});
			const employeeCategories = [
				{ annualBaseWomen: "100", annualBaseMen: "100" },
			];
			const ctx = createOneRowSelectDb(declaration, employeeCategories);
			const caller = await createLockedCaller(
				ctx.db,
				undefined,
				undefined,
				"user@example.com",
			);

			const result = await caller.submitSecondDeclaration();

			expect(result).toEqual({ success: true });
			const setCall = ctx.set.mock.calls
				.map((c) => c[0] as Record<string, unknown>)
				.find((c) => "status" in c);
			expect(setCall?.status).toBe("awaiting_cse_opinion");
			expect(setCall?.secondDeclarationStep).toBe(3);
			const insertedEvents = ctx.insertValues.mock.calls[0]?.[0] as Array<{
				eventType: string;
				round: number | null;
			}>;
			expect(insertedEvents).toEqual([
				expect.objectContaining({
					eventType: "second_declaration_submit",
					round: 2,
				}),
			]);
			expect(mockEnqueueReceipt).toHaveBeenCalledWith(
				expect.objectContaining({ kind: "secondDeclaration" }),
			);
		});

		it("re-submit from awaiting_cse_opinion goes back to awaiting_revision_choice when a gap reappears", async () => {
			const declaration = buildDeclaration({
				status: "awaiting_cse_opinion",
				firstDeclarationPathChoice: "corrective_action",
				cseRequired: true,
			});
			const employeeCategories = [
				{ annualBaseWomen: "80", annualBaseMen: "100" },
			];
			const ctx = createOneRowSelectDb(declaration, employeeCategories);
			const caller = await createLockedCaller(ctx.db);

			await caller.submitSecondDeclaration();

			const setCall = ctx.set.mock.calls
				.map((c) => c[0] as Record<string, unknown>)
				.find((c) => "status" in c);
			expect(setCall?.status).toBe("awaiting_revision_choice");
		});

		it.each([
			["justify", null],
			["joint_evaluation", null],
			["corrective_action", "justify"],
			["corrective_action", "joint_evaluation"],
		] as const)("refuses a re-submit from awaiting_cse_opinion when the paths are %s then %s, recording nothing", async (firstDeclarationPathChoice, secondDeclarationPathChoice) => {
			const declaration = buildDeclaration({
				status: "awaiting_cse_opinion",
				firstDeclarationPathChoice,
				secondDeclarationPathChoice,
				cseRequired: true,
			});
			const employeeCategories = [
				{ annualBaseWomen: "80", annualBaseMen: "100" },
			];
			const ctx = createOneRowSelectDb(declaration, employeeCategories);
			const caller = await createLockedCaller(
				ctx.db,
				undefined,
				undefined,
				"user@example.com",
			);

			await expect(caller.submitSecondDeclaration()).rejects.toMatchObject({
				code: "PRECONDITION_FAILED",
				message:
					"La seconde déclaration ne peut pas être transmise à cette étape de la démarche.",
			});
			expect(ctx.insertValues).not.toHaveBeenCalled();
			expect(ctx.set).not.toHaveBeenCalled();
			expect(mockEnqueueReceipt).not.toHaveBeenCalled();
		});

		it("throws NOT_FOUND when declaration is missing", async () => {
			const ctx = createOneRowSelectDb(null);
			const caller = await createLockedCaller(ctx.db);

			await expect(caller.submitSecondDeclaration()).rejects.toMatchObject({
				code: "NOT_FOUND",
			});
		});

		describe("preconditions", () => {
			it("refuses a second declaration without any corrected category, recording nothing", async () => {
				const declaration = buildDeclaration({
					status: "corrective_actions_chosen",
					firstDeclarationPathChoice: "corrective_action",
					cseRequired: false,
				});
				const ctx = createOneRowSelectDb(declaration, []);
				const caller = await createLockedCaller(
					ctx.db,
					undefined,
					undefined,
					"user@example.com",
				);

				await expect(caller.submitSecondDeclaration()).rejects.toMatchObject({
					code: "PRECONDITION_FAILED",
					message:
						"Les données corrigées de la seconde déclaration doivent être renseignées avant sa transmission.",
				});
				expect(ctx.insertValues).not.toHaveBeenCalled();
				expect(ctx.set).not.toHaveBeenCalled();
				expect(mockEnqueueReceipt).not.toHaveBeenCalled();
			});

			it("refuses a second declaration from a state that opens none", async () => {
				const declaration = buildDeclaration({
					status: "joint_evaluation_chosen",
					firstDeclarationPathChoice: "joint_evaluation",
				});
				const ctx = createOneRowSelectDb(declaration, [GAP_FREE_CATEGORY]);
				const caller = await createLockedCaller(
					ctx.db,
					undefined,
					undefined,
					"user@example.com",
				);

				await expect(caller.submitSecondDeclaration()).rejects.toMatchObject({
					code: "PRECONDITION_FAILED",
					message:
						"La seconde déclaration ne peut pas être transmise à cette étape de la démarche.",
				});
				expect(ctx.insertValues).not.toHaveBeenCalled();
				expect(ctx.set).not.toHaveBeenCalled();
				expect(mockEnqueueReceipt).not.toHaveBeenCalled();
			});
		});

		it("purges the second draft slice and keeps other slices after submitSecondDeclaration", async () => {
			const declaration = buildDeclaration({
				status: "corrective_actions_chosen",
				firstDeclarationPathChoice: "corrective_action",
				cseRequired: false,
				draft: { second: { step1: { foo: "bar" } }, main: { step1: {} } },
			});
			const ctx = createOneRowSelectDb(
				declaration,
				[GAP_FREE_CATEGORY],
				[declaration],
			);
			const caller = await createLockedCaller(ctx.db);

			await caller.submitSecondDeclaration();

			const setCalls = ctx.set.mock.calls.map(
				(c) => c[0] as Record<string, unknown>,
			);
			const purgeCall = setCalls.find((c) => "draft" in c);
			expect(purgeCall).toBeDefined();
			expect(purgeCall?.draft).toEqual({ main: { step1: {} } });
			expect(purgeCall?.draftUpdatedAt).toBeInstanceOf(Date);
		});

		it("sets draft to null when second was the only slice after submitSecondDeclaration", async () => {
			const declaration = buildDeclaration({
				status: "corrective_actions_chosen",
				firstDeclarationPathChoice: "corrective_action",
				cseRequired: false,
				draft: { second: { step1: { foo: "bar" } } },
			});
			const ctx = createOneRowSelectDb(
				declaration,
				[GAP_FREE_CATEGORY],
				[declaration],
			);
			const caller = await createLockedCaller(ctx.db);

			await caller.submitSecondDeclaration();

			const setCalls = ctx.set.mock.calls.map(
				(c) => c[0] as Record<string, unknown>,
			);
			const purgeCall = setCalls.find((c) => "draft" in c);
			expect(purgeCall).toBeDefined();
			expect(purgeCall?.draft).toBeNull();
			expect(purgeCall?.draftUpdatedAt).toBeNull();
		});

		describe("CSE opinion purge on resubmission (issue #5162)", () => {
			function awaitingCseDb(
				overrides: Parameters<typeof buildDeclaration>[0] = {},
			) {
				const declaration = buildDeclaration({
					status: "awaiting_cse_opinion",
					firstDeclarationPathChoice: "corrective_action",
					cseRequired: true,
					draft: { cse: { opinions: [] }, second: { step1: {} } },
					...overrides,
				});
				return createUnderLockDb([
					[declaration],
					[GAP_FREE_CATEGORY].map((ec) => ({ employee_category: ec })),
					[
						{ filePath: "339787277/2027/avis-1.pdf" },
						{ filePath: "339787277/2027/avis-2.pdf" },
					],
					[declaration],
					[{ draft: { second: { step1: {} } } }],
				]);
			}

			beforeEach(() => {
				mockDeleteS3File.mockReset();
				mockDeleteS3File.mockResolvedValue(undefined);
			});

			it("deletes opinions, associations and cse_opinion files, then clears the CSE draft", async () => {
				const ctx = awaitingCseDb();
				const caller = await createLockedCaller(ctx.db);

				const result = await caller.submitSecondDeclaration();

				expect(result).toEqual({ success: true });
				expect(ctx.deleteFrom).toHaveBeenCalledTimes(3);
				const setCalls = ctx.set.mock.calls.map(
					(c) => c[0] as Record<string, unknown>,
				);
				expect(setCalls).toContainEqual(
					expect.objectContaining({ cseOpinionDraftUpdatedAt: null }),
				);
				const purgeCall = setCalls.find((c) => "draft" in c);
				expect(purgeCall?.draft).toEqual({ second: { step1: {} } });
			});

			it("stays awaiting_cse_opinion when the gap is resolved and CSE is required", async () => {
				const ctx = awaitingCseDb();
				const caller = await createLockedCaller(ctx.db);

				await caller.submitSecondDeclaration();

				const projectionCall = ctx.set.mock.calls
					.map((c) => c[0] as Record<string, unknown>)
					.find((c) => "status" in c);
				expect(projectionCall?.status).toBe("awaiting_cse_opinion");
			});

			it("deletes the purged PDF objects from S3 after the transaction commits", async () => {
				const ctx = awaitingCseDb();
				const caller = await createLockedCaller(ctx.db);

				await caller.submitSecondDeclaration();

				expect(mockDeleteS3File.mock.calls.map((c) => c[0])).toEqual([
					"339787277/2027/avis-1.pdf",
					"339787277/2027/avis-2.pdf",
				]);
			});

			it("still succeeds when the S3 deletion fails", async () => {
				mockDeleteS3File.mockRejectedValueOnce(new Error("S3 down"));
				const ctx = awaitingCseDb();
				const caller = await createLockedCaller(ctx.db);

				const result = await caller.submitSecondDeclaration();

				expect(result).toEqual({ success: true });
				expect(ctx.deleteFrom).toHaveBeenCalledTimes(3);
			});

			it("purges when the resubmission leaves a gap and moves to the revision choice", async () => {
				const declaration = buildDeclaration({
					status: "awaiting_cse_opinion",
					firstDeclarationPathChoice: "corrective_action",
					cseRequired: true,
				});
				const ctx = createUnderLockDb([
					[declaration],
					[{ annualBaseWomen: "80", annualBaseMen: "100" }].map((ec) => ({
						employee_category: ec,
					})),
					[{ filePath: "339787277/2027/avis-1.pdf" }],
					[declaration],
					[],
				]);
				const caller = await createLockedCaller(ctx.db);

				await caller.submitSecondDeclaration();

				const projectionCall = ctx.set.mock.calls
					.map((c) => c[0] as Record<string, unknown>)
					.find((c) => "status" in c);
				expect(projectionCall?.status).toBe("awaiting_revision_choice");
				expect(ctx.deleteFrom).toHaveBeenCalledTimes(3);
			});

			it("keeps the CSE rows when the status is not awaiting_cse_opinion", async () => {
				const declaration = buildDeclaration({
					status: "corrective_actions_chosen",
					firstDeclarationPathChoice: "corrective_action",
					cseRequired: true,
				});
				const ctx = createOneRowSelectDb(
					declaration,
					[GAP_FREE_CATEGORY],
					[declaration],
				);
				const caller = await createLockedCaller(ctx.db);

				await caller.submitSecondDeclaration();

				expect(ctx.deleteFrom).not.toHaveBeenCalled();
				expect(mockDeleteS3File).not.toHaveBeenCalled();
			});

			it("refuses the resubmission on a justify path without purging", async () => {
				const ctx = awaitingCseDb({ secondDeclarationPathChoice: "justify" });
				const caller = await createLockedCaller(ctx.db);

				await expect(caller.submitSecondDeclaration()).rejects.toMatchObject({
					code: "PRECONDITION_FAILED",
					message:
						"La seconde déclaration ne peut pas être transmise à cette étape de la démarche.",
				});
				expect(ctx.deleteFrom).not.toHaveBeenCalled();
				expect(mockDeleteS3File).not.toHaveBeenCalled();
			});
		});
	});

	describe("saveCompliancePath (rules engine)", () => {
		it("transitions awaiting_compliance_path_choice → corrective_actions_chosen for corrective_action (S11)", async () => {
			const declaration = buildDeclaration({
				status: "awaiting_compliance_path_choice",
				cseRequired: true,
			});
			const ctx = createSimpleSelectDb(declaration);
			const caller = await createLockedCaller(ctx.db);

			const result = await caller.saveCompliancePath({
				gapJustification: "partial",
				path: "corrective_action",
			});

			expect(result).toEqual({ success: true });
			const setCall = ctx.set.mock.calls[0]?.[0] as Record<string, unknown>;
			expect(setCall.status).toBe("corrective_actions_chosen");
			expect(setCall.firstDeclarationPathChoice).toBe("corrective_action");
			expect(setCall.firstDeclarationGapJustification).toBe("partial");
			const insertedEvents = ctx.insertValues.mock.calls[0]?.[0] as Array<{
				eventType: string;
				value: string | null;
				round: number | null;
			}>;
			expect(insertedEvents).toEqual([
				expect.objectContaining({
					eventType: "path_choice",
					value: "corrective_action",
					round: 1,
				}),
			]);
		});

		it("transitions awaiting_compliance_path_choice → awaiting_cse_opinion for justify with CSE (S9)", async () => {
			const declaration = buildDeclaration({
				status: "awaiting_compliance_path_choice",
				cseRequired: true,
			});
			const ctx = createSimpleSelectDb(declaration);
			const caller = await createLockedCaller(ctx.db);

			await caller.saveCompliancePath({
				gapJustification: "all",
				path: "justify",
			});

			const setCall = ctx.set.mock.calls[0]?.[0] as Record<string, unknown>;
			expect(setCall.status).toBe("awaiting_cse_opinion");
			expect(setCall.firstDeclarationPathChoice).toBe("justify");
		});

		it("transitions awaiting_compliance_path_choice → demarche_completed for justify without CSE (S10)", async () => {
			const declaration = buildDeclaration({
				status: "awaiting_compliance_path_choice",
				cseRequired: false,
			});
			const ctx = createSimpleSelectDb(declaration);
			const caller = await createLockedCaller(ctx.db);

			await caller.saveCompliancePath({
				gapJustification: "all",
				path: "justify",
			});

			const setCall = ctx.set.mock.calls[0]?.[0] as Record<string, unknown>;
			expect(setCall.status).toBe("demarche_completed");
			const insertedEvents = ctx.insertValues.mock.calls[0]?.[0] as Array<{
				eventType: string;
			}>;
			expect(insertedEvents.map((e) => e.eventType)).toEqual([
				"path_choice",
				"demarche_complete",
			]);
		});

		it("writes secondDeclarationPathChoice when state is awaiting_revision_choice (S16)", async () => {
			const declaration = buildDeclaration({
				status: "awaiting_revision_choice",
				cseRequired: true,
				firstDeclarationPathChoice: "corrective_action",
			});
			const ctx = createSimpleSelectDb(
				declaration,
				[],
				[],
				[
					{
						eventType: "second_declaration_submit",
						round: 2,
						createdAt: new Date("2027-05-01T10:00:00Z"),
					},
				],
			);
			const caller = await createLockedCaller(ctx.db);

			await caller.saveCompliancePath({
				gapJustification: "all",
				path: "justify",
			});

			const setCall = ctx.set.mock.calls[0]?.[0] as Record<string, unknown>;
			expect(setCall.status).toBe("awaiting_cse_opinion");
			expect(setCall.secondDeclarationPathChoice).toBe("justify");
			expect(setCall.secondDeclarationGapJustification).toBe("all");
			expect(setCall).not.toHaveProperty("firstDeclarationGapJustification");
			const insertedEvents = ctx.insertValues.mock.calls[0]?.[0] as Array<{
				eventType: string;
				round: number | null;
			}>;
			expect(insertedEvents).toEqual([
				expect.objectContaining({
					eventType: "path_choice",
					round: 2,
				}),
			]);
		});

		it("rejects corrective_action when state is awaiting_revision_choice", async () => {
			const declaration = buildDeclaration({
				status: "awaiting_revision_choice",
				cseRequired: true,
				firstDeclarationPathChoice: "corrective_action",
			});
			const ctx = createSimpleSelectDb(
				declaration,
				[],
				[],
				[
					{
						eventType: "second_declaration_submit",
						round: 2,
						createdAt: new Date("2027-05-01T10:00:00Z"),
					},
				],
			);
			const caller = await createLockedCaller(ctx.db);

			await expect(
				caller.saveCompliancePath({
					gapJustification: "partial",
					path: "corrective_action",
				}),
			).rejects.toThrow(/action corrective/i);
		});

		it("rejects path change after a joint_evaluation_submit event is recorded for the round (path locked)", async () => {
			const declaration = buildDeclaration({
				status: "awaiting_compliance_path_choice",
				cseRequired: true,
				firstDeclarationPathChoice: "justify",
			});
			const ctx = createSimpleSelectDb(declaration, [
				{ eventType: "joint_evaluation_submit", round: 1 },
			]);
			const caller = await createLockedCaller(ctx.db);

			await expect(
				caller.saveCompliancePath({
					gapJustification: "partial",
					path: "corrective_action",
				}),
			).rejects.toThrow(/parcours ne peut plus/i);
		});

		it("rejects path change in round 2 after cse_opinion_submit event (path locked)", async () => {
			const declaration = buildDeclaration({
				status: "awaiting_revision_choice",
				cseRequired: true,
				firstDeclarationPathChoice: "corrective_action",
				secondDeclarationPathChoice: "justify",
			});
			const ctx = createSimpleSelectDb(
				declaration,
				[{ eventType: "cse_opinion_submit", round: null }],
				[],
				[
					{
						eventType: "second_declaration_submit",
						round: 2,
						createdAt: new Date("2027-05-01T10:00:00Z"),
					},
				],
			);
			const caller = await createLockedCaller(ctx.db);

			await expect(
				caller.saveCompliancePath({
					gapJustification: "partial",
					path: "joint_evaluation",
				}),
			).rejects.toThrow(/parcours ne peut plus/i);
		});

		it.each([
			["all", "joint_evaluation"],
			["all", "corrective_action"],
			["partial", "justify"],
			["none", "justify"],
		] as const)("refuses the %s qualification with the %s path without writing anything", async (gapJustification, path) => {
			const declaration = buildDeclaration({
				status: "awaiting_compliance_path_choice",
				cseRequired: true,
			});
			const ctx = createSimpleSelectDb(declaration);
			const caller = await createLockedCaller(ctx.db);

			await expect(
				caller.saveCompliancePath({ gapJustification, path }),
			).rejects.toMatchObject({ code: "BAD_REQUEST" });
			expect(ctx.set).not.toHaveBeenCalled();
		});

		it("rejects invalid compliance path", async () => {
			const declaration = buildDeclaration({
				status: "awaiting_compliance_path_choice",
				cseRequired: true,
			});
			const ctx = createSimpleSelectDb(declaration);
			const caller = await createLockedCaller(ctx.db);

			await expect(
				caller.saveCompliancePath({
					gapJustification: "all",
					path: "invalid_path" as never,
				}),
			).rejects.toThrow();
		});

		describe("preconditions enforced by the rules engine (#4757)", () => {
			it.each([
				"justify",
				"corrective_action",
				"joint_evaluation",
			] as const)("refuses %s on a draft that was never submitted, without recording anything", async (path) => {
				const declaration = buildDeclaration({
					status: "draft",
					cseRequired: false,
				});
				const ctx = createSimpleSelectDb(declaration);
				const caller = await createLockedCaller(
					ctx.db,
					undefined,
					undefined,
					"user@example.com",
				);

				await expect(
					caller.saveCompliancePath({
						gapJustification: path === "justify" ? "all" : "partial",
						path,
					}),
				).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
				expect(ctx.insertValues).not.toHaveBeenCalled();
				expect(ctx.set).not.toHaveBeenCalled();
				expect(mockEnqueueReceipt).not.toHaveBeenCalled();
			});

			it("refuses a path choice once the démarche is completed", async () => {
				const declaration = buildDeclaration({
					status: "demarche_completed",
					cseRequired: false,
					firstDeclarationPathChoice: "justify",
				});
				const ctx = createSimpleSelectDb(declaration);
				const caller = await createLockedCaller(ctx.db);

				await expect(
					caller.saveCompliancePath({
						gapJustification: "partial",
						path: "corrective_action",
					}),
				).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
				expect(ctx.insertValues).not.toHaveBeenCalled();
			});

			it("refuses a path choice on a CSE opinion step reached without any path choice", async () => {
				const declaration = buildDeclaration({
					status: "awaiting_cse_opinion",
					cseRequired: true,
				});
				const ctx = createSimpleSelectDb(declaration);
				const caller = await createLockedCaller(ctx.db);

				await expect(
					caller.saveCompliancePath({
						gapJustification: "all",
						path: "justify",
					}),
				).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
				expect(ctx.insertValues).not.toHaveBeenCalled();
			});

			it("refuses a revision choice when the second declaration resolved the gap", async () => {
				const declaration = buildDeclaration({
					status: "awaiting_cse_opinion",
					cseRequired: true,
					firstDeclarationPathChoice: "corrective_action",
				});
				const ctx = createSimpleSelectDb(
					declaration,
					[],
					[],
					[
						{
							eventType: "second_declaration_submit",
							round: 2,
							createdAt: new Date("2027-05-01T10:00:00Z"),
						},
					],
				);
				const caller = await createLockedCaller(ctx.db);

				await expect(
					caller.saveCompliancePath({
						gapJustification: "partial",
						path: "joint_evaluation",
					}),
				).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
				expect(ctx.insertValues).not.toHaveBeenCalled();
			});

			it("lets the first-round path be chosen again after corrective action was picked", async () => {
				const declaration = buildDeclaration({
					status: "corrective_actions_chosen",
					cseRequired: true,
					firstDeclarationPathChoice: "corrective_action",
				});
				const ctx = createSimpleSelectDb(declaration);
				const caller = await createLockedCaller(ctx.db);

				await caller.saveCompliancePath({
					gapJustification: "partial",
					path: "joint_evaluation",
				});

				const setCall = ctx.set.mock.calls[0]?.[0] as Record<string, unknown>;
				expect(setCall.status).toBe("joint_evaluation_chosen");
				expect(setCall.firstDeclarationPathChoice).toBe("joint_evaluation");
				expect(ctx.insertValues.mock.calls[0]?.[0]).toEqual([
					expect.objectContaining({
						eventType: "path_choice",
						value: "joint_evaluation",
						round: 1,
					}),
				]);
			});

			it("lets the first-round path be chosen again while the CSE opinion of a justification is pending", async () => {
				const declaration = buildDeclaration({
					status: "awaiting_cse_opinion",
					cseRequired: true,
					firstDeclarationPathChoice: "justify",
				});
				const ctx = createSimpleSelectDb(declaration);
				const caller = await createLockedCaller(ctx.db);

				await caller.saveCompliancePath({
					gapJustification: "partial",
					path: "corrective_action",
				});

				const setCall = ctx.set.mock.calls[0]?.[0] as Record<string, unknown>;
				expect(setCall.status).toBe("corrective_actions_chosen");
				expect(setCall.firstDeclarationPathChoice).toBe("corrective_action");
			});

			it("lets the revision path be chosen again after a revised joint evaluation was picked", async () => {
				const declaration = buildDeclaration({
					status: "revised_joint_evaluation_chosen",
					cseRequired: true,
					firstDeclarationPathChoice: "corrective_action",
					secondDeclarationPathChoice: "joint_evaluation",
				});
				const ctx = createSimpleSelectDb(
					declaration,
					[],
					[],
					[
						{
							eventType: "second_declaration_submit",
							round: 2,
							createdAt: new Date("2027-05-01T10:00:00Z"),
						},
					],
				);
				const caller = await createLockedCaller(ctx.db);

				await caller.saveCompliancePath({
					gapJustification: "all",
					path: "justify",
				});

				const setCall = ctx.set.mock.calls[0]?.[0] as Record<string, unknown>;
				expect(setCall.status).toBe("awaiting_cse_opinion");
				expect(setCall.secondDeclarationPathChoice).toBe("justify");
				expect(ctx.insertValues.mock.calls[0]?.[0]).toEqual([
					expect.objectContaining({ eventType: "path_choice", round: 2 }),
				]);
			});
		});

		it("purges the compliance draft slice and keeps other slices after saveCompliancePath", async () => {
			const declaration = buildDeclaration({
				status: "awaiting_compliance_path_choice",
				cseRequired: true,
				draft: {
					compliance: { step1: { path: "justify" } },
					main: { step1: {} },
				},
			});
			const ctx = createSimpleSelectDb(declaration, [], [declaration]);
			const caller = await createLockedCaller(ctx.db);

			await caller.saveCompliancePath({
				gapJustification: "all",
				path: "justify",
			});

			const setCalls = ctx.set.mock.calls.map(
				(c) => c[0] as Record<string, unknown>,
			);
			const purgeCall = setCalls.find((c) => "draft" in c);
			expect(purgeCall).toBeDefined();
			expect(purgeCall?.draft).toEqual({ main: { step1: {} } });
			expect(purgeCall?.draftUpdatedAt).toBeInstanceOf(Date);
		});

		it("sets draft to null when compliance was the only slice after saveCompliancePath", async () => {
			const declaration = buildDeclaration({
				status: "awaiting_compliance_path_choice",
				cseRequired: true,
				draft: { compliance: { step1: { path: "justify" } } },
			});
			const ctx = createSimpleSelectDb(declaration, [], [declaration]);
			const caller = await createLockedCaller(ctx.db);

			await caller.saveCompliancePath({
				gapJustification: "all",
				path: "justify",
			});

			const setCalls = ctx.set.mock.calls.map(
				(c) => c[0] as Record<string, unknown>,
			);
			const purgeCall = setCalls.find((c) => "draft" in c);
			expect(purgeCall).toBeDefined();
			expect(purgeCall?.draft).toBeNull();
			expect(purgeCall?.draftUpdatedAt).toBeNull();
		});

		// The path-choice deadline nudges, it never closes the action. Concretely:
		// `saveCompliancePath` must stay a `declarationLockedWriteProcedure` —
		// promoting it to `declarationModifiableWriteProcedure` would add the
		// modification-deadline guard and lock the choice out from 1 June N.
		it("still saves a compliance path once every campaign deadline has passed", async () => {
			// A campaign old enough that all of its deadlines are behind us.
			mockGetCampaignDeadlines.mockResolvedValue(
				getDefaultCampaignDeadlines(2019),
			);
			const declaration = buildDeclaration({
				status: "awaiting_compliance_path_choice",
				cseRequired: false,
			});
			const ctx = createSimpleSelectDb(declaration);
			const caller = await createCaller(withLockMiddleware(ctx.db));

			await expect(
				caller.saveCompliancePath({ gapJustification: "all", path: "justify" }),
			).resolves.toEqual({ success: true });
		});
	});

	describe("submitJointEvaluation (rules engine)", () => {
		it("transitions joint_evaluation_chosen → awaiting_cse_opinion with CSE (S12)", async () => {
			const declaration = buildDeclaration({
				status: "joint_evaluation_chosen",
				cseRequired: true,
				firstDeclarationPathChoice: "joint_evaluation",
			});
			const ctx = createJointEvaluationDb(declaration);
			const caller = await createLockedCaller(ctx.db);

			const result = await caller.submitJointEvaluation();

			expect(result).toEqual({ success: true });
			const setCall = ctx.set.mock.calls[0]?.[0] as Record<string, unknown>;
			expect(setCall.status).toBe("awaiting_cse_opinion");
			const insertedEvents = ctx.insertValues.mock.calls[0]?.[0] as Array<{
				eventType: string;
				round: number | null;
			}>;
			expect(insertedEvents).toEqual([
				expect.objectContaining({
					eventType: "joint_evaluation_submit",
					round: 1,
				}),
			]);
		});

		it("transitions revised_joint_evaluation_chosen → demarche_completed without CSE (S17)", async () => {
			const declaration = buildDeclaration({
				status: "revised_joint_evaluation_chosen",
				cseRequired: false,
				firstDeclarationPathChoice: "corrective_action",
				secondDeclarationPathChoice: "joint_evaluation",
			});
			const ctx = createJointEvaluationDb(declaration);
			const caller = await createLockedCaller(ctx.db);

			await caller.submitJointEvaluation();

			const setCall = ctx.set.mock.calls[0]?.[0] as Record<string, unknown>;
			expect(setCall.status).toBe("demarche_completed");
			const insertedEvents = ctx.insertValues.mock.calls[0]?.[0] as Array<{
				eventType: string;
			}>;
			expect(insertedEvents.map((e) => e.eventType)).toEqual([
				"joint_evaluation_submit",
				"demarche_complete",
			]);
		});

		it("throws NOT_FOUND when declaration is missing", async () => {
			const ctx = createJointEvaluationDb(null);
			const caller = await createLockedCaller(ctx.db);

			await expect(caller.submitJointEvaluation()).rejects.toMatchObject({
				code: "NOT_FOUND",
			});
		});

		describe("preconditions (#4757)", () => {
			it("refuses the submission while no joint evaluation report has been uploaded", async () => {
				const declaration = buildDeclaration({
					status: "joint_evaluation_chosen",
					cseRequired: false,
					firstDeclarationPathChoice: "joint_evaluation",
				});
				const ctx = createJointEvaluationDb(declaration, []);
				const caller = await createLockedCaller(
					ctx.db,
					undefined,
					undefined,
					"user@example.com",
				);

				await expect(caller.submitJointEvaluation()).rejects.toMatchObject({
					code: "PRECONDITION_FAILED",
					message:
						"Le rapport de l'évaluation conjointe doit être déposé avant sa transmission.",
				});
				expect(ctx.insertValues).not.toHaveBeenCalled();
				expect(ctx.set).not.toHaveBeenCalled();
				expect(mockEnqueueReceipt).not.toHaveBeenCalled();
			});

			it("refuses the submission from a state where no joint evaluation was chosen", async () => {
				const declaration = buildDeclaration({ status: "draft" });
				const ctx = createJointEvaluationDb(declaration);
				const caller = await createLockedCaller(
					ctx.db,
					undefined,
					undefined,
					"user@example.com",
				);

				await expect(caller.submitJointEvaluation()).rejects.toMatchObject({
					code: "PRECONDITION_FAILED",
				});
				expect(ctx.insertValues).not.toHaveBeenCalled();
				expect(mockEnqueueReceipt).not.toHaveBeenCalled();
			});
		});

		it("purges the joint draft slice and keeps other slices after submitJointEvaluation", async () => {
			const declaration = buildDeclaration({
				status: "joint_evaluation_chosen",
				cseRequired: true,
				firstDeclarationPathChoice: "joint_evaluation",
				draft: {
					joint: { step1: { foo: "bar" } },
					cse: { step1: {} },
				},
			});
			const ctx = createJointEvaluationDb(
				declaration,
				[JOINT_EVALUATION_FILE],
				[declaration],
			);
			const caller = await createLockedCaller(ctx.db);

			await caller.submitJointEvaluation();

			const setCalls = ctx.set.mock.calls.map(
				(c) => c[0] as Record<string, unknown>,
			);
			const purgeCall = setCalls.find((c) => "draft" in c);
			expect(purgeCall).toBeDefined();
			expect(purgeCall?.draft).toEqual({ cse: { step1: {} } });
			expect(purgeCall?.draftUpdatedAt).toBeInstanceOf(Date);
		});

		it("sets draft to null when joint was the only slice after submitJointEvaluation", async () => {
			const declaration = buildDeclaration({
				status: "joint_evaluation_chosen",
				cseRequired: true,
				firstDeclarationPathChoice: "joint_evaluation",
				draft: { joint: { step1: { foo: "bar" } } },
			});
			const ctx = createJointEvaluationDb(
				declaration,
				[JOINT_EVALUATION_FILE],
				[declaration],
			);
			const caller = await createLockedCaller(ctx.db);

			await caller.submitJointEvaluation();

			const setCalls = ctx.set.mock.calls.map(
				(c) => c[0] as Record<string, unknown>,
			);
			const purgeCall = setCalls.find((c) => "draft" in c);
			expect(purgeCall).toBeDefined();
			expect(purgeCall?.draft).toBeNull();
			expect(purgeCall?.draftUpdatedAt).toBeNull();
		});

		// Regression guard (#4300): the "démarche terminée" receipt used to fire
		// from the upload route on every file received, ahead of a successful
		// submit and surviving its failure. It now fires exactly once here, after
		// the transaction that materialises the Submit action commits — moved
		// from src/app/api/upload/__tests__/route.test.ts.
		describe("confirmation mail on submitJointEvaluation", () => {
			it("enqueues a jointEvaluation receipt after the transaction commits", async () => {
				const declaration = buildDeclaration({
					status: "joint_evaluation_chosen",
					cseRequired: true,
					firstDeclarationPathChoice: "joint_evaluation",
				});
				const ctx = createJointEvaluationDb(declaration);
				const caller = await createLockedCaller(
					ctx.db,
					undefined,
					undefined,
					"user@example.com",
				);

				const result = await caller.submitJointEvaluation();

				expect(result).toEqual({ success: true });
				expect(mockEnqueueReceipt).toHaveBeenCalledTimes(1);
				expect(mockEnqueueReceipt).toHaveBeenCalledWith({
					kind: "jointEvaluation",
					to: "user@example.com",
					siren: "339787277",
					year: expect.any(Number),
					userId: "user-1",
					isResend: false,
				});
			});

			it("does not enqueue any receipt when the session has no email", async () => {
				const declaration = buildDeclaration({
					status: "joint_evaluation_chosen",
					cseRequired: true,
					firstDeclarationPathChoice: "joint_evaluation",
				});
				const ctx = createJointEvaluationDb(declaration);
				const caller = await createLockedCaller(ctx.db);

				const result = await caller.submitJointEvaluation();

				expect(result).toEqual({ success: true });
				expect(mockEnqueueReceipt).not.toHaveBeenCalled();
			});

			it("does not enqueue a receipt when the declaration is missing", async () => {
				const ctx = createJointEvaluationDb(null);
				const caller = await createLockedCaller(
					ctx.db,
					undefined,
					undefined,
					"user@example.com",
				);

				await expect(caller.submitJointEvaluation()).rejects.toMatchObject({
					code: "NOT_FOUND",
				});
				expect(mockEnqueueReceipt).not.toHaveBeenCalled();
			});
		});
	});

	describe("re-transmitting the last deposit of a closed démarche (#5165)", () => {
		function history(
			...events: Array<{ eventType: string; round?: number | null }>
		): TransmissionHistoryEvent[] {
			const base = Date.parse("2027-06-01T10:00:00Z");
			return events.map((event, index) => ({
				eventType: event.eventType,
				round: event.round ?? null,
				createdAt: new Date(base + index * 60_000),
			}));
		}

		function insertedEventTypes(ctx: {
			insertValues: { mock: { calls: unknown[][] } };
		}): string[] {
			const rows = ctx.insertValues.mock.calls[0]?.[0] as Array<{
				eventType: string;
				round: number | null;
			}>;
			return rows.map((row) => row.eventType);
		}

		describe("submitJointEvaluation", () => {
			it("keeps the démarche closed and preserves the round of the re-transmitted report", async () => {
				const declaration = buildDeclaration({
					status: "demarche_completed",
					cseRequired: false,
					firstDeclarationPathChoice: "joint_evaluation",
				});
				const ctx = createJointEvaluationDb(
					declaration,
					[JOINT_EVALUATION_FILE],
					[],
					history({ eventType: "joint_evaluation_submit", round: 1 }),
				);
				const caller = await createLockedCaller(ctx.db);
				await caller.submitJointEvaluation();

				expect(ctx.set.mock.calls[0]?.[0]).toMatchObject({
					status: "demarche_completed",
				});
				expect(insertedEventTypes(ctx)).toEqual([
					"joint_evaluation_submit",
					"demarche_complete",
				]);
				const rows = ctx.insertValues.mock.calls[0]?.[0] as Array<{
					round: number | null;
				}>;
				expect(rows[0]?.round).toBe(1);
			});

			it("preserves round 2 once a second declaration was transmitted", async () => {
				const declaration = buildDeclaration({
					status: "demarche_completed",
					cseRequired: false,
					firstDeclarationPathChoice: "corrective_action",
					secondDeclarationPathChoice: "joint_evaluation",
				});
				const ctx = createJointEvaluationDb(
					declaration,
					[JOINT_EVALUATION_FILE],
					[],
					history(
						{ eventType: "second_declaration_submit", round: 2 },
						{ eventType: "joint_evaluation_submit", round: 2 },
					),
				);
				const caller = await createLockedCaller(ctx.db);
				await caller.submitJointEvaluation();

				const rows = ctx.insertValues.mock.calls[0]?.[0] as Array<{
					eventType: string;
					round: number | null;
				}>;
				expect(rows[0]).toMatchObject({
					eventType: "joint_evaluation_submit",
					round: 2,
				});
				expect(ctx.set.mock.calls[0]?.[0]).toMatchObject({
					status: "demarche_completed",
				});
			});

			it("refuses the re-transmission when another step is the last transmission", async () => {
				const declaration = buildDeclaration({
					status: "demarche_completed",
					cseRequired: false,
					firstDeclarationPathChoice: "joint_evaluation",
				});
				const ctx = createJointEvaluationDb(
					declaration,
					[JOINT_EVALUATION_FILE],
					[],
					history({ eventType: "second_declaration_submit", round: 2 }),
				);
				const caller = await createLockedCaller(ctx.db);

				await expect(caller.submitJointEvaluation()).rejects.toMatchObject({
					code: "PRECONDITION_FAILED",
					message:
						"L'évaluation conjointe ne peut pas être transmise à cette étape de la démarche.",
				});
				expect(ctx.insertValues).not.toHaveBeenCalled();
			});

			it("promotes the staged report into the transmitted file on transmission", async () => {
				const stagedUpload = {
					fileId: "file-staged",
					fileName: "rapport-v2.pdf",
					filePath: "uploads/rapport-v2.pdf",
					uploadedAt: new Date("2027-06-02T10:00:00Z").toISOString(),
				};
				const declaration = buildDeclaration({
					status: "demarche_completed",
					cseRequired: false,
					firstDeclarationPathChoice: "joint_evaluation",
					draft: { joint: { upload: stagedUpload } },
					draftUpdatedAt: new Date(),
				});
				// Existing transmitted report, then the stages-1 departure, then the
				// transmitted report the promotion just inserted.
				const ctx = createUnderLockDb(
					[
						[declaration],
						[{ at: null }],
						[{ id: "file-old", filePath: "uploads/rapport.pdf" }],
						[JOINT_EVALUATION_FILE],
					],
					[],
					history({ eventType: "joint_evaluation_submit", round: 1 }),
				);
				const caller = await createLockedCaller(ctx.db);

				await caller.submitJointEvaluation();

				const fileInserts = ctx.insertValues.mock.calls
					.map((call) => call[0] as Record<string, unknown>)
					.filter((value) => value.type === "joint_evaluation");
				expect(fileInserts).toHaveLength(1);
				expect(fileInserts[0]).toMatchObject({
					id: "file-staged",
					fileName: "rapport-v2.pdf",
					filePath: "uploads/rapport-v2.pdf",
				});
			});
		});

		describe("submitSecondDeclaration", () => {
			it("reopens the revision choice when the gap persists", async () => {
				const declaration = buildDeclaration({
					status: "demarche_completed",
					cseRequired: false,
					firstDeclarationPathChoice: "corrective_action",
				});
				const ctx = createOneRowSelectDb(
					declaration,
					[{ annualBaseWomen: "80", annualBaseMen: "100" }],
					[],
					history({ eventType: "second_declaration_submit", round: 2 }),
				);
				const caller = await createLockedCaller(ctx.db);
				await caller.submitSecondDeclaration();

				expect(ctx.set.mock.calls[0]?.[0]).toMatchObject({
					status: "awaiting_revision_choice",
				});
				expect(insertedEventTypes(ctx)).toEqual([
					"demarche_reopened",
					"second_declaration_submit",
				]);
			});

			it("keeps the démarche closed when the gap is resolved", async () => {
				const declaration = buildDeclaration({
					status: "demarche_completed",
					cseRequired: false,
					firstDeclarationPathChoice: "corrective_action",
				});
				const ctx = createOneRowSelectDb(
					declaration,
					[{ annualBaseWomen: "100", annualBaseMen: "100" }],
					[],
					history({ eventType: "second_declaration_submit", round: 2 }),
				);
				const caller = await createLockedCaller(ctx.db);
				await caller.submitSecondDeclaration();

				expect(ctx.set.mock.calls[0]?.[0]).toMatchObject({
					status: "demarche_completed",
				});
				expect(insertedEventTypes(ctx)).toEqual([
					"second_declaration_submit",
					"demarche_complete",
				]);
			});

			it("applies the staged categories and reference period on transmission", async () => {
				const staged = {
					source: "dads",
					categories: [
						{
							name: "Cadres",
							data: {
								womenCount: 12,
								menCount: 18,
								annualBaseWomen: "80",
								annualBaseMen: "100",
								annualVariableWomen: "0",
								annualVariableMen: "0",
								hourlyBaseWomen: "10",
								hourlyBaseMen: "11",
								hourlyVariableWomen: "0",
								hourlyVariableMen: "0",
							},
						},
					],
					referencePeriodStart: "2025-01-01",
					referencePeriodEnd: "2025-12-31",
				};
				const declaration = buildDeclaration({
					status: "demarche_completed",
					cseRequired: false,
					firstDeclarationPathChoice: "corrective_action",
					draft: { second: { "second-categories": staged } },
					draftUpdatedAt: new Date(),
				});
				const ctx = createUnderLockDb(
					[
						[declaration],
						[{ id: "job-1", categoryIndex: 0 }],
						[
							{
								employee_category: {
									annualBaseWomen: "80",
									annualBaseMen: "100",
								},
							},
						],
					],
					[],
					history({ eventType: "second_declaration_submit", round: 2 }),
				);
				const caller = await createLockedCaller(ctx.db);

				await caller.submitSecondDeclaration();

				expect(ctx.set.mock.calls[0]?.[0]).toMatchObject({
					secondDeclReferencePeriodStart: "2025-01-01",
					secondDeclReferencePeriodEnd: "2025-12-31",
				});
				const correctionInserts = ctx.insertValues.mock.calls
					.map((call) => call[0] as Record<string, unknown>)
					.filter((value) => value.declarationType === "correction");
				expect(correctionInserts).toHaveLength(1);
				expect(correctionInserts[0]).toMatchObject({ womenCount: 12 });
			});

			it("refuses the re-transmission when the report is the last transmission", async () => {
				const declaration = buildDeclaration({
					status: "demarche_completed",
					cseRequired: false,
					firstDeclarationPathChoice: "joint_evaluation",
				});
				const ctx = createOneRowSelectDb(
					declaration,
					[{ annualBaseWomen: "100", annualBaseMen: "100" }],
					[],
					history({ eventType: "joint_evaluation_submit", round: 1 }),
				);
				const caller = await createLockedCaller(ctx.db);

				await expect(caller.submitSecondDeclaration()).rejects.toMatchObject({
					code: "PRECONDITION_FAILED",
					message:
						"La seconde déclaration ne peut pas être transmise à cette étape de la démarche.",
				});
			});
		});

		describe("saveCompliancePath", () => {
			it("reopens the initial path choice from a round-1 terminal choice", async () => {
				const declaration = buildDeclaration({
					status: "demarche_completed",
					cseRequired: false,
					firstDeclarationPathChoice: "justify",
				});
				const ctx = createSimpleSelectDb(
					declaration,
					[],
					[],
					history({
						eventType: "path_choice",
						round: 1,
					}),
				);
				const caller = await createLockedCaller(ctx.db);
				await caller.saveCompliancePath({
					gapJustification: "partial",
					path: "corrective_action",
				});

				expect(ctx.set.mock.calls[0]?.[0]).toMatchObject({
					status: "corrective_actions_chosen",
					firstDeclarationPathChoice: "corrective_action",
				});
				const rows = ctx.insertValues.mock.calls[0]?.[0] as Array<{
					eventType: string;
					round: number | null;
				}>;
				expect(rows[0]).toMatchObject({
					eventType: "demarche_reopened",
				});
				expect(rows[1]).toMatchObject({
					eventType: "path_choice",
					round: 1,
				});
			});

			it("reopens the revision choice from a round-2 terminal choice", async () => {
				const declaration = buildDeclaration({
					status: "demarche_completed",
					cseRequired: false,
					firstDeclarationPathChoice: "corrective_action",
					secondDeclarationPathChoice: "justify",
				});
				const ctx = createSimpleSelectDb(
					declaration,
					[],
					[],
					history(
						{ eventType: "second_declaration_submit", round: 2 },
						{ eventType: "path_choice", round: 2 },
					),
				);
				const caller = await createLockedCaller(ctx.db);
				await caller.saveCompliancePath({
					gapJustification: "partial",
					path: "joint_evaluation",
				});

				expect(ctx.set.mock.calls[0]?.[0]).toMatchObject({
					status: "revised_joint_evaluation_chosen",
					secondDeclarationPathChoice: "joint_evaluation",
				});
				const rows = ctx.insertValues.mock.calls[0]?.[0] as Array<{
					eventType: string;
					round: number | null;
				}>;
				expect(rows[0]).toMatchObject({
					eventType: "demarche_reopened",
				});
				expect(rows[1]).toMatchObject({
					eventType: "path_choice",
					round: 2,
				});
			});

			it("refuses the path choice when another step is the last transmission", async () => {
				const declaration = buildDeclaration({
					status: "demarche_completed",
					cseRequired: false,
					firstDeclarationPathChoice: "joint_evaluation",
				});
				const ctx = createSimpleSelectDb(
					declaration,
					[],
					[],
					history({ eventType: "joint_evaluation_submit", round: 1 }),
				);
				const caller = await createLockedCaller(ctx.db);

				await expect(
					caller.saveCompliancePath({
						gapJustification: "partial",
						path: "corrective_action",
					}),
				).rejects.toMatchObject({
					code: "PRECONDITION_FAILED",
					message:
						"Le choix du parcours de mise en conformité n'est pas ouvert à cette étape de la démarche.",
				});
			});
		});
	});

	describe("démarche mutations read their state under the declaration lock (#4661)", () => {
		it("submit takes the lock before its first read", async () => {
			const ctx = createSubmitMockDb(
				buildDeclaration({ status: "draft" }),
				buildCompany(),
				[GAP_FREE_CATEGORY],
			);
			const caller = await createLockedCaller(ctx.db);

			await caller.submit();

			expect(ctx.steps[0]).toBe("lock");
			expect(ctx.steps.filter((step) => step === "lock")).toHaveLength(1);
		});

		it("saveCompliancePath takes the lock before its first read", async () => {
			const ctx = createSimpleSelectDb(
				buildDeclaration({ status: "awaiting_compliance_path_choice" }),
			);
			const caller = await createLockedCaller(ctx.db);

			await caller.saveCompliancePath({
				gapJustification: "partial",
				path: "corrective_action",
			});

			expect(ctx.steps[0]).toBe("lock");
			expect(ctx.steps.filter((step) => step === "lock")).toHaveLength(1);
		});

		it("submitSecondDeclaration takes the lock before its first read", async () => {
			const ctx = createOneRowSelectDb(
				buildDeclaration({
					status: "corrective_actions_chosen",
					firstDeclarationPathChoice: "corrective_action",
				}),
				[GAP_FREE_CATEGORY],
			);
			const caller = await createLockedCaller(ctx.db);

			await caller.submitSecondDeclaration();

			expect(ctx.steps[0]).toBe("lock");
			expect(ctx.steps.filter((step) => step === "lock")).toHaveLength(1);
		});

		it("submitJointEvaluation takes the lock before its first read", async () => {
			const ctx = createJointEvaluationDb(
				buildDeclaration({
					status: "joint_evaluation_chosen",
					firstDeclarationPathChoice: "joint_evaluation",
				}),
			);
			const caller = await createLockedCaller(ctx.db);

			await caller.submitJointEvaluation();

			expect(ctx.steps[0]).toBe("lock");
			expect(ctx.steps.filter((step) => step === "lock")).toHaveLength(1);
		});
	});

	describe("updateStep1", () => {
		it("rejects a zero workforce row before opening a transaction", async () => {
			const caller = await createLockedCaller(createMockDb([mockDeclaration]));

			await expect(
				caller.updateStep1({
					totalWomen: 0,
					totalMen: 0,
					hourlyWomen: 10,
					hourlyMen: 0,
				}),
			).rejects.toMatchObject({ code: "BAD_REQUEST" });
			expect(mockTransaction).not.toHaveBeenCalled();
		});

		it("updates totalWomen and totalMen", async () => {
			const tx = createMockTx([mockDeclaration]);
			mockTransaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
				fn(tx),
			);
			const mockDb = { transaction: mockTransaction } as unknown;
			const caller = await createLockedCaller(mockDb);

			const result = await caller.updateStep1({
				totalWomen: 30,
				totalMen: 40,
				hourlyWomen: 30,
				hourlyMen: 40,
			});

			expect(result).toEqual({ success: true });
			expect(mockTransaction).toHaveBeenCalled();
		});

		it("skips reset when totals have not changed", async () => {
			const unchangedDecl = {
				...mockDeclaration,
				totalWomen: 30,
				totalMen: 40,
				hourlyWomen: 30,
				hourlyMen: 40,
			};
			const tx = createMockTx([unchangedDecl]);
			mockTransaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
				fn(tx),
			);
			const mockDb = { transaction: mockTransaction } as unknown;
			const caller = await createLockedCaller(mockDb);

			const result = await caller.updateStep1({
				totalWomen: 30,
				totalMen: 40,
				hourlyWomen: 30,
				hourlyMen: 40,
			});

			expect(result).toEqual({ success: true });
			expect(mockSet).toHaveBeenCalledWith(
				expect.not.objectContaining({ remunerationScore: null }),
			);
		});

		it("resets downstream scores when totals change", async () => {
			const tx = createMockTx([mockDeclaration]);
			mockTransaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
				fn(tx),
			);
			const mockDb = { transaction: mockTransaction } as unknown;
			const caller = await createLockedCaller(mockDb);

			const result = await caller.updateStep1({
				totalWomen: 50,
				totalMen: 60,
				hourlyWomen: 50,
				hourlyMen: 60,
			});

			expect(result).toEqual({ success: true });
			expect(mockSet).toHaveBeenCalledWith(
				expect.objectContaining({ remunerationScore: null }),
			);
			const setArg = mockSet.mock.calls[0]?.[0] as Record<string, unknown>;
			expect(setArg).not.toHaveProperty("indicatorFAnnualThreshold4");
			expect(setArg).not.toHaveProperty("indicatorFHourlyThreshold4");
		});

		it("throws when siret is missing", async () => {
			const mockDb = createMockDb();
			const caller = await createLockedCaller(mockDb, null as never);

			await expect(
				caller.updateStep1({
					totalWomen: 10,
					totalMen: 20,
					hourlyWomen: 10,
					hourlyMen: 20,
				}),
			).rejects.toThrow("SIRET manquant ou invalide dans la session");
		});

		it("resets percentage columns when indicators are reset (totals changed)", async () => {
			const rowAfterReset = buildDeclaration({
				indicatorAAnnualWomen: null,
				indicatorAAnnualMen: null,
				indicatorAHourlyWomen: null,
				indicatorAHourlyMen: null,
				indicatorBAnnualWomen: null,
				indicatorBAnnualMen: null,
				indicatorBHourlyWomen: null,
				indicatorBHourlyMen: null,
				indicatorCAnnualWomen: null,
				indicatorCAnnualMen: null,
				indicatorCHourlyWomen: null,
				indicatorCHourlyMen: null,
				indicatorDAnnualWomen: null,
				indicatorDAnnualMen: null,
				indicatorDHourlyWomen: null,
				indicatorDHourlyMen: null,
				indicatorEWomen: null,
				indicatorEMen: null,
				indicatorFAnnualWomen1: null,
				indicatorFAnnualWomen2: null,
				indicatorFAnnualWomen3: null,
				indicatorFAnnualWomen4: null,
				indicatorFAnnualMen1: null,
				indicatorFAnnualMen2: null,
				indicatorFAnnualMen3: null,
				indicatorFAnnualMen4: null,
				indicatorFHourlyWomen1: null,
				indicatorFHourlyWomen2: null,
				indicatorFHourlyWomen3: null,
				indicatorFHourlyWomen4: null,
				indicatorFHourlyMen1: null,
				indicatorFHourlyMen2: null,
				indicatorFHourlyMen3: null,
				indicatorFHourlyMen4: null,
			});
			const tx = createMockTx([rowAfterReset]);
			mockTransaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
				fn(tx),
			);
			const mockDb = { transaction: mockTransaction } as unknown;
			const caller = await createLockedCaller(mockDb);

			await caller.updateStep1({
				totalWomen: 50,
				totalMen: 60,
				hourlyWomen: 50,
				hourlyMen: 60,
			});

			const setCalls = mockSet.mock.calls.map(
				(c) => c[0] as Record<string, unknown>,
			);
			const percentageSet = setCalls.find((c) => "globalAnnualMeanGap" in c);
			expect(percentageSet).toBeDefined();
			expect(percentageSet?.globalAnnualMeanGap).toBeNull();
			expect(percentageSet?.variableProportionWomen).toBeNull();
			expect(percentageSet?.annualQuartile1ProportionWomen).toBeNull();
		});
	});

	describe("updateStep2", () => {
		it("saves indicator A and C values", async () => {
			const mockDb = createMockDb();
			const caller = await createLockedCaller(mockDb);

			const result = await caller.updateStep2({
				indicatorAAnnualWomen: "30000",
				indicatorAAnnualMen: "32000",
				indicatorAHourlyWomen: "18.5",
				indicatorAHourlyMen: "19.0",
				indicatorCAnnualWomen: "28000",
				indicatorCAnnualMen: "29000",
				indicatorCHourlyWomen: "17.0",
				indicatorCHourlyMen: "17.5",
			});

			expect(result).toEqual({ success: true });
			expect(mockSet).toHaveBeenCalledWith(
				expect.objectContaining({ currentStep: 2 }),
			);
		});

		it("saves with all optional fields undefined", async () => {
			const mockDb = createMockDb();
			const caller = await createLockedCaller(mockDb);

			const result = await caller.updateStep2({});

			expect(result).toEqual({ success: true });
		});

		it("throws when siret is missing", async () => {
			const mockDb = createMockDb();
			const caller = await createLockedCaller(mockDb, null as never);

			await expect(caller.updateStep2({})).rejects.toThrow(
				"SIRET manquant ou invalide dans la session",
			);
		});

		it("recomputes percentage columns after updateStep2", async () => {
			const freshRowAfterUpdate = buildDeclaration({
				indicatorAAnnualWomen: "200",
				indicatorAAnnualMen: "100",
			});
			const tx = createMockTx([freshRowAfterUpdate]);
			mockTransaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
				fn(tx),
			);
			const mockDb = {
				update: mockUpdate,
				transaction: mockTransaction,
			} as unknown;
			const caller = await createLockedCaller(mockDb);

			await caller.updateStep2({
				indicatorAAnnualWomen: "200",
				indicatorAAnnualMen: "100",
				indicatorAHourlyWomen: "20",
				indicatorAHourlyMen: "22",
				indicatorCAnnualWomen: "95",
				indicatorCAnnualMen: "105",
				indicatorCHourlyWomen: "18",
				indicatorCHourlyMen: "20",
			});

			const setCalls = mockSet.mock.calls.map(
				(c) => c[0] as Record<string, unknown>,
			);
			const percentageSet = setCalls.find((c) => "globalAnnualMeanGap" in c);
			expect(percentageSet).toBeDefined();
			expect(Number(percentageSet?.globalAnnualMeanGap)).toBeCloseTo(
				(100 - 200) / 100,
			);
		});
	});

	describe("updateStep3", () => {
		it("saves indicator B, D and E values", async () => {
			const mockDb = createMockDb();
			const caller = await createLockedCaller(mockDb);

			const result = await caller.updateStep3({
				indicatorBAnnualWomen: "31000",
				indicatorBAnnualMen: "33000",
				indicatorBHourlyWomen: "17.5",
				indicatorBHourlyMen: "18.0",
				indicatorDAnnualWomen: "27000",
				indicatorDAnnualMen: "28000",
				indicatorDHourlyWomen: "16.0",
				indicatorDHourlyMen: "16.5",
				indicatorEWomen: "5000",
				indicatorEMen: "6000",
			});

			expect(result).toEqual({ success: true });
			expect(mockSet).toHaveBeenCalledWith(
				expect.objectContaining({ currentStep: 3 }),
			);
		});

		it("saves with all optional fields undefined", async () => {
			const mockDb = createMockDb();
			const caller = await createLockedCaller(mockDb);

			const result = await caller.updateStep3({});

			expect(result).toEqual({ success: true });
		});

		it("throws when siret is missing", async () => {
			const mockDb = createMockDb();
			const caller = await createLockedCaller(mockDb, null as never);

			await expect(caller.updateStep3({})).rejects.toThrow(
				"SIRET manquant ou invalide dans la session",
			);
		});

		it("recomputes percentage columns after updateStep3", async () => {
			const freshRowAfterUpdate = buildDeclaration({
				indicatorBAnnualWomen: "100",
				indicatorBAnnualMen: "200",
			});
			const tx = createMockTx([freshRowAfterUpdate]);
			mockTransaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
				fn(tx),
			);
			const mockDb = {
				update: mockUpdate,
				transaction: mockTransaction,
			} as unknown;
			const caller = await createLockedCaller(mockDb);

			await caller.updateStep3({
				indicatorBAnnualWomen: "100",
				indicatorBAnnualMen: "200",
				indicatorBHourlyWomen: "10",
				indicatorBHourlyMen: "11",
				indicatorDAnnualWomen: "45",
				indicatorDAnnualMen: "50",
				indicatorDHourlyWomen: "9",
				indicatorDHourlyMen: "10",
				indicatorEWomen: "30",
				indicatorEMen: "70",
			});

			const setCalls = mockSet.mock.calls.map(
				(c) => c[0] as Record<string, unknown>,
			);
			const percentageSet = setCalls.find((c) => "globalAnnualMeanGap" in c);
			expect(percentageSet).toBeDefined();
			expect(Number(percentageSet?.variableAnnualMeanGap)).toBeCloseTo(
				(200 - 100) / 200,
			);
		});
	});

	describe("updateStep4", () => {
		type Quartile = { threshold?: string; women?: number; men?: number };
		type Step4Input = {
			annual: [Quartile, Quartile, Quartile, Quartile];
			hourly: [Quartile, Quartile, Quartile, Quartile];
		};
		const step4Input: Step4Input = {
			annual: [
				{ threshold: "25000", women: 10, men: 12 },
				{ threshold: "35000", women: 8, men: 9 },
				{ threshold: "50000", women: 5, men: 6 },
				{},
			],
			hourly: [
				{ threshold: "15", women: 20, men: 22 },
				{ threshold: "20", women: 15, men: 18 },
				{ threshold: "30", women: 10, men: 11 },
				{},
			],
		};

		it("saves indicator F annual and hourly thresholds", async () => {
			const mockDb = createMockDb();
			const caller = await createLockedCaller(mockDb);

			const result = await caller.updateStep4(step4Input);

			expect(result).toEqual({ success: true });
			expect(mockSet).toHaveBeenCalledWith(
				expect.objectContaining({ currentStep: 4 }),
			);
		});

		it("maps 3 thresholds + 4 counts per table with no *Threshold4 column", async () => {
			const mockDb = createMockDb();
			const caller = await createLockedCaller(mockDb);

			await caller.updateStep4(step4Input);

			const setArg = mockSet.mock.calls[0]?.[0] as Record<string, unknown>;
			expect(setArg).toHaveProperty("indicatorFAnnualThreshold1", "25000");
			expect(setArg).toHaveProperty("indicatorFAnnualThreshold2", "35000");
			expect(setArg).toHaveProperty("indicatorFAnnualThreshold3", "50000");
			expect(setArg).not.toHaveProperty("indicatorFAnnualThreshold4");
			expect(setArg).toHaveProperty("indicatorFHourlyThreshold1", "15");
			expect(setArg).toHaveProperty("indicatorFHourlyThreshold2", "20");
			expect(setArg).toHaveProperty("indicatorFHourlyThreshold3", "30");
			expect(setArg).not.toHaveProperty("indicatorFHourlyThreshold4");
			expect(setArg).toHaveProperty("indicatorFAnnualWomen4", null);
			expect(setArg).toHaveProperty("indicatorFHourlyWomen4", null);
		});

		it("stores null for Q4 threshold when it is an empty string", async () => {
			const mockDb = createMockDb();
			const caller = await createLockedCaller(mockDb);

			await caller.updateStep4({
				annual: [
					{ threshold: "10000", women: 3, men: 4 },
					{ threshold: "20000", women: 3, men: 4 },
					{ threshold: "30000", women: 2, men: 4 },
					{ threshold: "", women: 2, men: 3 },
				],
				hourly: [
					{ threshold: "10", women: 3, men: 4 },
					{ threshold: "20", women: 3, men: 4 },
					{ threshold: "30", women: 2, men: 4 },
					{ threshold: "", women: 2, men: 3 },
				],
			});

			expect(mockSet).toHaveBeenCalledWith(
				expect.objectContaining({
					indicatorFAnnualThreshold3: "30000",
					indicatorFHourlyThreshold3: "30",
				}),
			);
			const setArg = mockSet.mock.calls[0]?.[0] as Record<string, unknown>;
			expect(setArg).not.toHaveProperty("indicatorFAnnualThreshold4");
			expect(setArg).not.toHaveProperty("indicatorFHourlyThreshold4");
		});

		it("throws when siret is missing", async () => {
			const mockDb = createMockDb();
			const caller = await createLockedCaller(mockDb, null as never);

			await expect(caller.updateStep4(step4Input)).rejects.toThrow(
				"SIRET manquant ou invalide dans la session",
			);
		});

		it("recomputes percentage columns after updateStep4", async () => {
			const freshRowAfterUpdate = buildDeclaration({
				indicatorFAnnualWomen1: 30,
				indicatorFAnnualMen1: 70,
			});
			const tx = createMockTx([freshRowAfterUpdate]);
			mockTransaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
				fn(tx),
			);
			const mockDb = {
				update: mockUpdate,
				transaction: mockTransaction,
			} as unknown;
			const caller = await createLockedCaller(mockDb);

			await caller.updateStep4(step4Input);

			const setCalls = mockSet.mock.calls.map(
				(c) => c[0] as Record<string, unknown>,
			);
			const percentageSet = setCalls.find((c) => "globalAnnualMeanGap" in c);
			expect(percentageSet).toBeDefined();
			expect(Number(percentageSet?.annualQuartile1ProportionWomen)).toBeCloseTo(
				0.3,
			);
			expect(Number(percentageSet?.annualQuartile1ProportionMen)).toBeCloseTo(
				0.7,
			);
		});
	});

	describe("step_change instrumentation (K4 — délai par étape)", () => {
		it("inserts a step_change row when updateStep1 advances from step 0 (S1)", async () => {
			const tx = createMockTx([mockDeclaration]);
			mockTransaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
				fn(tx),
			);
			const mockDb = { transaction: mockTransaction } as unknown;
			const caller = await createLockedCaller(mockDb);

			await caller.updateStep1({
				totalWomen: 30,
				totalMen: 40,
				hourlyWomen: 30,
				hourlyMen: 40,
			});

			const insertedRows = mockValues.mock.calls
				.map((c) => c[0])
				.filter(
					(v): v is { eventType?: string } =>
						typeof v === "object" && v !== null && "eventType" in v,
				);
			const stepChange = insertedRows.find(
				(row) => row.eventType === "step_change",
			);
			expect(stepChange).toMatchObject({
				eventType: "step_change",
				value: "from:0|to:1",
				round: 1,
			});
		});

		it("does not insert a step_change row when the new step equals the existing one (idempotent re-save)", async () => {
			const declarationAtStep2 = { ...mockDeclaration, currentStep: 2 };
			const tx = createMockTx([declarationAtStep2]);
			mockTransaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
				fn(tx),
			);
			const mockDb = { transaction: mockTransaction } as unknown;
			const caller = await createLockedCaller(mockDb);

			await caller.updateStep2({
				indicatorAAnnualWomen: "30000",
				indicatorAAnnualMen: "32000",
			});

			const insertedRows = mockValues.mock.calls
				.map((c) => c[0])
				.filter(
					(v): v is { eventType?: string } =>
						typeof v === "object" && v !== null && "eventType" in v,
				);
			const stepChange = insertedRows.find(
				(row) => row.eventType === "step_change",
			);
			expect(stepChange).toBeUndefined();
		});
	});

	describe("getStatusHistory", () => {
		const SIREN = "339787277";
		const YEAR = 2026;

		const mockHistoryItem = {
			id: "hist-1",
			eventType: "declaration_submit" as const,
			value: null,
			round: 1,
			createdAt: new Date("2026-01-15T10:00:00Z"),
			actorFirstName: "Alice",
			actorLastName: "Dupont",
			actorEmail: "alice@example.fr",
		};

		type SelectSpies = {
			limit: ReturnType<typeof vi.fn>;
			offset: ReturnType<typeof vi.fn>;
		};

		function buildMockDb(responses: unknown[][]) {
			let callIndex = 0;
			const selectSpies: SelectSpies[] = [];

			const select = vi.fn().mockImplementation(() => {
				const idx = callIndex++;
				const rows = responses[idx] ?? [];

				const offset = vi.fn().mockResolvedValue(rows);
				const limitResult = Object.assign(Promise.resolve(rows), { offset });
				const limit = vi.fn().mockReturnValue(limitResult);
				const orderBy = vi.fn().mockReturnValue({ limit });
				const where = vi
					.fn()
					.mockImplementation(() =>
						Object.assign(Promise.resolve(rows), { limit, orderBy }),
					);
				const leftJoin = vi.fn().mockReturnValue({ where });
				const from = vi.fn().mockReturnValue({ where, leftJoin });

				selectSpies.push({ limit, offset });
				return { from };
			});

			return { db: { select } as unknown, selectSpies };
		}

		it("returns history items with actor for an authorized user", async () => {
			const { db: mockDb } = buildMockDb([
				[{ id: "decl-1" }],
				[mockHistoryItem],
				[{ total: 1 }],
			]);
			const caller = await createCaller(mockDb);

			const result = await caller.getStatusHistory({
				siren: SIREN,
				year: YEAR,
			});

			expect(result.items).toHaveLength(1);
			expect(result.total).toBe(1);
			expect(result.items[0]).toMatchObject({
				id: "hist-1",
				eventType: "declaration_submit",
				actor: {
					firstName: "Alice",
					lastName: "Dupont",
					email: "alice@example.fr",
				},
			});
		});

		it("returns null actor when actorEmail is null", async () => {
			const itemWithoutActor = { ...mockHistoryItem, actorEmail: null };
			const { db: mockDb } = buildMockDb([
				[{ id: "decl-1" }],
				[itemWithoutActor],
				[{ total: 1 }],
			]);
			const caller = await createCaller(mockDb);

			const result = await caller.getStatusHistory({
				siren: SIREN,
				year: YEAR,
			});

			expect(result.items[0]?.actor).toBeNull();
		});

		it("throws FORBIDDEN when user has no access to the siren", async () => {
			vi.mocked(isUserLinkedToSiren).mockResolvedValue(false);
			const { db: mockDb } = buildMockDb([]);
			const caller = await createCaller(mockDb);

			await expect(
				caller.getStatusHistory({ siren: SIREN, year: YEAR }),
			).rejects.toMatchObject({ code: "FORBIDDEN" });
			expect(isUserLinkedToSiren).toHaveBeenCalledWith(
				mockDb,
				expect.any(String),
				SIREN,
			);
		});

		it("throws NOT_FOUND when declaration does not exist", async () => {
			const { db: mockDb } = buildMockDb([[]]);
			const caller = await createCaller(mockDb);

			await expect(
				caller.getStatusHistory({ siren: SIREN, year: YEAR }),
			).rejects.toMatchObject({ code: "NOT_FOUND" });
		});

		it("skips access check when admin is impersonating the siren", async () => {
			const impersonation = { siren: SIREN, name: "Test Co" };
			const { db: mockDb } = buildMockDb([
				[{ id: "decl-1" }],
				[mockHistoryItem],
				[{ total: 1 }],
			]);
			const caller = await createCaller(mockDb, null, impersonation);

			const result = await caller.getStatusHistory({
				siren: SIREN,
				year: YEAR,
			});

			expect(result.total).toBe(1);
			expect(isUserLinkedToSiren).not.toHaveBeenCalled();
		});

		it("returns correct total and subset for paginated queries", async () => {
			const item2 = { ...mockHistoryItem, id: "hist-2" };
			const { db: mockDb, selectSpies } = buildMockDb([
				[{ id: "decl-1" }],
				[item2],
				[{ total: 5 }],
			]);
			const caller = await createCaller(mockDb);

			const result = await caller.getStatusHistory({
				siren: SIREN,
				year: YEAR,
				limit: 1,
				offset: 1,
			});

			expect(result.items).toHaveLength(1);
			expect(result.total).toBe(5);
			expect(selectSpies[1]?.limit).toHaveBeenCalledWith(1);
			expect(selectSpies[1]?.offset).toHaveBeenCalledWith(1);
		});
	});
});
