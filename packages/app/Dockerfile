# syntax=docker/dockerfile:1.7

ARG PNPM_VERSION=10.8.1

# Builder stage: install deps + build Next.js (standalone)
# Exact tag + digest, bumped by Dependabot (docker ecosystem). The global fetch()
# runs on the undici Node embeds: never pick a Node build shipping undici below
# 7.29.1 (26.14.0 ships 8.12.4).
FROM node:26.14.0-alpine@sha256:0b8e30cad39525bc7475b098af04fae90f37a981945a51bc129288087ec9129f AS builder

WORKDIR /app

# Node 25+ no longer bundles corepack: install the pinned pnpm with npm. The
# ARG is redeclared because a pre-FROM ARG is not visible inside a stage.
ARG PNPM_VERSION
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH

RUN npm install -g "pnpm@${PNPM_VERSION}"

# Copy minimal files first for better layer caching
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
# pnpm-workspace.yaml `patchedDependencies` points here; `pnpm install` fails without it.
COPY patches/ ./patches/
COPY packages/app/package.json ./packages/app/
COPY packages/notifications/package.json ./packages/notifications/
COPY packages/healthcheck/package.json ./packages/healthcheck/
COPY packages/suit-transport/package.json ./packages/suit-transport/

# Install both the app (Next.js build) and the notifications worker
# subtree. Both packages are leaves of the workspace graph; listing them
# explicitly is enough.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --filter app --filter notifications --filter healthcheck --filter suit-transport --frozen-lockfile --store-dir=/pnpm/store

# Copy source code (after install to maximize cache hits)
COPY packages/app/ ./packages/app/
COPY packages/notifications/ ./packages/notifications/
COPY packages/healthcheck/ ./packages/healthcheck/
COPY packages/suit-transport/ ./packages/suit-transport/

# Build-time env handling
ENV HUSKY=0
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
# Avoid failing the image build because runtime env vars are not provided at build time.
ENV SKIP_ENV_VALIDATION=1

# Build-time args for NEXT_PUBLIC_* variables (inlined by Next.js at build time)
ARG NEXT_PUBLIC_EGAPRO_ENV
ENV NEXT_PUBLIC_EGAPRO_ENV=$NEXT_PUBLIC_EGAPRO_ENV
ARG NEXT_PUBLIC_DEV_FILL_ENABLED
ENV NEXT_PUBLIC_DEV_FILL_ENABLED=$NEXT_PUBLIC_DEV_FILL_ENABLED
ARG NEXT_PUBLIC_SENTRY_DSN
ENV NEXT_PUBLIC_SENTRY_DSN=$NEXT_PUBLIC_SENTRY_DSN
ARG NEXT_PUBLIC_MATOMO_URL
ENV NEXT_PUBLIC_MATOMO_URL=$NEXT_PUBLIC_MATOMO_URL
ARG NEXT_PUBLIC_MATOMO_SITE_ID
ENV NEXT_PUBLIC_MATOMO_SITE_ID=$NEXT_PUBLIC_MATOMO_SITE_ID

# The shared SUIT transport must exist before either consumer compiles: the app
# imports it by package name (resolved through its dist), and the healthcheck
# worker's own build imports the same package.
RUN pnpm --filter suit-transport build

# Compile the notifications worker / publisher TypeScript sources to dist/
# BEFORE the Next.js build. The app's runtime dynamic import
# `await import("notifications/publisher")` resolves to ./dist/publisher.js
# via package.json exports, so the dist must exist when Next.js starts.
RUN pnpm --filter notifications build
RUN pnpm --filter healthcheck build

# Bundle the standalone maintenance scripts for the minimal production image.
# Their sources are TypeScript and some of them import shared modules from src/;
# bundling keeps that single source of truth without shipping tsx or the app
# source tree. Output stays .mjs so Node reads it as ESM whatever package.json
# the runner ends up with, and lands in scripts/ so that import.meta.url-relative
# paths (migrate reads ../drizzle) resolve exactly as they did before.
RUN pnpm --filter app exec esbuild \
    scripts/migrate.ts \
    scripts/audit-cleanup.ts \
    scripts/declaration-cleanup.ts \
    scripts/user-cleanup.ts \
    scripts/backfill-company-naf.ts \
    scripts/backfill-company-region-department.ts \
    scripts/seed-demo-observatory.ts \
    --bundle --platform=node --format=esm --packages=external \
    --outdir=scripts --out-extension:.js=.bundle.mjs

