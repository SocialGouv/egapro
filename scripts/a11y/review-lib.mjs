// Pure helpers of the pull request RGAA review (.github/workflows/a11y-review.yaml).
// No I/O here: review-engine.mjs drives git and ultra11y, publish-review.mjs talks to GitHub,
// and review.test.mjs pins every rule below.

import { createHash } from "node:crypto";

export const PACKAGE_DIR = "packages/app";
export const STATUS_CONTEXT = "a11y/rgaa";
export const SUMMARY_MARKER = "<!-- a11y-review:summary -->";
const FINDING_MARKER_PREFIX = "<!-- a11y-review:finding ";

const UI_FILE = /\.(tsx|jsx|html|htm|css|scss)$/;
const NOT_SHIPPED =
	/(\.test\.|\.spec\.|(^|\/)e2e\/|(^|\/)__tests__\/|\.stories\.|(^|\/)__mocks__\/)/;

/** A changed file the review reads: interface code a user can reach, not a test, story or mock. */
export function isReviewableUiFile(file) {
	return UI_FILE.test(file) && !NOT_SHIPPED.test(file);
}

const isObject = (value) =>
	value !== null && typeof value === "object" && !Array.isArray(value);
const asLine = (value) => {
	const n =
		typeof value === "number"
			? value
			: typeof value === "string" && /^\d+$/.test(value)
				? Number(value)
				: Number.NaN;
	return Number.isInteger(n) && n >= 0 ? n : null;
};

const RANK = { bloquant: 0, majeur: 1, mineur: 2 };
// An unknown severity ranks as blocking: a finding the gate cannot read is not waved through.
const rankOf = (severity) => (severity in RANK ? RANK[severity] : 0);

/**
 * The criteria the engine kept for the diff (`scope.keptCriteria`) that no static rule decides,
 * left to a human reviewer: those a reading of the code can settle, and those only a rendered
 * page decides (on an audit that rendered no page and harvested no evidence from the change).
 */
export function openCriteria({ todoItems, keptCriteria, pageRead }) {
	const kept = new Set((keptCriteria ?? []).map(String));
	const code = [];
	const rendered = [];
	for (const item of todoItems ?? []) {
		if (!isObject(item)) continue;
		const id = String(item.criteriaId);
		if (!kept.has(id)) continue;
		const hasEvidence =
			Array.isArray(item.evidence) && item.evidence.length > 0;
		const renderOnly =
			item.automatability === "needs-rendering" ||
			item.needsRenderedEvidence === true;
		if (!pageRead && renderOnly && !hasEvidence) rendered.push(id);
		else code.push(id);
	}
	return { code, rendered };
}

/** An engine `review.json` finding (schemaVersion 1) in the review's own shape. */
export function engineFinding(f) {
	const criterion = String(f.criterion ?? "");
	return {
		criterion,
		criteria:
			Array.isArray(f.criteria) && f.criteria.length
				? f.criteria.map(String)
				: [criterion],
		file: String(f.file ?? ""),
		line: asLine(f.line) ?? 0,
		severity: String(f.severity ?? "").toLowerCase(),
		message: String(f.message ?? ""),
		remediation: String(f.remediation ?? ""),
		ruleId: String(f.ruleId ?? ""),
		source: "engine",
	};
}

/** The lines of the new side of a unified diff patch (GitHub's `patch`), the ones a comment can sit on. */
export function rightSideLines(patch) {
	const lines = new Set();
	let next = 0;
	for (const row of String(patch ?? "").split("\n")) {
		const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(row);
		if (hunk) {
			next = Number(hunk[1]);
			continue;
		}
		if (next === 0 || row.startsWith("-") || row.startsWith("\\")) continue;
		lines.add(next);
		next += 1;
	}
	return lines;
}

/** Repository path of a file the engine named from the package directory. */
export const repoPath = (packageDir, file) =>
	!file ? file : packageDir ? `${packageDir}/${file}` : file;

/** Stable identity of a finding across pushes: file, line, criterion and rule. */
export function findingKey(f) {
	return createHash("sha256")
		.update([f.path, f.line, f.criterion, f.ruleId].join("\u0000"))
		.digest("hex")
		.slice(0, 16);
}

export const findingMarker = (key) => `${FINDING_MARKER_PREFIX}${key} -->`;

