#!/usr/bin/env node
// Engine side of the pull request RGAA review (.github/workflows/a11y-review.yaml). Drives git and
// the ultra11y devDependency of packages/app; writes one review document, `a11y-review.json`, in
// the run directory, which publish-review.mjs turns into comments and a commit status.
//
//   node scripts/a11y/review-engine.mjs static --base-ref <branch> [--base-rev <rev>]
//       [--model-available true|false]
//       diff scope (merge-base with origin/<branch>, or with <rev> for a local run) → audit of the changed interface files →
//       `verify --manual --since` worklist, capped at MAX_CRITERIA. No model, no secret.
//   node scripts/a11y/review-engine.mjs prompt --out <file>
//       the adjudication prompt: .github/a11y-review/prompt.md + adjudication-protocol.md + worklist.
//   node scripts/a11y/review-engine.mjs fold --verdicts <file> [--model <id>] [--execution-file <file>]
//       the model's verdicts, held to the engine's shapes, folded by `verify --apply`.
//
// Common: --run-dir <dir> (default packages/app/.ultra11y/review, ignored by git and by the
// engine's diff scope). Exit 1 when the review document says the review failed (state error /
// unresolved): the document is still written, so the publish step can explain it.

import { spawnSync } from "node:child_process";
import {
	appendFileSync,
	existsSync,
	mkdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
	engineFinding,
	foldOutcome,
	isReviewableUiFile,
	MAX_CRITERIA,
	PACKAGE_DIR,
	refusalReasons,
	sanitizeVerdicts,
	selectWorklist,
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
		"model-available": { type: "string", default: "false" },
		out: { type: "string" },
		verdicts: { type: "string" },
		model: { type: "string", default: "" },
		"execution-file": { type: "string", default: "" },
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
	setOutput(
		"adjudicate",
		doc.adjudication?.status === "pending" ? "true" : "false",
	);
	const asked = (doc.asked ?? []).length;
	console.log(
		`a11y-review: ${doc.state}${doc.reason ? ` (${doc.reason})` : ""} — ${(doc.uiFiles ?? []).length} interface file(s), ${doc.kept ?? 0} criteria kept, ${asked} asked, ${(doc.findings ?? []).length} finding(s), adjudication ${doc.adjudication?.status ?? "-"}`,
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
		asked: [],
		open: [],
		findings: [],
		adjudication: { status: "not-needed" },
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
	const contractPath = join(dirname(worklist.mdPath), "ADJUDICATE.contract.md");
	if (!existsSync(contractPath))
		failed("verify --manual n’a pas écrit ADJUDICATE.contract.md");

	doc.findings = review.findings.map(engineFinding);
	doc.kept = scope.kept ?? scope.keptCriteria.length;
	doc.dropped = scope.dropped ?? (scope.droppedCriteria ?? []).length;
	doc.keptCriteria = scope.keptCriteria.map(String);

	const todo = readJson(worklist.todoPath);
	const skeleton = readJson(worklist.verdictsPath);
	const pageRead = (auditScope.pagesAudited ?? []).length > 0;
	const { ids, open, items } = selectWorklist({
		todoItems: todo.items,
		keptCriteria: doc.keptCriteria,
		pageRead,
		cap: MAX_CRITERIA,
	});
	const itemsDir = join(RUN, "items");
	for (const item of items)
		writeJson(join(itemsDir, `${item.criteriaId}.json`), item);
	// Paths relative to the run directory: the adjudication job downloads it into its own checkout.
	writeJson(join(RUN, "worklist.json"), {
		ids,
		open,
		itemsDir: relative(RUN, itemsDir),
		briefsDir: relative(RUN, worklist.itemsDir),
		contractPath: relative(RUN, contractPath),
		verdictsPath: relative(RUN, worklist.verdictsPath),
		contract: skeleton.contract ?? {},
	});
	doc.asked = ids;
	doc.open = open;
	doc.adjudication = {
		status: ids.length
			? values["model-available"] === "true"
				? "pending"
				: "skipped-no-token"
			: "not-needed",
	};
	if (doc.adjudication.status === "skipped-no-token")
		doc.open = [...ids, ...open];
	finish(doc);
}

function promptStage() {
	if (!values.out) throw new Error("prompt: --out <file> is required");
	const doc = readJson(DOC);
	const worklist = readJson(join(RUN, "worklist.json"));
	const template = readFileSync(
		join(ROOT, ".github", "a11y-review", "prompt.md"),
		"utf8",
	);
	const protocol = readFileSync(
		join(ROOT, ".github", "a11y-review", "adjudication-protocol.md"),
		"utf8",
	);
	const files = worklist.ids
		.map(
			(id) =>
				`- ${id} — evidence: ${join(RUN, worklist.itemsDir, `${id}.json`)} — brief: ${join(RUN, worklist.briefsDir, `${id}.md`)}`,
		)
		.join("\n");
	const fill = {
		WORKSPACE: ROOT,
		PACKAGE_DIR: join(ROOT, PACKAGE_DIR),
		IDS: worklist.ids.join(", "),
		FILES: files,
		CONTRACT_PATH: join(RUN, worklist.contractPath),
		CONTRACT: JSON.stringify(worklist.contract, null, 2),
		UI_FILES: doc.uiFiles.map((f) => `- ${f}`).join("\n"),
		PROTOCOL: protocol,
	};
	const prompt = template.replace(/\{\{([A-Z_]+)\}\}/g, (match, key) =>
		key in fill ? fill[key] : match,
	);
	writeFileSync(values.out, prompt);
	console.log(
		`a11y-review: prompt for ${worklist.ids.length} criteria → ${values.out}`,
	);
}

/** The adjudicator's own accounting, from claude-code-action's execution file, when readable. */
function executionMeta(file) {
	if (!file || !existsSync(file)) return {};
	try {
		const log = readJson(file);
		const messages = Array.isArray(log) ? log : [];
		const meta = {};
		const result = [...messages].reverse().find((m) => m?.type === "result");
		if (result && Number.isInteger(result.num_turns))
			meta.turns = result.num_turns;
		// An API failure (revoked token, quota, unknown model) never reaches the model: the CLI
		// records it as a synthetic assistant message. Surface it so the summary names the cause.
		const apiError = messages.find(
			(m) => m?.type === "assistant" && m.is_api_error_message,
		);
		if (apiError) {
			const text = (apiError.message?.content ?? [])
				.map((c) => c?.text ?? "")
				.join(" ")
				.trim();
			meta.error = [apiError.error, text].filter(Boolean).join(" — ");
		}
		return meta;
	} catch {
		return {};
	}
}

function foldStage() {
	const doc = readJson(DOC);
	const worklist = readJson(join(RUN, "worklist.json"));
	const asked = worklist.ids.map(String);
	const meta = {
		model: values.model,
		...executionMeta(values["execution-file"]),
	};
	let raw = null;
	try {
		raw = values.verdicts ? readJson(values.verdicts) : null;
	} catch {
		raw = null;
	}
	if (raw === null) {
		doc.adjudication = { status: "failed", ...meta };
		doc.open = [...asked, ...worklist.open];
		finish(doc);
	}
	const evidenceById = Object.fromEntries(
		asked.map((id) => [
			id,
			readJson(join(RUN, worklist.itemsDir, `${id}.json`)).evidence ?? [],
		]),
	);
	const { items, dropped } = sanitizeVerdicts({
		raw,
		asked,
		verdicts: worklist.contract.verdicts,
		evidenceById,
	});
	const skeleton = readJson(join(RUN, worklist.verdictsPath));
	const adjudicationPath = join(RUN, "adjudication.json");
	// The skeleton carries the worklist's diff scope: the fold re-derives the evidence under it.
	writeJson(adjudicationPath, { ...skeleton, items });
	let rejected = [];
	let reasons = {};
	let applied = 0;
	if (items.length) {
		const r = engine([
			"verify",
			"--apply",
			adjudicationPath,
			"--in",
			join(RUN, "audit-latest.json"),
			"--out",
			RUN,
			"--json",
			...STANDARD,
		]);
		// verify --apply: 0 = nothing refused, 1 = some verdicts refused (data), anything else a crash.
		let out = null;
		try {
			out = JSON.parse(r.stdout);
		} catch {
			out = null;
		}
		if (
			(r.code !== 0 && r.code !== 1) ||
			!out ||
			(r.code === 0) !== (out.ok === true) ||
			!Array.isArray(out.rejectedCriteria)
		)
			finish({
				...doc,
				state: "error",
				reason: `ultra11y verify --apply, code ${r.code} : ${tail(r.stderr)}`,
			});
		applied = Number(out.applied ?? 0);
		rejected = out.rejectedCriteria.map(String);
		reasons = refusalReasons(out.issues);
	}
	const outcome = foldOutcome({ items, rejected, asked });
	doc.findings = [...doc.findings, ...outcome.findings];
	doc.open = [...outcome.undecided, ...worklist.open];
	doc.adjudication = {
		status: "done",
		...meta,
		applied,
		verdicts: outcome.verdicts,
		rejected: rejected.map((id) => ({ id, issue: reasons[id] ?? "" })),
		droppedByBot: dropped,
	};
	finish(doc);
}

const stages = { static: staticStage, prompt: promptStage, fold: foldStage };
const stage = stages[positionals[0]];
if (!stage) {
	console.error("usage: review-engine.mjs static|prompt|fold [options]");
	process.exit(2);
}
stage();
