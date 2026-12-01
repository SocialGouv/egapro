import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PDFDocument } from "pdf-lib";
import { useState } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { makeReadablePdfFile, preloadPdfParser } from "~/test/pdfFixtures";

import { FileUpload } from "../FileUpload";
import { PDF_MIME_TYPE } from "../pdfIntegrity";
import { UPLOAD_ERROR, type UploadError } from "../uploadErrors";

const XLSX_MIME =
	"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function pdfFile(bytes: ArrayLike<number> | string, name: string) {
	const content = typeof bytes === "string" ? bytes : Uint8Array.from(bytes);
	return new File([content], name, { type: PDF_MIME_TYPE });
}

function encryptedPdf(name = "protege.pdf") {
	const bytes = readFileSync(
		join(process.cwd(), "src/modules/shared/__tests__/fixtures/encrypted.pdf"),
	);
	return pdfFile(bytes, name);
}

async function pagelessPdf(name = "vide.pdf") {
	const document = await PDFDocument.create();
	return pdfFile(await document.save({ addDefaultPage: false }), name);
}

function getInput() {
	return document.getElementById("test-upload") as HTMLInputElement;
}

function ControlledFileUpload({
	onChange,
	allowedMimeTypes = [PDF_MIME_TYPE],
	accept = ".pdf",
	acceptLabel = "pdf",
}: {
	onChange: (files: File[], error: UploadError | null) => void;
	allowedMimeTypes?: string[];
	accept?: string;
	acceptLabel?: string;
}) {
	const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
	const [error, setError] = useState<UploadError | null>(null);

	return (
		<FileUpload
			accept={accept}
			acceptLabel={acceptLabel}
			allowedMimeTypes={allowedMimeTypes}
			error={error}
			inputId="test-upload"
			labelId="test-upload-label"
			maxFileCount={4}
			onErrorDismiss={() => setError(null)}
			onFilesChange={(files, nextError) => {
				setSelectedFiles(files);
				setError(nextError);
				onChange(files, nextError);
			}}
			selectedFiles={selectedFiles}
		/>
	);
}

function selectFiles(files: File[]) {
	fireEvent.change(getInput(), { target: { files } });
}

async function importFileUploadWithPdfLib(factory: () => object) {
	vi.resetModules();
	vi.doMock("pdf-lib", factory);
	const { FileUpload: IsolatedFileUpload } = await import("../FileUpload");
	return IsolatedFileUpload;
}

afterEach(() => {
	vi.doUnmock("pdf-lib");
	vi.resetModules();
});

