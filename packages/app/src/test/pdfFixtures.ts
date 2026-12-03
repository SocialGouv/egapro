const ONE_PAGE_PDF = [
	"%PDF-1.4",
	"1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj",
	"2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj",
	"3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]>>endobj",
	"trailer<</Root 1 0 R>>",
	"%%EOF",
].join("\n");

const PAGELESS_PDF = [
	"%PDF-1.4",
	"1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj",
	"2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj",
	"trailer<</Root 1 0 R>>",
	"%%EOF",
].join("\n");

export function makePagelessPdfFile(name: string): File {
	return new File([PAGELESS_PDF], name, { type: "application/pdf" });
}

export function makeReadablePdfFile(name: string, size?: number): File {
	const file = new File([ONE_PAGE_PDF], name, { type: "application/pdf" });
	if (size !== undefined) Object.defineProperty(file, "size", { value: size });
	return file;
}

// The first on-demand import of the PDF parser is slow under a loaded suite:
// warming it up keeps `findBy*` waits within their default timeout.
export function preloadPdfParser() {
	return import("unpdf").then(({ getResolvedPDFJS }) => getResolvedPDFJS());
}
