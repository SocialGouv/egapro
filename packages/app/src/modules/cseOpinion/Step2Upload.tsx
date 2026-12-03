"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useReadOnlyGuard } from "~/modules/auth";
import { useDeclarationDraft } from "~/modules/declaration-remuneration/shared/draft/useDeclarationDraft";
import { useLockContext } from "~/modules/declaration-remuneration/shared/lock/LockContext";
import { SavedIndicator } from "~/modules/declaration-remuneration/shared/SavedIndicator";
import { CSE_OPINION_CONFIRMATION, cseOpinionStepHref } from "~/modules/routes";
import {
	FileUpload,
	getDsfrModal,
	SUBMIT_LABEL,
	useFileUploadForm,
} from "~/modules/shared";
import { api } from "~/trpc/react";
import { ContentTypeMatrix } from "./components/ContentTypeMatrix";
import { CseStepIndicator } from "./components/CseStepIndicator";
import { OpinionSummaryBox } from "./components/OpinionSummaryBox";
import { StaleOpinionsAlert } from "./components/StaleOpinionsAlert";
import {
	type SubmissionAlertSnapshot,
	SubmissionAlerts,
} from "./components/SubmissionAlerts";
import { SubmitConfirmationModal } from "./components/SubmitConfirmationModal";
import {
	buildAssociationMap,
	clearFileAssociations,
	getMissingColumns,
	getSingleChoiceAssociation,
	getUnassociatedFiles,
	toAssociationPayload,
} from "./contentTypeColumns";
import formStyles from "./shared/formActions.module.scss";
import layoutStyles from "./shared/stepLayout.module.scss";
import {
	type AssociationMap,
	type ContentTypeColumn,
	MAX_CSE_FILES,
	type StoredFileContentType,
	type UploadedFile,
} from "./types";

type Props = {
	declarationYear: number;
	siren: string;
	existingFiles?: UploadedFile[];
	columns: ContentTypeColumn[];
	initialAssociations?: StoredFileContentType[];
	opinionsStale?: boolean;
};

