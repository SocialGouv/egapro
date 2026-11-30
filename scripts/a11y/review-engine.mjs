#!/usr/bin/env node
// Engine side of the pull request RGAA review (.github/workflows/a11y-review.yaml). Drives git and
// the ultra11y devDependency of packages/app; writes one review document, `a11y-review.json`, in
// the run directory, which publish-review.mjs turns into comments and a commit status.
//
//   node scripts/a11y/review-engine.mjs static --base-ref <branch> [--base-rev <rev>]
//       diff scope (merge-base with origin/<branch>, or with <rev> for a local run) → audit of the
//       changed interface files → `verify --manual --since`: the findings on the diff, and the
//       criteria the diff can affect that no static rule decides, left « à évaluer » for a human.
//       Static only: no model, no secret.
//
// --run-dir <dir> (default packages/app/.ultra11y/review, ignored by git and by the engine's diff
// scope). Exit 1 when the review document says the review failed (state error / unresolved): the
// document is still written, so the publish step can explain it.

import { spawnSync } from "node:child_process";
import {
	appendFileSync,
	existsSync,
	mkdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
	engineFinding,
	isReviewableUiFile,
	openCriteria,
	PACKAGE_DIR,
} from "./review-lib.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PACKAGE = join(ROOT, PACKAGE_DIR);
const ENGINE = join(
	PACKAGE,
	"node_modules",
	"ultra11y",
	"scripts",
	"ultra11y.mjs",
);
const STANDARD = ["--standard", "rgaa", "--lang", "fr"];

const { positionals, values } = parseArgs({
	allowPositionals: true,
	options: {
		"run-dir": {
			type: "string",
			default: join(PACKAGE, ".ultra11y", "review"),
		},
		"base-ref": { type: "string" },
		"base-rev": { type: "string" },
	},
});
const RUN = resolve(values["run-dir"]);
const DOC = join(RUN, "a11y-review.json");

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
const writeJson = (file, value) => {
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
};
const tail = (text) =>
	String(text ?? "")
		.trim()
		.slice(-1500);

function run(command, args, cwd = ROOT) {
	const r = spawnSync(command, args, {
		cwd,
		encoding: "utf8",
		maxBuffer: 256 * 1024 * 1024,
		timeout: 600_000,
	});
	return {
		code: r.error ? null : r.status,
		stdout: r.stdout ?? "",
		stderr: r.error ? r.error.message : (r.stderr ?? ""),
	};
}

const engine = (args) => run(process.execPath, [ENGINE, ...args], PACKAGE);

function setOutput(name, value) {
	if (process.env.GITHUB_OUTPUT)
		appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
}

function finish(doc) {
	writeJson(DOC, doc);
	setOutput("state", doc.state);
	const open = (doc.open ?? []).length + (doc.openRendered ?? []).length;
	console.log(
		`a11y-review: ${doc.state}${doc.reason ? ` (${doc.reason})` : ""} — ${(doc.uiFiles ?? []).length} interface file(s), ${doc.kept ?? 0} criteria kept, ${open} left to a human, ${(doc.findings ?? []).length} finding(s)`,
	);
	process.exit(doc.state === "error" || doc.state === "unresolved" ? 1 : 0);
}

