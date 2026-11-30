#!/usr/bin/env bash
# Makes sure the installed ultra11y is the version pinned in packages/app/package.json.
#
# The `pnpm verify` static audit and the `review-a11y` / `ultra11y` skills (symlinks from
# .agents/skills/ into packages/app/node_modules/ultra11y/skills/) all come from that install:
# a stale node_modules would silently run an older engine and an older skill.
#
# Usage:  bash scripts/a11y/ensure-ultra11y.sh
#
# OK → one line on stderr, exit 0. Missing or wrong version → `pnpm install --frozen-lockfile`,
# then re-check; still wrong → exit 1. Never touches package.json or the lockfile.

set -euo pipefail

ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"

MANIFEST="packages/app/package.json"
INSTALLED="packages/app/node_modules/ultra11y/package.json"
SKILLS=(.agents/skills/review-a11y/SKILL.md .agents/skills/ultra11y/SKILL.md)

WANT="$(node -p "require('./$MANIFEST').devDependencies?.ultra11y ?? ''")"
if [[ ! "$WANT" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]]; then
	echo "ultra11y: devDependencies.ultra11y in $MANIFEST is '${WANT:-missing}', expected an exact pin (x.y.z)" >&2
	exit 1
fi

installed_version() {
	if [[ -f "$INSTALLED" ]]; then
		node -p "require('./$INSTALLED').version"
	fi
}

problem() {
	local have skill
	have="$(installed_version)"
	if [[ "$have" != "$WANT" ]]; then
		echo "installed ${have:-none}, expected $WANT"
		return
	fi
	for skill in "${SKILLS[@]}"; do
		[[ -f "$skill" ]] || echo "$skill does not resolve"
	done
}

PROBLEM="$(problem)"
if [[ -z "$PROBLEM" ]]; then
	echo "ultra11y $WANT OK" >&2
	exit 0
fi

echo "ultra11y: $PROBLEM — pnpm install --frozen-lockfile" >&2
if ! pnpm install --frozen-lockfile >&2; then
	echo "ultra11y: pnpm install --frozen-lockfile failed — fix the install, then re-run this script" >&2
	exit 1
fi

PROBLEM="$(problem)"
if [[ -z "$PROBLEM" ]]; then
	echo "ultra11y $WANT OK" >&2
	exit 0
fi

echo "ultra11y: still wrong after install ($PROBLEM) — remove packages/app/node_modules, then pnpm install --frozen-lockfile" >&2
exit 1
