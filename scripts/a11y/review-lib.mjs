// Pure helpers of the pull request RGAA review (.github/workflows/a11y-review.yaml).
// No I/O here: review-engine.mjs drives git and ultra11y, publish-review.mjs talks to GitHub,
// and review.test.mjs pins every rule below.

import { createHash } from "node:crypto";

export const PACKAGE_DIR = "packages/app";
export const MAX_CRITERIA = 25;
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
const asText = (value) =>
	typeof value === "string"
		? value
		: typeof value === "number"
			? String(value)
			: null;
const asLine = (value) => {
	const n =
		typeof value === "number"
			? value
			: typeof value === "string" && /^\d+$/.test(value)
				? Number(value)
				: Number.NaN;
	return Number.isInteger(n) && n >= 0 ? n : null;
};

export const SEVERITIES = ["bloquant", "majeur", "mineur"];
const RANK = { bloquant: 0, majeur: 1, mineur: 2 };
// An unknown severity ranks as blocking: a finding the gate cannot read is not waved through.
const rankOf = (severity) => (severity in RANK ? RANK[severity] : 0);

/**
 * The criteria put to the model, out of those the engine kept for the diff (`scope.keptCriteria`).
 * A criterion only a rendered page decides, on an audit that rendered no page and with no evidence
 * harvested from the change, stays open; so does every criterion past `cap` (0 = no cap).
 */
export function selectWorklist({ todoItems, keptCriteria, pageRead, cap }) {
	const kept = new Set((keptCriteria ?? []).map(String));
	const ids = [];
	const open = [];
	const items = [];
	for (const item of todoItems ?? []) {
		if (!isObject(item)) continue;
		const id = String(item.criteriaId);
		if (!kept.has(id)) continue;
		items.push(item);
		const hasEvidence =
			Array.isArray(item.evidence) && item.evidence.length > 0;
		const renderOnly =
			item.automatability === "needs-rendering" ||
			item.needsRenderedEvidence === true;
		if (!pageRead && renderOnly && !hasEvidence) open.push(id);
		else if (cap > 0 && ids.length >= cap) open.push(id);
		else ids.push(id);
	}
	return { ids, open, items };
}

const citationOf = (value) => {
	if (!isObject(value)) return null;
	const file = asText(value.file);
	const line = asLine(value.line);
	if (!file || line === null) return null;
	const out = { file, line };
	if (typeof value.snippet === "string") out.snippet = value.snippet;
	if (typeof value.selector === "string") out.selector = value.selector;
	return out;
};

const findingOf = (value) => {
	if (!isObject(value)) return null;
	const file = asText(value.file);
	const line = asLine(value.line);
	const ref = asText(value.normativeRef);
	if (!file || line === null || !ref || typeof value.message !== "string")
		return null;
	const out = { file, line, message: value.message, normativeRef: ref };
	if (typeof value.snippet === "string") out.snippet = value.snippet;
	const severity =
		typeof value.severity === "string"
			? value.severity.trim().toLowerCase()
			: "";
	if (SEVERITIES.includes(severity)) out.severity = severity;
	return out;
};

const recommendationOf = (value) => {
	const citation = citationOf(value);
	if (!citation || typeof value.message !== "string" || !value.message.trim())
		return null;
	return { ...citation, message: value.message };
};

const anchorKey = (anchor) => `${anchor.file}:${anchor.line}`;

/**
 * The model's verdicts held to what the engine's fold survives, before the engine judges them:
 * one verdict per asked id (two cancel each other), nothing for any other id, nested fields in
 * their one shape, every citation one of THIS criterion's evidence anchors (a missing snippet
 * takes the anchor's own), an NA over harvested evidence citing it, recommendations on anchors.
 * Returns the items to fold and what was dropped here, with the reason.
 */
