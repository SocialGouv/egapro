#!/usr/bin/env node
// Publishes the pull request RGAA review (.github/workflows/a11y-review.yaml): inline review
// comments on the lines of the diff (each once, across pushes), ONE sticky summary comment edited
// in place, and the informational commit status `a11y/rgaa`.
//
//   node scripts/a11y/publish-review.mjs --review <a11y-review.json> --repo <owner/name> --pr <n>
//       [--run-url <url>] [--gate-severity bloquant|majeur|mineur] [--dry-run] [--local-diff <base>]
//
// GITHUB_TOKEN authenticates the calls. --dry-run sends no write: every POST/PATCH is printed
// instead (reads still go to GitHub when a token is set). --local-diff <base> reads the diff from
// local git instead of the pull request's files, for a run without any token.
//
// A missing or unreadable review document is published as an `error` status, never skipped.
// Exit 1 when a write failed.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import {
	decideStatus,
	planComments,
	postedKeys,
	reviewFindings,
	rightSideLines,
	STATUS_CONTEXT,
	SUMMARY_MARKER,
	summaryBody,
} from "./review-lib.mjs";

const { values } = parseArgs({
	options: {
		review: { type: "string" },
		repo: { type: "string" },
		pr: { type: "string" },
		sha: { type: "string", default: "" },
		"run-url": { type: "string", default: "" },
		"gate-severity": { type: "string", default: "bloquant" },
		"dry-run": { type: "boolean", default: false },
		"local-diff": { type: "string" },
	},
});
const DRY = values["dry-run"];
const TOKEN = process.env.GITHUB_TOKEN ?? "";
const API = process.env.GITHUB_API_URL ?? "https://api.github.com";
if (!values.repo || !/^\d+$/.test(values.pr ?? "")) {
	console.error(
		"usage: publish-review.mjs --review <file> --repo <owner/name> --pr <n> [...]",
	);
	process.exit(2);
}
if (!TOKEN && !(DRY && values["local-diff"])) {
	console.error(
		"publish-review: GITHUB_TOKEN is required (or --dry-run --local-diff <base>)",
	);
	process.exit(2);
}
const REPO = `${API}/repos/${values.repo}`;

async function github(method, path, body) {
	const url = path.startsWith("http") ? path : `${REPO}${path}`;
	if (DRY && method !== "GET") {
		console.log(`\n=== DRY RUN ${method} ${url}`);
		console.log(JSON.stringify(body, null, 2));
		return { ok: true, data: { id: 0 } };
	}
	const response = await fetch(url, {
		method,
		headers: {
			accept: "application/vnd.github+json",
			authorization: `Bearer ${TOKEN}`,
			"x-github-api-version": "2022-11-28",
			...(body ? { "content-type": "application/json" } : {}),
		},
		body: body ? JSON.stringify(body) : undefined,
	});
	const text = await response.text();
	const data = text ? JSON.parse(text) : null;
	if (!response.ok)
		return {
			ok: false,
			status: response.status,
			message:
				`${method} ${path} → HTTP ${response.status} ${data?.message ?? ""}`.trim(),
		};
	return { ok: true, data };
}

async function getAll(path) {
	const items = [];
	for (let page = 1; ; page += 1) {
		const sep = path.includes("?") ? "&" : "?";
		const r = await github("GET", `${path}${sep}per_page=100&page=${page}`);
		if (!r.ok) throw new Error(r.message);
		items.push(...r.data);
		if (r.data.length < 100) return items;
	}
}

function readReview(file) {
	try {
		const doc = JSON.parse(readFileSync(file, "utf8"));
		return doc?.kind === "a11y-review" && doc.schemaVersion === 1 ? doc : null;
	} catch {
		return null;
	}
}

