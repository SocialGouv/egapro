export type DeclarationEventType =
	| "submit"
	| "path_choice"
	| "second_declaration_submit"
	| "joint_evaluation_submit"
	| "cse_opinion_submit"
	| "cancel"
	| "demarche_complete"
	| "demarche_reopened"
	| "formal_notice_joint_evaluation_submit";

export type DeclarationStatusEvent = {
	eventType: DeclarationEventType;
	value: string | null;
	round: number | null;
	createdAt: Date;
	actorUserId: string | null;
};

export type TrajectoryEntry = {
	type: DeclarationEventType;
	value: string | null;
	round: number | null;
	at: Date;
	actor: string | null;
};

export function getDeclarationTrajectory(
	events: ReadonlyArray<DeclarationStatusEvent>,
): TrajectoryEntry[] {
	return events
		.slice()
		.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
		.map((e) => ({
			type: e.eventType,
			value: e.value,
			round: e.round,
			at: e.createdAt,
			actor: e.actorUserId,
		}));
}

export function findLastEvent(
	events: ReadonlyArray<DeclarationStatusEvent>,
	predicate: (event: DeclarationStatusEvent) => boolean,
): DeclarationStatusEvent | null {
	let latest: DeclarationStatusEvent | null = null;
	for (const event of events) {
		if (!predicate(event)) continue;
		if (latest === null || event.createdAt > latest.createdAt) {
			latest = event;
		}
	}
	return latest;
}

export function hasEvent(
	events: ReadonlyArray<DeclarationStatusEvent>,
	predicate: (event: DeclarationStatusEvent) => boolean,
): boolean {
	for (const event of events) {
		if (predicate(event)) return true;
	}
	return false;
}

export function getEventTimestamp(
	events: ReadonlyArray<DeclarationStatusEvent>,
	predicate: (event: DeclarationStatusEvent) => boolean,
): Date | null {
	const last = findLastEvent(events, predicate);
	return last ? last.createdAt : null;
}

export function getSubmittedAt(
	events: ReadonlyArray<DeclarationStatusEvent>,
): Date | null {
	return getEventTimestamp(events, (e) => e.eventType === "submit");
}

export function getSecondDeclarationSubmittedAt(
	events: ReadonlyArray<DeclarationStatusEvent>,
): Date | null {
	return getEventTimestamp(
		events,
		(e) => e.eventType === "second_declaration_submit",
	);
}

export function getJointEvaluationSubmittedAt(
	events: ReadonlyArray<DeclarationStatusEvent>,
): Date | null {
	return getEventTimestamp(
		events,
		(e) => e.eventType === "joint_evaluation_submit",
	);
}

export type JointEvaluationTransmissionFacts = {
	fileUploadedAt: Date | null;
	latestSubmitAt: Date | null;
	latestDepartureAt?: Date | null;
};

// A later round can replace the single report row before sending it again.
export function isJointEvaluationFileTransmitted({
	fileUploadedAt,
	latestSubmitAt,
	latestDepartureAt = null,
}: JointEvaluationTransmissionFacts): boolean {
	if (fileUploadedAt === null || latestSubmitAt === null) return false;
	if (fileUploadedAt > latestSubmitAt) return false;
	return latestDepartureAt === null || fileUploadedAt > latestDepartureAt;
}

export function getCseOpinionCompletedAt(
	events: ReadonlyArray<DeclarationStatusEvent>,
): Date | null {
	return getEventTimestamp(events, (e) => e.eventType === "cse_opinion_submit");
}

// A démarche re-opened after its last completion is not "completed" any more:
// the admin funnels and the "terminée le" dates must stop counting it. Read the
// last of the two lifecycle events, a completion winning a timestamp tie (the
// same transaction can re-open and complete again when the new path ends the
// démarche).
export function getDemarcheCompletedAt(
	events: ReadonlyArray<{ eventType: string; createdAt: Date }>,
): Date | null {
	let latest: { eventType: string; createdAt: Date } | null = null;
	for (const event of events) {
		if (
			event.eventType !== "demarche_complete" &&
			event.eventType !== "demarche_reopened"
		) {
			continue;
		}
		if (
			latest === null ||
			event.createdAt > latest.createdAt ||
			(event.createdAt.getTime() === latest.createdAt.getTime() &&
				event.eventType === "demarche_complete")
		) {
			latest = event;
		}
	}
	return latest?.eventType === "demarche_complete" ? latest.createdAt : null;
}