export function sanitizeVerdicts({ raw, asked, verdicts, evidenceById }) {
	let list = raw;
	if (isObject(list) && Array.isArray(list.verdicts)) list = list.verdicts;
	if (!Array.isArray(list)) list = [];
	const allowed = new Set(asked);
	const vocabulary = (verdicts ?? []).map(String);
	const normalise = (value) => {
		if (value === undefined || value === null) return null;
		const key = String(value).trim().toLowerCase();
		return vocabulary.find((v) => v.toLowerCase() === key) ?? null;
	};
	const byId = new Map();
	const seen = new Map();
	const dropped = [];
	for (const value of list) {
		if (!isObject(value)) continue;
		const id = String(value.criteriaId ?? value.criterionId ?? "");
		if (!allowed.has(id)) {
			dropped.push({ id, reason: "critère hors de la liste arbitrée" });
			continue;
		}
		seen.set(id, (seen.get(id) ?? 0) + 1);
		const item = {
			criteriaId: id,
			verdict: normalise(value.verdict),
			justification:
				typeof value.justification === "string" ? value.justification : "",
		};
		if (typeof value.reason === "string") item.reason = value.reason;
		if (Array.isArray(value.citations))
			item.citations = value.citations.map(citationOf).filter(Boolean);
		if (Array.isArray(value.findings))
			item.findings = value.findings.map(findingOf).filter(Boolean);
		if (Array.isArray(value.recommendations))
			item.recommendations = value.recommendations
				.map(recommendationOf)
				.filter(Boolean);
		byId.set(id, item);
	}
	const items = [];
	for (const id of asked) {
		const item = byId.get(id);
		if (!item) continue;
		if (seen.get(id) > 1) {
			dropped.push({ id, reason: "plusieurs verdicts pour un même critère" });
			continue;
		}
		if (!item.verdict) {
			dropped.push({ id, reason: "verdict hors du vocabulaire du moteur" });
			continue;
		}
		const evidence = evidenceById[id] ?? [];
		const anchors = new Map(evidence.map((a) => [anchorKey(a), a]));
		const cited = item.citations ?? [];
		if (cited.some((c) => !anchors.has(anchorKey(c)))) {
			dropped.push({
				id,
				reason: "citation hors des preuves récoltées pour ce critère",
			});
			continue;
		}
		for (const citation of cited) {
			const anchor = anchors.get(anchorKey(citation));
			if (citation.snippet === undefined && typeof anchor.snippet === "string")
				citation.snippet = anchor.snippet;
		}
		if (item.verdict === "NA" && anchors.size > 0 && cited.length === 0) {
			dropped.push({ id, reason: "NA sans citer les preuves présentées" });
			continue;
		}
		if (item.recommendations)
			item.recommendations = item.recommendations.filter((r) =>
				anchors.has(anchorKey(r)),
			);
		items.push(item);
	}
	return { items, dropped };
}

/** The engine's refusal reasons (`verify --apply` `issues[]`), keyed by criterion. */
export function refusalReasons(issues) {
	const reasons = {};
	for (const issue of issues ?? []) {
		const match = /^criterion\s+([\d.]+)\s*:\s*(.*)$/s.exec(String(issue));
		if (match) reasons[match[1]] ??= match[2];
	}
	return reasons;
}

/**
 * What the fold leaves: the non-conformities of the verdicts the engine accepted (as review
 * findings), the verdict count per kind, and the asked criteria that stay « à évaluer ».
 */
