// Tests of the pull request RGAA review helpers. Run: node --test scripts/a11y/*.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
	commentBody,
	decideStatus,
	findingKey,
	foldOutcome,
	isReviewableUiFile,
	planComments,
	postedKeys,
	refusalReasons,
	reviewFindings,
	rightSideLines,
	SUMMARY_MARKER,
	sanitizeVerdicts,
	selectWorklist,
	summaryBody,
} from "./review-lib.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (file) => readFileSync(join(root, file), "utf8");

const finding = (over = {}) => ({
	criterion: "1.1",
	criteria: ["1.1"],
	file: "src/A.tsx",
	line: 12,
	severity: "majeur",
	message: "Image sans alternative.",
	remediation: "Ajouter un alt.",
	ruleId: "img-alt-missing",
	source: "engine",
	...over,
});
const reviewDoc = (over = {}) => ({
	schemaVersion: 1,
	kind: "a11y-review",
	state: "review",
	packageDir: "packages/app",
	reviewedSha: "a".repeat(40),
	uiFiles: ["src/A.tsx"],
	kept: 3,
	dropped: 100,
	asked: ["1.1"],
	open: [],
	findings: [],
	adjudication: { status: "not-needed" },
	...over,
});

test("only shipped interface files are reviewed", () => {
	for (const file of [
		"src/A.tsx",
		"src/b.jsx",
		"src/c.scss",
		"src/d.css",
		"public/e.html",
	])
		assert.ok(isReviewableUiFile(file), file);
	for (const file of [
		"src/a.ts",
		"src/__tests__/A.test.tsx",
		"src/A.spec.tsx",
		"src/e2e/flow.tsx",
		"src/A.stories.tsx",
		"src/__mocks__/A.tsx",
	])
		assert.ok(!isReviewableUiFile(file), file);
});

test("the worklist keeps the engine's criteria, caps them and leaves render-only ones open", () => {
	const todoItems = [
		{ criteriaId: "1.1", evidence: [{ file: "a", line: 1 }] },
		{ criteriaId: "3.2", automatability: "needs-rendering", evidence: [] },
		{
			criteriaId: "3.3",
			needsRenderedEvidence: true,
			evidence: [{ file: "a", line: 2 }],
		},
		{ criteriaId: "8.1", evidence: [] },
		{ criteriaId: "9.9", evidence: [] },
	];
	const w = selectWorklist({
		todoItems,
		keptCriteria: ["1.1", "3.2", "3.3", "8.1"],
		pageRead: false,
		cap: 2,
	});
	assert.deepEqual(w.ids, ["1.1", "3.3"]);
	assert.deepEqual(w.open, ["3.2", "8.1"]);
	assert.equal(w.items.length, 4);
	const rendered = selectWorklist({
		todoItems,
		keptCriteria: ["3.2"],
		pageRead: true,
		cap: 0,
	});
	assert.deepEqual(rendered.ids, ["3.2"]);
});

test("verdicts are held to the engine's shapes before the fold", () => {
	const evidenceById = {
		1.1: [{ file: "src/A.tsx", line: 12, snippet: "<img src=x>" }],
		2.1: [{ file: "src/A.tsx", line: 20, snippet: "<iframe>" }],
		4.1: [],
		6.1: [{ file: "src/A.tsx", line: 30, snippet: "<a>" }],
	};
	const { items, dropped } = sanitizeVerdicts({
		raw: {
			verdicts: [
				{
					criteriaId: "1.1",
					verdict: "c",
					justification: "ok",
					citations: [{ file: "src/A.tsx", line: 12 }],
					recommendations: [
						{ file: "src/A.tsx", line: 12, message: "garder" },
						{ file: "src/A.tsx", line: 99, message: "hors ancrage" },
					],
				},
				{
					criteriaId: "2.1",
					verdict: "C",
					justification: "x",
					citations: [{ file: "src/A.tsx", line: 21 }],
				},
				{ criteriaId: "4.1", verdict: "NA", justification: "pas de média" },
				{ criteriaId: "6.1", verdict: "NA", justification: "sans citation" },
				{ criteriaId: "7.1", verdict: "C", justification: "hors liste" },
				{ criteriaId: "8.1", verdict: "C", justification: "un" },
				{ criteriaId: "8.1", verdict: "NC", justification: "deux" },
				{ criteriaId: "9.1", verdict: "maybe", justification: "?" },
			],
		},
		asked: ["1.1", "2.1", "4.1", "6.1", "8.1", "9.1"],
		verdicts: ["C", "NC", "NA", "manual"],
		evidenceById,
	});
	assert.deepEqual(
		items.map((i) => [i.criteriaId, i.verdict]),
		[
			["1.1", "C"],
			["4.1", "NA"],
		],
	);
	assert.equal(
		items[0].citations[0].snippet,
		"<img src=x>",
		"a missing snippet takes the anchor's",
	);
	assert.deepEqual(
		items[0].recommendations.map((r) => r.line),
		[12],
	);
	assert.deepEqual(dropped.map((d) => d.id).sort(), [
		"2.1",
		"6.1",
		"7.1",
		"8.1",
		"9.1",
	]);
});