export function getPathChoiceAt(
	events: ReadonlyArray<DeclarationStatusEvent>,
	round: 1 | 2,
): Date | null {
	return getEventTimestamp(
		events,
		(e) => e.eventType === "path_choice" && e.round === round,
	);
}

export const SUBSEQUENT_SUBMISSION_EVENT_TYPES = [
	"second_declaration_submit",
	"joint_evaluation_submit",
	"cse_opinion_submit",
] as const satisfies ReadonlyArray<DeclarationEventType>;

export type SubmissionHistoryEvent = {
	eventType: string;
	round: number | null;
};

export type SubsequentSubmissions = {
	hasSubmittedSecondDeclaration: boolean;
	secondDeclarationSubmissionCount: number;
	hasSubmittedJointEvaluation: boolean;
	hasSubmittedRound1JointEvaluation: boolean;
	hasSubmittedCseOpinion: boolean;
};

export function deriveSubsequentSubmissions(
	events: ReadonlyArray<SubmissionHistoryEvent>,
): SubsequentSubmissions {
	let secondDeclarationSubmissionCount = 0;
	let hasSubmittedJointEvaluation = false;
	let hasSubmittedRound1JointEvaluation = false;
	let hasSubmittedCseOpinion = false;
	for (const event of events) {
		switch (event.eventType) {
			case "second_declaration_submit":
				secondDeclarationSubmissionCount++;
				break;
			case "joint_evaluation_submit":
				hasSubmittedJointEvaluation = true;
				if (event.round === 1) hasSubmittedRound1JointEvaluation = true;
				break;
			case "cse_opinion_submit":
				hasSubmittedCseOpinion = true;
				break;
		}
	}
	return {
		hasSubmittedSecondDeclaration: secondDeclarationSubmissionCount > 0,
		secondDeclarationSubmissionCount,
		hasSubmittedJointEvaluation,
		hasSubmittedRound1JointEvaluation,
		hasSubmittedCseOpinion,
	};
}

export function hasSubmittedSecondDeclaration(
	events: ReadonlyArray<DeclarationStatusEvent>,
): boolean {
	return deriveSubsequentSubmissions(events).hasSubmittedSecondDeclaration;
}

export const LAST_TRANSMISSIONS = [
	"first_declaration",
	"path_choice_round_1",
	"path_choice_round_2",
	"second_declaration",
	"joint_evaluation",
	"cse_opinion",
] as const;

export type LastTransmission = (typeof LAST_TRANSMISSIONS)[number];

export type TransmissionHistoryEvent = {
	eventType: string;
	round: number | null;
	createdAt: Date;
};

// The flow is linear, so the latest event always prevails; precedence only
// breaks a timestamp tie. Loop-back events and the formal-notice flow are not
// transmissions.
const TRANSMISSION_PRECEDENCE: ReadonlyArray<LastTransmission> = [
	"cse_opinion",
	"joint_evaluation",
	"second_declaration",
	"path_choice_round_2",
	"path_choice_round_1",
	"first_declaration",
];

function toTransmission(
	event: TransmissionHistoryEvent,
): LastTransmission | null {
	switch (event.eventType) {
		case "submit":
			return "first_declaration";
		case "path_choice":
			return event.round === 2 ? "path_choice_round_2" : "path_choice_round_1";
		case "second_declaration_submit":
			return "second_declaration";
		case "joint_evaluation_submit":
			return "joint_evaluation";
		case "cse_opinion_submit":
			return "cse_opinion";
		default:
			return null;
	}
}

function precedenceRank(transmission: LastTransmission): number {
	return TRANSMISSION_PRECEDENCE.indexOf(transmission);
}

export function getLastTransmission(
	events: ReadonlyArray<TransmissionHistoryEvent>,
): LastTransmission | null {
	let latest: { at: number; transmission: LastTransmission } | null = null;
	for (const event of events) {
		const transmission = toTransmission(event);
		if (transmission === null) continue;
		const at = event.createdAt.getTime();
		const isLater =
			latest === null ||
			at > latest.at ||
			(at === latest.at &&
				precedenceRank(transmission) < precedenceRank(latest.transmission));
		if (isLater) {
			latest = { at, transmission };
		}
	}
	return latest?.transmission ?? null;
}

export function isLastTransmissionPathChoice(
	lastTransmission: LastTransmission | null,
): boolean {
	return (
		lastTransmission === "path_choice_round_1" ||
		lastTransmission === "path_choice_round_2"
	);
}
