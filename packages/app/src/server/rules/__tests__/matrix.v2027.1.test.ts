import { beforeEach, describe, expect, it } from "vitest";
import type { Facts } from "../engine";
import {
	_resetCacheForTests,
	applyAction,
	canApplyAction,
	loadRules,
	NoMatchingTransitionError,
} from "../engine";

beforeEach(() => {
	_resetCacheForTests();
});

const rules = loadRules("2027.1");

type EventExpectation = {
	type: string;
	value?: string;
	round?: 1 | 2;
};

type Case = {
	label: string;
	from: string;
	action: string;
	facts: Facts;
	expectedTo: string;
	expectedEvents: EventExpectation[];
};

function base(currentState: string, overrides: Partial<Facts> = {}): Facts {
	return {
		currentState,
		workforce: 300,
		indicatorGCalculated: true,
		gap: 10,
		hasCse: true,
		// `year` mirrors the fact now assembled by buildSubmitFacts (#4043); it feeds
		// the indicatorGRequired computation's 2030 down-extension branch.
		year: 2027,
		isTriennialYear: true,
		...overrides,
	};
}

const MATRIX: Case[] = [
	{
		label:
			"submit_to_compliance_path_choice: complianceProcessRequired (gap>=5, ind G, workforce>=100)",
		from: "draft",
		action: "submit",
		facts: base("draft", {
			workforce: 300,
			gap: 10,
			indicatorGCalculated: true,
			hasCse: true,
		}),
		expectedTo: "awaiting_compliance_path_choice",
		expectedEvents: [{ type: "submit" }],
	},
	{
		label:
			"submit_to_cse_opinion_directly: no compliance process, but cseRequired",
		from: "draft",
		action: "submit",
		facts: base("draft", {
			workforce: 120,
			gap: 2,
			indicatorGCalculated: false,
			hasCse: true,
		}),
		expectedTo: "awaiting_cse_opinion",
		expectedEvents: [{ type: "submit" }],
	},
	{
		label:
			"submit_to_demarche_completed_directly: no compliance process, no cse",
		from: "draft",
		action: "submit",
		facts: base("draft", {
			workforce: 60,
			gap: 2,
			indicatorGCalculated: false,
			hasCse: false,
		}),
		expectedTo: "demarche_completed",
		expectedEvents: [{ type: "submit" }, { type: "demarche_complete" }],
	},
	{
		// #4043 rule 3: a < 50 company with a computed indicator G and a gap >= 5%
		// still completes directly — no compliance process, no CSE below 100.
		label:
			"submit_to_demarche_completed_directly: voluntary tier (workforce 30) with indicator G gap >= 5%",
		from: "draft",
		action: "submit",
		facts: base("draft", {
			workforce: 30,
			gap: 10,
			indicatorGCalculated: true,
			hasCse: true,
		}),
		expectedTo: "demarche_completed",
		expectedEvents: [{ type: "submit" }, { type: "demarche_complete" }],
	},
	{
		// #4043 rule 3: same for the 50-99 band — mandatory yearly, but a gap >= 5%
		// triggers no obligation below 100.
		label:
			"submit_to_demarche_completed_directly: 50-99 band (workforce 75) with indicator G gap >= 5%",
		from: "draft",
		action: "submit",
		facts: base("draft", {
			workforce: 75,
			gap: 10,
			indicatorGCalculated: true,
			hasCse: true,
		}),
		expectedTo: "demarche_completed",
		expectedEvents: [{ type: "submit" }, { type: "demarche_complete" }],
	},

	{
		label: "choose_path_initial_justify_with_cse",
		from: "awaiting_compliance_path_choice",
		action: "choose_compliance_path",
		facts: base("awaiting_compliance_path_choice", {
			cseRequired: true,
			action: { path: "justify" },
		}),
		expectedTo: "awaiting_cse_opinion",
		expectedEvents: [{ type: "path_choice", value: "justify", round: 1 }],
	},
	{
		label: "choose_path_initial_justify_without_cse",
		from: "awaiting_compliance_path_choice",
		action: "choose_compliance_path",
		facts: base("awaiting_compliance_path_choice", {
			cseRequired: false,
			action: { path: "justify" },
		}),
		expectedTo: "demarche_completed",
		expectedEvents: [
			{ type: "path_choice", value: "justify", round: 1 },
			{ type: "demarche_complete" },
		],
	},
	{
		label: "choose_path_initial_corrective_action",
		from: "awaiting_compliance_path_choice",
		action: "choose_compliance_path",
		facts: base("awaiting_compliance_path_choice", {
			action: { path: "corrective_action" },
		}),
		expectedTo: "corrective_actions_chosen",
		expectedEvents: [
			{ type: "path_choice", value: "corrective_action", round: 1 },
		],
	},
	{
		label: "choose_path_initial_joint_evaluation",
		from: "awaiting_compliance_path_choice",
		action: "choose_compliance_path",
		facts: base("awaiting_compliance_path_choice", {
			action: { path: "joint_evaluation" },
		}),
		expectedTo: "joint_evaluation_chosen",
		expectedEvents: [
			{ type: "path_choice", value: "joint_evaluation", round: 1 },
		],
	},

	{
		label: "submit_second_declaration_persistent_gap",
		from: "corrective_actions_chosen",
		action: "submit_second_declaration",
		facts: base("corrective_actions_chosen", {
			cseRequired: true,
			action: { stillHasGap: true },
		}),
		expectedTo: "awaiting_revision_choice",
		expectedEvents: [{ type: "second_declaration_submit", round: 2 }],
	},
	{
		label: "submit_second_declaration_resolved_with_cse",
		from: "corrective_actions_chosen",
		action: "submit_second_declaration",
		facts: base("corrective_actions_chosen", {
			cseRequired: true,
			action: { stillHasGap: false },
		}),
		expectedTo: "awaiting_cse_opinion",
		expectedEvents: [{ type: "second_declaration_submit", round: 2 }],
	},
	{
		label: "submit_second_declaration_resolved_without_cse",
		from: "corrective_actions_chosen",
		action: "submit_second_declaration",
		facts: base("corrective_actions_chosen", {
			cseRequired: false,
			action: { stillHasGap: false },
		}),
		expectedTo: "demarche_completed",
		expectedEvents: [
			{ type: "second_declaration_submit", round: 2 },
			{ type: "demarche_complete" },
		],
	},

	{
		label:
			"submit_second_declaration re-submit from awaiting_revision_choice, gap still persists",
		from: "awaiting_revision_choice",
		action: "submit_second_declaration",
		facts: base("awaiting_revision_choice", {
			cseRequired: true,
			action: { stillHasGap: true },
		}),
		expectedTo: "awaiting_revision_choice",
		expectedEvents: [{ type: "second_declaration_submit", round: 2 }],
	},
	{
		label:
			"submit_second_declaration re-submit from awaiting_revision_choice, gap resolved with CSE",
		from: "awaiting_revision_choice",
		action: "submit_second_declaration",
		facts: base("awaiting_revision_choice", {
			cseRequired: true,
			action: { stillHasGap: false },
		}),
		expectedTo: "awaiting_cse_opinion",
		expectedEvents: [{ type: "second_declaration_submit", round: 2 }],
	},
	{
		label:
			"submit_second_declaration re-submit from awaiting_cse_opinion, gap reappears",
		from: "awaiting_cse_opinion",
		action: "submit_second_declaration",
		facts: base("awaiting_cse_opinion", {
			cseRequired: true,
			action: { stillHasGap: true },
		}),
		expectedTo: "awaiting_revision_choice",
		expectedEvents: [{ type: "second_declaration_submit", round: 2 }],
	},
	{
		label:
			"submit_second_declaration re-submit from awaiting_cse_opinion, gap still resolved with CSE",
		from: "awaiting_cse_opinion",
		action: "submit_second_declaration",
		facts: base("awaiting_cse_opinion", {
			cseRequired: true,
			action: { stillHasGap: false },
		}),
		expectedTo: "awaiting_cse_opinion",
		expectedEvents: [{ type: "second_declaration_submit", round: 2 }],
	},
	{
		label:
			"submit_second_declaration re-submit from awaiting_cse_opinion, gap resolved without CSE",
		from: "awaiting_cse_opinion",
		action: "submit_second_declaration",
		facts: base("awaiting_cse_opinion", {
			cseRequired: false,
			action: { stillHasGap: false },
		}),
		expectedTo: "demarche_completed",
		expectedEvents: [
			{ type: "second_declaration_submit", round: 2 },
			{ type: "demarche_complete" },
		],
	},
	{
		label:
			"submit_second_declaration re-submit from awaiting_revision_choice, gap resolved without CSE",
		from: "awaiting_revision_choice",
		action: "submit_second_declaration",
		facts: base("awaiting_revision_choice", {
			cseRequired: false,
			action: { stillHasGap: false },
		}),
		expectedTo: "demarche_completed",
		expectedEvents: [
			{ type: "second_declaration_submit", round: 2 },
			{ type: "demarche_complete" },
		],
	},

	{
		label: "submit_joint_evaluation_initial_with_cse",
		from: "joint_evaluation_chosen",
		action: "submit_joint_evaluation",
		facts: base("joint_evaluation_chosen", { cseRequired: true }),
		expectedTo: "awaiting_cse_opinion",
		expectedEvents: [{ type: "joint_evaluation_submit", round: 1 }],
	},
	{
		label: "submit_joint_evaluation_initial_without_cse",
		from: "joint_evaluation_chosen",
		action: "submit_joint_evaluation",
		facts: base("joint_evaluation_chosen", { cseRequired: false }),
		expectedTo: "demarche_completed",
		expectedEvents: [
			{ type: "joint_evaluation_submit", round: 1 },
			{ type: "demarche_complete" },
		],
	},

	{
		label: "choose_path_revised_justify_with_cse",
		from: "awaiting_revision_choice",
		action: "choose_compliance_path",
		facts: base("awaiting_revision_choice", {
			cseRequired: true,
			action: { path: "justify" },
		}),
		expectedTo: "awaiting_cse_opinion",
		expectedEvents: [{ type: "path_choice", value: "justify", round: 2 }],
	},
	{
		label: "choose_path_revised_justify_without_cse",
		from: "awaiting_revision_choice",
		action: "choose_compliance_path",
		facts: base("awaiting_revision_choice", {
			cseRequired: false,
			action: { path: "justify" },
		}),
		expectedTo: "demarche_completed",
		expectedEvents: [
			{ type: "path_choice", value: "justify", round: 2 },
			{ type: "demarche_complete" },
		],
	},
	{
		label: "choose_path_revised_joint_evaluation",
		from: "awaiting_revision_choice",
		action: "choose_compliance_path",
		facts: base("awaiting_revision_choice", {
			action: { path: "joint_evaluation" },
		}),
		expectedTo: "revised_joint_evaluation_chosen",
		expectedEvents: [
			{ type: "path_choice", value: "joint_evaluation", round: 2 },
		],
	},

	{
		label: "submit_joint_evaluation_revised_with_cse",
		from: "revised_joint_evaluation_chosen",
		action: "submit_joint_evaluation",
		facts: base("revised_joint_evaluation_chosen", { cseRequired: true }),
		expectedTo: "awaiting_cse_opinion",
		expectedEvents: [{ type: "joint_evaluation_submit", round: 2 }],
	},
	{
		label: "submit_joint_evaluation_revised_without_cse",
		from: "revised_joint_evaluation_chosen",
		action: "submit_joint_evaluation",
		facts: base("revised_joint_evaluation_chosen", { cseRequired: false }),
		expectedTo: "demarche_completed",
		expectedEvents: [
			{ type: "joint_evaluation_submit", round: 2 },
			{ type: "demarche_complete" },
		],
	},

	{
		label: "submit_cse_opinion → demarche_completed",
		from: "awaiting_cse_opinion",
		action: "submit_cse_opinion",
		facts: base("awaiting_cse_opinion"),
		expectedTo: "demarche_completed",
		expectedEvents: [
			{ type: "cse_opinion_submit" },
			{ type: "demarche_complete" },
		],
	},

	{
		label: "cse_no_longer_required → demarche_completed",
		from: "awaiting_cse_opinion",
		action: "sync_cse_requirement",
		facts: base("awaiting_cse_opinion", { cseRequired: false }),
		expectedTo: "demarche_completed",
		expectedEvents: [{ type: "demarche_complete" }],
	},
];