export function Step2Upload({
	declarationYear,
	siren,
	existingFiles = [],
	columns,
	initialAssociations = [],
	opinionsStale = false,
}: Props) {
	const router = useRouter();
	const utils = api.useUtils();
	const [deletingFileId, setDeletingFileId] = useState<string | null>(null);
	const [finalizeError, setFinalizeError] = useState<string | null>(null);
	const [associationError, setAssociationError] = useState<string | null>(null);
	const [submissionAlert, setSubmissionAlert] =
		useState<SubmissionAlertSnapshot | null>(null);
	const [associations, setAssociations] = useState<AssociationMap>(() =>
		buildAssociationMap(columns, initialAssociations),
	);
	const readOnlyGuard = useReadOnlyGuard();
	const { isReadOnly } = useLockContext();

	const emptyDbValues = useMemo(() => ({}), []);
	useDeclarationDraft({
		siren,
		year: declarationYear,
		step: "upload",
		kind: "cse",
		dbValues: emptyDbValues,
	});

	const refreshFileList = useCallback(() => {
		void utils.cseOpinion.getFiles.invalidate();
		void utils.cseOpinion.getFileContentTypes.invalidate();
		router.refresh();
	}, [utils, router]);

	const lastConfirmedAssociations = useRef<AssociationMap>(
		buildAssociationMap(columns, initialAssociations),
	);
	const isAssociationWriteInFlightRef = useRef(false);
	const queuedAssociationWriteRef = useRef<AssociationMap | null>(null);
	const deletedFileIdsRef = useRef<Set<string>>(new Set());
	const [hasPendingAssociationWrite, setHasPendingAssociationWrite] =
		useState(false);

	const setTypesMutation = api.cseOpinion.setFileContentTypes.useMutation({
		onError: () => {
			if (queuedAssociationWriteRef.current === null) {
				setAssociations(lastConfirmedAssociations.current);
			}
			setAssociationError(
				"Une erreur est survenue lors de l'enregistrement. Veuillez réessayer.",
			);
			dispatchNextAssociationWrite();
		},
		onSuccess: (_data, variables) => {
			let confirmed = buildAssociationMap(columns, variables.associations);
			for (const deletedFileId of deletedFileIdsRef.current) {
				confirmed = clearFileAssociations(confirmed, deletedFileId);
			}
			lastConfirmedAssociations.current = confirmed;
			setAssociationError(null);
			dispatchNextAssociationWrite();
		},
	});

	const dispatchNextAssociationWrite = useCallback(() => {
		const next = queuedAssociationWriteRef.current;
		if (next === null) {
			isAssociationWriteInFlightRef.current = false;
			setHasPendingAssociationWrite(false);
			refreshFileList();
			return;
		}
		queuedAssociationWriteRef.current = null;
		setTypesMutation.mutate({
			associations: toAssociationPayload(columns, next),
		});
	}, [columns, refreshFileList, setTypesMutation]);

	const handleToggle = useCallback(
		(columnId: string, fileId: string, checked: boolean) => {
			const next: AssociationMap = {
				...associations,
				[columnId]: checked ? fileId : null,
			};
			setAssociations(next);
			queuedAssociationWriteRef.current = next;
			setHasPendingAssociationWrite(true);
			if (!isAssociationWriteInFlightRef.current) {
				isAssociationWriteInFlightRef.current = true;
				dispatchNextAssociationWrite();
			}
		},
		[associations, dispatchNextAssociationWrite],
	);

	const singleChoice = useMemo(
		() => getSingleChoiceAssociation(columns, existingFiles),
		[columns, existingFiles],
	);
	const singleChoiceColumnId =
		singleChoice && associations[singleChoice.columnId] === singleChoice.fileId
			? singleChoice.columnId
			: null;
	const hiddenColumnIds = useMemo(
		() => (singleChoiceColumnId ? new Set([singleChoiceColumnId]) : undefined),
		[singleChoiceColumnId],
	);

	useEffect(() => {
		if (!singleChoice || isReadOnly || associationError) return;
		if (deletedFileIdsRef.current.has(singleChoice.fileId)) return;
		if (associations[singleChoice.columnId] === singleChoice.fileId) return;
		handleToggle(singleChoice.columnId, singleChoice.fileId, true);
	}, [singleChoice, isReadOnly, associationError, associations, handleToggle]);

	const deleteMutation = api.cseOpinion.deleteFile.useMutation({
		onSuccess: (_data, variables) => {
			setDeletingFileId(null);
			deletedFileIdsRef.current.add(variables.fileId);
			lastConfirmedAssociations.current = clearFileAssociations(
				lastConfirmedAssociations.current,
				variables.fileId,
			);
			if (queuedAssociationWriteRef.current !== null) {
				queuedAssociationWriteRef.current = clearFileAssociations(
					queuedAssociationWriteRef.current,
					variables.fileId,
				);
			}
			setAssociations((prev) => clearFileAssociations(prev, variables.fileId));
			refreshFileList();
		},
		onError: () => setDeletingFileId(null),
	});

	const finalizeMutation = api.cseOpinion.finalize.useMutation();

	const finalizeAndRedirect = useCallback(async () => {
		try {
			await finalizeMutation.mutateAsync();
			router.push(CSE_OPINION_CONFIRMATION);
		} catch (error) {
			setFinalizeError(
				error instanceof Error
					? error.message
					: "Erreur lors de la validation du dépôt.",
			);
		}
	}, [finalizeMutation, router]);

	const {
		clearUploadError,
		closeModal,
		handleFilesChange,
		isPending: isUploadingFiles,
		modalRef,
		selectedFiles,
		uploadError,
	} = useFileUploadForm({
		flowType: "cse_opinion",
		onAllUploaded: refreshFileList,
		autoUpload: true,
	});

	const depositedFiles = useMemo(
		() =>
			existingFiles.map(({ fileName, fileSize }) => ({
				name: fileName,
				size: fileSize,
			})),
		[existingFiles],
	);

	const missingColumns = useMemo(
		() => getMissingColumns(columns, associations),
		[columns, associations],
	);

	const unassociatedFiles = useMemo(
		() => getUnassociatedFiles(existingFiles, associations),
		[existingFiles, associations],
	);

	const hasExistingFiles = existingFiles.length > 0;
	const isComplete = missingColumns.length === 0;
	const hasUnassociatedFiles = unassociatedFiles.length > 0;
	const canSubmit = isComplete && !hasUnassociatedFiles;
	const stillMissingIds = useMemo(
		() => new Set(missingColumns.map((column) => column.id)),
		[missingColumns],
	);

	const openFinalizeModal = useCallback(() => {
		const dialog = modalRef.current;
		if (!dialog) return;
		const modal = getDsfrModal(dialog);
		if (modal) {
			modal.disclose();
		} else {
			dialog.showModal();
		}
	}, [modalRef]);

	const submitButtonRef = useRef<HTMLButtonElement | null>(null);

	const handleFormSubmit = useCallback(
		(event: React.FormEvent) => {
			event.preventDefault();
			setFinalizeError(null);
			if (!canSubmit) {
				// The validation errors are revealed only once the user has tried to
				// submit (besoin epic-3476): loading files must never trigger them.
				setSubmissionAlert((previous) => ({
					attempt: (previous?.attempt ?? 0) + 1,
					noFile: !hasExistingFiles,
					missing: hasExistingFiles
						? missingColumns.map(({ id, missingMessage }) => ({
								id,
								message: missingMessage,
							}))
						: [],
					unassociated: hasUnassociatedFiles,
				}));
				return;
			}
			setSubmissionAlert(null);
			openFinalizeModal();
		},
		[
			canSubmit,
			hasExistingFiles,
			hasUnassociatedFiles,
			missingColumns,
			openFinalizeModal,
		],
	);

	const confirmFinalize = useCallback(() => {
		closeModal();
		void finalizeAndRedirect();
	}, [closeModal, finalizeAndRedirect]);

	// One file per required content type at most: a parcours with two avis to
	// justify accepts two files, not the four of the absolute cap (#4299).
	const fileQuota = Math.min(MAX_CSE_FILES, columns.length);
	const remainingSlots = Math.max(0, fileQuota - existingFiles.length);

	return (
		<>
			<form
				autoComplete="off"
				className={layoutStyles.screen}
				onSubmit={handleFormSubmit}
			>
				<div className={layoutStyles.titleRow}>
					<h1 className="fr-h4 fr-mb-0">Transmission du ou des avis du CSE</h1>
					<SavedIndicator
						hasData={hasExistingFiles}
						isPendingSave={isUploadingFiles}
						isSaving={hasPendingAssociationWrite}
					/>
				</div>

				<CseStepIndicator currentStep={2} />

				{opinionsStale && <StaleOpinionsAlert />}

				<div>
					<label
						className="fr-label"
						htmlFor="cse-file-upload"
						id="cse-file-upload-label"
					>
						Veuillez déposer le ou les avis émis par votre CSE et renseigner le
						type d'avis correspondant.
						<span className="fr-hint-text">
							Taille maximale : 10 Mo par fichier. Format supporté : pdf.
						</span>
					</label>
				</div>

				<div>
					<FileUpload
						accept=".pdf"
						acceptLabel="pdf"
						allowedMimeTypes={["application/pdf"]}
						depositedFiles={depositedFiles}
						disabled={isReadOnly || isUploadingFiles || isComplete}
						error={uploadError}
						inputId="cse-file-upload"
						labelId="cse-file-upload-label"
						maxFileCount={remainingSlots}
						onErrorDismiss={clearUploadError}
						onFilesChange={handleFilesChange}
						selectedFiles={selectedFiles}
					/>
					<div aria-live="polite" className="fr-messages-group">
						{isUploadingFiles && (
							<p className="fr-message fr-message--info fr-mb-0">
								Import du ou des fichiers en cours…
							</p>
						)}
					</div>
				</div>

				{hasExistingFiles && (
					<ContentTypeMatrix
						associations={associations}
						columns={columns}
						deletingFileId={deletingFileId}
						disabled={isReadOnly}
						files={existingFiles}
						hiddenColumnIds={hiddenColumnIds}
						onDelete={(fileId) => {
							setDeletingFileId(fileId);
							deleteMutation.mutate({ fileId });
						}}
						onToggle={handleToggle}
					/>
				)}

				<div className={layoutStyles.alerts}>
					{submissionAlert && (
						<SubmissionAlerts
							key={submissionAlert.attempt}
							returnFocusRef={submitButtonRef}
							snapshot={submissionAlert}
							stillMissingIds={stillMissingIds}
							stillNoFile={!hasExistingFiles}
							stillUnassociated={hasUnassociatedFiles}
						/>
					)}
					{associationError && (
						<div className="fr-alert fr-alert--error" role="alert">
							<p>{associationError}</p>
						</div>
					)}
				</div>

				<OpinionSummaryBox associations={associations} columns={columns} />

				{finalizeError && (
					<p className="fr-error-text fr-mt-0" role="alert">
						{finalizeError}
					</p>
				)}

				<div className={formStyles.actions}>
					<Link
						className="fr-btn fr-btn--tertiary fr-icon-arrow-left-line fr-btn--icon-left"
						href={cseOpinionStepHref(1)}
					>
						Précédent
					</Link>
					<span>
						<button
							{...readOnlyGuard.buttonProps}
							className="fr-btn fr-icon-arrow-right-line fr-btn--icon-right"
							disabled={
								isReadOnly ||
								hasPendingAssociationWrite ||
								finalizeMutation.isPending
							}
							ref={submitButtonRef}
							type="submit"
						>
							{SUBMIT_LABEL}
						</button>
						{readOnlyGuard.tooltip}
					</span>
				</div>
			</form>

			<SubmitConfirmationModal
				declarationYear={declarationYear}
				modalRef={modalRef}
				onClose={closeModal}
				onSubmit={confirmFinalize}
			/>
		</>
	);
}
