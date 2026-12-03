import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { collectTooltips, toCsv } from "#scripts/export-tooltips";

const TOOLTIP_MODULE = `
type Props = { id: string; label: string; text?: string };
export function TooltipButton({ id, label, text }: Props) {
	return (
		<span id={id} aria-label={label} role="tooltip">
			{text}
		</span>
	);
}
`;

const SCREEN = `
import { TooltipButton } from "./modules/shared/TooltipButton";

const STATIC_TEXT = "Texte depuis une constante";
const LABELS = { help: "Aide contextuelle" } as const;

export function dynamicText(row: { label: string }) {
	return \`Période \${row.label}\`;
}

export function Screen({ row }: { row: { label: string } }) {
	return (
		<div>
			<TooltipButton id="literal" label="Aide" text="Texte littéral" />
			<TooltipButton id="empty" label="Aide" />
			<TooltipButton id="constant" label="Aide" text={STATIC_TEXT} />
			<TooltipButton
				id="template-dynamic"
				label={LABELS.help}
				text={\`Une période \${row.label}\`}
			/>
			<TooltipButton
				id="call"
				label="Aide"
				text={dynamicText(row)}
			/>
			<span id="span" role="tooltip">
				{STATIC_TEXT}
			</span>
			<span id="span-dynamic" role="tooltip">
				{dynamicText(row)}
			</span>
		</div>
	);
}
`;

function writeFixture(root: string, path: string, content: string): string {
	const file = join(root, path);
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, content);
	return file;
}

function fixtureProgram(files: string[]): ts.Program {
	return ts.createProgram({
		rootNames: files,
		options: {
			jsx: ts.JsxEmit.ReactJSX,
			target: ts.ScriptTarget.ES2022,
			module: ts.ModuleKind.ESNext,
			moduleResolution: ts.ModuleResolutionKind.Bundler,
			strict: true,
			skipLibCheck: true,
			noEmit: true,
		},
	});
}

function scanScreen() {
	const root = mkdtempSync(join(tmpdir(), "export-tooltips-"));
	const sourceRoot = join(root, "src");
	const tooltipModulePath = writeFixture(
		sourceRoot,
		"modules/shared/TooltipButton.tsx",
		TOOLTIP_MODULE,
	);
	const screenPath = writeFixture(sourceRoot, "Screen.tsx", SCREEN);
	const rows = collectTooltips(
		fixtureProgram([tooltipModulePath, screenPath]),
		{
			tooltipModulePath,
			sourceRoot,
		},
	);
	return { rows, sourceRoot };
}

describe("collectTooltips", () => {
	it("lists one row per call site, including the standalone role=tooltip span", () => {
		const { rows } = scanScreen();
		expect(rows.map((row) => row.id)).toEqual([
			"literal",
			"empty",
			"constant",
			"template-dynamic",
			"call",
			"span",
			"span-dynamic",
		]);
	});

	it("resolves literal and constant contents", () => {
		const { rows } = scanScreen();
		const byId = Object.fromEntries(rows.map((row) => [row.id, row]));
		expect(byId.literal).toMatchObject({
			status: "rempli",
			text: "Texte littéral",
			origin: "TooltipButton",
		});
		expect(byId.constant).toMatchObject({
			status: "rempli",
			text: "Texte depuis une constante",
		});
		expect(byId.span).toMatchObject({
			status: "rempli",
			text: "Texte depuis une constante",
			origin: "span[role=tooltip]",
		});
	});

	it("marks a button without text as empty", () => {
		const { rows } = scanScreen();
		expect(rows.find((row) => row.id === "empty")).toMatchObject({
			status: "vide",
			text: "",
		});
	});

	it("keeps the source expression when the content is dynamic", () => {
		const { rows } = scanScreen();
		const byId = Object.fromEntries(rows.map((row) => [row.id, row]));
		expect(byId.call).toMatchObject({
			status: "dynamique",
			expression: "dynamicText(row)",
		});
		expect(byId["template-dynamic"]).toMatchObject({
			status: "dynamique",
			label: "Aide contextuelle",
			expression: `\`Une période \${row.label}\``,
		});
		expect(byId["span-dynamic"]).toMatchObject({
			status: "dynamique",
			expression: "dynamicText(row)",
			origin: "span[role=tooltip]",
		});
	});

	it("records the enclosing component and the file line", () => {
		const { rows } = scanScreen();
		expect(rows[0]).toMatchObject({
			file: "Screen.tsx",
			component: "Screen",
			line: 14,
		});
	});

	it("excludes e2e, test and __tests__ files", () => {
		const root = mkdtempSync(join(tmpdir(), "export-tooltips-"));
		const sourceRoot = join(root, "src");
		const tooltipModulePath = writeFixture(
			sourceRoot,
			"modules/shared/TooltipButton.tsx",
			TOOLTIP_MODULE,
		);
		const twoLevelsUp = ".." + "/..";
		const excluded = [
			writeFixture(
				sourceRoot,
				"e2e/spec.tsx",
				'import { TooltipButton } from "../modules/shared/TooltipButton";\nexport const a = () => <TooltipButton id="e2e" label="a" text="b" />;\n',
			),
			writeFixture(
				sourceRoot,
				"test/helper.tsx",
				'import { TooltipButton } from "../modules/shared/TooltipButton";\nexport const a = () => <TooltipButton id="test" label="a" text="b" />;\n',
			),
			writeFixture(
				sourceRoot,
				"feature/__tests__/thing.tsx",
				`import { TooltipButton } from "${twoLevelsUp}/modules/shared/TooltipButton";\nexport const a = () => <TooltipButton id="tests" label="a" text="b" />;\n`,
			),
			writeFixture(
				sourceRoot,
				"feature/Thing.test.tsx",
				'import { TooltipButton } from "../modules/shared/TooltipButton";\nexport const a = () => <TooltipButton id="spec" label="a" text="b" />;\n',
			),
		];
		const rows = collectTooltips(
			fixtureProgram([tooltipModulePath, ...excluded]),
			{ tooltipModulePath, sourceRoot },
		);
		expect(rows).toEqual([]);
	});

	it("sorts rows by file then line", () => {
		const { rows } = scanScreen();
		const ordered = [...rows].sort(
			(a, b) => a.file.localeCompare(b.file) || a.line - b.line,
		);
		expect(rows).toEqual(ordered);
	});
});

describe("toCsv", () => {
	it("writes a UTF-8 BOM, a semicolon header and CRLF rows", () => {
		const csv = toCsv([
			{
				file: "src/a.tsx",
				line: 3,
				component: "A",
				origin: "TooltipButton",
				id: "a",
				label: "Aide",
				text: "Texte",
				status: "rempli",
				expression: "",
			},
		]);
		expect(csv.startsWith("\uFEFF")).toBe(true);
		expect(csv).toContain(
			"fichier;ligne;composant;origine;id;label;contenu;statut;expression",
		);
		expect(csv.endsWith("\r\n")).toBe(true);
		expect(csv).toContain("src/a.tsx;3;A;TooltipButton;a;Aide;Texte;rempli;");
	});

	it("quotes cells containing the separator, quotes or line breaks", () => {
		const csv = toCsv([
			{
				file: "src/a.tsx",
				line: 1,
				component: "A",
				origin: "TooltipButton",
				id: "a",
				label: "Aide",
				text: 'Un texte ; avec "guillemets"\net un saut',
				status: "rempli",
				expression: "",
			},
		]);
		expect(csv).toContain('"Un texte ; avec ""guillemets""\net un saut"');
	});
});
