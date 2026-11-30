# Journaux générés et durées de conservation

> **Objet** : recenser les journaux (logs) produits par EGAPRO V2 et les données métier qui portent des données personnelles, avec leur durée de conservation.
> **Public** : équipe technique (sections 4 et 5, détaillées) et DPO (tableau de synthèse en section 2, lisible sans lire le code).
> **État des lieux au** : 2026-10-06, sur `alpha` au commit `59d70abae`.
>
> **Avertissement** : cette page décrit ce que le dépôt **configure** — le code, les scripts, les manifests de déploiement. Elle ne constitue pas la preuve que chaque traitement planifié tourne effectivement en production ; cette supervision relève de [#2710](https://github.com/SocialGouv/egapro/issues/2710).

## Sommaire

1. [Objet et périmètre](#1-objet-et-périmètre)
2. [Tableau de synthèse pour le DPO](#2-tableau-de-synthèse-pour-le-dpo)
   - [2.1 Journaux](#21-journaux)
   - [2.2 Données métier](#22-données-métier)
3. [Vocabulaire de statut](#3-vocabulaire-de-statut)
4. [Journaux](#4-journaux)
   - [4.1 Journal d'audit des actions](#41-journal-daudit-des-actions)
   - [4.2 Ligne d'activité applicative](#42-ligne-dactivité-applicative)
   - [4.3 Logs applicatifs stdout et stderr](#43-logs-applicatifs-stdout-et-stderr)
   - [4.4 Sentry (erreurs, traces et sessions enregistrées)](#44-sentry-erreurs-traces-et-sessions-enregistrées)
   - [4.5 File de notification par e-mail](#45-file-de-notification-par-e-mail)
   - [4.6 Journal de dédoublonnage des relances](#46-journal-de-dédoublonnage-des-relances)
   - [4.7 Historique des statuts de déclaration](#47-historique-des-statuts-de-déclaration)
   - [4.8 Journal d'impersonation admin](#48-journal-dimpersonation-admin)
   - [4.9 Matomo](#49-matomo)
   - [4.10 Logs de la passerelle API SUIT](#410-logs-de-la-passerelle-api-suit)
   - [4.11 Historique des CronJobs](#411-historique-des-cronjobs)
   - [4.12 Compteurs de limitation de débit de l'API publique](#412-compteurs-de-limitation-de-débit-de-lapi-publique)
   - [4.13 Plateforme et tiers non couverts par le dépôt](#413-plateforme-et-tiers-non-couverts-par-le-dépôt)
5. [Données métier](#5-données-métier)
   - [5.1 Déclarations de rémunération et données rattachées](#51-déclarations-de-rémunération-et-données-rattachées)
   - [5.2 Représentation équilibrée](#52-représentation-équilibrée)
   - [5.3 Comptes utilisateurs](#53-comptes-utilisateurs)
   - [5.4 Cookies](#54-cookies)
6. [Durées non définies dans le dépôt](#6-durées-non-définies-dans-le-dépôt)
7. [Écarts constatés](#7-écarts-constatés)
8. [Évolutions en cours](#8-évolutions-en-cours)
9. [Liens](#9-liens)

## 1. Objet et périmètre

L'information sur les journaux et les durées de conservation est aujourd'hui dispersée entre [`architecture.md` §9](architecture.md#9-audit-logging), [`features.md` §13.2](features.md#132-audit-logging) et §13.8, [`audit-logging.md`](../.agents/skills/implement/references/conventions/audit-logging.md), [`matomo-cnil-exemption.md`](matomo-cnil-exemption.md), [`mails.md`](mails.md) et les pages publiques `/donnees-personnelles` et `/gestion-des-cookies`. Cette page les rassemble et comble les durées qui n'étaient écrites nulle part.

**Méthode** : chaque durée est lue là où elle s'applique — le script, le cron, la librairie — jamais recopiée d'une documentation existante. Une durée absente du dépôt (code, manifests `.kontinuous/`, page de doc existante) est notée « Non définie dans le dépôt » avec l'interlocuteur à solliciter, jamais inventée.

## 2. Tableau de synthèse pour le DPO

Le vocabulaire de la colonne **Statut** est défini en [section 3](#3-vocabulaire-de-statut). Les chemins de code sont donnés dans les sections détaillées (4 et 5), jamais ici.

### 2.1 Journaux

| Élément | Finalité | Données personnelles | Durée | Statut | Détail |
|---|---|---|---|---|---|
| Journal d'audit des actions | Traçabilité CNIL/DGT des mutations et lectures sensibles | Identifiant utilisateur, SIREN, IP tronquée, code d'erreur et métadonnées limitées | 180 j (lectures sensibles et recherche publique) ou 365 j (le reste) | Appliquée par le code | [4.1](#41-journal-daudit-des-actions) |
| Ligne d'activité applicative | Diagnostic opérationnel, collectée par la plateforme d'hébergement | Identifiant utilisateur, SIREN, IP tronquée, certaines valeurs de champs des routes HTTP | Non définie dans le dépôt | Non définie dans le dépôt | [4.2](#42-ligne-dactivité-applicative) |
| Logs applicatifs stdout/stderr | Diagnostic d'erreur | Messages et traces d'erreur ; e-mail du destinataire si l'envoi réel est désactivé | Non définie dans le dépôt | Non définie dans le dépôt | [4.3](#43-logs-applicatifs-stdout-et-stderr) |
| Sentry (erreurs, traces, sessions) | Diagnostic d'erreur, rejeu de session | Contexte des erreurs et sessions enregistrées, anonymisés à l'émission (e-mails, SIREN et SIRET filtrés, replay masqué) | Non définie dans le dépôt | Non définie dans le dépôt | [4.4](#44-sentry-erreurs-traces-et-sessions-enregistrées) |
| File de notification par e-mail | Fiabiliser l'envoi des e-mails transactionnels | E-mail du destinataire, identifiant utilisateur, SIREN, contenu du message, pièces jointes | 14 j à partir de la date de démarrage prévue (jobs non traités), 7 j après traitement | Appliquée par le code | [4.5](#45-file-de-notification-par-e-mail) |
| Journal de dédoublonnage des relances | Éviter une relance envoyée deux fois | Aucune (type, SIREN, année, variante) | 3 ans (années de campagne N, N-1, N-2) | Appliquée par le code | [4.6](#46-journal-de-dédoublonnage-des-relances) |
| Historique des statuts de déclaration | Traçabilité du parcours de déclaration | Identifiant de l'auteur de l'action | Suit la déclaration (6 ans) | Appliquée par le code | [4.7](#47-historique-des-statuts-de-déclaration) |
| Journal d'impersonation admin | Traçabilité des connexions « en tant que » une entreprise | Identifiant de l'admin, SIREN | 365 j par défaut | Appliquée par le code | [4.8](#48-journal-dimpersonation-admin) |
| Incidents de supervision | Historique des transitions de sondes, affiché sur l'écran d'état | Aucune (clé de sonde, états, message d'erreur assaini) | 365 j après clôture ; un incident ouvert n'est jamais purgé | Appliquée par le code | [4.14](#414-supervision) |
| Matomo | Mesure d'audience exemptée CNIL | Logs de visite (IP anonymisée), cookie de mesure d'audience | 750 j (logs), 13 mois (cookie) | Paramétrée hors dépôt | [4.9](#49-matomo) |
| Logs de la passerelle API SUIT | Sécurité et diagnostic de l'accès API | IP du client, requêtes | Non définie dans le dépôt | Non définie dans le dépôt | [4.10](#410-logs-de-la-passerelle-api-suit) |
| Historique des CronJobs | Diagnostic d'exécution des traitements planifiés | Logs des scripts exécutés | 3 exécutions réussies et 3 en échec, par CronJob | Appliquée par le code | [4.11](#411-historique-des-cronjobs) |
| Compteurs de limitation de débit (API publique) | Protection anti-abus | Empreinte de l'IP ou du jeton d'API | 60 s | Appliquée par le code | [4.12](#412-compteurs-de-limitation-de-débit-de-lapi-publique) |
| Supervision (état des services, incidents, alertes) | Diagnostic d'exploitation : un service répond-il, un traitement tourne-t-il ? | Aucune (clé de sonde, état, latence, messages d'erreur assainis) | Illimitée de fait pour les incidents ; lignes stdout et canal Mattermost non définis dans le dépôt | Aucune purge pour les incidents ; Non définie dans le dépôt pour les lignes et le canal | [4.14](#414-supervision) |
| Plateforme et tiers (ingress, logs PostgreSQL, sauvegardes, SMTP, ProConnect) | Exploitation de la plateforme | Variable selon le composant | Non définie dans le dépôt | Non définie dans le dépôt | [4.13](#413-plateforme-et-tiers-non-couverts-par-le-dépôt) |

### 2.2 Données métier

| Élément | Finalité | Données personnelles | Durée | Statut | Détail |
|---|---|---|---|---|---|
| Déclarations de rémunération et données rattachées | Obligation légale de déclaration de l'index | Identifiant du déclarant, avis CSE et évaluation conjointe (PDF) | 6 ans | Appliquée par le code | [5.1](#51-déclarations-de-rémunération-et-données-rattachées) |
| Représentation équilibrée | Obligation légale de déclaration | Identifiant du déclarant ; pour la reprise V1, coordonnées du déclarant historique | Illimitée de fait | Aucune purge | [5.2](#52-représentation-équilibrée) |
| Comptes utilisateurs | Gestion des accès à la plateforme | Prénom, nom, e-mail, téléphone | 2 ans après la dernière connexion au compte | Appliquée par le code | [5.3](#53-comptes-utilisateurs) |
| Cookies | Authentification, préférence d'affichage, mesure d'audience | — | 30 jours pour la session applicative ; 1 an annoncé pour `fr-theme` ; jusqu’à 13 mois pour Matomo | Appliquée par le code (session) ; Annoncée, non appliquée (`fr-theme`) ; Paramétrée hors dépôt (Matomo) | [5.4](#54-cookies) |

## 3. Vocabulaire de statut

Cette page n'utilise que les six valeurs suivantes dans la colonne Statut, et aucune autre :

| Statut | Sens |
|---|---|
| Appliquée par le code | Une purge ou une expiration existe dans le dépôt et part avec l'image déployée |
| Prévue, non exécutée | Le code existe mais ne tourne pas |
| Paramétrée hors dépôt | Réglage d'un outil tiers, documenté dans le dépôt |
| Aucune purge | Rien ne supprime ces données |
| Annoncée, non appliquée | Durée promise publiquement, sans mécanisme qui l'applique |
| Non définie dans le dépôt | Relève de la plateforme d'hébergement ou d'un tiers, pas du code applicatif |

Dans la colonne Durée, « Illimitée de fait » accompagne le statut « Aucune purge » : aucune durée n'a été fixée et rien ne supprime ces données.

## 4. Journaux

### 4.1 Journal d'audit des actions

Table Postgres `audit.action_log`, schéma dédié `audit` (pas de clé étrangère vers les tables applicatives, pour ne jamais bloquer une suppression RGPD d'utilisateur). Les écritures conservent l'action, la catégorie, le statut, la date et, quand ils sont nécessaires et valides, l'identifiant utilisateur, le SIREN et un identifiant technique de ressource. L'adresse IP est tronquée, le message d'erreur est remplacé par un code contrôlé et les métadonnées sont limitées aux champs autorisés. L'e-mail et l'agent utilisateur ne sont plus enregistrés.

Les lectures publiques restantes (`PUBLIC_REFERENT_SEARCH`, `PUBLIC_REFERENT_VIEW` et `PUBLIC_DECLARATIONS_EXPORT`) ne créent plus de nouvelle ligne dans cette table. Elles gardent leur ligne d'activité stdout décrite en [4.2](#42-ligne-dactivité-applicative). Les anciennes lignes d'audit restent soumises à la purge ordinaire.

Les lectures d'exploitation ne sont pas auditées ligne à ligne : l'écran `/admin/etat-des-services` et le bandeau de la home `/admin` lisent le même service directement (`readServiceStatusBanner`), et un rafraîchissement — toutes les 30 secondes tant que l'onglet est au premier plan — n'écrit **rien** dans `audit.action_log`. Cette table reste le journal des actions et des lectures de données personnelles, pas une trace de supervision.

**Cinq points d'écriture** : l'application (`packages/app/src/server/audit/log.ts`), le worker de notifications (`packages/notifications/src/worker/auditLog.ts`), l'auto-audit de la purge quotidienne elle-même (`packages/app/scripts/audit-cleanup.ts`), la purge des déclarations (`packages/app/scripts/declaration-cleanup.ts`) et la purge des comptes utilisateurs (`packages/app/scripts/user-cleanup.ts`). L'auto-audit quotidien conserve les nombres de lignes supprimées ou anonymisées dans chaque journal et leur total, sans identifiant personnel.

**Durée** : 180 jours pour les catégories `read_sensitive` et `public_search`, 365 jours pour les autres. Un CronJob quotidien (`audit-cleanup-daily`, 04:00 UTC) supprime les lignes expirées par une requête SQL directe. Les deux seuils sont surchargeables par les variables d'environnement `EGAPRO_AUDIT_RETENTION_SHORT_DAYS` et `EGAPRO_AUDIT_RETENTION_LONG_DAYS` — la ConfigMap optionnelle `audit-retention` permet de les fixer, mais aucune n'est définie dans le dépôt : ce sont donc les valeurs par défaut (180 / 365) qui s'appliquent. Ces valeurs par défaut et la liste des catégories à conservation courte ont une seule source, `packages/app/src/modules/audit/shared/constants.ts`, que le script `packages/app/scripts/audit-cleanup.ts` importe.

| Catégorie | Durée |
|---|---|
| `read_sensitive` | 180 jours |
| `public_search` | 180 jours |
| `auth` | 365 jours |
| `mutation` | 365 jours |
| `export` | 365 jours |
| `system` | 365 jours |

Pour `AUTH_ADMIN_MFA`, les métadonnées conservées incluent `granted`, la décision booléenne d'accès à l'administration. Les rôles sont réduits au seul signal `agent_public`.

**Événements antivirus** : chaque fichier déposé (avis du CSE, évaluation conjointe, rapport après mise en demeure) est analysé par ClamAV avant d'être conservé. Une détection écrit une ligne `failure` sur l'action d'upload avec le code `HTTP_422_virus_detected` et, dans les métadonnées, le nom de la signature ClamAV (`virusName`, ex. `Win.Test.EICAR_HDB-1`) ; une valeur qui n'a pas la forme d'une signature est écartée. Une indisponibilité de l'antivirus (connexion refusée, coupure en cours d'envoi, délai dépassé) écrit le code `HTTP_503_antivirus_unavailable`. Le nom du fichier n'est jamais conservé. En parallèle, la sortie standard reçoit une ligne `[antivirus]` (voir [4.3](#43-logs-applicatifs-stdout-et-stderr)) qui ne porte ni la signature ni le nom du fichier.

Ne sont pas recopiées ici : les clés d'action ni le détail par catégorie au-delà du tableau catégorie → durée ci-dessus. Voir `packages/app/src/modules/audit/shared/actionKeys.ts` et [`audit-logging.md`](../.agents/skills/implement/references/conventions/audit-logging.md) pour l'inventaire complet.

**Sources** : `packages/app/scripts/audit-cleanup.ts` · `.kontinuous/templates/audit-cleanup-cron.yaml` · `packages/app/src/server/db/auditSchema.ts` · `packages/app/src/server/audit/log.ts` · `packages/notifications/src/worker/auditLog.ts` · `packages/app/scripts/declaration-cleanup.ts`.

### 4.2 Ligne d'activité applicative

Chaque appel applicatif instrumenté (tRPC ou route) émet une ligne JSON sur la sortie standard : horodatage, type d'événement, action, catégorie, route, statut, code d'erreur, durée, identifiant utilisateur, SIREN, IP tronquée (les deux derniers octets masqués en IPv4, seuls les trois premiers groupes conservés en IPv6, soit un préfixe /48), et les noms des champs d'entrée. Pour tRPC, le champ `input` est nul ; pour les routes HTTP, `input` conserve aussi les valeurs primitives de clés autorisées, notamment `siren`, `year`, `id`, `declarationId`, `fileId` et `region`. Cette ligne est collectée par la plateforme d'hébergement, en dehors du dépôt. Pour les trois lectures publiques citées en 4.1, c'est la seule trace applicative nouvellement émise.

**Durée** : non définie dans le dépôt — c'est la plateforme d'hébergement qui fixe la durée de rétention de ses journaux collectés.

**Sources** : `packages/app/src/server/audit/activityLog.ts`.

### 4.3 Logs applicatifs stdout et stderr

Messages et traces d'erreur de l'application et du worker de notifications, écrits sur la sortie standard et d'erreur. Si l'envoi est désactivé (`MAIL_ENABLED=false`), le worker trace l'e-mail du destinataire qui aurait reçu le message. En développement et en préproduction, `MAIL_ENABLED=true` dirige les envois vers Mailpit.

L'analyse antivirus des fichiers déposés y écrit une ligne préfixée `[antivirus]` : un avertissement `file rejected` avec `reason: "virus_detected"` à chaque détection, une erreur `scan unavailable` avec `reason: "antivirus_unavailable"`, l'étape (`send_chunk` ou `finish`) et l'erreur technique de connexion quand ClamAV ne répond pas. Une interruption de l'envoi par l'utilisateur n'en produit pas.

**Durée** : non définie dans le dépôt — relève de la plateforme d'hébergement.

**Sources** : `packages/notifications/src/worker/jobHandler.ts` · `packages/app/src/server/services/fileUpload.ts`.

### 4.4 Sentry (erreurs, traces et sessions enregistrées)

Sentry capture les erreurs non gérées côté serveur, côté client et dans le worker `notifications`. Les traces sont échantillonnées à 10 % en production, et à 100 % en développement et en preprod, selon `NEXT_PUBLIC_EGAPRO_ENV` ; `SENTRY_TRACES_SAMPLE_RATE` permet de régler le taux côté serveur. Côté client, l'enregistrement de session (Session Replay) est actif sur 10 % des sessions, et 100 % des sessions qui rencontrent une erreur.

Les pannes de dépendances qui étaient auparavant avalées dans un `console.error` (WEEZ, SUIT, S3, Valkey, Matomo, file de messages, relais SMTP) remontent désormais comme événements, regroupés par dépendance et accompagnés d'un contexte borné (code HTTP, opération, tentative) qui ne contient ni adresse e-mail ni SIREN. Le volume est borné : au plus un événement par dépendance et par minute, quel que soit le nombre de requêtes qui échouent pendant l'incident.

**Anonymisation à l'émission** : les trois initialisations de l'application étalent les options du module `packages/app/src/modules/observability/`, qui empêchent les données personnelles de partir vers Sentry. Le worker, qui embarque son propre SDK (`@sentry/node`) sans partager ce module, applique le même contrat de façon structurelle : requête, message libre et valeur des exceptions sont supprimés de l'événement, les données des breadcrumbs sont retirées.

- La collecte côté SDK est coupée à la source (`dataCollection`) : informations d'utilisateur automatiques, cookies, en-têtes HTTP, corps de requête et de réponse, paramètres d'URL, variables locales des piles d'appels, paramètres des requêtes SQL et arguments des tâches en file.
- Avant tout envoi d'erreur ou de span, un filtre parcourt le contenu — message d'erreur, valeurs d'exception, breadcrumbs, `extra`, `contexts`, `tags`, nom et attributs des spans — et remplace les adresses e-mail par `[email]` et les SIREN et SIRET (collés, espacés, encodés dans une URL ou numériques) par `[siren]`. Les chaînes de requête et fragments sont retirés des URL (requête, breadcrumbs de navigation et de `fetch`, spans), ce qui écarte aussi les entrées tRPC et les paramètres de retour ProConnect. L'objet utilisateur, les cookies, l'en-tête `Authorization` et le corps de requête sont supprimés de l'événement. Les piles d'appels et les identifiants de trace ne sont pas modifiés.
- Le Session Replay masque la totalité du texte, des saisies et des médias (`maskAllText`, `maskAllInputs`, `blockAllMedia`), ainsi que les attributs `href` et `action` des liens et formulaires. Il ne capture aucun corps réseau. Les événements d'enregistrement personnalisés (breadcrumbs, navigations, requêtes) et l'événement qui accompagne chaque enregistrement (liste des URL visitées) passent par le même filtre, retrait des chaînes de requête compris.
- **Limite connue** : l'URL de la page courante que l'enregistreur inscrit au début de chaque segment n'est pas interceptable par le SDK. Son chemin peut contenir un SIREN (`/mon-espace/historique/[siren]`, `/index-egapro/entreprise/[siren]`). Les réglages côté instance (*Data Scrubber*, champs sensibles) restent nécessaires.

**Durée** : non définie dans le dépôt — c'est un réglage de l'instance Sentry de l'équipe, pas du code applicatif.

**Sources** : `packages/app/src/modules/observability/` · `packages/app/src/sentry.server.config.ts` · `packages/app/src/sentry.edge.config.ts` · `packages/app/src/instrumentation-client.ts` · `packages/notifications/src/worker/sentry.ts`.

### 4.5 File de notification par e-mail

File `pg-boss` nommée `email-notification` : chaque e-mail transactionnel (confirmation de déclaration, rappel, avis CSE…) y transite sous forme de job, avec l'e-mail du destinataire, l'identifiant utilisateur, le SIREN, le contenu du message et les pièces jointes encodées.

**Durée** : valeurs par défaut de la librairie `pg-boss` (version 12.18), jamais surchargées dans le code applicatif — un job traité est supprimé 7 jours après son traitement ; un job qui n'a jamais été traité expire 14 jours après sa date de démarrage prévue (`start_after`).

**Environnements** : cette page décrit la production. En développement et en préproduction, les mails de test sont capturés par Mailpit, qui les conserve pendant la durée de vie du pod.

**Sources** : `packages/notifications/src/queue.ts` · `packages/notifications/src/publisher.ts` · `packages/notifications/src/index.ts` · `.kontinuous/env/dev/templates/mail.configmap.yaml` · `.kontinuous/env/preprod/templates/mail.configmap.yaml`.

### 4.6 Journal de dédoublonnage des relances

Table `notifications.reminder_sent_log` : évite d'envoyer deux fois la même relance (identité : type, SIREN, année, variante). Aucune donnée nominative.

**Durée** : 3 années de campagne. Une tâche planifiée du worker (`reminder-log-purge-daily`, chaque jour à 03:00 Europe/Paris) supprime les lignes dont l'année est antérieure à `année courante − 2`. Les relances ne lisent que l'année courante et la précédente, qui ne sont jamais supprimées. Chaque exécution écrit une ligne d'audit `system.reminder_log_cleanup` avec le nombre de lignes supprimées.

**Sources** : `packages/notifications/src/eligibility/dedup.ts` · `packages/notifications/src/schedules/definitions.ts` · `packages/notifications/src/worker/auditLog.ts`.

### 4.7 Historique des statuts de déclaration

Table `app_declaration_status_history` : chaque changement de statut d'une déclaration, avec l'identifiant de l'auteur de l'action et la date.

**Durée** : liée au cycle de vie de la déclaration à laquelle elle se rattache (suppression en cascade). La durée de vie d'une déclaration est de 6 ans — voir [5.1](#51-déclarations-de-rémunération-et-données-rattachées) — et le CronJob qui l'applique part avec l'image ; il reste suspendu en production tant que la validation PO/DPO n'a pas eu lieu : voir le même statut.

**Sources** : `packages/app/src/server/db/schema.ts`.

### 4.8 Journal d'impersonation admin

Table `app_admin_impersonation_event` : trace chaque session où un administrateur se connecte « en tant que » une entreprise (identifiant de l'admin, SIREN, début et fin de session).

**Durée** : 365 jours par défaut (`ADMIN_IMPERSONATION_RETENTION_DAYS` dans `packages/app/src/modules/audit/shared/constants.ts`) à partir du début de la session (`started_at`), avec surcharge possible par `EGAPRO_ADMIN_IMPERSONATION_RETENTION_DAYS`. Le cron quotidien `audit-cleanup-daily` supprime les événements plus anciens que le seuil. La liste « récemment incarnées » ne présente que les événements encore conservés.

**Sources** : `packages/app/src/server/db/schema.ts` · `packages/app/src/server/auth/config.ts` · `packages/app/scripts/audit-cleanup.ts` · `.kontinuous/templates/audit-cleanup-cron.yaml`.

### 4.9 Matomo

Solution de mesure d'audience, paramétrée en mode « exempté » conformément aux recommandations CNIL (anonymisation IP sur 2 octets, pas d'export des visites nominatives, Do Not Track respecté).

**Durée** : purge automatique des logs bruts de visite à 750 jours (~25 mois, sous le plafond CNIL) ; cookie de mesure d'audience `_pk_id` : 13 mois. Ces deux valeurs sont un réglage de l'instance Matomo, documenté dans le dépôt mais appliqué hors de lui.

**Sources** : [`matomo-cnil-exemption.md`](matomo-cnil-exemption.md).

### 4.10 Logs de la passerelle API SUIT

La passerelle APISIX qui protège l'API privée consommée par SUIT (système d'information de l'inspection du travail) écrit ses propres logs d'accès (IP du client, requêtes) sur un volume qui ne survit pas au-delà du pod qui l'a écrit.

**Durée** : non définie dans le dépôt — aucun mécanisme de purge ou de rotation n'y est configuré. Le volume étant éphémère, les logs disparaissent a priori avec le pod (à confirmer auprès de l'équipe d'exploitation).

**Sources** : `.kontinuous/templates/apisix-suit.yaml`.

### 4.11 Historique des CronJobs

Kubernetes conserve l'historique des exécutions de chaque CronJob de maintenance (purge d'audit, purge des déclarations, import GIP-MDS, génération d'exports, actualisation data.gouv) : les 3 dernières exécutions réussies et les 3 dernières en échec, par CronJob.

**Sources** : `successfulJobsHistoryLimit` / `failedJobsHistoryLimit` dans `.kontinuous/templates/audit-cleanup-cron.yaml`, `declaration-cleanup-cron.yaml`, `export-cron.yaml`, `gip-mds-import-cron.yaml`, `data-gouv-cron.yaml`.

### 4.12 Compteurs de limitation de débit de l'API publique

Compteur en mémoire ou dans un cache partagé, par IP ou par jeton d'API (sous forme d'empreinte, jamais la valeur en clair), pour limiter le nombre d'appels par minute à l'API publique.

**Durée** : 60 secondes (fenêtre fixe d'une minute), appliquée par le code.

**Sources** : `packages/app/src/server/services/publicApiRateLimit.ts`.

### 4.13 Plateforme et tiers non couverts par le dépôt

Rien dans `.kontinuous/` ne configure explicitement : les logs d'ingress, les logs du serveur PostgreSQL, les **sauvegardes PostgreSQL** (combien de temps une donnée purgée reste-t-elle restaurable depuis une sauvegarde ?), le fournisseur SMTP, ProConnect.

**Durée** : non définie dans le dépôt pour chacun de ces éléments. Voir [section 6](#6-durées-non-définies-dans-le-dépôt) pour l'interlocuteur à solliciter.

### 4.14 Supervision

Trois artefacts distincts, produits par le worker `packages/healthcheck` et l'écran d'état des services :

| Artefact | Contenu | Rétention |
|---|---|---|
| Tables `app_health_probe` et `app_health_incident` | une ligne par sonde (état courant) et une ligne par transition d'état ; aucun identifiant personnel, les messages d'erreur sont assainis avant écriture | l'état courant est écrasé à chaque relève ; les incidents **clos** sont purgés après 365 jours |
| Lignes `health_check` sur stdout | clé de sonde, état, latence, horodatage, une ligne par relève | non définie dans le dépôt — collectée par la plateforme d'hébergement, qui fixe la durée |
| Messages du canal Mattermost | libellé de sonde, état, temps depuis, échecs, latence, message assaini, lien vers l'écran | non définie dans le dépôt — canal tiers, créé hors dépôt |

**Durée** : 365 jours après leur clôture (`HEALTH_INCIDENT_RETENTION_DAYS` dans `packages/app/src/modules/audit/shared/constants.ts`, surchargeable par `EGAPRO_HEALTH_INCIDENT_RETENTION_DAYS`), appliquée par le CronJob `audit-cleanup-daily` — le même qui purge le journal d'audit. Un incident encore ouvert n'est **jamais** supprimé : il reste affiché tant que la sonde n'est pas revenue `operational`.

**Sources** : `packages/healthcheck/src/persistence.ts` · `packages/healthcheck/src/stdout.ts` · `packages/healthcheck/src/notify/mattermost.ts` · `packages/app/src/server/services/serviceStatus.ts` · `packages/app/scripts/audit-cleanup.ts` · [`supervision.md`](supervision.md).

## 5. Données métier

### 5.1 Déclarations de rémunération et données rattachées

Couvre la déclaration elle-même, les catégories d'emploi et de salariés, les avis CSE (dont les fichiers PDF stockés sur S3), l'historique des statuts et les verrous collaboratifs.

**Durée annoncée** : 6 ans — une déclaration est éligible à la purge si son année est strictement inférieure à l'année courante moins 6 (variable d'environnement `EGAPRO_DECLARATION_RETENTION_YEARS`, valeur par défaut 6). Une ConfigMap optionnelle (`declaration-retention`) permettrait de la surcharger, mais aucune n'est définie dans le dépôt : c'est donc la valeur par défaut (6 ans) qui s'applique.

**Statut : Appliquée par le code.** Le CronJob quotidien `declaration-cleanup-daily` (03:00 UTC) exécute `packages/app/scripts/declaration-cleanup.bundle.mjs`, désormais embarqué dans l'image : ce bundle porte sa propre copie de `postgres` et de `@aws-sdk/client-s3`, donc il ne résout rien dans le `node_modules` du conteneur. Il reste **suspendu en production** (`global.declarationCleanupSuspended`, `.kontinuous/env/prod/values.yaml`) tant que le PO et le DPO n'ont pas validé le volume que la première exécution réelle supprimerait ; il est planifié en développement et en préproduction, et la levée de la suspension est un changement d'une valeur. [#2710](https://github.com/SocialGouv/egapro/issues/2710) constate l'absence de preuve d'exécution ; [#4773](https://github.com/SocialGouv/egapro/issues/4773) corrige l'empaquetage et pose la suspension.

**Sources** : `packages/app/scripts/declaration-cleanup.ts` · `.kontinuous/templates/declaration-cleanup-cron.yaml` · `packages/app/Dockerfile`.

### 5.2 Représentation équilibrée

Table `app_representation_declaration`. Pour les lignes reprises depuis la V1, un champ dédié porte les coordonnées du déclarant historique (e-mail, nom, prénom, téléphone) — une donnée que la V2 ne demande plus pour ses propres déclarations.

**Statut : Aucune purge.** Rien dans le dépôt ne supprime ces lignes. [#4502](https://github.com/SocialGouv/egapro/issues/4502) prévoit d'inclure la représentation équilibrée dans la purge à 6 ans.

**Sources** : `packages/app/src/server/db/schema.ts` · `packages/app/scripts/import-v1-representation-mapping.ts`.

### 5.3 Comptes utilisateurs

Table `app_user` (prénom, nom, e-mail, téléphone) et ses rattachements à une entreprise (`app_user_company`).

**Engagement public**, cité mot pour mot depuis la page `/donnees-personnelles` :

> « À compter de la suppression par l'utilisateur ou 2 ans à compter de la dernière démarche ou de l'inactivité du compte »

**Durée appliquée** : 2 ans à compter de la **dernière activité** (connexion ou lecture de session) — une démarche exige une session, donc la date d'activité est toujours au moins aussi récente que la dernière démarche. La valeur est celle de `USER_ACCOUNT_INACTIVITY_RETENTION_YEARS` (`packages/app/src/modules/domain/shared/retention.ts`), la même que celle affichée par la page publique ; le script ne peut pas la surcharger.

**Statut : Appliquée par le code.** `app_user.last_activity_at` est réécrit à chaque connexion réussie et, pour une session déjà ouverte, à la lecture de session (au plus une écriture par jour) (`packages/app/src/server/auth/config.ts`). Le CronJob quotidien `user-cleanup-daily` (02:00 UTC) **anonymise en place** les comptes dont `last_activity_at` est strictement antérieur à la borne : prénom, nom, téléphone vidés, e-mail remplacé par `compte-supprime-<id>@invalid`, `is_admin` retiré, rattachements à une entreprise et verrous résiduels supprimés, `anonymized_at` posé. La ligne `app_user` est **conservée** : les déclarations légalement conservées 6 ans restent rattachées à cet identifiant anonyme, ainsi que l'historique des statuts, le journal d'impersonation et les paramètres. Une purge déjà passée est sans effet (idempotence portée par `anonymized_at`).

**Suppression à la demande de l'utilisateur** : pas de parcours en libre-service ; elle s'exerce par la demande à l'adresse de contact de la page `/donnees-personnelles`, que le texte public mentionne explicitement.

**Réserve d'exploitation** : les `.bundle.mjs` des scripts de purge (`declaration-cleanup`, `user-cleanup`) sont compilés **et** copiés dans l'image (`.kontinuous/templates/*-cleanup-cron.yaml`, `packages/app/Dockerfile`) ; la purge des déclarations reste suspendue en production (`global.declarationCleanupSuspended`) tant que le PO et le DPO n'ont pas validé le volume de la première exécution.

**Sources** : `packages/app/src/modules/legal/PrivacyPolicyPage/PrivacyRightsAndData.tsx` · `packages/app/src/modules/domain/shared/retention.ts` · `packages/app/src/server/db/schema.ts` · `packages/app/src/server/auth/config.ts` · `packages/app/scripts/user-cleanup.ts` · `.kontinuous/templates/user-cleanup-cron.yaml` · `packages/app/Dockerfile`.

### 5.4 Cookies

Reprend `packages/app/src/modules/legal/CookiesPage.tsx`, qui alimente la page publique `/gestion-des-cookies` et reste la source de référence.

| Cookie | Finalité | Durée |
|---|---|---|
| `fr-theme` | Préférence de thème d'affichage | 1 an |
| `next-auth.session-token` (ou `__Secure-next-auth.session-token` en HTTPS) | Authentification de l'utilisateur | 30 jours (égal au `maxAge` de la session) |
| `_pk_id` | Identifiant de mesure d'audience Matomo | 13 mois |
| `_pk_ses` | Session de mesure d'audience Matomo | 30 minutes |
| Cookie d'opposition Matomo | Mémorise le refus de la mesure d'audience | Non définie dans le dépôt — posé par l'iframe officielle Matomo, dont la configuration de durée n'est pas dans ce dépôt |

**Statut** : Appliquée par le code pour la session `next-auth.session-token` ; Annoncée, non appliquée pour `fr-theme` (le dépôt lit ce cookie, mais aucun code trouvé ne l’écrit ni ne lui fixe une durée) ; Paramétrée hors dépôt pour les cookies Matomo.

**Sources** : `packages/app/src/modules/legal/CookiesPage.tsx` · `packages/app/src/modules/legal/MatomoOptOut.tsx` · `packages/app/src/server/auth/config.ts`.

## 6. Durées non définies dans le dépôt

| Élément | Interlocuteur à solliciter |
|---|---|
| Ligne d'activité applicative collectée par la plateforme | Équipe d'exploitation de la plateforme |
| Logs applicatifs stdout/stderr | Équipe d'exploitation de la plateforme |
| Sentry (erreurs, traces, sessions enregistrées) | Administrateurs de l'instance Sentry de l'équipe |
| Logs de la passerelle API SUIT | Équipe d'exploitation de la plateforme |
| Ingress, logs PostgreSQL, sauvegardes PostgreSQL | Équipe d'exploitation de la plateforme |
| Fournisseur SMTP | Équipe d'exploitation de la plateforme, qui porte le contrat avec le fournisseur SMTP |
| ProConnect | DINUM (opérateur de ProConnect) |
| Cookie d'opposition Matomo | Équipe d'exploitation de la plateforme (configuration de l'instance Matomo) |

## 7. Écarts constatés

Reportés tels quels, sans les atténuer :

1. **Purge des déclarations** : le script part désormais avec l'image, mais la production garde le CronJob suspendu tant que PO et DPO n'ont pas validé le volume de la première exécution : les déclarations de plus de 6 ans y sont donc encore conservées. Suite : [#4773](https://github.com/SocialGouv/egapro/issues/4773).
2. **Représentation équilibrée** : aucune purge, alors que des lignes reprises de la V1 contiennent des coordonnées personnelles. Suite : [#4502](https://github.com/SocialGouv/egapro/issues/4502).
3. **Durées d'audit écrites deux fois** : une fois dans les constantes du module (lues uniquement par les tests), une fois en dur dans le script de purge qui les applique réellement. Suite : [#4771](https://github.com/SocialGouv/egapro/issues/4771).
4. **Sentry** : l'enregistrement de session et les traces ne sont mentionnés ni dans la page `/donnees-personnelles` ni dans `/gestion-des-cookies`. L'échantillonnage des traces est passé de 100 % à 10 % en production ([#4772](https://github.com/SocialGouv/egapro/issues/4772)), mais la mention de ces traitements reste à écrire : le docx fourni par la DGT pour la nouvelle politique de confidentialité ([#3669](https://github.com/SocialGouv/egapro/issues/3669)) ne couvre pas ce point. Suite : [#3669](https://github.com/SocialGouv/egapro/issues/3669).

5. **Préférence de thème** : la page `/gestion-des-cookies` annonce un cookie `fr-theme` d’un an, mais le dépôt ne contient aucun code qui le crée ou applique cette durée. Le thème DSFR est mémorisé dans `localStorage` (`scheme`). Suite : vérifier et corriger la page publique ou implémenter le cookie annoncé.

## 8. Évolutions en cours

Tickets ouverts qui changeront une ligne de cette page :

| Ticket | Portée |
|---|---|
| [#4502](https://github.com/SocialGouv/egapro/issues/4502) | Purge de la représentation équilibrée après 6 ans |
| [#4549](https://github.com/SocialGouv/egapro/issues/4549) | Journalisation des erreurs internes tRPC hors développement |
| [#4771](https://github.com/SocialGouv/egapro/issues/4771) | Une seule source pour les durées de conservation du journal d'audit |

La règle [`audit-logging.md`](../.agents/skills/implement/references/conventions/audit-logging.md) demande de mettre cette page à jour lors de toute modification du contenu ou de la durée d'`audit.action_log`.

## 9. Liens

- **Détail technique du journal d'audit** : [`architecture.md` §9](architecture.md#9-audit-logging) et [`features.md` §13.2](features.md#132-audit-logging)
- **Détail technique de la purge des déclarations** : [`architecture.md` §9.6](architecture.md#96-traitements-planifiés-crons-de-maintenance-des-données) et [`features.md` §13.8](features.md#138-purge-rgpd-des-déclarations)
- **Règle de maintenance du journal d'audit** : [`audit-logging.md`](../.agents/skills/implement/references/conventions/audit-logging.md)
- **Matomo et exemption CNIL** : [`matomo-cnil-exemption.md`](matomo-cnil-exemption.md)
- **Mails transactionnels** : [`mails.md`](mails.md)
- **Pages publiques** : `/donnees-personnelles`, `/gestion-des-cookies`
- **Supervision des traitements planifiés** : [#2710](https://github.com/SocialGouv/egapro/issues/2710)
