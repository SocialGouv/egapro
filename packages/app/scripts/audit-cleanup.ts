import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Sql } from "postgres";
import postgres from "postgres";
import {
	ADMIN_IMPERSONATION_RETENTION_DAYS,
	AUDIT_RETENTION_DAYS_LONG,
	AUDIT_RETENTION_DAYS_SHORT,
	HEALTH_INCIDENT_RETENTION_DAYS,
	SHORT_RETENTION_CATEGORIES,
} from "~/modules/audit/shared/constants";
import { cleanupErrorDiagnostic } from "./cleanup-error-diagnostic";

/**
 * Audit log cleanup — direct DB access.
 *
 * Replaces the former curl-based CronJob (POST /api/audit/cleanup) so the
 * cleanup runs without going through the HTTP layer. Same CNIL-compliant
 * retention buckets as before, defined in `~/modules/audit/shared/constants`:
 *  - short retention (AUDIT_RETENTION_DAYS_SHORT): categories in
 *    SHORT_RETENTION_CATEGORIES (high-volume access logs containing IP addresses)
 *  - long retention (AUDIT_RETENTION_DAYS_LONG): every other category (security logs)
 *
 * The same job also expires the closed supervision incidents
 * (HEALTH_INCIDENT_RETENTION_DAYS): open incidents are never deleted.
 *
 * The DELETEs are atomic (single transaction). The success self-audit is
 * appended after the transaction commits — a failure writing the audit row
 * must not roll back work we already accomplished. Cleanup failures go
 * through `logFailure`, which inserts outside any transaction so the record
 * survives the rollback.
 *
 * Env vars:
 *  - DATABASE_URL (or POSTGRES_* fallback, same convention as migrate.ts)
 *  - EGAPRO_AUDIT_RETENTION_SHORT_DAYS (optional, default AUDIT_RETENTION_DAYS_SHORT)
 *  - EGAPRO_AUDIT_RETENTION_LONG_DAYS  (optional, default AUDIT_RETENTION_DAYS_LONG)
 *  - EGAPRO_ADMIN_IMPERSONATION_RETENTION_DAYS (optional, default ADMIN_IMPERSONATION_RETENTION_DAYS)
 *  - EGAPRO_HEALTH_INCIDENT_RETENTION_DAYS (optional, default HEALTH_INCIDENT_RETENTION_DAYS)
 *
 * Issue: #3268 (cleanup jobs use direct DB access instead of HTTP endpoints).
 */

type CleanupResult = {
	deletedShort: number;
	deletedLong: number;
	deletedImpersonation: number;
	deletedIncidents: number;
	deletedTotal: number;
};

type RetentionDays = {
	shortRetentionDays: number;
	longRetentionDays: number;
	impersonationRetentionDays: number;
	healthIncidentRetentionDays: number;
};

type RunAuditCleanupArgs = {
	sql: Sql;
	shortRetentionDays: number;
	longRetentionDays: number;
	impersonationRetentionDays?: number;
	healthIncidentRetentionDays?: number;
	now?: Date;
};

const AUDIT_CLEANUP_ACTION = "system.audit_cleanup";
const AUDIT_CLEANUP_CATEGORY = "system";
const AUDIT_CLEANUP_FAILURE_CODE = "AUDIT_CLEANUP_FAILED";

function getDatabaseUrl(): string {
	if (process.env.DATABASE_URL) return process.env.DATABASE_URL;

	const {
		POSTGRES_USER,
		POSTGRES_PASSWORD,
		POSTGRES_HOST,
		POSTGRES_PORT,
		POSTGRES_DB,
		POSTGRES_SSLMODE,
	} = process.env;

	if (POSTGRES_HOST && POSTGRES_DB) {
		const user = encodeURIComponent(POSTGRES_USER ?? "postgres");
		const password = POSTGRES_PASSWORD
			? `:${encodeURIComponent(POSTGRES_PASSWORD)}`
			: "";
		const port = POSTGRES_PORT ?? "5432";
		const sslmode = POSTGRES_SSLMODE ? `?sslmode=${POSTGRES_SSLMODE}` : "";
		return `postgresql://${user}${password}@${POSTGRES_HOST}:${port}/${POSTGRES_DB}${sslmode}`;
	}

	throw new Error("DATABASE_URL or POSTGRES_HOST+POSTGRES_DB must be set");
}

function subtractDays(ref: Date, days: number): Date {
	const result = new Date(ref);
	result.setUTCDate(result.getUTCDate() - days);
	return result;
}

function toPositiveInt(raw: string | undefined, fallback: number): number {
	if (raw === undefined || raw === null || raw === "") return fallback;
	const n = Number(raw);
	if (!Number.isFinite(n) || !Number.isInteger(n) || n <= 0) {
		throw new Error(
			`Invalid retention value: "${raw}". Expected a positive integer.`,
		);
	}
	return n;
}

export function resolveRetentionDays(
	environment: Readonly<Record<string, string | undefined>>,
): RetentionDays {
	return {
		shortRetentionDays: toPositiveInt(
			environment.EGAPRO_AUDIT_RETENTION_SHORT_DAYS,
			AUDIT_RETENTION_DAYS_SHORT,
		),
		longRetentionDays: toPositiveInt(
			environment.EGAPRO_AUDIT_RETENTION_LONG_DAYS,
			AUDIT_RETENTION_DAYS_LONG,
		),
		impersonationRetentionDays: toPositiveInt(
			environment.EGAPRO_ADMIN_IMPERSONATION_RETENTION_DAYS,
			ADMIN_IMPERSONATION_RETENTION_DAYS,
		),
		healthIncidentRetentionDays: toPositiveInt(
			environment.EGAPRO_HEALTH_INCIDENT_RETENTION_DAYS,
			HEALTH_INCIDENT_RETENTION_DAYS,
		),
	};
}

