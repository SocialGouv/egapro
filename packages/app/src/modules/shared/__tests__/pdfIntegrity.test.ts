import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { makePagelessPdfFile, makeReadablePdfFile } from "~/test/pdfFixtures";

import { inspectPdf, PDF_MIME_TYPE } from "../pdfIntegrity";

function pdfFile(bytes: ArrayLike<number> | string, name = "avis.pdf") {
	const content = typeof bytes === "string" ? bytes : Uint8Array.from(bytes);
	return new File([content], name, { type: PDF_MIME_TYPE });
}

function fixture(name: string) {
	return readFileSync(
		join(process.cwd(), "src/modules/shared/__tests__/fixtures", name),
	);
}

describe("inspectPdf", () => {
	it("accepts a readable PDF with pages", async () => {
		await expect(inspectPdf(makeReadablePdfFile("avis.pdf"))).resolves.toBe(
			null,
		);
	});

	it("flags bytes that do not form a PDF as corrupted", async () => {
		await expect(inspectPdf(pdfFile("not a pdf"))).resolves.toBe("corrupted");
	});

	it("flags an empty file as corrupted", async () => {
		await expect(inspectPdf(pdfFile(""))).resolves.toBe("corrupted");
	});

	it("flags a PDF without any page as empty", async () => {
		await expect(inspectPdf(makePagelessPdfFile("vide.pdf"))).resolves.toBe(
			"empty",
		);
	});

	it("flags a PDF that needs a password to open as encrypted", async () => {
		await expect(inspectPdf(pdfFile(fixture("encrypted.pdf")))).resolves.toBe(
			"encrypted",
		);
	});

	it("flags a PDF encrypted only against printing or copying as encrypted", async () => {
		await expect(
			inspectPdf(pdfFile(fixture("permissions-only.pdf"))),
		).resolves.toBe("encrypted");
	});
});
