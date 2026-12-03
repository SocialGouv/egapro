import { writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { argv } from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

export type TooltipOrigin = "TooltipButton" | "span[role=tooltip]";

export type TooltipStatus = "rempli" | "vide" | "dynamique";

export type TooltipRow = {
	file: string;
	line: number;
	component: string;
	origin: TooltipOrigin;
	id: string;
	label: string;
	text: string;
	status: TooltipStatus;
	expression: string;
};

type CollectOptions = {
	tooltipModulePath: string;
	sourceRoot: string;
};

const UNRESOLVED = Symbol("unresolved");

const HEADER = [
	"fichier",
	"ligne",
	"composant",
	"origine",
	"id",
	"label",
	"contenu",
	"statut",
	"expression",
] as const;

function unwrapExpression(expression: ts.Expression): ts.Expression {
	return ts.isParenthesizedExpression(expression)
		? unwrapExpression(expression.expression)
		: expression;
}

function resolveExpression(
	expression: ts.Expression,
	checker: ts.TypeChecker,
): string | typeof UNRESOLVED {
	const node = unwrapExpression(expression);
	if (
		ts.isStringLiteralLike(node) ||
		ts.isNoSubstitutionTemplateLiteral(node)
	) {
		return node.text;
	}
	if (ts.isTemplateExpression(node)) {
		let text = node.head.text;
		for (const span of node.templateSpans) {
			const value = resolveExpression(span.expression, checker);
			if (value === UNRESOLVED) return UNRESOLVED;
			text += value + span.literal.text;
		}
		return text;
	}
	const type = checker.getTypeAtLocation(node);
	return type.isStringLiteral() ? type.value : UNRESOLVED;
}

function readAttribute(
	opening: ts.JsxOpeningLikeElement,
	name: string,
	checker: ts.TypeChecker,
): { raw: string; value: string | typeof UNRESOLVED } | undefined {
	const attribute = opening.attributes.properties.find(
		(property): property is ts.JsxAttribute =>
			ts.isJsxAttribute(property) && property.name.getText() === name,
	);
	if (!attribute) return undefined;
	const initializer = attribute.initializer;
	if (!initializer) return { raw: "", value: "" };
	if (ts.isStringLiteral(initializer)) {
		return { raw: initializer.text, value: initializer.text };
	}
	if (!ts.isJsxExpression(initializer)) {
		return { raw: initializer.getText(), value: UNRESOLVED };
	}
	const expression = initializer.expression;
	if (!expression) return { raw: initializer.getText(), value: UNRESOLVED };
	return {
		raw: expression.getText(),
		value: resolveExpression(expression, checker),
	};
}

function resolveAttributeText(
	attribute: { raw: string; value: string | typeof UNRESOLVED } | undefined,
): string {
	if (!attribute) return "";
	return attribute.value === UNRESOLVED ? attribute.raw : attribute.value;
}

function resolveChildren(
	children: ts.NodeArray<ts.JsxChild>,
	checker: ts.TypeChecker,
): { raw: string; value: string | typeof UNRESOLVED } {
	const parts: string[] = [];
	for (const child of children) {
		if (ts.isJsxText(child)) {
			parts.push(child.text);
			continue;
		}
		if (ts.isJsxExpression(child)) {
			if (!child.expression) continue;
			const value = resolveExpression(child.expression, checker);
			if (value === UNRESOLVED) {
				return { raw: child.expression.getText(), value: UNRESOLVED };
			}
			parts.push(value);
			continue;
		}
		return { raw: child.getText(), value: UNRESOLVED };
	}
	return { raw: "", value: parts.join("").replace(/\s+/g, " ").trim() };
}

function enclosingComponentName(
	node: ts.Node,
	sourceFile: ts.SourceFile,
): string {
	let current: ts.Node | undefined = node.parent;
	while (current) {
		if (ts.isFunctionDeclaration(current) && current.name) {
			return current.name.text;
		}
		if (ts.isMethodDeclaration(current)) {
			return current.name.getText(sourceFile);
		}
		if (ts.isFunctionExpression(current) && current.name) {
			return current.name.text;
		}
		if (ts.isArrowFunction(current) || ts.isFunctionExpression(current)) {
			const parent = current.parent;
			if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) {
				return parent.name.text;
			}
			if (ts.isPropertyAssignment(parent)) {
				return parent.name.getText(sourceFile);
			}
		}
		current = current.parent;
	}
	return "(module)";
}

function hasRoleTooltip(opening: ts.JsxOpeningLikeElement): boolean {
	return opening.attributes.properties.some(
		(property) =>
			ts.isJsxAttribute(property) &&
			property.name.getText() === "role" &&
			property.initializer !== undefined &&
			ts.isStringLiteral(property.initializer) &&
			property.initializer.text === "tooltip",
	);
}

function resolvesToTooltipModule(
	tagName: ts.JsxTagNameExpression,
	checker: ts.TypeChecker,
	tooltipModulePath: string,
): boolean {
	const symbol = checker.getSymbolAtLocation(tagName);
	if (!symbol) return false;
	const target =
		symbol.flags & ts.SymbolFlags.Alias
			? checker.getAliasedSymbol(symbol)
			: symbol;
	return (target.declarations ?? []).some(
		(declaration) =>
			resolve(declaration.getSourceFile().fileName) === tooltipModulePath,
	);
}

function isScannedFile(fileName: string, sourceRoot: string): boolean {
	const normalized = resolve(fileName);
	if (!normalized.startsWith(`${sourceRoot}${sep}`)) return false;
	if (!normalized.endsWith(".tsx")) return false;
	return !(
		normalized.includes(`${sep}e2e${sep}`) ||
		normalized.includes(`${sep}test${sep}`) ||
		normalized.includes(`${sep}__tests__${sep}`) ||
		normalized.endsWith(".test.tsx") ||
		normalized.endsWith(".spec.tsx")
	);
}

