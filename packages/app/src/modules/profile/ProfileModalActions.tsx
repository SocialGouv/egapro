const BUTTONS_GROUP_CLASS =
	"fr-btns-group fr-btns-group--right fr-btns-group--inline-reverse fr-btns-group--inline-lg";

type EditActionsProps = {
	canReview: boolean;
	modalId: string;
};

export function EditActions({ canReview, modalId }: EditActionsProps) {
	return (
		<ul className={BUTTONS_GROUP_CLASS}>
			<li>
				<button
					aria-disabled={!canReview || undefined}
					className="fr-btn"
					form="profile-form"
					type="submit"
				>
					Enregistrer
				</button>
			</li>
			<li>
				<CancelButton className="fr-btn fr-btn--secondary" modalId={modalId} />
			</li>
		</ul>
	);
}

type ReviewActionsProps = {
	isSaving: boolean;
	modalId: string;
	onConfirm: () => void;
};

export function ReviewActions({
	isSaving,
	modalId,
	onConfirm,
}: ReviewActionsProps) {
	const confirmLabel = isSaving ? "Enregistrement en cours…" : "Confirmer";

	return (
		<ul className={BUTTONS_GROUP_CLASS}>
			<li>
				<button
					aria-disabled={isSaving || undefined}
					className="fr-btn"
					onClick={onConfirm}
					type="button"
				>
					{confirmLabel}
				</button>
			</li>
			<li>
				<CancelButton className="fr-btn fr-btn--secondary" modalId={modalId} />
			</li>
		</ul>
	);
}

type CancelButtonProps = {
	className: string;
	modalId: string;
};

function CancelButton({ className, modalId }: CancelButtonProps) {
	return (
		<button aria-controls={modalId} className={className} type="button">
			Annuler
		</button>
	);
}