test("the fold outcome keeps accepted non-conformities and leaves the rest undecided", () => {
	const items = [
		{ criteriaId: "1.1", verdict: "C" },
		{ criteriaId: "3.3", verdict: "manual", reason: "needs-rendered-dom" },
		{
			criteriaId: "11.1",
			verdict: "NC",
			findings: [
				{
					file: "src/A.tsx",
					line: 4,
					message: "Champ sans étiquette.",
					normativeRef: "11.1.1",
					severity: "bloquant",
				},
			],
		},
		{
			criteriaId: "6.1",
			verdict: "NC",
			findings: [
				{ file: "src/A.tsx", line: 5, message: "x", normativeRef: "6.1" },
			],
		},
	];
	const out = foldOutcome({
		items,
		rejected: ["6.1"],
		asked: ["1.1", "3.3", "11.1", "6.1", "8.1"],
	});
	assert.deepEqual(out.verdicts, { C: ["1.1"], manual: ["3.3"], NC: ["11.1"] });
	assert.deepEqual(out.undecided, ["3.3", "6.1", "8.1"]);
	assert.equal(out.findings.length, 1);
	assert.equal(out.findings[0].ruleId, "agent:11.1");
	assert.equal(out.findings[0].severity, "bloquant");
	assert.deepEqual(refusalReasons(["criterion 6.1: no file", "noise"]), {
		6.1: "no file",
	});
});

test("only the new side of a diff's hunks can carry a comment", () => {
	const patch = [
		"@@ -1,3 +1,4 @@",
		" a",
		"-b",
		"+B",
		"+C",
		" d",
		"@@ -10,2 +20,2 @@ ctx",
		" x",
		"\\ No newline at end of file",
	].join("\n");
	assert.deepEqual([...rightSideLines(patch)], [1, 2, 3, 4, 20]);
	assert.equal(rightSideLines(undefined).size, 0);
});

test("comments go inline once, on diff lines, and nowhere when the head moved", () => {
	const doc = reviewDoc({
		findings: [
			finding(),
			finding({ line: 40, criterion: "3.1", criteria: ["3.1", "3.2"] }),
		],
	});
	const findings = reviewFindings(doc);
	assert.equal(findings[0].path, "packages/app/src/A.tsx");
	const diffLines = new Map([["packages/app/src/A.tsx", new Set([12])]]);
	const first = planComments({
		findings,
		diffLines,
		posted: new Set(),
		stale: "",
	});
	assert.equal(first.inline.length, 1);
	assert.equal(first.unanchored.length, 1, "line 40 is outside the diff");
	assert.match(
		first.inline[0].body,
		/^\*\*RGAA 1\.1\*\* · majeur — Image sans alternative\./,
	);
	const posted = postedKeys(first.inline.map((c) => c.body));
	assert.ok(posted.has(findingKey(findings[0])));
	const second = planComments({ findings, diffLines, posted, stale: "" });
	assert.equal(second.inline.length, 0);
	assert.equal(second.alreadyPosted, 1);
	const stale = planComments({
		findings,
		diffLines,
		posted: new Set(),
		stale: "a → b",
	});
	assert.equal(stale.inline.length, 0);
	assert.equal(stale.unanchored.length, 2);
	assert.match(commentBody(findings[1]), /\(aussi 3\.2\)/);
});

