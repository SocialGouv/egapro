export type PdfIntegrityIssue = "corrupted" | "encrypted" | "empty";

export const PDF_MIME_TYPE = "application/pdf";

export async function inspectPdf(
	file: File,
): Promise<PdfIntegrityIssue | null> {
	const { PDFDocument } = await import("pdf-lib");
	try {
		// pdf-lib ships ES5 error classes, so `instanceof EncryptedPDFError` never
		// matches: load with encryption ignored and read the flag instead.
		const document = await PDFDocument.load(await file.arrayBuffer(), {
			ignoreEncryption: true,
		});
		if (document.isEncrypted) return "encrypted";
		return document.getPageCount() === 0 ? "empty" : null;
	} catch {
		return "corrupted";
	}
}