# declaration-cleanup gets its own bundle with no external package. It lazily
# imports `@aws-sdk/client-s3` (the S3 object deletion of purged PDFs), which a
# `--packages=external` bundle would only find in the runner if Next's output
# file tracing happened to copy it into the standalone tree — an implicit
# dependency nothing verifies. Bundling `postgres` and the SDK in keeps the
# script self-contained, so its CronJob needs the image and nothing else.
# The banner is mandatory: the SDK's CommonJS dependencies call
# `require("buffer")`, which esbuild cannot shim in an ESM output.
RUN pnpm --filter app exec esbuild scripts/declaration-cleanup.ts \
    --bundle --platform=node --format=esm \
    --banner:js='import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);' \
    --outfile=scripts/declaration-cleanup.bundle.mjs

# Produce a self-contained runtime tree for the notifications worker. The
# output bundles its own `node_modules/.pnpm` store, so the symlinks
# resolve at runtime without depending on the workspace `.pnpm` store we
# do NOT ship to the runner. `--legacy` is required since pnpm v10 (we
# don't use injected workspace packages).
RUN pnpm --filter notifications deploy --prod --legacy /deploy/notifications

# Same treatment for the healthcheck worker: a flat deploy tree (compiled
# dist + a real node_modules with the AWS SDK and postgres resolved inline).
RUN pnpm --filter healthcheck deploy --prod --legacy /deploy/healthcheck

# Build with Next.js cache persisted across builds.
# The Sentry auth token stays a BuildKit secret: it is a credential and must never
# land in an image layer. The three public values below are ARGs on purpose — they
# are inlined into the client bundle by the footer, and a secret is NOT part of the
# layer cache key. As a secret, promoting a release would reuse the bundle Review
# Auto already built for the same commit and ship the branch name instead of the
# tag. Declaring them here, right before the build, keeps the dependency layers
# shared: this layer is already invalidated by the source tree itself.
# The cache id is versioned: a build that dies during asset emission leaves a
# Turbopack cache the next build panics on ("generate_source_map was canceled",
# seconds in, on every retry). Bumping the id starts from a clean cache.
ARG APP_VERSION
ARG PR_NUMBER
ARG SENTRY_RELEASE
RUN --mount=type=cache,id=next-cache-v3,sharing=locked,target=/app/packages/app/.next/cache \
    --mount=type=secret,id=sentry_auth_token \
    SENTRY_AUTH_TOKEN=$(cat /run/secrets/sentry_auth_token 2>/dev/null) \
    NEXT_PUBLIC_SENTRY_RELEASE=$(echo "$SENTRY_RELEASE" | tr '/' '-') \
    NEXT_PUBLIC_APP_VERSION=$APP_VERSION \
    NEXT_PUBLIC_PR_NUMBER=$PR_NUMBER \
    pnpm --filter app build


# Runner stage: minimal Node runtime, no pnpm/corepack
FROM node:26.14.0-alpine@sha256:0b8e30cad39525bc7475b098af04fae90f37a981945a51bc129288087ec9129f AS runner

RUN apk --update --no-cache add ca-certificates && apk upgrade

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
# Public Sentry DSN, re-declared in this stage: the notifications worker
# initialises @sentry/node at runtime, whereas the Next.js bundle only inlines
# the value at build time. Keeping it a build argument — never a file in the
# repository — keeps one source (the GitHub variable) and no third copy to
# drift (#5199). The DSN is public by design: it already ships in the browser
# bundle.
ARG NEXT_PUBLIC_SENTRY_DSN
ENV NEXT_PUBLIC_SENTRY_DSN=$NEXT_PUBLIC_SENTRY_DSN

WORKDIR /app

# Copy standalone server (traced node_modules included, monorepo structure preserved)
COPY --from=builder --chown=1000:1000 /app/packages/app/.next/standalone ./
# Copy static assets and public files (not included in standalone output)
COPY --from=builder --chown=1000:1000 /app/packages/app/.next/static ./packages/app/.next/static
COPY --from=builder --chown=1000:1000 /app/packages/app/public ./packages/app/public