describe("matrix v2027.1 — all 22 transitions (incl. every from-state)", () => {
	it.each(MATRIX)("$label", ({ facts, action, expectedTo, expectedEvents }) => {
		const result = applyAction(facts, action, rules);
		expect(result.nextStatus).toBe(expectedTo);
		expect(result.events).toEqual(expectedEvents);
	});
});

describe("choice revisions — the last deposit stays re-transmittable before the CSE opinion (#4982)", () => {
	const REVISIONS = [
		{
			label: "the first declaration of the direct path",
			action: "submit",
			lastTransmission: "first_declaration",
			facts: {},
			expectedTo: "awaiting_cse_opinion",
			expectedEvents: [{ type: "submit" }],
		},
		{
			label: "the first-round joint evaluation report",
			action: "submit_joint_evaluation",
			lastTransmission: "joint_evaluation",
			facts: { action: { round: 1 } },
			expectedTo: "awaiting_cse_opinion",
			expectedEvents: [{ type: "joint_evaluation_submit", round: 1 }],
		},
		{
			label: "the second-round joint evaluation report",
			action: "submit_joint_evaluation",
			lastTransmission: "joint_evaluation",
			facts: { action: { round: 2 } },
			expectedTo: "awaiting_cse_opinion",
			expectedEvents: [{ type: "joint_evaluation_submit", round: 2 }],
		},
	] as const;

	it.each(
		REVISIONS,
	)("re-accepts $label from awaiting_cse_opinion when it is the last transmission", ({
		action,
		lastTransmission,
		facts,
		expectedTo,
		expectedEvents,
	}) => {
		const result = applyAction(
			base("awaiting_cse_opinion", {
				workforce: 120,
				gap: 2,
				indicatorGCalculated: false,
				cseRequired: true,
				lastTransmission,
				...facts,
			}),
			action,
			rules,
		);

		expect(result.nextStatus).toBe(expectedTo);
		expect(result.events).toEqual(expectedEvents);
	});

	it("sends a re-transmitted first declaration back to the path choice when a gap appears", () => {
		const facts = base("awaiting_cse_opinion", {
			workforce: 300,
			gap: 10,
			indicatorGCalculated: true,
			lastTransmission: "first_declaration",
		});

		expect(applyAction(facts, "submit", rules).nextStatus).toBe(
			"awaiting_compliance_path_choice",
		);
	});

	it("reopens the revision choice when a re-transmitted second declaration still shows a gap", () => {
		const facts = base("awaiting_cse_opinion", {
			lastTransmission: "second_declaration",
			action: { stillHasGap: true },
		});

		expect(
			applyAction(facts, "submit_second_declaration", rules).nextStatus,
		).toBe("awaiting_revision_choice");
	});

	it.each(
		REVISIONS.filter((revision) => revision.action !== "submit"),
	)("refuses $label once the CSE opinion is the last transmission", ({
		action,
		facts,
	}) => {
		expect(() =>
			applyAction(
				base("awaiting_cse_opinion", {
					cseRequired: true,
					lastTransmission: "cse_opinion",
					...facts,
				}),
				action,
				rules,
			),
		).toThrow(NoMatchingTransitionError);
	});

	it("discriminates the joint evaluation rounds, not only the last transmission", () => {
		const roundOne = base("awaiting_cse_opinion", {
			cseRequired: true,
			lastTransmission: "joint_evaluation",
			action: { round: 1 },
		});

		expect(canApplyAction(roundOne, "submit_joint_evaluation", rules)).toBe(
			true,
		);
		expect(
			canApplyAction(
				{ ...roundOne, action: { round: 3 } },
				"submit_joint_evaluation",
				rules,
			),
		).toBe(false);
	});
});