function staticStage() {
	const baseRef = values["base-ref"];
	const doc = {
		schemaVersion: 1,
		kind: "a11y-review",
		state: "review",
		reason: "",
		packageDir: PACKAGE_DIR,
		baseRef: baseRef ?? "",
		baseSha: "",
		reviewedSha: "",
		uiFiles: [],
		kept: 0,
		dropped: 0,
		keptCriteria: [],
		open: [],
		openRendered: [],
		findings: [],
	};
	const unresolved = (reason) =>
		finish({ ...doc, state: "unresolved", reason });
	const failed = (reason) => finish({ ...doc, state: "error", reason });

	if (!baseRef || !/^[\w./-]+$/.test(baseRef))
		unresolved("branche de base absente ou invalide");
	const head = run("git", ["rev-parse", "HEAD"]);
	if (head.code !== 0) unresolved(`git rev-parse HEAD : ${tail(head.stderr)}`);
	doc.reviewedSha = head.stdout.trim();
	const baseRev = values["base-rev"] ?? `origin/${baseRef}`;
	const base = run("git", ["merge-base", baseRev, "HEAD"]);
	if (base.code !== 0)
		unresolved(
			`pas de merge-base avec ${baseRev} (checkout incomplet ?) : ${tail(base.stderr)}`,
		);
	doc.baseSha = base.stdout.trim();
	const diff = run(
		"git",
		[
			"diff",
			"--name-only",
			"--relative",
			"--diff-filter=d",
			doc.baseSha,
			"HEAD",
			"--",
			".",
		],
		PACKAGE,
	);
	if (diff.code !== 0) unresolved(`git diff : ${tail(diff.stderr)}`);
	doc.uiFiles = diff.stdout
		.split("\n")
		.map((f) => f.trim())
		.filter((f) => f && isReviewableUiFile(f) && existsSync(join(PACKAGE, f)));
	if (!doc.uiFiles.length)
		finish({
			...doc,
			state: "nothing",
			reason: `aucun fichier d’interface modifié sous ${PACKAGE_DIR}`,
		});

	if (!existsSync(ENGINE))
		failed(`moteur introuvable (${ENGINE}) : pnpm install a-t-il tourné ?`);
	mkdirSync(RUN, { recursive: true });
	const audit = engine([
		"audit",
		...doc.uiFiles,
		"--since",
		doc.baseSha,
		"--graph",
		"--jsx",
		...STANDARD,
		"--json",
		"--out",
		RUN,
	]);
	if (audit.code !== 0)
		failed(`ultra11y audit, code ${audit.code} : ${tail(audit.stderr)}`);
	const auditPath = join(RUN, "audit-latest.json");
	if (!existsSync(auditPath)) failed("ultra11y audit n’a écrit aucun audit");
	const auditDoc = readJson(auditPath);
	const auditScope = auditDoc.scope ?? auditDoc.core?.scope ?? {};
	if (!Number(auditScope.files))
		finish({
			...doc,
			state: "nothing",
			reason:
				"le moteur n’a trouvé aucun fichier auditable parmi les fichiers d’interface modifiés",
		});

	const verify = engine([
		"verify",
		"--manual",
		"--in",
		auditPath,
		"--since",
		doc.baseSha,
		"--out",
		RUN,
		"--no-web",
		"--json",
		...STANDARD,
	]);
	if (verify.code !== 0)
		failed(
			`ultra11y verify --manual, code ${verify.code} : ${tail(verify.stderr)}`,
		);
	let worklist;
	try {
		worklist = JSON.parse(verify.stdout);
	} catch {
		failed("ultra11y verify --manual n’a imprimé aucun JSON");
	}
	const scope = worklist.scope;
	if (
		!scope?.diff ||
		!Array.isArray(scope.keptCriteria) ||
		typeof worklist.reviewPath !== "string"
	)
		failed(
			"ultra11y ne borne pas la liste au diff (scope, reviewPath) : il faut ultra11y >= 9.7.0",
		);
	const review = readJson(worklist.reviewPath);
	if (
		review.kind !== "review" ||
		review.schemaVersion !== 1 ||
		!Array.isArray(review.findings)
	)
		failed("review.json n’est pas le document schemaVersion 1 attendu");

	doc.findings = review.findings.map(engineFinding);
	doc.kept = scope.kept ?? scope.keptCriteria.length;
	doc.dropped = scope.dropped ?? (scope.droppedCriteria ?? []).length;
	doc.keptCriteria = scope.keptCriteria.map(String);

	const todo = readJson(worklist.todoPath);
	const { code, rendered } = openCriteria({
		todoItems: todo.items,
		keptCriteria: doc.keptCriteria,
		pageRead: (auditScope.pagesAudited ?? []).length > 0,
	});
	doc.open = code;
	doc.openRendered = rendered;
	finish(doc);
}

if (positionals[0] !== "static") {
	console.error(
		"usage: review-engine.mjs static --base-ref <branch> [options]",
	);
	process.exit(2);
}
staticStage();