/** The finding keys already posted, read from earlier comment bodies. */
export function postedKeys(bodies) {
	const keys = new Set();
	const pattern = /<!-- a11y-review:finding ([0-9a-f]{16}) -->/g;
	for (const body of bodies) {
		for (const match of String(body ?? "").matchAll(pattern))
			keys.add(match[1]);
	}
	return keys;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const code = (text) => `\`${String(text).replace(/`/g, "")}\``;

/** The French body of one inline comment, ending with its dedupe marker. */
export function commentBody(f) {
	const others = f.criteria.filter((c) => c !== f.criterion);
	let body = `**RGAA ${f.criterion}**${others.length ? ` (aussi ${others.join(", ")})` : ""} · ${f.severity || "sévérité inconnue"} — ${f.message}`;
	if (f.remediation) body += `\n\nCorrection : ${f.remediation}`;
	body += `\n\n<sub>Constat du moteur ultra11y${f.ruleId ? ` · ${code(f.ruleId)}` : ""}</sub>`;
	return `${body}\n${findingMarker(findingKey(f))}`;
}

/**
 * Which findings go inline (new, on a line of the pull request's diff, review not stale), which
 * were already posted, and which only the summary can carry.
 */
export function planComments({ findings, diffLines, posted, stale }) {
	const inline = [];
	const unanchored = [];
	let alreadyPosted = 0;
	for (const f of findings) {
		const onDiff =
			!stale && f.path && f.line > 0 && diffLines.get(f.path)?.has(f.line);
		if (!onDiff) {
			unanchored.push(f);
			continue;
		}
		if (posted.has(findingKey(f))) {
			alreadyPosted += 1;
			continue;
		}
		inline.push({
			path: f.path,
			line: f.line,
			side: "RIGHT",
			body: commentBody(f),
		});
	}
	return { inline, unanchored, alreadyPosted };
}

/** The engine findings, one per anchor and message, by gravity. */
export function reviewFindings(doc) {
	const seen = new Set();
	const out = [];
	for (const f of doc.findings ?? []) {
		if (!isObject(f)) continue;
		const finding = {
			...f,
			criteria: Array.isArray(f.criteria) ? f.criteria : [f.criterion],
			path: repoPath(doc.packageDir, String(f.file ?? "")),
			line: asLine(f.line) ?? 0,
		};
		const key = `${finding.path}|${finding.line}|${finding.criterion}|${finding.message}`;
		if (seen.has(key)) continue;
		seen.add(key);
		out.push(finding);
	}
	return out.sort(
		(a, b) =>
			rankOf(a.severity) - rankOf(b.severity) ||
			a.path.localeCompare(b.path) ||
			a.line - b.line,
	);
}

/**
 * The commit status. Informational by design — it must never be a required check: the criteria
 * that need judgement stay « à évaluer » for a human. As in the iterion rgaa-review bot,
 * `failure` when a finding reaches `gateSeverity`, `success` otherwise; and `error` — never a
 * silent green — when the scope could not be read, the engine crashed, the publication was
 * incomplete, or the result is unreadable.
 */
export function decideStatus({ doc, gateSeverity, publishError }) {
	const clip = (text) => (text.length > 140 ? `${text.slice(0, 139)}…` : text);
	if (!isObject(doc))
		return {
			state: "error",
			description: "Résultat de la revue illisible : aucune revue publiée.",
		};
	if (doc.state === "unresolved")
		return {
			state: "error",
			description: clip(
				`Périmètre du diff illisible, aucun code relu${doc.reason ? ` : ${doc.reason}` : ""}`,
			),
		};
	if (doc.state === "error")
		return {
			state: "error",
			description: clip(
				`Moteur ultra11y en échec${doc.reason ? ` : ${doc.reason}` : ""}`,
			),
		};
	if (publishError)
		return {
			state: "error",
			description: clip(`Publication incomplète : ${publishError}`),
		};
	if (doc.state === "nothing")
		return {
			state: "success",
			description: "Aucun fichier d’interface à relire (informatif).",
		};
	const floor = gateSeverity in RANK ? RANK[gateSeverity] : 0;
	const findings = reviewFindings(doc);
	const blocking = findings.filter((f) => rankOf(f.severity) <= floor).length;
	if (blocking > 0)
		return {
			state: "failure",
			description: clip(
				`${plural(blocking, "non-conformité", "non-conformités")} ≥ ${gateSeverity} sur ${findings.length} (informatif, non bloquant)`,
			),
		};
	return {
		state: "success",
		description: clip(
			findings.length
				? `${plural(findings.length, "constat", "constats")} sous le seuil ${gateSeverity} (informatif)`
				: "Aucune non-conformité RGAA sur les fichiers modifiés (informatif)",
		),
	};
}