describe("submit_cse_opinion is re-entrant from demarche_completed", () => {
	it("re-accepts the action once the démarche is completed, staying completed", () => {
		// The CSE deposit form stays editable and re-submittable after completion,
		// so submit_cse_opinion must loop on demarche_completed instead of throwing.
		const facts = base("demarche_completed");
		const result = applyAction(facts, "submit_cse_opinion", rules);

		expect(result.nextStatus).toBe("demarche_completed");
		expect(result.events).toEqual([
			{ type: "cse_opinion_submit" },
			{ type: "demarche_complete" },
		]);
	});
});

describe("sync_cse_requirement only fires when the opinion is no longer owed", () => {
	it("throws while the CSE opinion is still due", () => {
		// Guarded on the refreshed snapshot: a company that still has a CSE must
		// stay on the deposit step.
		const facts = base("awaiting_cse_opinion", { cseRequired: true });

		expect(() => applyAction(facts, "sync_cse_requirement", rules)).toThrow(
			/No matching transition/,
		);
	});

	it("throws from any state other than awaiting_cse_opinion", () => {
		const facts = base("demarche_completed", { cseRequired: false });

		expect(() => applyAction(facts, "sync_cse_requirement", rules)).toThrow(
			/No matching transition/,
		);
	});
});

describe("choose_compliance_path — revising a choice the démarche has not locked (#4757)", () => {
	it.each([
		["corrective_actions_chosen", null],
		["joint_evaluation_chosen", null],
		["awaiting_cse_opinion", "justify"],
	])("reopens the first-round choice from %s", (state, firstChoice) => {
		const facts = base(state, {
			cseRequired: true,
			firstDeclarationPathChoice: firstChoice,
			secondDeclarationPathChoice: null,
			action: { path: "joint_evaluation" },
		});

		const result = applyAction(facts, "choose_compliance_path", rules);

		expect(result.nextStatus).toBe("joint_evaluation_chosen");
		expect(result.events).toEqual([
			{ type: "path_choice", value: "joint_evaluation", round: 1 },
		]);
	});

	it.each([
		["revised_joint_evaluation_chosen", null],
		["awaiting_cse_opinion", "justify"],
	])("reopens the revision choice from %s", (state, secondChoice) => {
		const facts = base(state, {
			cseRequired: false,
			firstDeclarationPathChoice: "corrective_action",
			secondDeclarationPathChoice: secondChoice,
			action: { path: "justify" },
		});

		const result = applyAction(facts, "choose_compliance_path", rules);

		expect(result.nextStatus).toBe("demarche_completed");
		expect(result.events).toEqual([
			{ type: "path_choice", value: "justify", round: 2 },
			{ type: "demarche_complete" },
		]);
	});

	it.each([
		["draft", null, null],
		["demarche_completed", "justify", null],
		["awaiting_cse_opinion", null, null],
		["awaiting_cse_opinion", "joint_evaluation", null],
		["awaiting_cse_opinion", "corrective_action", null],
		["awaiting_cse_opinion", "corrective_action", "joint_evaluation"],
	])("refuses a choice from %s (first: %s, second: %s)", (state, firstChoice, secondChoice) => {
		const facts = base(state, {
			cseRequired: false,
			firstDeclarationPathChoice: firstChoice,
			secondDeclarationPathChoice: secondChoice,
			action: { path: "justify" },
		});

		expect(() => applyAction(facts, "choose_compliance_path", rules)).toThrow(
			NoMatchingTransitionError,
		);
	});

	it("never reopens a choice for another action", () => {
		const facts = base("corrective_actions_chosen", {
			cseRequired: true,
			firstDeclarationPathChoice: "corrective_action",
		});

		expect(() => applyAction(facts, "submit_joint_evaluation", rules)).toThrow(
			NoMatchingTransitionError,
		);
	});
});

