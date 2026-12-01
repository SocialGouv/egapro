import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";

import { makeReadablePdfFile } from "~/test/pdfFixtures";

import { inspectPdf, PDF_MIME_TYPE } from "../pdfIntegrity";

function pdfFile(bytes: ArrayLike<number> | string, name = "avis.pdf") {
	const content = typeof bytes === "string" ? bytes : Uint8Array.from(bytes);
	return new File([content], name, { type: PDF_MIME_TYPE });
}

async function pagelessPdfBytes() {
	const document = await PDFDocument.create();
	return document.save({ addDefaultPage: false });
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
		await expect(inspectPdf(pdfFile(await pagelessPdfBytes()))).resolves.toBe(
			"empty",
		);
	});

	it("flags a password-protected PDF as encrypted", async () => {
		const bytes = readFileSync(
			join(
				process.cwd(),
				"src/modules/shared/__tests__/fixtures/encrypted.pdf",
			),
		);

		await expect(inspectPdf(pdfFile(bytes))).resolves.toBe("encrypted");
	});
});
