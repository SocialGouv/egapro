import { statusBadgeClass, statusLabel } from "./shared/statusLabels";
import type { DisplayStatus } from "./types";

const KEY_STATES: readonly { status: DisplayStatus; description: string }[] = [
	{
		status: "operational",
		description: "La cible répond et se comporte comme attendu.",
	},
	{
		status: "degraded",
		description:
			"La cible répond, mais dépasse un seuil : lenteur, certificat bientôt expiré, file qui s'accumule.",
	},
	{
		status: "unavailable",
		description: "La cible ne répond pas ou répond en erreur.",
	},
	{
		status: "misconfigured",
		description:
			"La cible répond, mais refuse nos identifiants, notre clé ou notre certificat.",
	},
	{
		status: "unknown",
		description:
			"Aucune relève récente : l'état affiché n'est plus fiable et le sondeur est peut-être arrêté.",
	},
];

export function ServiceStatusLegend() {
	return (
		<section aria-labelledby="service-status-legend" className="fr-mb-6w">
			<h2 className="fr-h2" id="service-status-legend">
				Comment lire cet écran
			</h2>
			<p>
				Un sondeur indépendant de l'application relève régulièrement l'état des
				services. Cette page affiche sa dernière relève et s'actualise
				automatiquement toutes les 30 secondes ; elle n'effectue elle-même
				aucune vérification.
			</p>

			<div className="fr-accordion fr-mb-4w">
				<h3 className="fr-accordion__title">
					<button
						aria-controls="service-status-help"
						aria-expanded="false"
						className="fr-accordion__btn"
						type="button"
					>
						Comment fonctionne la supervision ?
					</button>
				</h3>
				<div className="fr-collapse" id="service-status-help">
					<h4 className="fr-h6">Le sondeur</h4>
					<p>
						Un programme séparé de l'application teste chaque cible à intervalle
						régulier : toutes les minutes pour les services internes, toutes les
						5 minutes pour la chaîne exposée, toutes les 15 minutes pour les
						partenaires et les certificats. La cadence exacte de chaque service
						et de chaque traitement est indiquée sous son nom dans les tableaux.
					</p>
					<h4 className="fr-h6">Ce qu'il enregistre</h4>
					<p>
						Il écrit l'état courant de chaque cible et n'ouvre un incident que
						lorsque l'état change. L'écran ne fait que lire cet état : ouvrir
						cette page ne peut ni masquer ni provoquer une panne.
					</p>
					<h4 className="fr-h6">Les alertes</h4>
					<p>
						Quand un service critique tombe ou qu'un traitement planifié est en
						retard, une alerte part sur Mattermost, suivie d'un message de
						retour au rétablissement.
					</p>
					<h4 className="fr-h6">Pourquoi « Inconnu » ?</h4>
					<p>
						Si la dernière relève est trop ancienne, l'écran affiche « Inconnu »
						plutôt qu'un état périmé : le sondeur est peut-être arrêté. Le seuil
						est de deux cadences — 30 minutes pour un service relevé toutes les
						15 minutes.
					</p>
					<h4 className="fr-h6">Pourquoi un traitement est « en retard » ?</h4>
					<p className="fr-mb-0">
						Un traitement qui ne démarre pas n'écrit aucune erreur. C'est
						l'absence de succès récent qui le signale, pas un échec.
					</p>
				</div>
			</div>

			<p className="fr-text--bold fr-mb-1w">Les états possibles</p>
			<ul className="fr-mb-0">
				{KEY_STATES.map(({ status, description }) => (
					<li className="fr-mb-1w" key={status}>
						<span
							className={`fr-badge fr-badge--sm fr-badge--no-icon ${statusBadgeClass(status)}`}
						>
							{statusLabel(status)}
						</span>{" "}
						{description}
					</li>
				))}
			</ul>
		</section>
	);
}