/** Lines a comment can sit on, per repository path. */
async function diffLines() {
	const lines = new Map();
	if (values["local-diff"]) {
		const out = execFileSync(
			"git",
			["diff", "--unified=3", values["local-diff"], "HEAD"],
			{ encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
		);
		for (const part of out.split(/^diff --git /m).slice(1)) {
			const path = /^\+\+\+ b\/(.+)$/m.exec(part)?.[1];
			if (path)
				lines.set(path, rightSideLines(part.slice(part.indexOf("\n@@") + 1)));
		}
		return lines;
	}
	for (const file of await getAll(`/pulls/${values.pr}/files`))
		lines.set(file.filename, rightSideLines(file.patch));
	return lines;
}

const isOwnBot = (user) => user?.type === "Bot";

async function main() {
	const doc = readReview(values.review);
	const sha = doc?.reviewedSha || values.sha;
	let publishError = "";
	let inlineCount = 0;
	let alreadyPosted = 0;
	let unanchored = [];
	let stale = "";

	try {
		const findings = doc ? reviewFindings(doc) : [];
		if (TOKEN) {
			const pr = await github("GET", `/pulls/${values.pr}`);
			if (!pr.ok) throw new Error(pr.message);
			const head = pr.data.head.sha;
			if (doc && head !== doc.reviewedSha)
				stale = `${doc.reviewedSha.slice(0, 12)} → ${head.slice(0, 12)}`;
		}
		const posted = TOKEN
			? postedKeys(
					(await getAll(`/pulls/${values.pr}/comments`))
						.filter((c) => isOwnBot(c.user))
						.map((c) => c.body),
				)
			: new Set();
		const plan = planComments({
			findings,
			diffLines: findings.length ? await diffLines() : new Map(),
			posted,
			stale,
		});
		unanchored = plan.unanchored;
		alreadyPosted = plan.alreadyPosted;

		if (plan.inline.length) {
			const r = await github("POST", `/pulls/${values.pr}/reviews`, {
				commit_id: doc.reviewedSha,
				event: "COMMENT",
				body: `Revue RGAA automatique : ${plan.inline.length} nouveau${plan.inline.length > 1 ? "x" : ""} constat${plan.inline.length > 1 ? "s" : ""} en ligne. Synthèse dans le commentaire récapitulatif.`,
				comments: plan.inline,
			});
			if (r.ok) inlineCount = plan.inline.length;
			else {
				// GitHub refused an anchor: the findings still reach the summary.
				console.error(
					`publish-review: inline review refused (${r.message}), moved to the summary`,
				);
				const keys = new Set(plan.inline.map((c) => `${c.path}:${c.line}`));
				unanchored = [
					...unanchored,
					...findings.filter((f) => keys.has(`${f.path}:${f.line}`)),
				];
			}
		}
	} catch (error) {
		publishError = error.message;
	}

	const status = decideStatus({
		doc,
		gateSeverity: values["gate-severity"],
		publishError,
	});
	try {
		const body = summaryBody({
			doc,
			status,
			unanchored,
			inlineCount,
			alreadyPosted,
			stale,
			runUrl: values["run-url"],
		});
		const existing = TOKEN
			? (await getAll(`/issues/${values.pr}/comments`)).find(
					(c) => isOwnBot(c.user) && c.body?.includes(SUMMARY_MARKER),
				)
			: undefined;
		// A pull request with nothing to review gets no new comment, only its status.
		if (existing) {
			const r = await github("PATCH", `/issues/comments/${existing.id}`, {
				body,
			});
			if (!r.ok) throw new Error(r.message);
		} else if (doc?.state !== "nothing") {
			const r = await github("POST", `/issues/${values.pr}/comments`, { body });
			if (!r.ok) throw new Error(r.message);
		}
	} catch (error) {
		publishError ||= error.message;
	}

	const finalStatus = publishError
		? decideStatus({ doc, gateSeverity: values["gate-severity"], publishError })
		: status;
	if (!sha) {
		console.error("publish-review: no commit to set the status on");
		process.exit(1);
	}
	const r = await github("POST", `/statuses/${sha}`, {
		state: finalStatus.state,
		context: STATUS_CONTEXT,
		description: finalStatus.description,
		...(values["run-url"] ? { target_url: values["run-url"] } : {}),
	});
	if (!r.ok) publishError ||= r.message;
	console.log(
		`publish-review: status ${finalStatus.state} — ${finalStatus.description}; ${inlineCount} inline, ${alreadyPosted} already posted, ${unanchored.length} in the summary`,
	);
	if (publishError) {
		console.error(`publish-review: ${publishError}`);
		process.exit(1);
	}
}

await main();