describe("applyAction — no matching transition throws", () => {
	it("throws when no transition matches the current state + action", () => {
		const facts = base("demarche_completed");
		expect(() => applyAction(facts, "submit", rules)).toThrow(
			/No matching transition/,
		);
	});

	it("throws a NoMatchingTransitionError the routers can turn into a refusal", () => {
		const facts = base("draft");
		expect(() => applyAction(facts, "submit_joint_evaluation", rules)).toThrow(
			NoMatchingTransitionError,
		);
	});

	it("does not throw when at least one guard matches a draft submit", () => {
		const facts = base("draft", {
			workforce: 300,
			gap: 10,
			indicatorGCalculated: false,
			hasCse: false,
		});
		expect(() => applyAction(facts, "submit", rules)).not.toThrow();
	});
});

describe("loadRules — caching", () => {
	it("returns the same object reference on repeated calls", () => {
		const r1 = loadRules("2027.1");
		const r2 = loadRules("2027.1");
		expect(r1).toBe(r2);
	});

	it("throws for unknown version", () => {
		expect(() => loadRules("9999.0")).toThrow(/Unknown rules version/);
	});
});

describe("events shape", () => {
	it("submit transitions always emit a `submit` event", () => {
		const facts = base("draft", {
			workforce: 60,
			gap: 2,
			indicatorGCalculated: false,
			hasCse: false,
		});
		const result = applyAction(facts, "submit", rules);
		expect(result.events[0]).toEqual({ type: "submit" });
	});

	it("path_choice events carry the chosen value and round", () => {
		const facts = base("awaiting_compliance_path_choice", {
			action: { path: "corrective_action" },
		});
		const result = applyAction(facts, "choose_compliance_path", rules);
		expect(result.events).toEqual([
			{ type: "path_choice", value: "corrective_action", round: 1 },
		]);
	});

	it("revised path_choice events carry round=2", () => {
		const facts = base("awaiting_revision_choice", {
			cseRequired: true,
			action: { path: "justify" },
		});
		const result = applyAction(facts, "choose_compliance_path", rules);
		expect(result.events[0]).toMatchObject({ round: 2 });
	});
});

