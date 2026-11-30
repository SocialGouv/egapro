const TRACES_SAMPLE_RATE_IN_PRODUCTION = 0.1;
const TRACES_SAMPLE_RATE_BY_ENVIRONMENT: Record<string, number> = {
	dev: 1,
	preprod: 1,
	prod: TRACES_SAMPLE_RATE_IN_PRODUCTION,
};

/**
 * Resolves `tracesSampleRate` from the deployment environment, with an optional
 * server-side override (`SENTRY_TRACES_SAMPLE_RATE`).
 *
 * An unknown or missing environment must never reopen full sampling: the three
 * Sentry init files run before environment validation and Sentry's own
 * guidance is to sample traces well below errors, so the production rate is
 * the fallback. An invalid or out-of-range override falls back to that default
 * rather than throwing — a typo in a ConfigMap must not take the process down.
 *
 * The browser bundle gets `NEXT_PUBLIC_EGAPRO_ENV` inlined by Next.js and
 * ignores the server-only override; the server and edge runtimes pass both.
 */
export function resolveTracesSampleRate({
	environment,
	override,
}: {
	environment?: string;
	override?: string;
}): number {
	const parsed =
		override === undefined || override.trim() === ""
			? Number.NaN
			: Number(override);
	if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) return parsed;

	const byEnvironment =
		environment === undefined
			? undefined
			: TRACES_SAMPLE_RATE_BY_ENVIRONMENT[environment];

	return byEnvironment ?? TRACES_SAMPLE_RATE_IN_PRODUCTION;
}
