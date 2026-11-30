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
	isReviewableUiFile,
	openCriteria,
	planComments,
	postedKeys,
	reviewFindings,
	rightSideLines,
	SUMMARY_MARKER,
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
	open: [],
	openRendered: [],
	findings: [],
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

test("the criteria left to a human are the engine's, split by what decides them", () => {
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
		null,
	];
	const open = openCriteria({
		todoItems,
		keptCriteria: ["1.1", "3.2", "3.3", "8.1"],
		pageRead: false,
	});
	assert.deepEqual(open.code, ["1.1", "3.3", "8.1"]);
	assert.deepEqual(open.rendered, ["3.2"]);
	const rendered = openCriteria({
		todoItems,
		keptCriteria: ["3.2"],
		pageRead: true,
	});
	assert.deepEqual(rendered, { code: ["3.2"], rendered: [] });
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

test("the sticky summary lists the criteria left to a human and links the run", () => {
	const doc = reviewDoc({ open: ["1.1", "6.1"], openRendered: ["3.2"] });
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
	assert.match(body, /À évaluer à la relecture du code : 1\.1, 6\.1\./);
	assert.match(body, /À évaluer sur une page rendue : 3\.2\./);
	assert.match(body, /`\/review gates`/);
	assert.match(body, /`\/acci`/);
	assert.doesNotMatch(body, /modèle|arbitr/i);
	assert.match(
		body,
		/\[exécution du workflow\]\(https:\/\/example\.test\/run\/1\)/,
	);
	assert.match(body, /informatif et n’est pas un check requis/);
	const settled = summaryBody({
		doc: reviewDoc(),
		status: { state: "success" },
		unanchored: [],
		inlineCount: 0,
		alreadyPosted: 0,
		stale: "",
		runUrl: "",
	});
	assert.doesNotMatch(settled, /À évaluer|\/acci/);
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

test("the review workflow is static only, needs no secret and pins its actions", () => {
	const workflow = read(".github/workflows/a11y-review.yaml");
	assert.doesNotMatch(workflow, /secrets\./);
	assert.doesNotMatch(workflow, /claude/i);
	for (const line of workflow
		.split("\n")
		.filter((l) => /^\s*(- )?uses:/.test(l)))
		assert.match(line, /@[0-9a-f]{40} # v/, `pinned by SHA: ${line.trim()}`);
});
