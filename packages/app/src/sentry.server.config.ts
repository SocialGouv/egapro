import * as Sentry from "@sentry/nextjs";
import {
	resolveTracesSampleRate,
	sentryPrivacyOptions,
} from "~/modules/observability";

Sentry.init({
	dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
	release: process.env.NEXT_PUBLIC_SENTRY_RELEASE,
	environment: process.env.NEXT_PUBLIC_EGAPRO_ENV,

	// 10 % of transactions in production, 100 % in dev and preprod unless
	// overridden by SENTRY_TRACES_SAMPLE_RATE (#4772, #5199).
	tracesSampleRate: resolveTracesSampleRate({
		environment: process.env.NEXT_PUBLIC_EGAPRO_ENV,
		override: process.env.SENTRY_TRACES_SAMPLE_RATE,
	}),

	// Enable Sentry whenever a DSN is configured (dev + prod)
	enabled: !!process.env.NEXT_PUBLIC_SENTRY_DSN,

	...sentryPrivacyOptions,
});
