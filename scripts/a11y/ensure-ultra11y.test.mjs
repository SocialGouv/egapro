// Tests of the ultra11y version guard. Run: node --test scripts/a11y/*.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
	chmodSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = join(
	dirname(fileURLToPath(import.meta.url)),
	"ensure-ultra11y.sh",
);
const PIN = "9.7.1";
const MANIFEST = "packages/app/package.json";
const SKILLS = [
	".agents/skills/review-a11y/SKILL.md",
	".agents/skills/ultra11y/SKILL.md",
];
const escaped = (value) => value.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&");

// `null` means absent: a destructuring default would swallow `undefined`.
function fakeRepo(t, { pin = PIN, installed = PIN, skills = true } = {}) {
	const dir = mkdtempSync(join(tmpdir(), "ensure-ultra11y-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const write = (file, content) => {
		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(file, content);
	};
	const app = join(dir, "packages", "app");
	const installedManifest = join(
		app,
		"node_modules",
		"ultra11y",
		"package.json",
	);
	write(
		join(dir, MANIFEST),
		JSON.stringify({
			name: "app",
			devDependencies: pin === null ? {} : { ultra11y: pin },
		}),
	);
	if (installed !== null) {
		write(
			installedManifest,
			JSON.stringify({ name: "ultra11y", version: installed }),
		);
	}
	for (const skill of skills ? SKILLS : [])
		write(join(dir, skill), "# skill\n");
	spawnSync("git", ["init", "-q"], { cwd: dir });

	// `fix` repairs the tree, `noop` does nothing, `fail` exits non-zero: what the guard must tell apart.
	const bin = join(dir, "fake-bin");
	const log = join(dir, "pnpm.log");
	const pnpm = join(bin, "pnpm");
	write(
		pnpm,
		`${[
			"#!/usr/bin/env bash",
			"set -euo pipefail",
			`echo "$*" >> ${log}`,
			`case "\${FAKE_PNPM_MODE:-fix}" in`,
			"  fix)",
			`    echo '{"name":"ultra11y","version":"${PIN}"}' > ${installedManifest}`,
			...SKILLS.flatMap((skill) => [
				`    mkdir -p ${join(dir, dirname(skill))}`,
				`    echo '# skill' > ${join(dir, skill)}`,
			]),
			"    ;;",
			"  noop) ;;",
			'  fail) echo "network unreachable" >&2; exit 1 ;;',
			"esac",
		].join("\n")}\n`,
	);
	mkdirSync(dirname(installedManifest), { recursive: true });
	chmodSync(pnpm, 0o755);
	return {
		guard(mode = "fix") {
			return spawnSync("bash", [script], {
				cwd: dir,
				encoding: "utf8",
				env: {
					...process.env,
					PATH: `${bin}:${process.env.PATH}`,
					FAKE_PNPM_MODE: mode,
				},
			});
		},
		calls() {
			try {
				return readFileSync(log, "utf8").trimEnd().split("\n");
			} catch {
				return [];
			}
		},
	};
}

test("an exact pin, the matching install and both skills pass without calling pnpm", (t) => {
	const repo = fakeRepo(t);

	const run = repo.guard();

	assert.equal(run.status, 0, run.stderr);
	assert.match(run.stderr, new RegExp(`ultra11y ${PIN} OK`));
	assert.deepEqual(repo.calls(), []);
});

test("a prerelease pin is an exact pin", (t) => {
	const repo = fakeRepo(t, { pin: "9.8.0-rc.1", installed: "9.8.0-rc.1" });

	const run = repo.guard();

	assert.equal(run.status, 0, run.stderr);
	assert.deepEqual(repo.calls(), []);
});

for (const [name, installed, reported] of [
	["a stale install", "9.6.6", "installed 9.6.6"],
	["a missing package", null, "installed none"],
]) {
	test(`${name} is repaired by pnpm install --frozen-lockfile, then re-checked`, (t) => {
		const repo = fakeRepo(t, { installed });

		const run = repo.guard();

		assert.equal(run.status, 0, run.stderr);
		assert.deepEqual(repo.calls(), ["install --frozen-lockfile"]);
		assert.match(
			run.stderr,
			new RegExp(`ultra11y: ${reported}, expected ${PIN} — pnpm install`),
		);
		assert.match(run.stderr, new RegExp(`ultra11y ${PIN} OK`));
	});
}

test("an install that changes nothing exits 1 and says what to remove", (t) => {
	const repo = fakeRepo(t, { installed: "9.6.6" });

	const run = repo.guard("noop");

	assert.equal(run.status, 1);
	assert.deepEqual(repo.calls(), ["install --frozen-lockfile"]);
	assert.match(
		run.stderr,
		new RegExp(
			`still wrong after install \\(installed 9\\.6\\.6, expected ${PIN}\\)`,
		),
	);
	assert.match(run.stderr, /remove packages\/app\/node_modules/);
	assert.doesNotMatch(run.stderr, /OK/);
});

test("a failing install exits 1 without a second check", (t) => {
	const repo = fakeRepo(t, { installed: "9.6.6" });

	const run = repo.guard("fail");

	assert.equal(run.status, 1);
	assert.deepEqual(repo.calls(), ["install --frozen-lockfile"]);
	assert.match(run.stderr, /pnpm install --frozen-lockfile failed/);
	assert.doesNotMatch(run.stderr, /still wrong/);
});

test("a non-exact pin is refused before any install", (t) => {
	for (const pin of ["^9.7.1", "~9.7", "9.7", "latest", null]) {
		const repo = fakeRepo(t, { pin, installed: "9.6.6" });
		const shown = pin === null ? "missing" : pin;

		const run = repo.guard();

		assert.equal(run.status, 1, String(shown));
		assert.match(
			run.stderr,
			new RegExp(
				`devDependencies\\.ultra11y in ${escaped(MANIFEST)} is '${escaped(shown)}', expected an exact pin \\(x\\.y\\.z\\)`,
			),
		);
		assert.deepEqual(repo.calls(), []);
	}
});

test("a skill file that does not resolve is an install problem, even at the right version", (t) => {
	const repaired = fakeRepo(t, { skills: false });

	const fixed = repaired.guard();

	assert.equal(fixed.status, 0, fixed.stderr);
	assert.deepEqual(repaired.calls(), ["install --frozen-lockfile"]);
	assert.match(
		fixed.stderr,
		/\.agents\/skills\/review-a11y\/SKILL\.md does not resolve/,
	);

	const stuck = fakeRepo(t, { skills: false });

	const failed = stuck.guard("noop");

	assert.equal(failed.status, 1);
	assert.match(
		failed.stderr,
		/still wrong after install \(\.agents\/skills\/review-a11y\/SKILL\.md does not resolve/,
	);
});