describe("FileUpload — PDF integrity", () => {
	beforeAll(preloadPdfParser);

	it("refuses a .pdf whose bytes are not a PDF, with the corrupted alert (S3)", async () => {
		const onChange = vi.fn();
		render(<ControlledFileUpload onChange={onChange} />);

		selectFiles([pdfFile("not a pdf", "abime.pdf")]);

		await waitFor(() =>
			expect(onChange).toHaveBeenCalledWith([], UPLOAD_ERROR.corrupted()),
		);
		expect(
			await screen.findByText(UPLOAD_ERROR.corrupted().title),
		).toBeInTheDocument();
		expect(screen.queryByText("abime.pdf")).not.toBeInTheDocument();
	});

	it("refuses a password-protected PDF, with the protected alert (S4)", async () => {
		const onChange = vi.fn();
		render(<ControlledFileUpload onChange={onChange} />);

		selectFiles([encryptedPdf()]);

		await waitFor(() =>
			expect(onChange).toHaveBeenCalledWith([], UPLOAD_ERROR.encrypted()),
		);
		expect(
			await screen.findByText("Fichier protégé par un mot de passe"),
		).toBeInTheDocument();
	});

	it("refuses a PDF without any page, with the empty alert (S5)", async () => {
		const onChange = vi.fn();
		render(<ControlledFileUpload onChange={onChange} />);

		selectFiles([await pagelessPdf()]);

		await waitFor(() =>
			expect(onChange).toHaveBeenCalledWith([], UPLOAD_ERROR.noPages()),
		);
		expect(
			await screen.findByText(
				"Ce fichier ne contient aucune page. Veuillez vérifier le document et réessayer.",
			),
		).toBeInTheDocument();
	});

	it("adds a readable PDF without any alert", async () => {
		const onChange = vi.fn();
		render(<ControlledFileUpload onChange={onChange} />);
		const readable = makeReadablePdfFile("lisible.pdf");

		selectFiles([readable]);

		await waitFor(() =>
			expect(onChange).toHaveBeenCalledWith([readable], null),
		);
		expect(screen.queryByRole("alert")).not.toBeInTheDocument();
	});

	it("keeps the readable PDFs of a mixed batch and refuses the corrupted one (S9)", async () => {
		const onChange = vi.fn();
		render(<ControlledFileUpload onChange={onChange} />);
		const first = makeReadablePdfFile("premier.pdf");
		const second = makeReadablePdfFile("second.pdf");

		selectFiles([first, pdfFile("not a pdf", "abime.pdf"), second]);

		await waitFor(() =>
			expect(onChange).toHaveBeenCalledWith(
				[first, second],
				UPLOAD_ERROR.corrupted(),
			),
		);
	});

	it("ignores a batch dropped while another is still being inspected, then accepts the next one", async () => {
		const onChange = vi.fn();
		render(<ControlledFileUpload onChange={onChange} />);
		const first = makeReadablePdfFile("premier.pdf");
		const interleaved = makeReadablePdfFile("pendant.pdf");
		const later = makeReadablePdfFile("apres.pdf");

		selectFiles([first]);
		selectFiles([interleaved]);

		await waitFor(() => expect(onChange).toHaveBeenCalledWith([first], null));
		expect(onChange).toHaveBeenCalledTimes(1);

		selectFiles([later]);

		await waitFor(() =>
			expect(onChange).toHaveBeenLastCalledWith([first, later], null),
		);
	});

	it("reports a network error when the PDF parser cannot be downloaded", async () => {
		const onChange = vi.fn();
		const IsolatedFileUpload = await importFileUploadWithPdfLib(() => {
			throw new Error("chunk load failed");
		});
		render(
			<IsolatedFileUpload
				accept=".pdf"
				acceptLabel="pdf"
				allowedMimeTypes={[PDF_MIME_TYPE]}
				error={null}
				inputId="test-upload"
				labelId="test-upload-label"
				onErrorDismiss={vi.fn()}
				onFilesChange={onChange}
				selectedFiles={[]}
			/>,
		);

		selectFiles([makeReadablePdfFile("avis.pdf")]);

		await waitFor(() =>
			expect(onChange).toHaveBeenCalledWith([], UPLOAD_ERROR.network()),
		);
	});
});

describe("FileUpload — files that are not PDFs", () => {
	it("adds a spreadsheet without loading the PDF parser, which a PDF then loads", async () => {
		const actualPdfLib = await vi.importActual<object>("pdf-lib");
		const pdfLibFactory = vi.fn(() => actualPdfLib);
		const IsolatedFileUpload = await importFileUploadWithPdfLib(pdfLibFactory);
		const onChange = vi.fn();
		render(
			<IsolatedFileUpload
				accept=".xlsx,.pdf"
				acceptLabel="xlsx, pdf"
				allowedMimeTypes={[XLSX_MIME, PDF_MIME_TYPE]}
				error={null}
				inputId="test-upload"
				labelId="test-upload-label"
				maxFileCount={2}
				onErrorDismiss={vi.fn()}
				onFilesChange={onChange}
				selectedFiles={[]}
			/>,
		);
		const spreadsheet = new File(["xlsx"], "categories.xlsx", {
			type: XLSX_MIME,
		});

		selectFiles([spreadsheet]);

		expect(onChange).toHaveBeenCalledWith([spreadsheet], null);
		expect(pdfLibFactory).not.toHaveBeenCalled();

		selectFiles([makeReadablePdfFile("avis.pdf")]);

		await waitFor(() => expect(pdfLibFactory).toHaveBeenCalledTimes(1));
	});
});