test("the status is informational, fails on the gate severity and errors rather than going silently green", () => {
	const status = (doc, extra = {}) =>
		decideStatus({ doc, gateSeverity: "bloquant", ...extra }).state;
	assert.equal(status(null), "error");
	assert.equal(
		status(reviewDoc({ state: "unresolved", reason: "no merge-base" })),
		"error",
	);
	assert.equal(status(reviewDoc({ state: "error", reason: "crash" })), "error");
	assert.equal(
		status(reviewDoc({ adjudication: { status: "pending" } })),
		"error",
	);
	assert.equal(
		status(reviewDoc({ adjudication: { status: "failed" } })),
		"error",
	);
	assert.equal(status(reviewDoc(), { publishError: "HTTP 500" }), "error");
	assert.equal(status(reviewDoc({ state: "nothing" })), "success");
	assert.equal(status(reviewDoc()), "success");
	assert.equal(status(reviewDoc({ findings: [finding()] })), "success");
	assert.equal(
		status(reviewDoc({ findings: [finding({ severity: "bloquant" })] })),
		"failure",
	);
	assert.equal(
		status(reviewDoc({ findings: [finding({ severity: "" })] })),
		"failure",
		"unknown severity counts as blocking",
	);
	assert.equal(
		decideStatus({
			doc: reviewDoc({ findings: [finding()] }),
			gateSeverity: "majeur",
		}).state,
		"failure",
	);
	const long = decideStatus({
		doc: reviewDoc({ state: "error", reason: "x".repeat(300) }),
		gateSeverity: "bloquant",
	});
	assert.ok(long.description.length <= 140);
});

test("the sticky summary says when no model ran and links the run", () => {
	const doc = reviewDoc({ asked: [], adjudication: { status: "not-needed" } });
	const body = summaryBody({
		doc,
		status: decideStatus({ doc, gateSeverity: "bloquant" }),
		unanchored: [],
		inlineCount: 0,
		alreadyPosted: 0,
		stale: "",
		runUrl: "https://example.test/run/1",
	});
	assert.ok(body.startsWith(SUMMARY_MARKER));
	assert.match(body, /sans appel de modèle/);
	assert.match(
		body,
		/\[exécution du workflow\]\(https:\/\/example\.test\/run\/1\)/,
	);
	assert.match(body, /informatif et n’est pas un check requis/);
	const failed = summaryBody({
		doc: reviewDoc({ state: "unresolved", reason: "pas de merge-base" }),
		status: { state: "error" },
		unanchored: [],
		inlineCount: 0,
		alreadyPosted: 0,
		stale: "",
		runUrl: "",
	});
	assert.match(failed, /n’a pas pu être lu/);
	assert.match(failed, /pas de merge-base/);
});

test("the sticky summary names the API error when the model never ran", () => {
	const doc = reviewDoc({
		adjudication: {
			status: "failed",
			error: "authentication_failed — OAuth token revoked",
		},
	});
	const body = summaryBody({
		doc,
		status: decideStatus({ doc, gateSeverity: "bloquant" }),
		unanchored: [],
		inlineCount: 0,
		alreadyPosted: 0,
		stale: "",
		runUrl: "",
	});
	assert.match(body, /aucun verdict exploitable/);
	assert.match(body, /Cause rapportée par le modèle : `authentication_failed — OAuth token revoked`/);
});

test("the adjudication prompt and schema stay in step with the engine side", () => {
	const prompt = read(".github/a11y-review/prompt.md");
	const keys = new Set(
		[...prompt.matchAll(/\{\{([A-Z_]+)\}\}/g)].map((m) => m[1]),
	);
	assert.deepEqual([...keys].sort(), [
		"CONTRACT",
		"CONTRACT_PATH",
		"FILES",
		"IDS",
		"PACKAGE_DIR",
		"PROTOCOL",
		"UI_FILES",
		"WORKSPACE",
	]);
	assert.match(prompt, /UNTRUSTED INPUT BOUNDARY/);
	const schema = JSON.parse(read(".github/a11y-review/verdicts.schema.json"));
	const verdict = schema.properties.verdicts.items.properties;
	assert.deepEqual(verdict.verdict.enum, ["C", "NC", "NA", "manual"]);
	assert.deepEqual(verdict.findings.items.properties.severity.enum, [
		"bloquant",
		"majeur",
		"mineur",
	]);
	assert.ok(
		!JSON.stringify(schema).includes("'"),
		"the schema is passed single-quoted in claude_args",
	);
});

test("the review workflow keeps the model read-only and the status informational", () => {
	const workflow = read(".github/workflows/a11y-review.yaml");
	assert.match(workflow, /--allowedTools "Read,Glob,Grep"/);
	for (const tool of ["Bash", "Edit", "Write", "MultiEdit", "NotebookEdit"])
		assert.match(
			workflow,
			new RegExp(`--disallowedTools "[^"]*\\b${tool}\\b`),
			tool,
		);
	for (const line of workflow
		.split("\n")
		.filter((l) => /^\s*(- )?uses:/.test(l)))
		assert.match(line, /@[0-9a-f]{40} # v/, `pinned by SHA: ${line.trim()}`);
});
