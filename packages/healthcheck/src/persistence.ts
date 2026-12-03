import type { Sql } from "postgres";
import {
	isServiceDown,
	type Probe,
	type ProbeResult,
	type ProbeStatus,
} from "./probes/types.js";

export type ProbeState = {
	status: ProbeStatus;
	consecutiveFailures: number;
};

export type PersistPlan = {
	status: ProbeStatus;
	consecutiveFailures: number;
	changed: boolean;
	closeOpenIncident: boolean;
	openIncident: boolean;
};

/**
 * State read before the update. `changedAt` is when the probe last left its
 * previous status: the start of the outage an alert reports.
 */
export type PreviousProbeState = ProbeState & { changedAt: Date };

export type PersistOutcome = {
	plan: PersistPlan;
	previous: PreviousProbeState | null;
};

export type PersistProbeInput = {
	probe: Probe;
	result: ProbeResult;
	checkedAt: Date;
};

export function planPersist(
	previous: ProbeState | null,
	result: ProbeResult,
): PersistPlan {
	const failing = isServiceDown(result.status);
	const changed = previous === null || previous.status !== result.status;

	return {
		status: result.status,
		consecutiveFailures: failing ? (previous?.consecutiveFailures ?? 0) + 1 : 0,
		changed,
		closeOpenIncident: previous !== null && changed,
		openIncident: previous !== null && changed && failing,
	};
}

export async function persistProbeResult(
	sql: Sql,
	{ probe, result, checkedAt }: PersistProbeInput,
): Promise<PersistOutcome> {
	return sql.begin(async (tx) => {
		const previousRows = await tx<
			{
				status: ProbeStatus;
				consecutiveFailures: number;
				changedAt: Date;
			}[]
		>`
			SELECT status, consecutive_failures AS "consecutiveFailures",
				changed_at AS "changedAt"
			FROM app_health_probe
			WHERE key = ${probe.key}
			FOR UPDATE
		`;
		const previous = previousRows[0] ?? null;
		const plan = planPersist(previous, result);
		const lastError =
			plan.status === "operational" ? null : (result.message ?? null);

		await tx`
			INSERT INTO app_health_probe (
				key, label, criticality, kind, interval_seconds, status,
				latency_ms, checked_at, changed_at, consecutive_failures,
				last_error, next_expected_at, last_success_at, last_failure_at
			)
			VALUES (
				${probe.key}, ${probe.label}, ${probe.criticality}, ${probe.kind},
				${probe.intervalSeconds}, ${plan.status}, ${result.latencyMs},
				${checkedAt}, ${checkedAt},
				${plan.consecutiveFailures}, ${lastError},
				${result.nextExpectedAt ?? null},
				${result.lastSuccessAt ?? null}, ${result.lastFailureAt ?? null}
			)
			ON CONFLICT (key) DO UPDATE SET
				label = EXCLUDED.label,
				criticality = EXCLUDED.criticality,
				kind = EXCLUDED.kind,
				interval_seconds = EXCLUDED.interval_seconds,
				status = EXCLUDED.status,
				latency_ms = EXCLUDED.latency_ms,
				checked_at = EXCLUDED.checked_at,
				changed_at = CASE
					WHEN app_health_probe.status IS DISTINCT FROM EXCLUDED.status
					THEN EXCLUDED.checked_at
					ELSE app_health_probe.changed_at
				END,
				consecutive_failures = EXCLUDED.consecutive_failures,
				last_error = EXCLUDED.last_error,
				next_expected_at = EXCLUDED.next_expected_at,
				last_success_at = COALESCE(
					EXCLUDED.last_success_at,
					app_health_probe.last_success_at
				),
				last_failure_at = COALESCE(
					EXCLUDED.last_failure_at,
					app_health_probe.last_failure_at
				)
		`;

		if (plan.closeOpenIncident) {
			await tx`
				UPDATE app_health_incident
				SET ended_at = ${checkedAt}
				WHERE probe_key = ${probe.key} AND ended_at IS NULL
			`;
		}

		if (plan.openIncident && previous) {
			await tx`
				INSERT INTO app_health_incident (
					id, probe_key, from_status, to_status, started_at, ended_at, last_error
				)
				VALUES (
					${crypto.randomUUID()}, ${probe.key}, ${previous.status},
					${plan.status}, ${checkedAt}, ${null}, ${lastError}
				)
			`;
		}

		return { plan, previous };
	});
}

/**
 * Seeds the in-memory state from the last persisted run, so a restart during an
 * outage neither repeats the threshold alert nor loses the recovery decision.
 */
export async function loadProbeStates(
	sql: Sql,
	states: Map<string, PreviousProbeState>,
): Promise<void> {
	const rows = await sql<
		{
			key: string;
			status: ProbeStatus;
			consecutiveFailures: number;
			changedAt: Date;
		}[]
	>`
		SELECT key, status, consecutive_failures AS "consecutiveFailures",
			changed_at AS "changedAt"
		FROM app_health_probe
	`;

	for (const row of rows) {
		states.set(row.key, {
			status: row.status,
			consecutiveFailures: row.consecutiveFailures,
			changedAt: row.changedAt,
		});
	}
}

/**
 * Drops the rows of probes this worker no longer runs.
 *
 * A probe removed from the code kept its last status forever, so the screen
 * showed a probe that no longer existed as "inconnu" or green — supervision
 * coverage looked wider than it was. The worker owns its rows; incidents fall
 * with the foreign key cascade.
 */
export async function pruneProbeStates(
	sql: Sql,
	keys: readonly string[],
): Promise<void> {
	if (keys.length === 0) return;
	await sql`DELETE FROM app_health_probe WHERE key NOT IN ${sql(keys)}`;
}