const JUDGEMENT_NOTE =
	"Ces critères demandent un jugement que l’analyse statique ne porte pas : `/review gates` en local (skill `review-a11y`) sur le diff, ou `/acci` sur la pull request pour l’audit RGAA complet par le bot iterion, à la demande.";

/** The one sticky summary comment, in French. */
export function summaryBody({
	doc,
	status,
	unanchored,
	inlineCount,
	alreadyPosted,
	stale,
	runUrl,
}) {
	const out = [SUMMARY_MARKER];
	const findings = isObject(doc) ? reviewFindings(doc) : [];
	if (!isObject(doc)) {
		out.push(
			"**Revue RGAA — résultat illisible : aucune revue publiée.**",
			"",
			"Le document de revue n’a pas pu être lu. Relancer le workflow.",
		);
	} else if (doc.state === "unresolved" || doc.state === "error") {
		out.push(
			doc.state === "unresolved"
				? "**Revue RGAA — le périmètre de la pull request n’a pas pu être lu : aucune revue.**"
				: "**Revue RGAA — le moteur ultra11y a échoué : aucune revue.**",
			"",
			`${doc.reason ? `Cause : ${doc.reason}. ` : ""}Aucun code n’a été relu ; le statut est en erreur. Relancer le workflow.`,
		);
	} else if (doc.state === "nothing") {
		out.push(
			"**Revue RGAA — aucun fichier d’interface modifié : rien à relire.**",
		);
		if (doc.reason) out.push("", `${doc.reason}.`);
	} else if (findings.length) {
		const bySeverity = {};
		for (const f of findings)
			bySeverity[f.severity || "?"] = (bySeverity[f.severity || "?"] ?? 0) + 1;
		out.push(
			`**Revue RGAA — ${plural(findings.length, "non-conformité", "non-conformités")} sur les fichiers modifiés.**`,
			"",
			Object.keys(bySeverity)
				.sort((a, b) => rankOf(a) - rankOf(b))
				.map((s) => `${bySeverity[s]} ${s}`)
				.join(" · "),
		);
	} else {
		out.push(
			"**Revue RGAA — aucune non-conformité sur les fichiers modifiés.**",
		);
	}

	if (isObject(doc) && doc.state === "review") {
		const open = doc.open ?? [];
		const rendered = doc.openRendered ?? [];
		const lines = [
			`Fichiers d’interface relus : ${(doc.uiFiles ?? []).length}.`,
			`Critères que le diff peut affecter : ${doc.kept ?? 0} (${doc.dropped ?? 0} écartés par le moteur).`,
		];
		if (open.length)
			lines.push(`À évaluer à la relecture du code : ${open.join(", ")}.`);
		if (rendered.length)
			lines.push(`À évaluer sur une page rendue : ${rendered.join(", ")}.`);
		out.push("", lines.join("\n"));
		if (open.length || rendered.length) out.push("", JUDGEMENT_NOTE);
	}

	if (inlineCount > 0 || alreadyPosted > 0)
		out.push(
			"",
			`Commentaires en ligne : ${inlineCount} nouveau${inlineCount > 1 ? "x" : ""}${alreadyPosted ? `, ${alreadyPosted} déjà publié${alreadyPosted > 1 ? "s" : ""} sur une poussée précédente` : ""}.`,
		);
	if (stale)
		out.push(
			"",
			`⚠ La tête de la pull request a changé depuis la revue (${stale}) : constats conservés ci-dessous sans ancrage. Un nouveau passage suit la poussée.`,
		);
	if (unanchored.length) {
		out.push("", "**Constats hors des lignes du diff**");
		for (const f of unanchored) {
			const body = commentBody(f).replace(/\n<!-- a11y-review:finding .*$/, "");
			out.push(
				"",
				`${code(`${f.path || "(fichier non précisé)"}:${f.line}`)}`,
				"",
				body,
			);
		}
	}
	out.push(
		"",
		`<sub>Statut ${code(STATUS_CONTEXT)} : ${status.state}. Il est informatif et n’est pas un check requis : il ne bloque pas la fusion.</sub>`,
	);
	out.push(
		"",
		"---",
		`Revue RGAA statique bornée au diff (ultra11y)${runUrl ? ` · [exécution du workflow](${runUrl})` : ""} · relancer : « Re-run jobs » sur cette exécution.`,
	);
	return out.join("\n");
}
