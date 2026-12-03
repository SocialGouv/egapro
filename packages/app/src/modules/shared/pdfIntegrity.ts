export type PdfIntegrityIssue = "corrupted" | "encrypted" | "empty";

export const PDF_MIME_TYPE = "application/pdf";

type PdfInfo = { EncryptFilterName?: string | null };

export async function inspectPdf(
	file: File,
): Promise<PdfIntegrityIssue | null> {
	const { getDocumentProxy, getResolvedPDFJS } = await import("unpdf");
	await getResolvedPDFJS();
	try {
		const document = await getDocumentProxy(
			new Uint8Array(await file.arrayBuffer()),
		);
		try {
			const { info } = await document.getMetadata();
			if ((info as PdfInfo).EncryptFilterName) return "encrypted";
			return document.numPages === 0 ? "empty" : null;
		} finally {
			await document.loadingTask.destroy();
		}
	} catch (error) {
		return error instanceof Error && error.name === "PasswordException"
			? "encrypted"
			: "corrupted";
	}
}