/**
 * Core cleanup routine. Exported so the integration test can drive it against
 * an ephemeral `postgres` client without spawning a child process.
 */
export async function runAuditCleanup({
	sql,
	shortRetentionDays,
	longRetentionDays,
	impersonationRetentionDays = ADMIN_IMPERSONATION_RETENTION_DAYS,
	healthIncidentRetentionDays = HEALTH_INCIDENT_RETENTION_DAYS,
	now = new Date(),
}: RunAuditCleanupArgs): Promise<CleanupResult> {
	const shortThreshold = subtractDays(now, shortRetentionDays);
	const longThreshold = subtractDays(now, longRetentionDays);
	const impersonationThreshold = subtractDays(now, impersonationRetentionDays);
	const incidentThreshold = subtractDays(now, healthIncidentRetentionDays);

	const shortRetentionCategories = [...SHORT_RETENTION_CATEGORIES];

	const summary = await sql.begin(async (tx) => {
		const shortResult = await tx`
			DELETE FROM audit.action_log
			WHERE category = ANY(${shortRetentionCategories})
			AND created_at < ${shortThreshold}
		`;
		const longResult = await tx`
			DELETE FROM audit.action_log
			WHERE category <> ALL(${shortRetentionCategories})
			AND created_at < ${longThreshold}
		`;
		const impersonationResult = await tx`
			DELETE FROM app_admin_impersonation_event
			WHERE started_at < ${impersonationThreshold}
		`;
		// Only closed incidents expire: an outage that never recovered stays
		// visible on the screen until it does.
		const incidentsResult = await tx`
			DELETE FROM app_health_incident
			WHERE ended_at IS NOT NULL
			AND ended_at < ${incidentThreshold}
		`;

		const deletedShort = Number(shortResult.count ?? 0);
		const deletedLong = Number(longResult.count ?? 0);
		const deletedImpersonation = Number(impersonationResult.count ?? 0);
		const deletedIncidents = Number(incidentsResult.count ?? 0);
		return {
			deletedShort,
			deletedLong,
			deletedImpersonation,
			deletedIncidents,
			deletedTotal:
				deletedShort + deletedLong + deletedImpersonation + deletedIncidents,
		};
	});

	// Self-audit runs OUTSIDE the transaction so a failure to record the
	// audit row (constraint violation, disk full, etc.) cannot roll back
	// cleanup work that has already been committed. We still log success
	// via an INSERT so the cleanup cron is visible in `audit.action_log`.
	// `created_at` is NOT NULL with no SQL-level default — the drizzle
	// schema supplies `$defaultFn(() => new Date())` at the ORM layer,
	// which the raw SQL path has to replicate explicitly.
	try {
		await sql`
			INSERT INTO audit.action_log (id, created_at, action, category, status, metadata)
			VALUES (
				${crypto.randomUUID()},
				${new Date()},
				${AUDIT_CLEANUP_ACTION},
				${AUDIT_CLEANUP_CATEGORY},
				'success',
				${sql.json({
					deletedShort: summary.deletedShort,
					deletedLong: summary.deletedLong,
					deletedImpersonation: summary.deletedImpersonation,
					deletedIncidents: summary.deletedIncidents,
					deletedTotal: summary.deletedTotal,
					shortRetentionDays,
					longRetentionDays,
					impersonationRetentionDays,
					healthIncidentRetentionDays,
				})}
			)
		`;
	} catch {
		console.error("[audit-cleanup] Self-audit insert failed");
	}

	return summary;
}

// The original exception can contain identifiers or deleted data: never persist it.
export async function logAuditCleanupFailure(
	sql: Sql,
	_error: unknown,
): Promise<void> {
	try {
		await sql`
			INSERT INTO audit.action_log (id, created_at, action, category, status, error_message)
			VALUES (
				${crypto.randomUUID()},
				${new Date()},
				${AUDIT_CLEANUP_ACTION},
				${AUDIT_CLEANUP_CATEGORY},
				'failure',
				${AUDIT_CLEANUP_FAILURE_CODE}
			)
		`;
	} catch {
		console.error("[audit-cleanup] Failed to record failure in audit log");
	}
}

const isMain = ((): boolean => {
	const entry = process.argv[1];
	if (!entry) return false;
	// `realpathSync` resolves symlinks — needed because pnpm's content-
	// addressable store or Docker bind-mounts may hand Node a symlink path
	// that doesn't match `import.meta.url`'s canonicalized form.
	try {
		return fileURLToPath(import.meta.url) === realpathSync(entry);
	} catch {
		return false;
	}
})();

if (isMain) {
	const {
		shortRetentionDays,
		longRetentionDays,
		impersonationRetentionDays,
		healthIncidentRetentionDays,
	} = resolveRetentionDays(process.env);

	const sql = postgres(getDatabaseUrl(), { max: 1 });

	try {
		const result = await runAuditCleanup({
			sql,
			shortRetentionDays,
			longRetentionDays,
			impersonationRetentionDays,
			healthIncidentRetentionDays,
		});
		console.log(
			`[audit-cleanup] Success — deletedShort=${result.deletedShort} deletedLong=${result.deletedLong} deletedImpersonation=${result.deletedImpersonation} deletedIncidents=${result.deletedIncidents} deletedTotal=${result.deletedTotal}`,
		);
		await sql.end();
		process.exit(0);
	} catch (error) {
		console.error(
			"[audit-cleanup] Failed:",
			AUDIT_CLEANUP_FAILURE_CODE,
			cleanupErrorDiagnostic(error),
		);
		await logAuditCleanupFailure(sql, error);
		await sql.end();
		process.exit(1);
	}
}