function buildRow(
	node: ts.Node,
	opening: ts.JsxOpeningLikeElement,
	origin: TooltipOrigin,
	checker: ts.TypeChecker,
	sourceRoot: string,
): TooltipRow {
	const sourceFile = node.getSourceFile();
	const children = ts.isJsxElement(node) ? node.children : undefined;
	const content =
		origin === "TooltipButton"
			? readAttribute(opening, "text", checker)
			: children
				? resolveChildren(children, checker)
				: undefined;
	const resolvedContent = content?.value ?? UNRESOLVED;
	const status: TooltipStatus =
		content === undefined
			? "vide"
			: resolvedContent === UNRESOLVED
				? "dynamique"
				: resolvedContent.trim() === ""
					? "vide"
					: "rempli";
	const line =
		sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line +
		1;
	return {
		file: relative(sourceRoot, sourceFile.fileName).split(sep).join("/"),
		line,
		component: enclosingComponentName(node, sourceFile),
		origin,
		id: resolveAttributeText(readAttribute(opening, "id", checker)),
		label:
			origin === "TooltipButton"
				? resolveAttributeText(readAttribute(opening, "label", checker))
				: "",
		text:
			status === "rempli" && typeof resolvedContent === "string"
				? resolvedContent
				: "",
		status,
		expression: status === "dynamique" ? (content?.raw ?? "") : "",
	};
}

export function collectTooltips(
	program: ts.Program,
	options: CollectOptions,
): TooltipRow[] {
	const checker = program.getTypeChecker();
	const tooltipModulePath = resolve(options.tooltipModulePath);
	const sourceRoot = resolve(options.sourceRoot);
	const rows: TooltipRow[] = [];

	const visit = (node: ts.Node): void => {
		if (ts.isJsxSelfClosingElement(node) || ts.isJsxElement(node)) {
			const opening = ts.isJsxSelfClosingElement(node)
				? node
				: node.openingElement;
			const sourceFile = node.getSourceFile();
			if (isScannedFile(sourceFile.fileName, sourceRoot)) {
				const tagName = opening.tagName;
				if (resolvesToTooltipModule(tagName, checker, tooltipModulePath)) {
					rows.push(
						buildRow(node, opening, "TooltipButton", checker, sourceRoot),
					);
				} else if (
					hasRoleTooltip(opening) &&
					resolve(sourceFile.fileName) !== tooltipModulePath
				) {
					rows.push(
						buildRow(node, opening, "span[role=tooltip]", checker, sourceRoot),
					);
				}
			}
		}
		ts.forEachChild(node, visit);
	};

	for (const sourceFile of program.getSourceFiles()) {
		if (sourceFile.isDeclarationFile) continue;
		if (!isScannedFile(sourceFile.fileName, sourceRoot)) continue;
		ts.forEachChild(sourceFile, visit);
	}

	return rows.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}

function escapeCell(value: string): string {
	return /[;"\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

export function toCsv(rows: TooltipRow[]): string {
	const lines = [
		HEADER.join(";"),
		...rows.map((row) =>
			[
				row.file,
				String(row.line),
				row.component,
				row.origin,
				row.id,
				row.label,
				row.text,
				row.status,
				row.expression,
			]
				.map(escapeCell)
				.join(";"),
		),
	];
	return `\uFEFF${lines.join("\r\n")}\r\n`;
}

function createAppProgram(appRoot: string, sourceRoot: string): ts.Program {
	const configPath = ts.findConfigFile(
		appRoot,
		ts.sys.fileExists,
		"tsconfig.json",
	);
	if (!configPath) {
		throw new Error(`tsconfig.json introuvable depuis ${appRoot}`);
	}
	const config = ts.getParsedCommandLineOfConfigFile(
		configPath,
		{},
		{
			...ts.sys,
			onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
				throw new Error(
					ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
				);
			},
		},
	);
	if (!config) {
		throw new Error(`tsconfig.json illisible : ${configPath}`);
	}
	const rootNames = ts.sys.readDirectory(
		sourceRoot,
		[".ts", ".tsx"],
		[
			"**/node_modules/**",
			"**/e2e/**",
			"**/test/**",
			"**/__tests__/**",
			"**/*.test.ts",
			"**/*.test.tsx",
			"**/*.spec.ts",
			"**/*.spec.tsx",
		],
	);
	return ts.createProgram({ rootNames, options: config.options });
}

function parseOutPath(args: string[], appRoot: string): string {
	const index = args.indexOf("--out");
	const candidate = index >= 0 ? args[index + 1] : undefined;
	if (index >= 0 && !candidate) {
		throw new Error("--out attend un chemin");
	}
	return candidate ? resolve(candidate) : join(appRoot, "tooltips.csv");
}

function main(): void {
	const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
	const sourceRoot = join(appRoot, "src");
	const program = createAppProgram(appRoot, sourceRoot);
	const rows = collectTooltips(program, {
		tooltipModulePath: join(sourceRoot, "modules/shared/TooltipButton.tsx"),
		sourceRoot,
	});
	const outPath = parseOutPath(argv.slice(2), appRoot);
	writeFileSync(outPath, toCsv(rows), "utf8");
	const empty = rows.filter((row) => row.status === "vide").length;
	const dynamic = rows.filter((row) => row.status === "dynamique").length;
	console.error(
		`[export-tooltips] ${rows.length} tooltips — ${rows.length - empty - dynamic} remplis, ${empty} vides, ${dynamic} dynamiques → ${outPath}`,
	);
}

if (argv[1] && import.meta.url === pathToFileURL(resolve(argv[1])).href) {
	main();
}
