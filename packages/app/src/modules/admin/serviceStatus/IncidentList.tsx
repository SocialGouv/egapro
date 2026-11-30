import {
	formatCount,
	formatShortDateTime,
	MISSING_VALUE,
} from "~/modules/domain";
import { DsfrTable } from "~/modules/shared/DsfrTable";

import { ColumnHeader } from "./shared/ColumnHeader";
import { LAST_MESSAGE_HELP } from "./shared/columnHelp";
import { INCIDENT_LIMIT, INCIDENT_WINDOW_DAYS } from "./shared/constants";
import { statusLabel } from "./shared/statusLabels";
import type { ServiceIncident } from "./types";

type Props = {
	incidents: readonly ServiceIncident[];
};

export function IncidentList({ incidents }: Props) {
	return (
		<section aria-labelledby="service-status-incidents">
			<h2 className="fr-h2" id="service-status-incidents">
				Incidents des {formatCount(INCIDENT_WINDOW_DAYS)} derniers jours
			</h2>
			<p className="fr-text--sm fr-text-mention--grey fr-mb-2w">
				Un incident s'ouvre à chaque changement d'état d'une sonde et se ferme
				au retour à la normale.
			</p>
			{incidents.length === 0 ? (
				<p>
					Aucun incident enregistré sur les {formatCount(INCIDENT_WINDOW_DAYS)}{" "}
					derniers jours.
				</p>
			) : (
				<>
					{incidents.length >= INCIDENT_LIMIT && (
						<p className="fr-text--sm fr-text-mention--grey">
							Seuls les {formatCount(INCIDENT_LIMIT)} incidents les plus récents
							sont affichés.
						</p>
					)}
					<DsfrTable
						caption={`Incidents des ${formatCount(INCIDENT_WINDOW_DAYS)} derniers jours, du plus récent au plus ancien.`}
						className="fr-mb-0"
					>
						<thead>
							<tr>
								<ColumnHeader
									help="Sonde dont l'état a changé."
									label="Sonde"
									tooltipId="service-status-incident-probe"
								/>
								<ColumnHeader
									help="Passage d'un état à l'autre qui a ouvert l'incident, par exemple « Opérationnel → Indisponible »."
									label="Évolution"
									tooltipId="service-status-incident-transition"
								/>
								<ColumnHeader
									help="Date et heure du changement d'état."
									label="Début"
									tooltipId="service-status-incident-start"
								/>
								<ColumnHeader
									help="Date et heure du retour à la normale. « En cours » si l'incident n'est pas terminé."
									label="Fin"
									tooltipId="service-status-incident-end"
								/>
								<ColumnHeader
									help={LAST_MESSAGE_HELP}
									label="Dernier message"
									tooltipId="service-status-incident-message"
								/>
							</tr>
						</thead>
						<tbody>
							{incidents.map((incident) => (
								<tr key={incident.id}>
									<td>{incident.probeLabel}</td>
									<td>
										{statusLabel(incident.fromStatus)} →{" "}
										{statusLabel(incident.toStatus)}
									</td>
									<td>{formatShortDateTime(incident.startedAt)}</td>
									<td>
										{incident.endedAt
											? formatShortDateTime(incident.endedAt)
											: "En cours"}
									</td>
									<td>{incident.lastError ?? MISSING_VALUE}</td>
								</tr>
							))}
						</tbody>
					</DsfrTable>
				</>
			)}
		</section>
	);
}
