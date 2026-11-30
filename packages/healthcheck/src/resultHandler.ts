import type { NotificationQueue } from "./notify/delivery.js";
import { decideNotification } from "./notify/policy.js";
import { type PreviousProbeState, planPersist } from "./persistence.js";
import type { Probe, ProbeResult } from "./probes/types.js";

/** Last known state of each probe, kept in memory for the process lifetime. */
export type ProbeStates = Map<string, PreviousProbeState>;

export type ResultHandlerOptions = {
	states: ProbeStates;
	notifications: NotificationQueue | null;
	persist(probe: Probe, result: ProbeResult, checkedAt: Date): Promise<void>;
	onPersistError?(probe: Probe, error: unknown): void;
	alertAfterFailures: number;
};

/**
 * Handles one probe result.
 *
 * The alert is decided from the in-memory state and sent **before** the write.
 * Persisting first made PostgreSQL an alerting dependency: during a database
 * outage every write threw, the scheduler routed to `onError`, and no alert
 * ever left for any probe — the exact outage the runbook calls the most
 * serious one. The state lives in memory, so the anti-flapping counter and the
 * recovery decision keep working while the database is down; the write is
 * best-effort and its failure is logged, never turned into a lost alert.
 */
export function createResultHandler({
	states,
	notifications,
	persist,
	onPersistError,
	alertAfterFailures,
}: ResultHandlerOptions): (
	probe: Probe,
	result: ProbeResult,
	checkedAt: Date,
) => Promise<void> {
	return async (probe, result, checkedAt) => {
		const previous = states.get(probe.key) ?? null;
		const plan = planPersist(previous, result);

		states.set(probe.key, {
			status: plan.status,
			consecutiveFailures: plan.consecutiveFailures,
			changedAt: plan.changed ? checkedAt : (previous?.changedAt ?? checkedAt),
		});

		if (notifications) {
			const notification = decideNotification({
				probe,
				status: plan.status,
				consecutiveFailures: plan.consecutiveFailures,
				latencyMs: result.latencyMs,
				message: result.message,
				nextExpectedAt: result.nextExpectedAt,
				checkedAt,
				// The outage start, not the last check: a recovery reports how
				// long it was down, and the threshold alert reports the same.
				statusSince:
					previous && previous.status !== "operational"
						? previous.changedAt
						: checkedAt,
				previous,
				alertAfterFailures,
			});
			if (notification) await notifications.enqueue(notification);
		}

		try {
			await persist(probe, result, checkedAt);
		} catch (error) {
			onPersistError?.(probe, error);
		}
	};
}
