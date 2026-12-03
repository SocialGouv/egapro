import { describe, expect, it, vi } from "vitest";

import type { NotificationQueue } from "../notify/delivery.js";
import type { ProbeNotification } from "../notify/policy.js";
import type { Probe, ProbeResult } from "../probes/types.js";
import { createResultHandler, type ProbeStates } from "../resultHandler.js";

const NOW = new Date("2026-11-19T10:00:00.000Z");

const probe: Probe = {
	key: "postgres-app",
	label: "PostgreSQL (application)",
	criticality: "critical",
	kind: "internal",
	intervalSeconds: 60,
	timeoutMs: 5000,
	probe: async () => ({ status: "operational", latencyMs: 1 }),
};

const healthy: ProbeResult = { status: "operational", latencyMs: 4 };
const down: ProbeResult = {
	status: "unavailable",
	latencyMs: 5000,
	message: "connexion refusée",
};

function queue(): NotificationQueue & {
	enqueue: ReturnType<typeof vi.fn>;
	sent: ProbeNotification[];
} {
	const sent: ProbeNotification[] = [];
	return {
		sent,
		enqueue: vi.fn(async (notification: ProbeNotification) => {
			sent.push(notification);
		}),
	};
}

function handler({
	states = new Map() as ProbeStates,
	enqueue = queue(),
	persist = vi.fn(async () => {}),
	onPersistError,
}: {
	states?: ProbeStates;
	enqueue?: ReturnType<typeof queue>;
	persist?: ReturnType<typeof vi.fn>;
	onPersistError?: (probe: Probe, error: unknown) => void;
} = {}) {
	return {
		enqueue,
		persist,
		states,
		handle: createResultHandler({
			states,
			notifications: enqueue,
			persist: persist as unknown as (
				probe: Probe,
				result: ProbeResult,
				checkedAt: Date,
			) => Promise<void>,
			onPersistError,
			alertAfterFailures: 3,
		}),
	};
}

describe("createResultHandler", () => {
	it("alerts on the threshold run even when the write fails", async () => {
		const { handle, enqueue, persist } = handler({
			persist: vi.fn(async () => {
				throw new Error("connect ECONNREFUSED 10.0.0.5:5432");
			}),
		});

		// The database outage starts: each write throws, the counter must still
		// reach the threshold and the alert must still leave.
		await handle(probe, down, NOW);
		await handle(probe, down, NOW);
		await handle(probe, down, NOW);

		expect(persist).toHaveBeenCalledTimes(3);
		expect(enqueue.sent).toHaveLength(1);
		expect(enqueue.sent[0]).toMatchObject({
			kind: "alert",
			status: "unavailable",
			consecutiveFailures: 3,
		});
	});

	it("keeps the counter in memory while the writes keep failing", async () => {
		const onPersistError = vi.fn();
		const { handle, enqueue } = handler({
			persist: vi.fn(async () => {
				throw new Error("base coupée");
			}),
			onPersistError,
		});

		await handle(probe, healthy, NOW);
		await handle(probe, down, NOW);
		await handle(probe, down, NOW);
		await handle(probe, down, NOW);

		expect(enqueue.sent.map((notification) => notification.kind)).toEqual([
			"alert",
		]);
		// A recovered probe: the recovery is sent although nothing was stored.
		await handle(probe, healthy, NOW);
		expect(enqueue.sent.map((notification) => notification.kind)).toEqual([
			"alert",
			"recovery",
		]);
		expect(onPersistError).toHaveBeenCalledTimes(5);
	});

	it("seeds its decision from the state loaded at startup", async () => {
		const states: ProbeStates = new Map([
			[
				probe.key,
				{
					status: "unavailable" as const,
					consecutiveFailures: 3,
					changedAt: new Date("2026-11-19T09:55:00.000Z"),
				},
			],
		]);
		const { handle, enqueue } = handler({ states });

		// Already alerted before the restart: no duplicate.
		await handle(probe, down, NOW);
		expect(enqueue.sent).toHaveLength(0);

		await handle(probe, healthy, NOW);
		expect(enqueue.sent[0]).toMatchObject({
			kind: "recovery",
			statusSince: new Date("2026-11-19T09:55:00.000Z"),
		});
	});

	it("writes after the notification, so a slow or failing write cannot delay it", async () => {
		const order: string[] = [];
		const { handle } = handler({
			enqueue: {
				sent: [],
				enqueue: vi.fn(async () => {
					order.push("notify");
				}),
			},
			persist: vi.fn(async () => {
				order.push("persist");
			}),
		});

		await handle(probe, down, NOW);
		await handle(probe, down, NOW);
		await handle(probe, down, NOW);

		expect(order).toEqual(["persist", "persist", "notify", "persist"]);
	});
});