describe("submit_formal_notice_joint_evaluation — joint evaluation after a formal notice", () => {
	const ACTION = "submit_formal_notice_joint_evaluation";

	function closed(overrides: Partial<Facts>): Facts {
		return base("demarche_completed", {
			cseRequired: true,
			firstDeclarationPathChoice: null,
			secondDeclarationPathChoice: null,
			firstDeclarationGapCseOpinion: null,
			secondDeclarationGapCseOpinion: null,
			...overrides,
		});
	}

	const JUSTIFIED_WITH_UNFAVORABLE_GAP_OPINION: Partial<Facts> = {
		firstDeclarationPathChoice: "justify",
		firstDeclarationGapCseOpinion: "unfavorable",
	};

	const EXPOSED: Array<[string, Partial<Facts>]> = [
		[
			"justify round 1 with an unfavorable gap opinion",
			JUSTIFIED_WITH_UNFAVORABLE_GAP_OPINION,
		],
		[
			"justify round 1 without CSE",
			{ cseRequired: false, firstDeclarationPathChoice: "justify" },
		],
		[
			"corrective round 1 then justify round 2 with an unfavorable round 2 gap opinion",
			{
				firstDeclarationPathChoice: "corrective_action",
				secondDeclarationPathChoice: "justify",
				secondDeclarationGapCseOpinion: "unfavorable",
			},
		],
		[
			"corrective round 1 then justify round 2 without CSE",
			{
				cseRequired: false,
				firstDeclarationPathChoice: "corrective_action",
				secondDeclarationPathChoice: "justify",
			},
		],
	];

	const NOT_EXPOSED: Array<[string, Partial<Facts>]> = [
		[
			"justify round 1 with a favorable gap opinion",
			{
				firstDeclarationPathChoice: "justify",
				firstDeclarationGapCseOpinion: "favorable",
			},
		],
		[
			"justify round 1 with no gap opinion (only the accuracy opinion is unfavorable)",
			{ firstDeclarationPathChoice: "justify" },
		],
		[
			"justify round 2 with an unfavorable round 1 gap opinion but a favorable round 2 one",
			{
				firstDeclarationPathChoice: "corrective_action",
				secondDeclarationPathChoice: "justify",
				firstDeclarationGapCseOpinion: "unfavorable",
				secondDeclarationGapCseOpinion: "favorable",
			},
		],
		[
			"corrective action round 1, no revision yet, without CSE",
			{ cseRequired: false, firstDeclarationPathChoice: "corrective_action" },
		],
		[
			"joint evaluation round 1 without CSE",
			{ cseRequired: false, firstDeclarationPathChoice: "joint_evaluation" },
		],
		[
			"revised joint evaluation round 2 without CSE",
			{
				cseRequired: false,
				firstDeclarationPathChoice: "corrective_action",
				secondDeclarationPathChoice: "joint_evaluation",
			},
		],
		[
			"revised joint evaluation round 2 with an unfavorable round 2 gap opinion",
			{
				firstDeclarationPathChoice: "corrective_action",
				secondDeclarationPathChoice: "joint_evaluation",
				secondDeclarationGapCseOpinion: "unfavorable",
			},
		],
	];

	it.each(
		EXPOSED,
	)("accepts %s and keeps the démarche closed with a single event", (_label, overrides) => {
		const result = applyAction(closed(overrides), ACTION, rules);

		expect(result).toEqual({
			nextStatus: "demarche_completed",
			events: [{ type: "formal_notice_joint_evaluation_submit" }],
		});
		expect(canApplyAction(closed(overrides), ACTION, rules)).toBe(true);
	});

	it.each(NOT_EXPOSED)("refuses %s", (_label, overrides) => {
		expect(() => applyAction(closed(overrides), ACTION, rules)).toThrow(
			NoMatchingTransitionError,
		);
		expect(canApplyAction(closed(overrides), ACTION, rules)).toBe(false);
	});

	it.each(
		rules.states
			.map((state) => state.id)
			.filter((state) => state !== "demarche_completed"),
	)("refuses an otherwise exposed démarche still in %s", (state) => {
		const facts = {
			...closed(JUSTIFIED_WITH_UNFAVORABLE_GAP_OPINION),
			currentState: state,
		};

		expect(() => applyAction(facts, ACTION, rules)).toThrow(
			NoMatchingTransitionError,
		);
		expect(canApplyAction(facts, ACTION, rules)).toBe(false);
	});
});

