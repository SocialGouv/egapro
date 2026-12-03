/**
 * Integration test for `scripts/audit-cleanup.ts` — runs against the real
 * Postgres container booted by `src/test/integration-setup.ts`.
 *
 * Why this exists as an integration test:
 *  The script bypasses the app's drizzle schema and runs raw SQL through the
 *  `postgres` driver. Only a real database can catch driver-level issues such
 *  as the `Date` → `sql\`\`` regression that previously broke the TypeScript
 *  cleanup implementation (see PR #3190). This test locks the behavior in for
 *  the direct-DB CronJob refactor (issue #3268).
 */

import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
// The script is a standalone CLI entry — we import its exported core
// routine and drive it with our own `sql` client so we never spawn `node`
// from within Vitest.
import {
	logAuditCleanupFailure,
	runAuditCleanup,
} from "#scripts/audit-cleanup";
import { env } from "~/env.js";

const ADMIN_ID = "audit-cleanup-impersonation-admin";
const SIREN = "476800001";

describe("audit-cleanup.mjs (integration)", () => {
	// Definite-assignment assertion — initialized synchronously in `beforeAll`.
	// If `beforeAll` throws, vitest skips the tests and reports the original
	// error; any afterAll failure from an undefined `sql` is suppressed below.
	let sql!: ReturnType<typeof postgres>;

	beforeAll(async () => {
		// DATABASE_URL is populated by `integration-setup.ts` before this file
		// loads — env.js reads it from the same source.
		sql = postgres(env.DATABASE_URL, { max: 1 });
		await sql`
			INSERT INTO app_user (id, email, is_admin)
			VALUES (${ADMIN_ID}, 'audit-cleanup-admin@example.fr', true)
		`;
		await sql`
			INSERT INTO app_company (siren, name)
			VALUES (${SIREN}, 'Société Démo')
		`;
	});

	afterAll(async () => {
		if (!sql) return;
		await sql`DELETE FROM app_admin_impersonation_event WHERE admin_user_id = ${ADMIN_ID}`;
		await sql`DELETE FROM audit.action_log`;
		await sql`DELETE FROM app_health_incident WHERE probe_key LIKE 'audit-cleanup-test-%'`;
		await sql`DELETE FROM app_health_probe WHERE key LIKE 'audit-cleanup-test-%'`;
		await sql`DELETE FROM app_company WHERE siren = ${SIREN}`;
		await sql`DELETE FROM app_user WHERE id = ${ADMIN_ID}`;
		await sql.end();
	});

	beforeEach(async () => {
		await sql`DELETE FROM app_admin_impersonation_event WHERE admin_user_id = ${ADMIN_ID}`;
		await sql`DELETE FROM audit.action_log`;
		await sql`DELETE FROM app_health_incident WHERE probe_key LIKE 'audit-cleanup-test-%'`;
		await sql`DELETE FROM app_health_probe WHERE key LIKE 'audit-cleanup-test-%'`;
	});

	async function insertImpersonation(startedAt: Date, stoppedAt?: Date) {
		await sql`
			INSERT INTO app_admin_impersonation_event (
				id, admin_user_id, siren, started_at, stopped_at
			)
			VALUES (
				${crypto.randomUUID()}, ${ADMIN_ID}, ${SIREN},
				${startedAt}, ${stoppedAt ?? null}
			)
		`;
	}

	async function insertIncident(key: string, endedAt: Date | null) {
		await sql`
			INSERT INTO app_health_probe (
				key, label, criticality, kind, status, checked_at, changed_at
			)
			VALUES (
				${key}, 'Sonde de test', 'low', 'internal', 'operational',
				now(), now()
			)
			ON CONFLICT (key) DO NOTHING
		`;
		await sql`
			INSERT INTO app_health_incident (
				id, probe_key, from_status, to_status, started_at, ended_at
			)
			VALUES (
				${crypto.randomUUID()}, ${key}, 'operational', 'unavailable',
				${new Date("2024-01-01T00:00:00Z")}, ${endedAt}
			)
		`;
	}

	async function insertRow(row: {
		createdAt: Date;
		category: string;
		action: string;
	}) {
		await sql`
			INSERT INTO audit.action_log (id, action, category, status, created_at)
			VALUES (
				${crypto.randomUUID()},
				${row.action},
				${row.category},
				'success',
				${row.createdAt}
			)
		`;
	}

	async function countRows(): Promise<number> {
		const result = await sql<[{ count: string }]>`
			SELECT COUNT(*)::text AS count FROM audit.action_log
		`;
		return Number(result[0]?.count ?? 0);
	}

	async function countWhere(value: string): Promise<number> {
		const result = await sql<[{ count: string }]>`
			SELECT COUNT(*)::text AS count
			FROM audit.action_log
			WHERE action = ${value}
		`;
		return Number(result[0]?.count ?? 0);
	}

	it("records a success self-audit even on an empty table", async () => {
		const result = await runAuditCleanup({
			sql,
			shortRetentionDays: 180,
			longRetentionDays: 365,
		});

		expect(result).toEqual({
			deletedShort: 0,
			deletedLong: 0,
			deletedImpersonation: 0,
			deletedIncidents: 0,
			deletedTotal: 0,
		});
		expect(await countWhere("system.audit_cleanup")).toBe(1);
	});

	it("deletes read_sensitive rows older than the short retention", async () => {
		const now = new Date("2026-01-01T00:00:00Z");
		// 200 d old → above the 180 d threshold → deleted
		await insertRow({
			createdAt: new Date("2025-06-15T00:00:00Z"),
			category: "read_sensitive",
			action: "profile.read",
		});
		// 100 d old → below the 180 d threshold → kept
		await insertRow({
			createdAt: new Date("2025-09-23T00:00:00Z"),
			category: "read_sensitive",
			action: "profile.read",
		});

		const result = await runAuditCleanup({
			sql,
			shortRetentionDays: 180,
			longRetentionDays: 365,
			now,
		});

		expect(result.deletedShort).toBe(1);
		expect(result.deletedLong).toBe(0);
		// Remaining rows: the kept read_sensitive row + the self-audit entry.
		expect(await countRows()).toBe(2);
	});

	it("deletes public_search rows older than the short retention (bucket contains multiple categories)", async () => {
		const now = new Date("2026-01-01T00:00:00Z");
		await insertRow({
			createdAt: new Date("2025-06-15T00:00:00Z"),
			category: "public_search",
			action: "public_referents.search",
		});
		await insertRow({
			createdAt: new Date("2025-09-23T00:00:00Z"),
			category: "public_search",
			action: "public_referents.search",
		});

		const result = await runAuditCleanup({
			sql,
			shortRetentionDays: 180,
			longRetentionDays: 365,
			now,
		});

		expect(result.deletedShort).toBe(1);
		expect(result.deletedLong).toBe(0);
	});

	it("deletes non-short-retention rows older than the long retention", async () => {
		const now = new Date("2026-01-01T00:00:00Z");
		// 400 d old → above the 365 d threshold → deleted
		await insertRow({
			createdAt: new Date("2024-11-27T00:00:00Z"),
			category: "auth",
			action: "auth.login",
		});
		// 300 d old → below the 365 d threshold → kept
		await insertRow({
			createdAt: new Date("2025-03-07T00:00:00Z"),
			category: "mutation",
			action: "declaration.submit",
		});

		const result = await runAuditCleanup({
			sql,
			shortRetentionDays: 180,
			longRetentionDays: 365,
			now,
		});

		expect(result.deletedShort).toBe(0);
		expect(result.deletedLong).toBe(1);
	});

	it("applies short and long retention independently in a single run", async () => {
		const now = new Date("2026-01-01T00:00:00Z");
		await insertRow({
			createdAt: new Date("2025-06-15T00:00:00Z"),
			category: "read_sensitive",
			action: "profile.read",
		});
		await insertRow({
			createdAt: new Date("2025-06-15T00:00:00Z"),
			category: "mutation",
			action: "declaration.submit",
		});
		await insertRow({
			createdAt: new Date("2024-11-27T00:00:00Z"),
			category: "mutation",
			action: "declaration.submit",
		});
		await insertRow({
			createdAt: new Date("2025-09-23T00:00:00Z"),
			category: "auth",
			action: "auth.login",
		});

		const result = await runAuditCleanup({
			sql,
			shortRetentionDays: 180,
			longRetentionDays: 365,
			now,
		});

		expect(result).toEqual({
			deletedShort: 1,
			deletedLong: 1,
			deletedImpersonation: 0,
			deletedIncidents: 0,
			deletedTotal: 2,
		});
	});

	it("deletes impersonation events strictly before the 365-day boundary", async () => {
		const now = new Date("2026-01-01T00:00:00Z");
		await insertImpersonation(new Date("2024-12-31T23:59:59Z"));
		await insertImpersonation(new Date("2025-01-01T00:00:00Z"));
		await insertImpersonation(new Date("2025-01-02T00:00:00Z"), now);

		const result = await runAuditCleanup({
			sql,
			shortRetentionDays: 180,
			longRetentionDays: 365,
			now,
		});

		expect(result.deletedImpersonation).toBe(1);
		expect(result.deletedTotal).toBe(1);
		const remaining = await sql<[{ started_at: Date }, { started_at: Date }]>`
			SELECT started_at FROM app_admin_impersonation_event
			WHERE admin_user_id = ${ADMIN_ID}
			ORDER BY started_at
		`;
		expect(remaining.map((row) => row.started_at.toISOString())).toEqual([
			"2025-01-01T00:00:00.000Z",
			"2025-01-02T00:00:00.000Z",
		]);
	});

	it("uses a dedicated impersonation retention override", async () => {
		const now = new Date("2026-01-01T00:00:00Z");
		await insertImpersonation(new Date("2025-11-22T00:00:00Z"));
		await insertImpersonation(new Date("2025-12-12T00:00:00Z"));

		const result = await runAuditCleanup({
			sql,
			shortRetentionDays: 180,
			longRetentionDays: 365,
			impersonationRetentionDays: 30,
			now,
		});

		expect(result.deletedImpersonation).toBe(1);
		const remaining = await sql<[{ started_at: Date }]>`
			SELECT started_at FROM app_admin_impersonation_event
			WHERE admin_user_id = ${ADMIN_ID}
		`;
		expect(remaining[0]?.started_at.toISOString()).toBe(
			"2025-12-12T00:00:00.000Z",
		);
	});

	it("expires closed supervision incidents and keeps open ones", async () => {
		const now = new Date("2026-01-01T00:00:00Z");
		// Closed more than 365 d ago → deleted.
		await insertIncident(
			"audit-cleanup-test-old",
			new Date("2024-06-01T00:00:00Z"),
		);
		// Closed recently → kept.
		await insertIncident(
			"audit-cleanup-test-recent",
			new Date("2025-12-01T00:00:00Z"),
		);
		// Never recovered → kept, whatever its age.
		await insertIncident("audit-cleanup-test-open", null);

		const result = await runAuditCleanup({
			sql,
			shortRetentionDays: 180,
			longRetentionDays: 365,
			now,
		});

		expect(result.deletedIncidents).toBe(1);
		const remaining = await sql<[{ probe_key: string }]>`
			SELECT probe_key FROM app_health_incident
			WHERE probe_key LIKE 'audit-cleanup-test-%'
			ORDER BY probe_key
		`;
		expect(remaining.map((row) => row.probe_key)).toEqual([
			"audit-cleanup-test-open",
			"audit-cleanup-test-recent",
		]);
	});

	it("rolls back audit deletions when the impersonation deletion fails", async () => {
		const now = new Date("2026-01-01T00:00:00Z");
		await insertRow({
			createdAt: new Date("2020-01-01T00:00:00Z"),
			category: "read_sensitive",
			action: "profile.read",
		});
		await insertImpersonation(new Date("2020-01-01T00:00:00Z"));
		await sql`
			CREATE FUNCTION audit_cleanup_fail_impersonation_delete()
			RETURNS trigger LANGUAGE plpgsql AS $$
			BEGIN
				RAISE EXCEPTION 'simulated impersonation deletion failure';
			END;
			$$
		`;
		await sql`
			CREATE TRIGGER audit_cleanup_fail_impersonation_delete
			BEFORE DELETE ON app_admin_impersonation_event
			FOR EACH STATEMENT
			EXECUTE FUNCTION audit_cleanup_fail_impersonation_delete()
		`;

		try {
			await expect(
				runAuditCleanup({
					sql,
					shortRetentionDays: 180,
					longRetentionDays: 365,
					now,
				}),
			).rejects.toThrow("simulated impersonation deletion failure");
			expect(await countWhere("profile.read")).toBe(1);
			expect(await countWhere("system.audit_cleanup")).toBe(0);
		} finally {
			await sql`
				DROP TRIGGER audit_cleanup_fail_impersonation_delete
				ON app_admin_impersonation_event
			`;
			await sql`DROP FUNCTION audit_cleanup_fail_impersonation_delete()`;
		}
	});

	it("writes a self-audit entry with the deletion counts in metadata", async () => {
		const now = new Date("2026-01-01T00:00:00Z");
		await insertRow({
			createdAt: new Date("2025-06-15T00:00:00Z"),
			category: "read_sensitive",
			action: "profile.read",
		});
		await insertRow({
			createdAt: new Date("2024-11-27T00:00:00Z"),
			category: "mutation",
			action: "declaration.submit",
		});
		await insertImpersonation(new Date("2024-11-27T00:00:00Z"));

		await runAuditCleanup({
			sql,
			shortRetentionDays: 180,
			longRetentionDays: 365,
			now,
		});

		const selfAudit = await sql<
			[{ status: string; metadata: Record<string, unknown> }]
		>`
			SELECT status, metadata FROM audit.action_log
			WHERE action = 'system.audit_cleanup'
			ORDER BY created_at DESC
			LIMIT 1
		`;
		expect(selfAudit[0]?.status).toBe("success");
		expect(selfAudit[0]?.metadata).toEqual({
			deletedShort: 1,
			deletedLong: 1,
			deletedImpersonation: 1,
			deletedIncidents: 0,
			deletedTotal: 3,
			shortRetentionDays: 180,
			longRetentionDays: 365,
			impersonationRetentionDays: 365,
			healthIncidentRetentionDays: 365,
		});
	});

	it("records only a stable code after a cleanup failure", async () => {
		await logAuditCleanupFailure(
			sql,
			new Error("contact: personne@example.fr, IP: 192.0.2.1"),
		);

		const rows = await sql<
			{
				action: string;
				category: string;
				status: string;
				error_message: string | null;
				metadata: Record<string, unknown> | null;
				created_at: Date;
			}[]
		>`
			SELECT action, category, status, error_message, metadata, created_at
			FROM audit.action_log WHERE action = 'system.audit_cleanup'
		`;
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({
			action: "system.audit_cleanup",
			category: "system",
			status: "failure",
			error_message: "AUDIT_CLEANUP_FAILED",
			metadata: null,
		});
		expect(rows[0]?.created_at).toBeInstanceOf(Date);
	});

	it("executes a Date-based predicate without driver errors (regression guard)", async () => {
		// Sanity check: the driver must accept a Date bind param. A previous
		// TS revision used `sql\`... < ${date}\`` which crashed postgres-js
		// with `TypeError: The "string" argument must be of type string`.
		await insertRow({
			createdAt: new Date("2020-01-01T00:00:00Z"),
			category: "read_sensitive",
			action: "profile.read",
		});

		await expect(
			runAuditCleanup({
				sql,
				shortRetentionDays: 1,
				longRetentionDays: 1,
			}),
		).resolves.toBeDefined();
	});
});
