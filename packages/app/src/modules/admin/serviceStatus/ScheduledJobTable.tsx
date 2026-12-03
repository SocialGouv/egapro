import {
	formatElapsedDuration,
	formatShortDateTime,
	MISSING_VALUE,
} from "~/modules/domain";
import { DsfrTable } from "~/modules/shared/DsfrTable";

import { ColumnHeader } from "./shared/ColumnHeader";
import { CRITICALITY_HELP, LAST_MESSAGE_HELP } from "./shared/columnHelp";
import {
	criticalityLabel,
	jobStatusLabel,
	statusBadgeClass,
} from "./shared/statusLabels";
import type { ScheduledJob } from "./types";

type Props = {
	jobs: readonly ScheduledJob[];
};

export function ScheduledJobTable({ jobs }: Props) {
	return (
		<section aria-labelledby="service-status-jobs" className="fr-mb-6w">
			<h2 className="fr-h2" id="service-status-jobs">
				Traitements planifiés
			</h2>
			<p className="fr-text--sm fr-text-mention--grey fr-mb-2w">
				Chaque ligne est une tâche exécutée à heure fixe ou en continu. Un
				traitement qui ne démarre pas n'écrit aucun échec : c'est l'absence de
				succès récent qui le signale.
			</p>
			<DsfrTable
				caption="Traitements planifiés : criticité, état, dernier succès, dernier échec, prochaine exécution attendue et dernier message d'erreur."
				className="fr-mb-0"
			>
				<thead>
					<tr>
						<ColumnHeader
							help="Nom de la tâche planifiée. La fréquence de contrôle du sondeur est indiquée sous chaque nom ; la date d'exécution du traitement est dans la colonne « Prochaine exécution attendue »."
							label="Traitement"
							tooltipId="service-status-job-label"
						/>
						<ColumnHeader
							help={CRITICALITY_HELP}
							label="Criticité"
							tooltipId="service-status-job-criticality"
						/>
						<ColumnHeader
							help="« À jour » : un succès a eu lieu dans la fenêtre attendue. « En retard » : aucun succès récent. « Inconnu » : la trace est trop ancienne pour conclure."
							label="État"
							tooltipId="service-status-job-status"
						/>
						<ColumnHeader
							help="Date et heure du dernier succès enregistré."
							label="Dernier succès"
							tooltipId="service-status-job-success"
						/>
						<ColumnHeader
							help="Date et heure du dernier échec. Un échec n'est pas une panne tant qu'un succès reste dans la fenêtre attendue."
							label="Dernier échec"
							tooltipId="service-status-job-failure"
						/>
						<ColumnHeader
							help="Prochaine date d'exécution prévue par la planification du traitement. Le sondeur, lui, vérifie l'existence d'un succès récent à sa propre cadence, indiquée sous le nom du traitement."
							label="Prochaine exécution attendue"
							tooltipId="service-status-job-next"
						/>
						<ColumnHeader
							help={LAST_MESSAGE_HELP}
							label="Dernier message"
							tooltipId="service-status-job-message"
						/>
					</tr>
				</thead>
				<tbody>
					{jobs.length === 0 && (
						<tr>
							<td colSpan={7}>Aucun traitement planifié enregistré.</td>
						</tr>
					)}
					{jobs.map((job) => (
						<tr key={job.key}>
							<td>
								<div>{job.label}</div>
								<div className="fr-text--sm fr-text-mention--grey">
									Contrôlé toutes les{" "}
									{formatElapsedDuration(job.intervalSeconds * 1000)}
								</div>
							</td>
							<td>{criticalityLabel(job.criticality)}</td>
							<td>
								<span
									className={`fr-badge fr-badge--sm fr-badge--no-icon ${statusBadgeClass(job.status)}`}
								>
									{jobStatusLabel(job.status)}
								</span>
							</td>
							<td>{formatShortDateTime(job.lastSuccessAt)}</td>
							<td>{formatShortDateTime(job.lastFailureAt)}</td>
							<td>{formatShortDateTime(job.nextExpectedAt)}</td>
							<td>{job.lastError ?? MISSING_VALUE}</td>
						</tr>
					))}
				</tbody>
			</DsfrTable>
		</section>
	);
}