# Copy Drizzle migrations, runtime deps, and entrypoint for automatic migration at startup
COPY --from=builder --chown=1000:1000 /app/packages/app/drizzle ./packages/app/drizzle
COPY --from=builder --chown=1000:1000 /app/packages/app/node_modules/drizzle-orm ./packages/app/node_modules/drizzle-orm
COPY --from=builder --chown=1000:1000 /app/packages/app/node_modules/postgres ./packages/app/node_modules/postgres
COPY --from=builder --chown=1000:1000 /app/packages/app/scripts/entrypoint.sh ./packages/app/scripts/entrypoint.sh
COPY --from=builder --chown=1000:1000 /app/packages/app/scripts/migrate.bundle.mjs ./packages/app/scripts/migrate.bundle.mjs
COPY --from=builder --chown=1000:1000 /app/packages/app/scripts/backfill-company-region-department.bundle.mjs ./packages/app/scripts/backfill-company-region-department.bundle.mjs
COPY --from=builder --chown=1000:1000 /app/packages/app/scripts/backfill-company-naf.bundle.mjs ./packages/app/scripts/backfill-company-naf.bundle.mjs
# Development/review-app fixture loaded by the optional post-deploy hook.
# The bundle is bound from the builder inside the RUN so it never enters a
# preprod/prod layer; only dev images (review apps, *-persist) carry it.
# An unset build arg means dev, matching `NEXT_PUBLIC_EGAPRO_ENV`'s default in
# `src/env.js` and `isDevEnvironment`.
ARG NEXT_PUBLIC_EGAPRO_ENV
RUN --mount=type=bind,from=builder,source=/app/packages/app/scripts/seed-demo-observatory.bundle.mjs,target=/tmp/seed-demo-observatory.bundle.mjs \
    if [ -z "$NEXT_PUBLIC_EGAPRO_ENV" ] || [ "$NEXT_PUBLIC_EGAPRO_ENV" = "dev" ]; then \
        cp /tmp/seed-demo-observatory.bundle.mjs ./packages/app/scripts/seed-demo-observatory.bundle.mjs && \
        chown 1000:1000 ./packages/app/scripts/seed-demo-observatory.bundle.mjs; \
    fi
# Standalone scripts invoked by CronJobs (issue #3268 — direct DB access
# replaces the former curl → /api/audit/cleanup HTTP trigger).
COPY --from=builder --chown=1000:1000 /app/packages/app/scripts/audit-cleanup.bundle.mjs ./packages/app/scripts/audit-cleanup.bundle.mjs
# RGPD declaration purge (#4773), invoked by the declaration-cleanup-daily
# CronJob at this exact path. This bundle embeds its own `postgres` and
# `@aws-sdk/client-s3` (see its dedicated bundle step above), so it resolves
# nothing from the runner's node_modules.
COPY --from=builder --chown=1000:1000 /app/packages/app/scripts/declaration-cleanup.bundle.mjs ./packages/app/scripts/declaration-cleanup.bundle.mjs
# Standalone script invoked by the user-cleanup CronJob (#4770 — RGPD account
# retention sweep). Copied like every other CronJob script: bundling alone
# leaves the CronJob without its script.
COPY --from=builder --chown=1000:1000 /app/packages/app/scripts/user-cleanup.bundle.mjs ./packages/app/scripts/user-cleanup.bundle.mjs

# Notifications worker — independent workspace, runs as its own K8s
# Deployment (notifications-deployment.yaml). Source = `pnpm deploy` output
# from the builder stage: a flat tree with the compiled `dist/`, the
# package.json, and a real (non-symlinked) node_modules with pg-boss,
# nodemailer, postgres, html-to-text resolved inline.
COPY --from=builder --chown=1000:1000 /deploy/notifications/dist ./packages/notifications/dist
COPY --from=builder --chown=1000:1000 /deploy/notifications/package.json ./packages/notifications/package.json
COPY --from=builder --chown=1000:1000 /deploy/notifications/node_modules ./packages/notifications/node_modules

# Healthcheck worker — independent workspace, runs as its own K8s Deployment
# (healthcheck-deployment.yaml). Same deployed-tree shape as the notifications
# worker above.
COPY --from=builder --chown=1000:1000 /deploy/healthcheck/dist ./packages/healthcheck/dist
COPY --from=builder --chown=1000:1000 /deploy/healthcheck/package.json ./packages/healthcheck/package.json
COPY --from=builder --chown=1000:1000 /deploy/healthcheck/node_modules ./packages/healthcheck/node_modules

USER 1000

CMD ["sh", "packages/app/scripts/entrypoint.sh"]
