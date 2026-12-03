import common from "~/modules/declaration-remuneration/shared/common.module.scss";
import { REQUIRED_FIELDS_NOTE_ID } from "~/modules/declaration-remuneration/shared/formError/types";
import { composeDescribedBy } from "~/modules/shared";
import { TooltipButton } from "~/modules/shared/TooltipButton";
import styles from "./ReferencePeriodPicker.module.scss";

const PERIOD_ERROR_ID = "period-dates-error";

type Props = {
	startDate: string;
	endDate: string;
	onStartDateChange: (value: string) => void;
	onEndDateChange: (value: string) => void;
	errorMessage?: string;
	disabled?: boolean;
	readOnly?: boolean;
};

export function ReferencePeriodPicker({
	startDate,
	endDate,
	onStartDateChange,
	onEndDateChange,
	errorMessage,
	disabled = false,
	readOnly = false,
}: Props) {
	const hasError = Boolean(errorMessage);
	const inputGroupClass = hasError
		? "fr-input-group fr-input-group--error"
		: "fr-input-group";
	const describedBy = composeDescribedBy(
		REQUIRED_FIELDS_NOTE_ID,
		hasError ? PERIOD_ERROR_ID : undefined,
	);

	return (
		<fieldset
			className={`${styles.fieldset} ${readOnly ? common.readOnlyFieldset : ""}`}
		>
			<legend className={`fr-mb-2w ${styles.legend}`}>
				<span>
					Quelle est la période de référence pour le calcul de l&apos;indicateur
					?
				</span>
				<TooltipButton
					id="tooltip-second-decl-period"
					label="Informations sur la période prise en compte pour la seconde déclaration"
				/>
			</legend>
			<div className="fr-grid-row fr-grid-row--gutters">
				<div className="fr-col-12 fr-col-md-4">
					<div className={inputGroupClass}>
						<label className="fr-label" htmlFor="period-start-date">
							Date de début
							<span className="fr-hint-text">Format attendu : JJ/MM/AAAA</span>
						</label>
						<input
							aria-describedby={describedBy}
							aria-invalid={hasError ? true : undefined}
							className="fr-input"
							disabled={disabled}
							id="period-start-date"
							onChange={(e) => onStartDateChange(e.target.value)}
							readOnly={readOnly}
							type="date"
							value={startDate}
						/>
					</div>
				</div>
				<div className="fr-col-12 fr-col-md-4">
					<div className={inputGroupClass}>
						<label className="fr-label" htmlFor="period-end-date">
							Date de fin
							<span className="fr-hint-text">Format attendu : JJ/MM/AAAA</span>
						</label>
						<input
							aria-describedby={describedBy}
							aria-invalid={hasError ? true : undefined}
							className="fr-input"
							disabled={disabled}
							id="period-end-date"
							onChange={(e) => onEndDateChange(e.target.value)}
							readOnly={readOnly}
							type="date"
							value={endDate}
						/>
						{errorMessage ? (
							<p className="fr-error-text" id={PERIOD_ERROR_ID} role="alert">
								{errorMessage}
							</p>
						) : null}
					</div>
				</div>
			</div>
		</fieldset>
	);
}