describe("canApplyAction — same verdict as applyAction, without throwing", () => {
	const actions = [
		...new Set(rules.transitions.map((transition) => transition.action)),
	];
	const states = rules.states.map((state) => state.id);
	const cases = states.flatMap((state) =>
		actions.flatMap((action) =>
			[true, false].map((cseRequired) => [state, action, cseRequired] as const),
		),
	);

	it.each(
		cases,
	)("agrees with applyAction from %s on %s (cseRequired: %s)", (state, action, cseRequired) => {
		const facts = base(state, {
			cseRequired,
			firstDeclarationPathChoice: "justify",
			secondDeclarationPathChoice: null,
			firstDeclarationGapCseOpinion: "unfavorable",
			action: { path: "justify", stillHasGap: false },
		});
		let applies = true;
		try {
			applyAction(facts, action, rules);
		} catch (error) {
			expect(error).toBeInstanceOf(NoMatchingTransitionError);
			applies = false;
		}

		expect(canApplyAction(facts, action, rules)).toBe(applies);
	});

	it("returns false for an unknown action instead of throwing", () => {
		expect(canApplyAction(base("draft"), "unknown_action", rules)).toBe(false);
	});

	it("returns true when a transition matches", () => {
		expect(
			canApplyAction(
				base("draft", { workforce: 60, gap: 2, hasCse: false }),
				"submit",
				rules,
			),
		).toBe(true);
	});
});