export function foldOutcome({ items, rejected, asked }) {
	const refused = new Set(rejected);
	const findings = [];
	const decided = new Set();
	const verdicts = {};
	for (const item of items) {
		if (refused.has(item.criteriaId)) continue;
		verdicts[item.verdict] = [
			...(verdicts[item.verdict] ?? []),
			item.criteriaId,
		];
		if (item.verdict !== "manual") decided.add(item.criteriaId);
		if (item.verdict !== "NC") continue;
		for (const f of item.findings ?? [])
			findings.push({
				criterion: item.criteriaId,
				criteria: [item.criteriaId],
				file: f.file,
				line: f.line,
				severity: f.severity ?? "majeur",
				message: f.message,
				remediation: "",
				ruleId: `agent:${item.criteriaId}`,
				source: "agent",
			});
	}
	return {
		findings,
		verdicts,
		undecided: asked.filter((id) => !decided.has(id)),
	};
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
	const origin =
		f.source === "agent"
			? "Non-conformité retenue à l’arbitrage et acceptée par le moteur"
			: "Constat du moteur ultra11y";
	body += `\n\n<sub>${origin}${f.ruleId ? ` · ${code(f.ruleId)}` : ""}</sub>`;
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

/** Engine findings first then accepted non-conformities, one per anchor and message, by gravity. */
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
 * The commit status. Informational by design — it must never be a required check: an adjudicated
 * RGAA verdict is a judgement the fold can leave « à évaluer ». As in the iterion rgaa-review bot,
 * `failure` when a finding reaches `gateSeverity`, `success` otherwise; and `error` — never a
 * silent green — when the scope could not be read, the engine crashed, the adjudication did not
 * complete, or the result is unreadable.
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
	if (["pending", "failed"].includes(doc.adjudication?.status))
		return {
			state: "error",
			description:
				"L’arbitrage des critères n’a pas abouti : revue incomplète.",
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

const ADJUDICATION_NOTE = {
	"not-needed":
		"Analyse statique seule, sans appel de modèle : le moteur n’a gardé aucun critère à arbitrer pour ce diff.",
	"skipped-no-token":
		"Analyse statique seule, sans appel de modèle : le secret `CLAUDE_CODE_OAUTH_TOKEN` n’est pas disponible pour ce workflow.",
	pending:
		"⚠ L’arbitrage par le modèle n’a pas abouti (job en échec ou annulé) : seuls les constats statiques sont publiés.",
	failed:
		"⚠ L’arbitrage par le modèle n’a rendu aucun verdict exploitable : seuls les constats statiques sont publiés.",
};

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
		const adjudication = doc.adjudication ?? {};
		const lines = [
			`Fichiers d’interface relus : ${(doc.uiFiles ?? []).length}.`,
			`Critères que le diff peut affecter : ${doc.kept ?? 0} (${doc.dropped ?? 0} écartés par le moteur, sans rien à arbitrer) ; ${(doc.asked ?? []).length} retenus pour l’arbitrage (${MAX_CRITERIA} au plus).`,
		];
		const verdicts = adjudication.verdicts ?? {};
		const judged = ["C", "NC", "NA", "manual"]
			.filter((v) => verdicts[v]?.length)
			.map(
				(v) =>
					`${v === "manual" ? "à évaluer" : v} : ${verdicts[v].join(", ")}`,
			);
		if (judged.length) lines.push(`Critères jugés — ${judged.join(" · ")}.`);
		const refused = adjudication.rejected ?? [];
		if (refused.length)
			lines.push(
				`Verdicts refusés par le moteur (restent « à évaluer ») : ${refused.map((r) => `${r.id}${r.issue ? ` (${r.issue})` : ""}`).join(" ; ")}.`,
			);
		const dropped = adjudication.droppedByBot ?? [];
		if (dropped.length)
			lines.push(
				`Verdicts écartés avant le moteur : ${dropped.map((d) => `${d.id || "?"} (${d.reason})`).join(" ; ")}.`,
			);
		if ((doc.open ?? []).length)
			lines.push(
				`Restent à évaluer (page rendue ou relecture humaine) : ${doc.open.join(", ")}.`,
			);
		out.push("", lines.join("\n"));
		if (ADJUDICATION_NOTE[adjudication.status])
			out.push("", ADJUDICATION_NOTE[adjudication.status]);
		if (adjudication.status === "failed" && adjudication.error)
			out.push(`Cause rapportée par le modèle : \`${String(adjudication.error).replaceAll("`", "'").slice(0, 300)}\``);
		if (adjudication.status === "done" && adjudication.model) {
			const meta = [adjudication.model];
			if (Number.isInteger(adjudication.turns))
				meta.push(plural(adjudication.turns, "tour", "tours"));
			out.push("", `<sub>Arbitrage : ${meta.join(" · ")}.</sub>`);
		}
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
		`Revue RGAA bornée au diff (ultra11y)${runUrl ? ` · [exécution du workflow](${runUrl})` : ""} · relancer : « Re-run jobs » sur cette exécution.`,
	);
	return out.join("\n");
}
