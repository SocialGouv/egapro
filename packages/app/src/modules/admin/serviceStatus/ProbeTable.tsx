import {
	formatElapsedDuration,
	formatLatency,
	formatShortDateTime,
	MISSING_VALUE,
} from "~/modules/domain";
import { DsfrTable } from "~/modules/shared/DsfrTable";

import { ColumnHeader } from "./shared/ColumnHeader";
import { CRITICALITY_HELP, LAST_MESSAGE_HELP } from "./shared/columnHelp";
import {
	criticalityLabel,
	statusBadgeClass,
	statusLabel,
} from "./shared/statusLabels";
import type { ServiceProbe } from "./types";

type Props = {
	probes: readonly ServiceProbe[];
	referenceTime: Date;
};

export function ProbeTable({ probes, referenceTime }: Props) {
	return (
		<section aria-labelledby="service-status-probes" className="fr-mb-6w">
			<h2 className="fr-h2" id="service-status-probes">
				Services
			</h2>
			<p className="fr-text--sm fr-text-mention--grey fr-mb-2w">
				Chaque ligne est une cible surveillée par le sondeur, avec sa propre
				cadence de relevé. Une sonde dont la dernière relève est trop ancienne
				affiche « Inconnu » plutôt qu'un état périmé.
			</p>
			<DsfrTable
				caption="Sondes de service : criticité, état, dernière vérification, latence, ancienneté de l'état et dernier message d'erreur."
				className="fr-mb-0"
			>
				<thead>
					<tr>
						<ColumnHeader
							help="Cible surveillée par le sondeur : base de données, stockage, partenaire, ingress… La fréquence de relevé est indiquée sous chaque nom."
							label="Service"
							tooltipId="service-status-probe-service"
						/>
						<ColumnHeader
							help={CRITICALITY_HELP}
							label="Criticité"
							tooltipId="service-status-probe-criticality"
						/>
						<ColumnHeader
							help="État de la dernière relève : opérationnel, dégradé, indisponible ou mal configuré. « Inconnu » signale qu'aucune relève n'a eu lieu depuis plus de deux cadences."
							label="État"
							tooltipId="service-status-probe-status"
						/>
						<ColumnHeader
							help="Date et heure de la dernière relève enregistrée. Chaque service a sa propre cadence, indiquée sous son nom ; passé deux cadences sans relève, l'état passe en « Inconnu »."
							label="Dernière vérification"
							tooltipId="service-status-probe-checked"
						/>
						<ColumnHeader
							help="Temps de réponse mesuré lors de la dernière relève."
							label="Latence"
							tooltipId="service-status-probe-latency"
						/>
						<ColumnHeader
							help="Temps écoulé depuis que la sonde est dans cet état."
							label="Depuis"
							tooltipId="service-status-probe-since"
						/>
						<ColumnHeader
							help={LAST_MESSAGE_HELP}
							label="Dernier message"
							tooltipId="service-status-probe-message"
						/>
					</tr>
				</thead>
				<tbody>
					{probes.length === 0 && (
						<tr>
							<td colSpan={7}>Aucune sonde de service enregistrée.</td>
						</tr>
					)}
					{probes.map((probe) => (
						<tr key={probe.key}>
							<td>
								<div>{probe.label}</div>
								<div className="fr-text--sm fr-text-mention--grey">
									Relevé toutes les{" "}
									{formatElapsedDuration(probe.intervalSeconds * 1000)}
								</div>
							</td>
							<td>{criticalityLabel(probe.criticality)}</td>
							<td>
								<span
									className={`fr-badge fr-badge--sm fr-badge--no-icon ${statusBadgeClass(probe.status)}`}
								>
									{statusLabel(probe.status)}
								</span>
							</td>
							<td>{formatShortDateTime(probe.checkedAt)}</td>
							<td>{formatLatency(probe.latencyMs)}</td>
							<td>
								{formatElapsedDuration(
									referenceTime.getTime() - probe.changedAt.getTime(),
								)}
							</td>
							<td>{probe.lastError ?? MISSING_VALUE}</td>
						</tr>
					))}
				</tbody>
			</DsfrTable>
		</section>
	);
}