describe("re-transmitting the last deposit of a closed démarche (#5128)", () => {
	function closed(overrides: Partial<Facts> = {}): Facts {
		return {
			...base("demarche_completed"),
			cseRequired: false,
			lastTransmission: "joint_evaluation",
			action: { round: 1, stillHasGap: false },
			...overrides,
		};
	}

	describe("submit_joint_evaluation", () => {
		it("keeps the démarche closed and preserves the round of a round-1 report", () => {
			const result = applyAction(closed(), "submit_joint_evaluation", rules);

			expect(result).toEqual({
				nextStatus: "demarche_completed",
				events: [
					{ type: "joint_evaluation_submit", round: 1 },
					{ type: "demarche_complete" },
				],
			});
		});

		it("preserves the round of a revised report", () => {
			const result = applyAction(
				closed({ action: { round: 2, stillHasGap: false } }),
				"submit_joint_evaluation",
				rules,
			);

			expect(result.nextStatus).toBe("demarche_completed");
			expect(result.events).toEqual([
				{ type: "joint_evaluation_submit", round: 2 },
				{ type: "demarche_complete" },
			]);
		});

		it("refuses the re-transmission when another step is the last transmission", () => {
			expect(() =>
				applyAction(
					closed({ lastTransmission: "cse_opinion" }),
					"submit_joint_evaluation",
					rules,
				),
			).toThrow(NoMatchingTransitionError);
		});

		it("keeps the last report re-transmittable once a CSE has become required", () => {
			const result = applyAction(
				closed({ cseRequired: true }),
				"submit_joint_evaluation",
				rules,
			);

			expect(result.nextStatus).toBe("demarche_completed");
		});
	});

	describe("submit_second_declaration", () => {
		it("reopens the revision choice when the gap persists", () => {
			const result = applyAction(
				closed({
					lastTransmission: "second_declaration",
					action: { round: 2, stillHasGap: true },
				}),
				"submit_second_declaration",
				rules,
			);

			expect(result).toEqual({
				nextStatus: "awaiting_revision_choice",
				events: [
					{ type: "demarche_reopened" },
					{ type: "second_declaration_submit", round: 2 },
				],
			});
		});

		it("keeps the démarche closed when the gap is resolved", () => {
			const result = applyAction(
				closed({
					lastTransmission: "second_declaration",
					action: { round: 2, stillHasGap: false },
				}),
				"submit_second_declaration",
				rules,
			);

			expect(result).toEqual({
				nextStatus: "demarche_completed",
				events: [
					{ type: "second_declaration_submit", round: 2 },
					{ type: "demarche_complete" },
				],
			});
		});

		it("refuses the re-transmission when the report is the last transmission", () => {
			expect(() =>
				applyAction(
					closed({ action: { round: 2, stillHasGap: false } }),
					"submit_second_declaration",
					rules,
				),
			).toThrow(NoMatchingTransitionError);
		});
	});

	describe("choose_compliance_path", () => {
		it("reopens the initial path choice from a round-1 terminal choice", () => {
			const result = applyAction(
				closed({
					lastTransmission: "path_choice_round_1",
					action: { path: "joint_evaluation" },
				}),
				"choose_compliance_path",
				rules,
			);

			expect(result).toEqual({
				nextStatus: "joint_evaluation_chosen",
				events: [
					{ type: "demarche_reopened" },
					{ type: "path_choice", value: "joint_evaluation", round: 1 },
				],
			});
		});

		it("reopens the revision choice from a round-2 terminal choice", () => {
			const result = applyAction(
				closed({
					lastTransmission: "path_choice_round_2",
					action: { path: "joint_evaluation" },
				}),
				"choose_compliance_path",
				rules,
			);

			expect(result).toEqual({
				nextStatus: "revised_joint_evaluation_chosen",
				events: [
					{ type: "demarche_reopened" },
					{ type: "path_choice", value: "joint_evaluation", round: 2 },
				],
			});
		});

		it("refuses a path choice when another step is the last transmission", () => {
			expect(() =>
				applyAction(
					closed({
						lastTransmission: "joint_evaluation",
						action: { path: "justify" },
					}),
					"choose_compliance_path",
					rules,
				),
			).toThrow(NoMatchingTransitionError);
		});
	});
});
