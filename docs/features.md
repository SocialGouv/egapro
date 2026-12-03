# Features EGAPRO V2

Vue d'ensemble synthétique des fonctionnalités de la plateforme EGAPRO V2.

Audience : nouveaux développeurs (onboarding) et équipe métier / PO (référence rapide).

> Pour les règles juridiques de fond (loi, décrets, calendriers d'entrée en vigueur), voir le [README racine](../README.md) et le [wiki Spec V2](https://github.com/SocialGouv/egapro/wiki/Spec-V2). Ce document décrit ce que **fait l'application**, pas ce que **prescrit la loi**.

## Sommaire

1. [Authentification & gestion du compte](#1-authentification--gestion-du-compte)
2. [Déclaration de l'index égalité](#2-déclaration-de-lindex-égalité)
3. [Historique des modifications d'une démarche](#3-historique-des-modifications-dune-démarche)
4. [Avis du CSE](#4-avis-du-cse)
5. [Parcours de conformité (seconde déclaration)](#5-parcours-de-conformité-seconde-déclaration)
6. [Déclaration de représentation équilibrée](#6-déclaration-de-représentation-équilibrée)
7. [Recherche et consultation publique](#7-recherche-et-consultation-publique)
8. [Référents régionaux](#8-référents-régionaux)
9. [Aide, FAQ, contact](#9-aide-faq-contact)
10. [Pages légales et sitemap](#10-pages-légales-et-sitemap)
11. [PDF et exports](#11-pdf-et-exports)
12. [Espace administrateur (DGT)](#12-espace-administrateur-dgt)
13. [Mécanismes transverses](#13-mécanismes-transverses)
14. [Annexe : tables Drizzle principales](#14-annexe--tables-drizzle-principales)

Conventions de notation :

- **Route** : chemin URL exposé par Next.js (`src/app/...`)
- **Module** : feature module (`src/modules/<nom>/`)
- **Router tRPC** : procédures back exposées (`src/server/api/routers/<nom>.ts`)
- Les chemins commençant par `~/` correspondent à `packages/app/src/`

---

## 1. Authentification & gestion du compte

**Pour qui** : tout employeur déclarant qui se connecte à la plateforme.

**À quoi ça sert** : créer une session utilisateur via **ProConnect** (le SSO de l'État), retrouver les entreprises rattachées au compte, compléter son profil (téléphone obligatoire au premier accès).

**Routes** :

- `/login` — page d'entrée, redirige vers ProConnect ou vers `/mon-espace` si déjà connecté
- `/mon-espace` — tableau de bord de l'entreprise rattachée à la session, statut de ses déclarations

**Modules** : `~/modules/login`, `~/modules/auth`, `~/modules/profile`, `~/modules/my-space`.

**Router tRPC** :

- `profile.get` — lecture du profil (audit `read_sensitive`)
- `profile.updatePhone` — mise à jour du téléphone (modal au premier accès)
- `company.get` — détails de l'entreprise rattachée à la session (avec statut CSE et déclarations)

**Règles métier-clés** :

- L'authentification utilise **NextAuth + ProConnect**. Le callback JWT injecte le contexte d'impersonation admin si présent (voir §12).
- Le **téléphone est requis** : si la table `profile` n'a pas de ligne pour l'utilisateur, une modale s'ouvre automatiquement à l'accès `/mon-espace`.
- Les entreprises sont rattachées via la table `userCompanies` (relation N-N entre `users` et `companies`).
- En environnement local, le fournisseur de test ProConnect est **FIA1V2** (compte `test@fia1.fr`).
- À la **déconnexion**, tous les verrous de modification détenus par l'utilisateur sont libérés (voir §13.7).
- **Pays de l'entreprise** : à chaque connexion, le pays de l'entreprise rattachée est résolu via le registre (voir [§13.9](#139-résolution-du-pays-de-lentreprise-registre-weez)) et affiché dans le bandeau `CompanyInfoBanner` (`~/modules/my-space`) — ligne « Pays » si l'entreprise est à l'étranger, « Adresse » si elle est en France.

---

## 2. Déclaration de l'index égalité

**Pour qui** : employeur déclarant pour son entreprise (≥ 50 salariés en règle générale, volontaire pour < 50).

**À quoi ça sert** : déclarer chaque année les **7 indicateurs** d'égalité femmes-hommes (A à G). Les indicateurs A–F sont **pré-calculés par le GIP-MDS** à partir des DSN ; l'indicateur G (écart par catégorie d'emploi, optionnel) est **saisi par l'entreprise**.

**Route principale** : `/declaration-remuneration/`, organisé en wizard multi-étapes.

| Étape | URL | Contenu |
|---|---|---|
| 1 | `/declaration-remuneration/etape/1` | Effectifs (femmes / hommes) |
| 2 | `/declaration-remuneration/etape/2` | Indicateurs A et C — écart de rémunération annuel et horaire |
| 3 | `/declaration-remuneration/etape/3` | Indicateurs B, D, E — écart sur la rémunération variable + promotions |
| 4 | `/declaration-remuneration/etape/4` | Quartiles (4 × 2 : annuel + horaire) — répartition des effectifs par tranche de salaire |
| 5 | `/declaration-remuneration/etape/5` | Catégories de salariés (indicateur G, optionnel) |
| 6 | `/declaration-remuneration/etape/6` | Récapitulatif et transmission |
| — | `/declaration-remuneration/recapitulatif/` | Vue lecture seule de la déclaration transmise |

**Modules** : `~/modules/declaration-remuneration` (wizard, steps, recap), `~/modules/domain` (calculs et règles).

**Router tRPC** : `~/server/api/routers/declaration.ts`. Procédures principales :

- `declaration.getOrCreate` — création paresseuse du brouillon (seulement si l'utilisateur est propriétaire ; en mode admin impersonation, un placeholder transient est renvoyé sans écriture)
- `declaration.updateStep1` … `updateStep4` — sauvegarde par étape (audit `mutation`, une action par étape) — protégées par `declarationLockedWriteProcedure` (voir §13.7)
- `declaration.updateEmployeeCategories` — sauvegarde de l'indicateur G
- `declaration.submit` — bascule `status = submitted`, fixe le snapshot `cseRequired` et envoie le reçu (voir §13.1)

**Règles métier-clés** :

- L'**année de campagne** = année calendaire suivant l'année des données : `getCurrentYear()` retourne 2025 quand les données sont celles de 2024 (voir `~/modules/domain`).
- Le **calcul des écarts** est centralisé dans `computeGap(womenPay, menPay)` (positif si les hommes gagnent plus, négatif sinon).
- Les vues de saisie, le récapitulatif transmis et la fiche admin présentent les écarts de rémunération en **valeur absolue**, suivie de « en faveur des femmes » ou « en faveur des hommes » selon leur signe. Un écart nul ou absent ne désigne aucun sexe favorisé. Cette convention d'affichage ne modifie pas la valeur signée conservée dans les données.
- **Seuil d'alerte** : `GAP_ALERT_THRESHOLD = 5%`. Au-delà, une **seconde déclaration** est obligatoire pour les entreprises ≥ 100 salariés (voir §5).
- L'**indicateur G** est optionnel ; quand il est renseigné, l'entreprise définit ses propres catégories d'emploi (par accord ou décision unilatérale).
- Une fois `submitted`, chaque étape transmise reste modifiable tant qu'**aucune transmission ultérieure** ne l'a supplantée : seule la **dernière transmission** est modifiable, et cette règle vaut aussi pour les étapes qui **closent** la démarche — **rapport d'évaluation conjointe**, **seconde déclaration**, et **choix de parcours « justifier » sans CSE**. La source unique est `getLastTransmission(events)` (`~/modules/domain/shared/declarationTrajectory.ts`), qui dérive de `declarationStatusHistory` l'événement le plus récent ; les prédicats d'écriture (`isJointEvaluationWritable`, `isSecondDeclarationWritable`, `getCompliancePathReadOnlyReason`) le reçoivent et retombent sur l'ancien verrou quand il n'est pas fourni. La modifiabilité est dite par l'événement qui la ferme (`isLockedBySubsequentSubmission`, `~/modules/domain/shared/declarationStatus.ts`, à partir de `deriveSubsequentSubmissions`) et non plus par une date ; `decl1ModificationDeadline` n'est plus un garde d'écriture, c'est une **échéance informative** (voir §12). Le serveur rejette une écriture sur une étape supplantée (`DECLARATION_SUPERSEDED_MESSAGE`).
- **Bornage** : la réouverture ne vaut que pour la **campagne en cours** — les écritures sont résolues par `getCurrentYear()`. Une démarche d'une année antérieure reste consultable, en lecture seule, depuis les années précédentes de Mon espace.
- **Avec CSE**, la démarche se clôt sur l'avis du CSE : c'est la seule étape qui reste modifiable, les dépôts antérieurs (rapport d'évaluation conjointe, seconde déclaration, choix de parcours) restent verrouillés (`isDeclarationWritingClosed`). Sans CSE, la dernière transmission reste modifiable jusqu'à la nouvelle campagne.
- **Traçabilité** : chaque re-transmission écrit un nouvel événement dans `declarationStatusHistory` — donc une entrée de plus dans l'historique (§3) — et déclenche un nouvel accusé de réception (§13.1).
- En **admin impersonation**, l'écriture est bloquée (procédures `companyWriteProcedure` rejettent ; voir `~/modules/auth/useReadOnlyGuard`).
- **Verrou collaboratif** : à l'entrée dans le wizard, le hook `useDeclarationLock` acquiert un verrou exclusif. Si une autre session détient déjà un verrou actif, le wizard s'ouvre en lecture seule avec un bandeau d'avertissement (voir §13.7).
- Chaque transition métier de la démarche (changement d'étape, transmission, choix de parcours, etc.) écrit une ligne dans `declarationStatusHistory`, exploitée par la page d'historique (voir §3).
- **Conservation limitée** : les déclarations dont l'année dépasse la fenêtre de rétention (défaut 6 ans) sont purgées automatiquement, avec toutes leurs données rattachées (voir §13.8).

**Données persistées** : `declarations`, `jobCategories`, `employeeCategories`, `declarationStatusHistory`, `declarationLocks` (verrou d'édition temporaire).

---

## 3. Historique des modifications d'une démarche

**Pour qui** : employeur déclarant rattaché à l'entreprise (ou agent admin en impersonation sur le SIREN concerné).

**À quoi ça sert** : consulter la **chronologie des actions** effectuées sur la démarche d'une année donnée — qui a fait quoi, quand, et sur quelle page. Donne une traçabilité complète : changements d'étape, transmission, choix de parcours de conformité, seconde déclaration, évaluation conjointe, dépôt d'avis CSE, annulation, finalisation.

**Route** : `/mon-espace/historique/[siren]/[year]`

L'accès se fait depuis le panneau latéral de l'espace personnel via le lien **« Voir l'historique »** (`~/modules/my-space/DeclarationProcessPanel.tsx`), qui pointe vers `/mon-espace/historique/<siren>/<year>`.

**Module** : `~/modules/declarationHistory` (page, liste paginée, entrée, mapping événement → libellé). La fonction pure de mapping `getHistoryEventDisplay` traduit chaque type d'événement (`eventType`) en libellé FR, libellé de page et lien associé.

**Router tRPC** :

- `declaration.getStatusHistory` — lecture paginée de l'historique (`protectedProcedure`, audit `read_sensitive`, action `declaration_history.read`)

**Règles métier-clés** :

- L'accès est **gardé** : la procédure vérifie que l'utilisateur est rattaché à l'entreprise via `userCompanies` (sauf en impersonation admin sur ce SIREN). Sinon `FORBIDDEN`.
- La page Next.js valide les paramètres : `siren` de 9 caractères et `year ≥ 2018` (sinon `notFound()`), session requise (sinon redirection `/login`).
- Les lignes proviennent de `declarationStatusHistory` jointes à `users` pour récupérer l'**auteur** (prénom, nom, email). Si aucun auteur (action système), le libellé affiché est « Système ».
- Tri **du plus récent au plus ancien** (`order by createdAt desc`).
- **Pagination** : `limit` (défaut 10, max 50) + `offset`. La query renvoie `{ items, total }` ; l'UI cumule les pages via un bouton **« Voir plus »** tant que `items.length < total`.
- Chaque entrée affiche la **date et l'heure** (formatées en `fr-FR`), l'auteur (nom + email) et, le cas échéant, un lien **« Page : … »** vers l'écran concerné par l'action (récapitulatif, parcours de conformité, évaluation conjointe, avis CSE, étape du wizard…).
- État vide : « Aucune action enregistrée pour cette démarche. »

**Types d'événements mappés** (`getHistoryEventDisplay`) :

| Événement (`eventType`) | Libellé affiché | Page liée |
|---|---|---|
| `step_change` | Modification de la page | Étape du wizard correspondante (si connue) |
| `submit` | Transmission de la déclaration | Récapitulatif de votre déclaration |
| `path_choice` | Choix du parcours de mise en conformité | Parcours de mise en conformité |
| `second_declaration_submit` | Transmission de la seconde déclaration | Parcours de mise en conformité |
| `joint_evaluation_submit` | Dépôt de l'évaluation conjointe | Évaluation conjointe |
| `cse_opinion_submit` | Dépôt de l'avis CSE | Avis CSE |
| `cancel` | Annulation de la déclaration | — |
| `demarche_complete` | Démarche finalisée | — |

**Données persistées** : `declarationStatusHistory` (lecture seule pour cette feature ; les lignes sont écrites par les mutations de §2, §4 et §5).

---

## 4. Avis du CSE

**Pour qui** : entreprises **≥ 100 salariés** (l'avis CSE est obligatoire à partir de ce seuil ; il est interdit en dessous).

**À quoi ça sert** : recueillir l'**avis formel du Comité Social et Économique** sur la déclaration et sur les écarts constatés, avec dépôt du ou des PV au format PDF, et association de chaque fichier à son type de contenu.

**Routes** :

- `/avis-cse/etape/1` — saisie des avis (favorable / défavorable + dates)
- `/avis-cse/etape/2` — upload des PDF + association fichier ↔ type de contenu
- `/avis-cse/confirmation` — confirmation après finalisation

**Modules** : `~/modules/cseOpinion`.

**Router tRPC** : `~/server/api/routers/cseOpinion.ts`. Procédures :

| Procédure | Type | Rôle |
|---|---|---|
| `cseOpinion.get` | query | Lecture des avis enregistrés |
| `cseOpinion.saveOpinions` | mutation | Sauvegarde du formulaire étape 1 (delete + insert) |
| `cseOpinion.uploadFile` | mutation | Upload d'un PDF vers S3 (scan ClamAV inclus) |
| `cseOpinion.deleteFile` | mutation | Suppression d'un PDF (S3 + BDD) |
| `cseOpinion.getFiles` | query | Liste des PDF uploadés |
| `cseOpinion.getFileContentTypes` | query | Lecture des associations fichier ↔ type de contenu |
| `cseOpinion.setFileContentTypes` | mutation | Enregistre (replace-all) les associations fichier ↔ type de contenu |
| `cseOpinion.finalize` | mutation | Clôt l'avis (`cseStatus = submitted`) après validation des pré-conditions |

**Upload de PDF** : l'upload ne passe **pas** par tRPC mais par la Route Handler `POST /api/upload` avec l'en-tête `X-Flow-Type: cse_opinion` (voir §13.6). À la fin d'un upload réussi, la route envoie automatiquement le mail de confirmation CSE via `enqueueReceipt({ kind: "cseOpinion" })` (voir §13.1).

**Règles métier-clés** :

- Disponible **uniquement si `isCseRequired(workforce)` est vrai** (≥ 100 salariés, voir `~/modules/domain/shared/companySize.ts`).
- Deux types d'avis par déclaration :
  - **Avis sur l'exactitude** (`type = "accuracy"`) des données (favorable / défavorable, date)
  - **Avis sur les écarts** (`type = "gap"`) — peut être marqué `gapConsulted = false` si non requis
- Le formulaire couvre la **première et la seconde déclaration** (champ `declarationNumber: 1 | 2`).
- **Limite** : `MAX_CSE_FILES = 4` PDF par année.
- Après upload, chaque fichier doit être **associé à son type de contenu** via la matrice (`ContentTypeMatrix`) :
  - La matrice comporte entre 1 et 4 colonnes selon `hasSecondDeclaration` et les valeurs de `gapConsulted`.
  - Chaque colonne correspond à un couple `(declarationNumber, type)` (ex : `1:accuracy`, `1:gap`, `2:accuracy`).
  - Une colonne ne peut être associée qu'à **un seul** fichier à la fois (contrainte unicité en BDD + validation serveur).
  - L'association est sauvegardée immédiatement à chaque changement de case (appel `setFileContentTypes`).
- **Validation avant finalisation** : la procédure `finalize` vérifie que tous les couples `(declarationNumber, type)` requis sont couverts par une association dans `cseOpinionFiles`. Si une colonne obligatoire n'est pas associée, une erreur `PRECONDITION_FAILED` est retournée avec le libellé précis du type manquant.
- Stockage S3 segmenté par siren et année.
- Audit : `CSE_OPINION_SAVE`, `CSE_OPINION_UPLOAD_FILE`, `CSE_OPINION_DELETE_FILE`, `CSE_OPINION_SET_FILE_TYPES`, `CSE_OPINION_FINALIZE`.

**Données persistées** : `cseOpinions`, `files` (`type = cse_opinion`), `cseOpinionFiles` (associations fichier ↔ type de contenu).

---

## 5. Parcours de conformité (seconde déclaration)

**Pour qui** : entreprises ≥ 100 salariés dont l'**écart initial dépasse 5%**.

**À quoi ça sert** : matérialiser la **mise en conformité** : seconde déclaration sous 6 mois, plus le dépôt d'un éventuel document d'**évaluation conjointe** (PDF de gouvernance).

**Routes** :

- `/declaration-remuneration/parcours-conformite/etape/[1..4]` — wizard seconde déclaration (mêmes étapes que la déclaration initiale)
- `/declaration-remuneration/parcours-conformite/evaluation-conjointe` — upload du PDF d'évaluation conjointe
- `/declaration-remuneration/parcours-conformite/confirmation` — confirmation finale

**Modules** : `~/modules/declaration-remuneration/steps/compliancePath`.

**Routers tRPC** :

- `declaration.saveCompliancePath` — sauvegarde le chemin de conformité choisi (enum `COMPLIANCE_PATHS`)
- `declaration.submitSecondDeclaration` — clôture la seconde déclaration et envoie le reçu (voir §13.1)
- `declaration.submitJointEvaluation` — enregistre le dépôt de l'évaluation conjointe

**Upload du PDF d'évaluation conjointe** : l'upload utilise la Route Handler `POST /api/upload` avec l'en-tête `X-Flow-Type: joint_evaluation` (voir §13.6). À la fin d'un upload réussi, la route envoie automatiquement le mail de confirmation évaluation conjointe via `enqueueReceipt({ kind: "jointEvaluation" })` (voir §13.1).

**Règles métier-clés** :

- Accessible **après** que la première déclaration est `submitted` ET que l'écart calculé est **≥ 5%**.
- La seconde déclaration porte sur une **période de référence flexible** entre la date de première déclaration et le 31 décembre.
- Maximum **2 déclarations par année civile** (la première initiale + une corrective si l'écart dépasse 5%).
- Le PDF d'évaluation conjointe est **optionnel** (un seul fichier par déclaration, écrasé si re-uploadé).
- Le choix de parcours reste modifiable tant qu'**aucune transmission postérieure** ne l'a supplanté : une action aval enregistrée pour le round courant le verrouille (la procédure renvoie `CONFLICT`), et le choix **terminal** (« justifier » sans CSE) reste donc re-choisissable depuis Mon espace jusqu'à la nouvelle campagne (voir §2).
- Une seconde déclaration re-transmise avec un écart encore **≥ 5 %** renvoie au choix du parcours de **révision** (round 2), comme dans le flux normal : aucune nouvelle déclaration initiale n'est demandée. Si l'écart est résolu, la démarche se clôt sur la seconde déclaration, qui reste modifiable.
- Échéances configurables par l'admin DGT : `decl2ModificationDeadline`, `JustificationDeadline`, `JointEvaluationDeadline`. Elles sont **informatives** (affichées, jamais bloquantes) : la modifiabilité d'une étape dépend uniquement des transmissions ultérieures (voir §2). Une re-transmission aboutit donc même avec des échéances dépassées.

**Données persistées** : `declarations.secondDeclarationStep`, `declarations.compliancePath`, `declarationStatusHistory`, `files` (`type = joint_evaluation`).

---

## 6. Déclaration de représentation équilibrée

**Pour qui** : entreprises **≥ 1000 salariés** sur chacun des **3 derniers exercices** (loi Rixain — art. L. 1142-11 et D. 1142-19 du Code du travail).

**À quoi ça sert** : déclarer chaque année l'écart de représentation femmes-hommes parmi les **cadres dirigeants** et au sein des **instances dirigeantes** (conseil d'administration, de surveillance…), et communiquer les objectifs de progression fixés en cas d'écart.

**Routes** :

| Étape | URL | Contenu |
|---|---|---|
| assujettissement | `/declaration-representation` | Réponse déclarative « entreprise concernée / non concernée » (persistée) |
| 1 | `/declaration-representation/etape/1` | Période de référence (12 mois consécutifs) |
| 2 | `/declaration-representation/etape/2` | Écarts cadres dirigeants |
| 3 | `/declaration-representation/etape/3` | Écarts instances dirigeantes |
| 4 (conditionnelle) | `/declaration-representation/etape/4` | Informations de publication |
| 5 | `/declaration-representation/etape/5` | Récapitulatif et transmission |
| — | `/declaration-representation/confirmation` | Confirmation après transmission |

**Modules** : `~/modules/declaration-representation` (funnel, steps, PDF via `~/modules/declarationPdf`), `~/modules/domain/shared/representation.ts` (règles pures), `~/modules/my-space` (affichage du statut dans le panneau latéral et le tableau des démarches).

**Router tRPC** : `~/server/api/routers/representationDeclaration.ts`. 4 procédures, scopées SIREN (`companyProcedure` / `companyWriteProcedure`, même mécanisme que la déclaration index) :

- `representationDeclaration.get` — lecture de la déclaration de l'année + statut d'ouverture de campagne
- `representationDeclaration.saveDraft` — sauvegarde du brouillon par étape (upsert `ON CONFLICT (siren, year)`) ; si la déclaration était `not_subject`, le statut retombe automatiquement à `draft` (CASE SQL en base) — l'entreprise vient de revenir sur son choix en avançant dans le funnel. Sur une déclaration `submitted`, le statut est conservé et `currentStep` reste figé au récapitulatif (CASE SQL également) pour que la modification en cours ne referme pas l'accès aux étapes suivantes
- `representationDeclaration.declareNotSubject` — enregistre la réponse « non concernée » de l'écran d'assujettissement : bascule `status = not_subject`, remet `currentStep` à 0 et efface le brouillon. Une transaction avec un verrou `FOR UPDATE` sur la ligne empêche une course avec un `submit` concurrent sur la même déclaration ; si la déclaration est déjà `submitted`, la mutation échoue en `CONFLICT`
- `representationDeclaration.submit` — validation finale (re-parse serveur du payload complet), bascule `status = submitted`, envoie le reçu par mail. Une déclaration déjà transmise reste modifiable jusqu'à la fin de la campagne : un nouvel appel met la ligne à jour en place (pas de versionnement), rafraîchit `submittedAt` et enfile le reçu avec `isResend: true`

**Règles métier-clés** :

- **Seuil d'assujettissement** (présomption) : `REPRESENTATION_SUBJECTION_WORKFORCE_MIN = 1000` salariés sur `REPRESENTATION_SUBJECTION_WINDOW_YEARS = 3` exercices consécutifs (constantes `~/modules/domain/shared/representation.ts`). En l'absence de donnée GIP-MDS sur la fenêtre, l'entreprise est **présumée assujettie par défaut** (`isPresumedSubjectToRepresentation`) — ce pré-filtre conditionne uniquement la **visibilité** de la ligne dans Mon espace ; la réponse à l'écran d'assujettissement reste déclarative et persistée (`representationDeclaration.declareNotSubject`).
- **Réponse « non concernée » (`not_subject`)** : si l'utilisateur choisit « Moins de 1 000 salariés » sur l'écran d'assujettissement, la déclaration est immédiatement close sans passer par les étapes 1 à 5 (`isRepresentationNotSubject`). L'écran pré-remplit la réponse précédente à la réouverture (`initialAnswer`). Revenir sur ce choix (répondre « concernée » puis avancer dans le funnel) réinitialise le statut à `draft` via `saveDraft`.
- **Objectif de représentation** : `REPRESENTATION_TARGET_INITIAL = 30` % (chaque sexe), porté à `REPRESENTATION_TARGET_RAISED = 40` % à compter de la campagne `REPRESENTATION_TARGET_RAISED_FROM_CAMPAIGN_YEAR = 2029` (`getRepresentationTarget(campaignYear)`). L'année de campagne = année de référence + 1 (`getRepresentationCampaignYear`).
- **Verdict** (`computeRepresentationVerdict`) : `compliant` si `min(%femmes, %hommes) >= objectif`, `non_compliant` sinon, `not_applicable` si l'indicateur n'est pas calculable (aucun ou un seul cadre dirigeant ; aucune instance dirigeante). Les deux indicateurs (cadres dirigeants / instances dirigeantes) gardent des verdicts **indépendants** — aucun verdict agrégé n'existe. Sans objet pour une déclaration `not_subject` (aucun pourcentage saisi).
- **Étape 4 (publication) conditionnelle** : requise (`isRepresentationPublicationRequired`) si `executivesCount === "two_or_more"` **ou** `hasManagementBody === true` ; sautée sinon dans les deux sens de navigation. La date de publication doit être **postérieure** à la fin de la période de référence.
- **Modification d'une déclaration transmise** : ouverte jusqu'à la fin de la campagne. Le funnel reste éditable (les motifs de lecture seule se limitent à campagne fermée, verrou détenu par un autre co-déclarant, impersonation et verrou en cours de chargement) ; le pré-remplissage part du brouillon d'édition s'il existe, sinon des colonnes transmises. La consultation et le PDF n'affichent que les valeurs transmises (`representationTransmittedDraftFromDeclaration`).
- **Campagne** : ouverte de `campaignStartDate` jusqu'à la fin du jour `campaignEndDate` inclus (`isRepresentationCampaignOpen`), sinon la déclaration est bloquée en écriture (`FORBIDDEN`) — y compris `declareNotSubject`. Le champ `declarationDeadline` est stocké et affiché mais **n'a pas d'effet bloquant** (contrairement aux deadlines de la déclaration index). Valeurs par défaut (`getDefaultRepresentationCampaign`) si aucune surcharge admin n'existe pour l'année (voir §12).
- **Mail de confirmation** : un seul template (`representation_receipt`, sans variant), envoyé à la transmission (`submit` uniquement — `declareNotSubject` n'envoie aucun mail). Le PDF récapitulatif n'est **pas** joint à l'email — il est téléchargeable à la demande via `GET /api/representation-pdf?year=...` depuis Mon espace, uniquement pour les déclarations transmises (une déclaration `not_subject` n'a pas de PDF).
- **Consultation publique et export SUIT** : les données brutes déclarées sont exposées sur la fiche entreprise de l'observatoire et sur data.gouv.fr — aucune API publique ne les sert —, **jamais le verdict ni le seuil calculé** — cohérent avec le choix produit V2 de ne diffuser aucun score. L'export SUIT (`/api/v1/export/representations`, même passerelle APISIX que l'export `declarations`) est le seul canal qui **ne filtre pas** la non-diffusion (les entreprises non diffusibles y apparaissent en clair, l'autorité de contrôle en ayant besoin) — voir §11.2 et [`architecture.md`](architecture.md#10-sécurité).
- **Reprise V1** : le kit ponctuel `scripts/migration-v1` reprend depuis un dump les déclarations historiques sans jamais écraser une déclaration saisie nativement en V2. La procédure d'exploitation est détaillée dans [`reprise-donnees-v1.md`](reprise-donnees-v1.md).

**Affichage dans Mon espace** (`~/modules/my-space`) : le panneau latéral (`RepresentationProcessPanel`) et le tableau des démarches (`DeclarationsSection`) distinguent 5 variantes — `start` (pas commencé), `draft` (en cours), `submitted` (transmise), `not_subject` (non-assujettie) et `closed` (campagne fermée). Pour `not_subject` : le libellé d'étape affiché est « Non-assujetti », la colonne échéance affiche `-`, le CTA du panneau redevient « Commencer » (renvoie vers l'écran d'assujettissement) et aucune ressource PDF n'apparaît dans `DocumentsPanel`. L'encart Rixain n'apparaît que dans la variante `start` ; le CTA de la variante `draft` s'intitule « Continuer ». Pour `submitted`, le panneau n'a pas de CTA de pied — la ligne de l'étape 2 porte les deux actions, « Voir le récapitulatif de la déclaration » (consultation) et « Modifier » (funnel), accompagnées de la mention « Modifiable jusqu'au \<fin de campagne\> » ; la variante `closed` conserve le CTA de consultation en pied et n'offre aucune modification.

**Données persistées** : `representationCampaigns` (surcharges de campagne par année), `representationDeclarations` (une ligne par SIREN × année, contrainte unique `(siren, year)`, `status` ∈ `draft` / `submitted` / `not_subject`).

---

## 7. Recherche et consultation publique

**Pour qui** : tout citoyen, journaliste, ou organisme de contrôle.

**À quoi ça sert** : consulter publiquement les **indicateurs A–F** de toute entreprise déclarante (l'indicateur G reste confidentiel). Recherche par SIREN, raison sociale, région ou secteur d'activité.

**Routes** :

- `/` — page d'accueil avec formulaire de recherche
- Export public via `/api/public/declarations/export` (voir §11)

**Module** : `~/modules/home`.

**Règles métier-clés** :

- **Public, sans authentification**.
- L'indicateur **G n'est jamais exposé** (catégories d'emploi confidentielles).
- Les deux cartes d'écart de rémunération de l'observatoire affichent le pourcentage sans signe et indiquent le sexe favorisé en toutes lettres ; les proportions de bénéficiaires de rémunération variable gardent leur propre convention.
- L'export Excel est conçu pour un usage analyste / journaliste (pagination, filtres par année).
- **Affichage du pays** : la recherche, la fiche entreprise (`CompanyHeader`) et le bandeau Mon espace partagent une seule règle (`companyLocationRow`, `~/modules/domain/shared/companyLocationDisplay.ts`) à trois issues — pays étranger connu (ligne « Pays », libellé mis en forme via `formatInseeTitleCase`), France (ligne « Adresse »), ou pays **inconnu** (ligne « Pays : inconnu ») quand le registre n'a rien déclaré. Une entreprise non diffusible masque sa localisation en amont de cette règle (`NON_DIFFUSIBLE_LABEL`, `~/modules/public-api`).

---

## 8. Référents régionaux

**Pour qui** :

- **Annuaire public** : entreprises qui cherchent leur interlocuteur DREETS / inspection du travail
- **Gestion admin** : agents DGT qui maintiennent l'annuaire

**À quoi ça sert** : centraliser les contacts (mail, téléphone, suppléant) par région et département.

**Routes publiques** :

- `/referents` — liste paginée par région / département
- `/referents/[id]` — fiche détaillée (téléphone et email révélés au clic, jamais en bulk dans la liste)

**Routes admin** : `/admin/liste-referents` (CRUD + import CSV)

**Modules** : `~/modules/referents` (public), `~/modules/admin/referents` (admin).

**Routers tRPC** :

- `publicReferents.search` / `getById` — endpoints publics (audit `PUBLIC_REFERENT_SEARCH`, `PUBLIC_REFERENT_VIEW`)
- `adminReferents.search` / `create` / `edit` / `delete` / `import` — endpoints admin

**Règles métier-clés** :

- L'API publique **ne renvoie jamais** les champs de contact (`type`, `value`, `substituteEmail`) dans les listes — seulement dans la fiche détaillée. Cette séparation est volontaire (anti-scraping, RGPD).
- Pagination : 20 par défaut, max 100.
- Import CSV admin : upsert basé sur (région, département, nom).
- Reprise V1 : le kit ponctuel `scripts/migration-v1` remplace l'annuaire V2 par un instantané complet et validé de l'annuaire legacy. Voir [`reprise-donnees-v1.md`](reprise-donnees-v1.md).

**Données persistées** : `referents`.

---

## 9. Aide, FAQ, contact

**Pour qui** : utilisateurs perdus dans le parcours.

**Routes** :

- `/aide` — hub d'aide (sections repliables, force-dynamic pour afficher les deadlines en cours)
- `/aide/nous-contacter` — formulaire de contact (envoie un mail)
- `/faq` — FAQ statique

**Modules** : `~/modules/aide`, `~/modules/faq`.

**Règles métier-clés** :

- `/aide` est **dynamique** (`export const dynamic = "force-dynamic"`) parce qu'il lit les deadlines de campagne en BDD.
- `/faq` est **statique** (contenu en dur dans le code, pas de CMS).
- Le formulaire `/aide/nous-contacter` envoie un mail via le module `mail` (voir §13).

---

## 10. Pages légales et sitemap

**Pour qui** : tout visiteur (obligation réglementaire).

**Routes** :

- `/donnees-personnelles` — politique de confidentialité (RGPD)
- `/mentions-legales` — éditeur, hébergeur, sécurité
- `/cgu` — conditions générales d'utilisation, version en vigueur
- `/cgu/[version]` — archive d'une version antérieure des CGU
- `/declaration-accessibilite` — déclaration RGAA + résultats des audits
- `/gestion-des-cookies` — types de cookies, mécanismes d'opt-out
- `/plan-du-site` — index des routes publiques

**Module** : `~/modules/legal`.

**Règles métier-clés** :

- Pages **statiques** (pas de BDD), contenu maintenu manuellement dans le code.
- L'accessibilité est auditée par ultra11y (pre-commit, `pnpm verify`, skill `review-a11y` via `/review gates`, revue RGAA statique du diff de chaque PR par le workflow GitHub Actions `a11y-review.yaml`, audit RGAA complet à la demande par le bot iterion `rgaa-audit` sur iterion.cloud) ; Lighthouse en rapporte un score indicatif, en avertissement.
- La politique de confidentialité `/donnees-personnelles` correspond au dispositif de **conservation limitée** appliqué techniquement par la purge RGPD des déclarations (voir §13.8).
- Les CGU ont un historique de versions (`~/modules/legal/TermsOfUsePage/termsOfUseVersions.ts`) : chaque entrée associe une date d'entrée en vigueur ISO à son texte figé. La première entrée est la version en vigueur, servie sur `/cgu` ; les suivantes sont des archives, servies sur `/cgu/AAAA-MM-JJ`. `/cgu/[version]` redirige vers `/cgu` pour la date en vigueur et répond 404 pour une date inconnue. Tant que le registre ne contient que la version en vigueur, `/cgu` n'affiche ni le lien ni la section d'historique ; ils réapparaissent dès l'ajout d'une première archive.

**Publier une nouvelle version des CGU** :

1. Copier le composant de la version en vigueur (`TermsOfUsePage/versions/TermsOfUse<AAAAMMJJ>.tsx`) sous un nouveau nom portant la date de la nouvelle version.
2. Modifier le texte du nouveau composant.
3. Ajouter son entrée en tête du registre `termsOfUseVersions.ts`, avec sa date d'entrée en vigueur.

Une version publiée ne se modifie jamais : son composant est figé dès qu'une version plus récente existe.

---

## 11. PDF et exports

L'application génère plusieurs documents officiels et expose une API publique de téléchargement.

### 11.1 PDF de déclaration

| Type | Quand | Module |
|---|---|---|
| `DeclarationPdfDocument` | Pre-fill / aperçu | `~/modules/declarationPdf` |
| `TransmittedPdfDocument` | Récapitulatif des avis CSE et de l'évaluation conjointe transmis | `~/modules/declarationPdf` |

Dans le PDF de déclaration, les tableaux d'écart globaux et par catégorie indiquent la valeur absolue et le sexe favorisé dans chaque cellule concernée. La mention est sur une deuxième ligne ; aucun sexe n'est indiqué pour un écart nul ou absent. Les exports et API continuent de fournir les valeurs signées.

Téléchargement déclenché depuis :

- `/declaration-remuneration/recapitulatif/` (bouton intégré)
- Page CSE (avis officiel)
- Vue admin de la déclaration (`/admin/declarations/[id]`)

### 11.2 Export Excel et API

Export annuel XLSX, déclenché puis téléchargé. Les deux routes exigent le jeton `Authorization: Bearer` de `EGAPRO_EXPORT_API_TOKEN` (sealed-secret `export-api`) et répondent 401 sans lui, ou quand le jeton n'est pas configuré :

| URL | Méthode | Format | Filtres |
|---|---|---|---|
| `/api/export/generate?year=2026` | POST | — | génère l'export de l'année |
| `/api/export/download?year=2026` | GET | XLSX | par année |

API SUIT (`/api/v1/*`), derrière la passerelle APISIX — jamais publique :

| URL | Format | Filtres |
|---|---|---|
| `/api/v1/export/declarations?date_begin=...&date_end=...` | JSON | par plage de dates |
| `/api/v1/export/representations?date_begin=...&date_end=...` | JSON | par plage de dates |
| `/api/v1/files?siren=...&year=...` | JSON | fichiers d'une déclaration |
| `/api/v1/files/[fileId]` | binaire | un fichier |
| `/api/v1/docs` | Swagger UI | documentation interactive (hors prod) |

API publique (aucune authentification, OpenAPI documentée) :

| URL | Format | Filtres |
|---|---|---|
| `/api/public/declarations/export` | CSV | mêmes facettes que la recherche |
| `/api/public/docs` | Swagger UI | documentation interactive |

**Module** : `~/modules/export`. **Audit** : `EXPORT_GENERATE`, `EXPORT_DOWNLOAD`, `EXPORT_API_DECLARATIONS`, `EXPORT_API_FILES` (catégorie `export`, rétention 365 jours).

**À noter** : l'export public n'expose **jamais** l'indicateur G ni les fichiers CSE / évaluation conjointe (filtrage côté serveur dans `buildExportRows`).

---

## 12. Espace administrateur (DGT)

**Pour qui** : agents DGT (Direction Générale du Travail) avec flag `users.isAdmin = true`.

**Routes** :

| Route | Fonction |
|---|---|
| `/admin/` | Tableau de bord (raccourcis vers les sous-sections) |
| `/admin/declarations` | Recherche multi-critères (SIREN, email, année, plage de dates, statut, filtre « Effectif » par tranche — une entreprise à effectif GIP inconnu est rangée dans « Moins de 50 salariés ») |
| `/admin/declarations/[id]` | Détail complet d'une déclaration, export CSV, déverrouillage manuel |
| `/admin/liste-referents` | Annuaire admin (CRUD + import CSV) |
| `/admin/impersonate` | Recherche d'entreprise pour impersonation |
| `/admin/parametres` | Paramètres de la plateforme sur une année de campagne partagée : **Paramètres communs** (calendrier de la campagne : publication GIP en lecture seule, démarrage, rendu public), **Démarche Rémunération** (échéances de la campagne en quatre groupes — déclaration, 1er tour, 2nd tour, avis du CSE — puis délai d'expiration du verrou, indépendant de l'année), **Démarche Représentation équilibrée** (campagne de l'année) |
| `/admin/stats` | Tableau de bord statistiques en 3 sections : **Suivi de campagne** (courbes de progression par segment d'effectif, durées et décrochages par étape), **Comptes & engagement CSE** (utilisateurs par entreprise + confirmations de statut CSE), **Funnels de complétion** (Matomo) |
| `/admin/etat-des-services` | **État des services** : synthèse de la supervision, table des sondes (criticité, état, dernière vérification, latence), table des traitements planifiés (dernier succès, dernier échec, prochaine exécution attendue), incidents des 30 derniers jours. Une sonde que le worker n'a plus relue depuis son délai de fraîcheur s'affiche « Inconnu » ; le délai est élargi à deux cycles de la sonde pour les partenaires relancés toutes les 15 min. Rafraîchissement toutes les 30 s, lien Grafana si `EGAPRO_GRAFANA_URL` est configurée. La home `/admin` affiche un bandeau dès qu'un service critique est indisponible, qu'un traitement planifié est en retard ou que la supervision elle-même a cessé d'écrire |

**Bandeau de supervision** : la home lit directement `readServiceStatusBanner()` (une requête sur `app_health_probe`), sans passer par la query tRPC auditée, pour ne pas écrire une ligne d'audit à chaque visite de l'accueil.

**Modules** : `~/modules/admin/*`.

**Routers tRPC** : `admin`, `adminDeclarations`, `adminReferents`, `adminSettings`, `adminStats`, `adminStatus`.

**Règles métier-clés** :

- L'accès admin est gardé par le **middleware Edge** (`src/middleware.ts`) qui redirige vers `/login` si `isAdmin` est faux.
- L'**impersonation** est tracée dans `adminImpersonationEvents` (audit trail dédié, lecture par `admin.getLastImpersonated`). Le callback JWT NextAuth injecte un `impersonation: { siren, startedAt }` dans la session active.
- Les **échéances** (anciennement « deadlines ») sont informatives et par année de campagne ; si aucune ligne n'existe en BDD pour l'année courante, des défauts viennent de `~/modules/domain` (`getDefaultCampaignDeadlines`).
- Les **stats** segmentent les entreprises par effectif (`small / medium / large`, voir `COMPANY_SIZE_RANGES`), sur l'effectif GIP-MDS de l'année (`gip_mds_data.workforce_ema`) — source unique de l'effectif, comme l'export et le back-office. Une entreprise absente du fichier GIP de l'année (ou sans effectif renseigné) relève de « Moins de 50 » : elle reste comptée dans les totaux sans filtre, et apparaît dans la tranche la plus petite dès qu'une tranche est sélectionnée. Deux métriques d'engagement complètent les courbes : les **utilisateurs par entreprise** (agrégat BDD sur `user_company` — répartition mono/multi-utilisateurs, sans PII) et le **volume de confirmations du statut CSE** (event Matomo anonymisé `oui`/`non`, donc un comptage d'actions, pas d'entreprises distinctes).
- L'**import GIP-MDS** est déclenché manuellement depuis la home admin (pas de cron en V2).
- **Déverrouillage manuel** : depuis le détail d'une déclaration, l'admin peut libérer le verrou d'édition détenu par un autre utilisateur via le bouton `UnlockDeclarationButton` (procédure `adminDeclarations.releaseLock`). La confirmation est demandée dans une modale.
- **Délai d'expiration du verrou** : dans `/admin/parametres`, l'admin peut configurer la durée (en minutes) au-delà de laquelle un verrou inactif expire (procédures `adminSettings.getLockTimeout` / `adminSettings.updateLockTimeout`, valeur stockée dans `globalSettings.declarationLockTimeoutMinutes`, défaut `DEFAULT_LOCK_TIMEOUT_MINUTES = 30`).

**Audit** : presque toutes les procédures admin sont auditées (`ADMIN_DECLARATIONS_SEARCH`, `ADMIN_SETTINGS_UPSERT_DEADLINES`, `ADMIN_SETTINGS_UPDATE_COMMON_CALENDAR`, `ADMIN_SETTINGS_UPDATE_LOCK_TIMEOUT`, `ADMIN_DECLARATION_RELEASE_LOCK`, etc.).

---

## 13. Mécanismes transverses

Fonctionnalités qui ne sont pas des écrans, mais qui sont mobilisées par plusieurs features.

### 13.1 Mails transactionnels

**Module** : `~/modules/mail`. **Router tRPC** : `mail.resendReceipt`.

#### 13.1.1 Mails event-driven (4 types)

Envoyés automatiquement à la suite d'une action utilisateur via le wrapper `enqueueReceipt` :

| Kind | Type pg-boss | Déclencheur | Variants possibles |
|---|---|---|---|
| `declaration` | `declaration_confirmation` | tRPC `declaration.submit` | `completed` / `cse_to_deposit` / `path_to_select` |
| `secondDeclaration` | `second_declaration_confirmation` | tRPC `declaration.submitSecondDeclaration` | `completed` / `cse_to_deposit` / `path_to_select` |
| `cseOpinion` | `cse_opinion_receipt` | `POST /api/upload` (`X-Flow-Type: cse_opinion`) | `single` / `with_gap` / `first_and_second` |
| `jointEvaluation` | `joint_evaluation_submitted` | `POST /api/upload` (`X-Flow-Type: joint_evaluation`) | `completed` / `cse_to_deposit` / `cse_first_and_second` |

#### 13.1.2 Moteur de règles d'envoi (`sendRules.ts`)

La sélection du variant est centralisée dans `~/modules/mail/sendRules.ts`. Chaque fonction prend un contexte de déclaration et retourne la variante applicable :

| Fonction | Contexte en entrée | Logique de sélection (priorité décroissante) |
|---|---|---|
| `selectDeclarationConfirmationVariant` | `{ hasGapAboveThreshold, cseRequired }` | `path_to_select` si écart ≥ 5% → `cse_to_deposit` si CSE requis → `completed` |
| `selectJointEvaluationSubmittedVariant` | `{ hasSecondDeclaration, cseOpinionExpected }` | `cse_first_and_second` si seconde déclaration → `cse_to_deposit` si CSE attendu → `completed` |
| `selectCseOpinionReceiptVariant` | `{ forFirstAndSecondDeclaration, hasGapAboveThreshold }` | `first_and_second` si deux déclarations → `with_gap` si écart ≥ 5% → `single` |

#### 13.1.3 Lecture du contexte avant envoi

`enqueueReceipt` lit automatiquement le contexte de la déclaration depuis la BDD avant de construire le payload :

| Champ | Source BDD | Rôle |
|---|---|---|
| `raisonSociale` | `companies.name` | Raison sociale affichée dans l'email |
| `cseRequired` | `declarations.cseRequired` | Détermine si le variant « CSE à déposer » s'applique |
| `hasGapAboveThreshold` | Statut de la déclaration (`compliancePath`, `status`) | Détermine le variant selon le chemin de conformité |
| `hasSecondDeclaration` | `declarations.secondDeclarationStep` | Détermine le variant pour l'évaluation conjointe |

Pour le variant `path_to_select`, la deadline de choix de parcours (`pathChoiceDeadline`) est également lue depuis `getCampaignDeadlines(year)` et incluse dans le payload.

Toutes les tentatives d'envoi sont auditées (`AUDIT_ACTIONS.NOTIFICATION_ENQUEUE`) avec les champs `type`, `kind`, `year`, `isResend`, `variant` dans le `metadata`.

#### 13.1.4 Renvoi manuel

L'utilisateur peut **redemander manuellement** le reçu via `mail.resendReceipt` (audit `MAIL_RECEIPT_RESEND`).

> Pour le détail des sujets, corps et logique d'éligibilité des 11 types de mails (4 event-driven + 7 schedule-driven) : [`docs/mails.md`](mails.md).

### 13.2 Audit logging

**Modules** : `~/modules/audit`, `~/server/audit`.

Toutes les **mutations** et les **lectures de données sensibles** (PII, données entreprise, PDF) sont enregistrées dans la table `audit.action_log` (schéma Postgres dédié `audit`).

| Catégorie | Rétention | Exemples |
|---|---|---|
| `mutation` | 365 jours | toutes les écritures (déclaration, CSE, admin, verrous) |
| `read_sensitive` | 180 jours | `profile.get`, `declaration.getOrCreate`, `declaration.getStatusHistory`, recherche admin, téléchargement PDF, état du verrou |
| `public_search` | 180 jours | recherche / vue d'un référent public |
| `auth` | 365 jours | login OK / login KO / logout |
| `export` | 365 jours | téléchargements API publique |
| `system` | 365 jours | import GIP, crons de purge (audit + déclarations) |

Les rétentions sont définies dans `~/modules/audit/shared/constants.ts` (`AUDIT_RETENTION_DAYS_SHORT = 180`, `AUDIT_RETENTION_DAYS_LONG = 365`, `SHORT_RETENTION_CATEGORIES = ["read_sensitive", "public_search"]`).

**Wire-up** : ajouter une nouvelle action requiert **3 points** :

1. Constante dans `~/modules/audit/shared/actionKeys.ts` (`AUDIT_ACTIONS.*`)
2. Catégorie dans `AUDIT_ACTION_CATEGORIES`
3. Mapping dans `PROCEDURE_TO_ACTION` (pour tRPC) ou `withAuditedRoute(...)` (pour Route Handlers) ou appel direct `logAction(...)` (auth / cron)

Les nouvelles lignes conservent `user_id` et `siren` lorsqu'ils servent à attribuer une action. Elles n'enregistrent plus `user_email` ni `user_agent` ; l'IP est tronquée, les erreurs sont codées et `metadata` est limité à des valeurs autorisées et validées par action. Les écritures SQL directes du worker de notifications et des crons suivent cette politique. Les journaux restent soumis aux durées de conservation ci-dessus.

**Crons de purge** : trois tâches planifiées de catégorie `system` écrivent leur propre trace d'audit — `SYSTEM_AUDIT_CLEANUP` (`system.audit_cleanup`, purge du log d'audit lui-même, `packages/app/scripts/audit-cleanup.ts`), `SYSTEM_DECLARATION_CLEANUP` (`system.declaration_cleanup`, purge RGPD des déclarations, voir §13.8) et `SYSTEM_USER_CLEANUP` (`system.user_cleanup`, anonymisation RGPD des comptes inactifs, voir §13.10).

Vue d'ensemble de tous les journaux produits par l'application et de leur durée de conservation, y compris celles non définies dans le dépôt : [`journaux-et-conservation.md`](journaux-et-conservation.md).

### 13.3 Impersonation admin

L'admin DGT peut **incarner** une entreprise pour la dépanner. Le mécanisme :

1. `/admin/impersonate` → choix d'un SIREN
2. `session.update({ siren })` côté client
3. NextAuth `jwt` callback persiste `session.user.impersonation = { siren, startedAt }`
4. `useReadOnlyGuard` empêche toute écriture sur `~/modules/auth`
5. `companyWriteProcedure` rejette les mutations côté serveur
6. Un événement est inscrit dans `adminImpersonationEvents` (visible dans l'audit)

En mode impersonation, le verrou collaboratif est **désactivé** : le hook `useDeclarationLock` ne tente pas d'acquérir de verrou (l'admin ne peut pas écrire de toute façon).

### 13.4 Pré-remplissage GIP-MDS

**Router tRPC** : `gipMds.importFromUrl` (déclenché manuellement par l'admin).

Le GIP-MDS publie chaque année (mars) un CSV des indicateurs A–F pré-calculés à partir des DSN. Le bouton admin :

1. fetch le CSV depuis `EGAPRO_GIP_MDS_API_URL`
2. parse et upsert dans `gipMdsData` (clé `(siren, year)`)
3. quand l'employeur ouvre sa déclaration, les valeurs A–F sont **pré-remplies** depuis cette table (voir `~/modules/declaration-remuneration/shared/gipMdsMapping.ts`)
4. l'utilisateur peut **écraser** les valeurs (le pré-remplissage n'est pas verrouillé)

### 13.5 Sécurité de l'API SUIT (passerelle APISIX)

L'API privée `/api/v1/*` consommée par **SUIT** (système d'information de l'inspection du travail) est protégée par une **passerelle APISIX** déployée dans le cluster Kubernetes. Voir le [README racine](../README.md#sécurisation-de-lapi-suit-via-passerelle-apisix) pour le détail. Cette feature n'a pas d'écran utilisateur — c'est de l'infra.

L'export `GET /api/v1/export/declarations` est en version majeure `3.0.0` (rupture de compatibilité, URL inchangée) : les données déduites du parcours de la déclaration (année, effectif, statut, flags d'obligation, version des règles) sont regroupées sous un objet unique `Parcours`, qui inclut `Parcours.Prochaines_etapes_possibles` — les transitions possibles depuis le statut courant, calculées à l'export. Détail du contrat (cycle de vie, sémantique des champs) : [`docs/SUIT-API.md`](SUIT-API.md#interprétation-des-champs-et-cycle-de-vie) ; mécanique technique de calcul : voir [`architecture.md` §7.1](architecture.md#71-schéma).

### 13.6 Upload de fichiers (mécanisme partagé)

L'upload de PDF (avis CSE et évaluation conjointe) est centralisé dans un **pipeline unifié** :

**Route Handler** : `POST /api/upload` (`src/app/api/upload/route.ts`).

Le flux de la requête est sélectionné via l'en-tête `X-Flow-Type: cse_opinion | joint_evaluation`. Le pipeline s'exécute en une seule requête HTTP :

```
auth → validation nom de fichier → validation MIME → stream (ClamAV + S3) → insert BDD → enqueueReceipt
```

Le module `src/app/api/upload/uploadAudit.ts` extrait les helpers d'audit de la route : `mapFailureToHttp`, `writeFailure` et le schéma Zod `uploadAuditMetadataSchema`. Ce fichier est interne à la Route Handler — ne pas l'importer depuis d'autres modules.

**Modules partagés** (`~/modules/shared/`) :

| Fichier | Rôle |
|---|---|
| `fileNameValidation.ts` | Validation du nom de fichier (longueur, caractères, cohérence extension-MIME) |
| `uploadFile.ts` | Client fetch vers `POST /api/upload`, typage des erreurs retour |
| `useFileUploadForm.ts` | Hook React : état des fichiers sélectionnés, ouverture modale de confirmation, orchestration des appels `uploadFile` |
| `FileUpload.tsx` | Composant dropzone DSFR (drag & drop + clic) |
| `uploadConfig.ts` | Constantes partagées : `ALLOWED_UPLOAD_MIME_TYPES`, `MAX_FILE_SIZE`, `FlowType` |

**Validation du nom de fichier** (`fileNameValidation.ts`) :

La validation s'applique **à la fois côté client** (dans `FileUpload.tsx`, avant les vérifications MIME et taille) **et côté serveur** (dans la Route Handler, avant le pipeline). Les règles sont :

| Règle | Détail |
|---|---|
| Non vide | Le nom ne peut pas être vide ou contenir uniquement des espaces |
| Longueur | Maximum `MAX_FILENAME_LENGTH = 200` caractères |
| Caractères interdits | `< > : " \| ? * ; / \` et caractères de contrôle (U+0000–U+001F, U+007F) |
| Caractères invisibles | U+202E (RLO), U+200B, U+200C, U+200D, U+FEFF bloqués |
| Cohérence extension-MIME | L'extension du fichier doit correspondre au MIME déclaré : `.pdf` ↔ `application/pdf`, `.png` ↔ `image/png`, `.jpg`/`.jpeg` ↔ `image/jpeg` |

Le schéma Zod `fileNameSchema` (exporté depuis `fileNameValidation.ts`) permet de réutiliser ces règles dans d'autres formulaires ou procédures.

**Codes d'erreur HTTP retournés par `POST /api/upload`** :

| Code | Raison |
|---|---|
| 400 | En-tête manquant, MIME non autorisé, nom de fichier invalide, taille excessive, corps vide |
| 401 | Session absente ou SIREN manquant |
| 403 | Déclaration de l'année en cours introuvable, ou impersonation active (lecture seule) |
| 422 | Virus détecté par ClamAV |
| 499 | Client a fermé la connexion avant la fin |
| 503 | ClamAV indisponible (transitoire) |
| 500 | Erreur S3 ou BDD (compensation delete tentée) |

### 13.7 Verrou collaboratif de déclaration

Le verrou collaboratif empêche deux co-déclarants d'un même SIREN de modifier la déclaration simultanément, évitant les conflits de données.

**Principe** : un seul utilisateur à la fois peut détenir le verrou d'édition d'une déclaration donnée. Le verrou est exclusif, temporaire (expire après inactivité), et libéré proprement à la fermeture de l'onglet ou à la déconnexion.

**Constantes** (`~/modules/domain/shared/declarationLock.ts`) :

| Constante | Valeur | Rôle |
|---|---|---|
| `DEFAULT_LOCK_TIMEOUT_MINUTES` | 30 | Durée d'inactivité avant expiration du verrou (configurable en admin) |
| `LOCK_HEARTBEAT_INTERVAL_MS` | 10 000 | Intervalle de renouvellement automatique du verrou (10 s) |

**Flux d'acquisition (côté client)** :

```mermaid
sequenceDiagram
    participant User as Utilisateur
    participant Hook as useDeclarationLock
    participant tRPC as declarationLock.acquireLock
    participant DB as PostgreSQL

    User->>Hook: Entrée dans le wizard
    Hook->>tRPC: acquireLock({ declarationId })
    tRPC->>DB: INSERT ... ON CONFLICT DO UPDATE (si libre ou expiré)
    DB-->>tRPC: acquired = true | false
    tRPC-->>Hook: { acquired, holder }
    alt acquired = true
        Hook->>Hook: Démarrer heartbeat (10 s)
        Hook-->>User: Wizard éditable
    else acquired = false (verrou tiers actif)
        Hook-->>User: Wizard en lecture seule + bandeau
    end
```

**Cycle de vie du verrou** :

- **Acquisition** : `declarationLock.acquireLock` (tRPC `companyWriteProcedure`) — INSERT ON CONFLICT DO UPDATE atomique. Le serveur n'accorde le verrou que si la ligne est libre ou appartient déjà au demandeur.
- **Heartbeat** : `declarationLock.heartbeat` toutes les `LOCK_HEARTBEAT_INTERVAL_MS` ms, repousse l'`expiresAt`.
- **Release explicite** : `declarationLock.releaseLock` à l'unmount du composant.
- **Release beacon** : `navigator.sendBeacon` vers `POST /api/declaration-lock/release` à la fermeture de l'onglet (event `pagehide`), car les mutations tRPC ne sont pas garanties de flusher dans ce cas.
- **Release à la déconnexion** : `GET /api/auth/logout` appelle `releaseAllLocksForUser(db, userId)` avant de rediriger vers ProConnect.
- **Expiration passive** : un verrou dont l'`expiresAt` est passé est ignoré (lecture côté service) sans être supprimé immédiatement (nettoyage paresseux).

**Gating des écritures** : `declarationLockedWriteProcedure` (défini dans `src/server/api/trpc.ts`) est un builder de procédure qui rejette avec `CONFLICT` toute écriture si l'utilisateur ne détient pas le verrou actif. Les procédures de mutation du wizard (`updateStep1`…`submit`) utilisent ce builder.

**Verrou dans le side panel** (`~/modules/my-space/DeclarationProcessPanel.tsx`) : `getActiveLockForCurrentDeclaration` est appelé côté serveur dans `MonEspacePage`. Si une autre session détient le verrou, le panneau affiche le `DeclarationLockAlert` et le bouton CTA est libellé « Consulter en lecture seule ».

**Déverrouillage admin** : la procédure `adminDeclarations.releaseLock` (audit `ADMIN_DECLARATION_RELEASE_LOCK`) appelle `releaseLockAsAdmin` sans vérification de propriété — réservé aux `adminProcedure`. Déclenché depuis `UnlockDeclarationButton` dans la vue détail admin.

**Impersonation** : le hook `useDeclarationLock` désactive entièrement le mécanisme (`isEnabled = false`) si la session porte un contexte d'impersonation, puisque les admins en impersonation ne peuvent pas écrire.

**Service** (`~/server/services/declarationLockService.ts`) :

| Fonction | Rôle |
|---|---|
| `getActiveLock(db, declarationId)` | Retourne le détenteur actif (non expiré), ou `null` |
| `acquireOrRefreshLock(db, declarationId, userId, timeout)` | Upsert atomique, retourne `{ acquired, holder }` |
| `refreshLock(db, declarationId, userId, timeout)` | Heartbeat — repousse `expiresAt` si le lock appartient à `userId` |
| `releaseLock(db, declarationId, userId)` | Supprime la ligne si elle appartient à `userId` |
| `releaseAllLocksForUser(db, userId)` | Supprime toutes les lignes de `userId` (logout) |
| `releaseLockAsAdmin(db, declarationId)` | Supprime la ligne sans vérification propriétaire (admin) |

**Données persistées** : `declarationLocks` (table `declaration_lock`).

**Actions d'audit** :

| Action | Catégorie | Quand |
|---|---|---|
| `DECLARATION_LOCK_ACQUIRED` | mutation | Prise de verrou réelle (pas les refreshs) |
| `DECLARATION_LOCK_RELEASED` | mutation | Libération (tRPC ou beacon) |
| `ADMIN_DECLARATION_RELEASE_LOCK` | mutation | Déverrouillage forcé par un admin |
| `DECLARATION_LOCK_STATE_READ` | read_sensitive | Lecture de l'état du verrou (procédure `getLockState`) |
| `ADMIN_SETTINGS_UPDATE_LOCK_TIMEOUT` | mutation | Modification du délai d'expiration |

### 13.8 Purge RGPD des déclarations

**À quoi ça sert** : appliquer la **conservation limitée** exigée par le RGPD — les déclarations trop anciennes (et toutes leurs données rattachées, y compris les PDF stockés sur S3) sont supprimées automatiquement, sans intervention humaine.

**Déclenchement** : un **CronJob Kubernetes** (`declaration-cleanup-daily`, tous les jours à 03:00 UTC) exécute le script autonome `packages/app/scripts/declaration-cleanup.ts`. Il n'y a **aucun écran utilisateur ni procédure tRPC** — c'est un traitement de fond. Détail technique et diagramme du flux : [`architecture.md` §9.6](architecture.md#96-traitements-planifiés-crons-de-maintenance-des-données).

**Fenêtre de rétention** : pilotée par `EGAPRO_DECLARATION_RETENTION_YEARS` (défaut **6 ans**). Une déclaration est éligible à la purge si son année est **strictement inférieure** à `annéeCourante − retention` :

- avec le défaut de 6 ans, une exécution en 2026 supprime toutes les déclarations d'année **< 2020** (soit 2019 et antérieures) ;
- la borne est stricte : une déclaration de l'année de coupe exacte est **conservée**.

**Ce qui est supprimé** : la déclaration et l'ensemble de son graphe de données — catégories d'emploi (`employeeCategories`, `jobCategories`), avis CSE et associations de fichiers (`cseOpinions`, `cseOpinionFiles`), fichiers (`files`), historique (`declarationStatusHistory`) et verrou (`declarationLocks`) — ainsi que les **objets PDF correspondants sur S3**. Les suppressions relationnelles se font dans une **transaction unique** ; la suppression S3 et l'écriture de la trace d'audit sont **best-effort hors transaction** (une donnée déjà effacée ne doit jamais être ressuscitée par un échec en aval).

**Traçabilité** : chaque exécution écrit une ligne d'audit `SYSTEM_DECLARATION_CLEANUP` (`system.declaration_cleanup`, catégorie `system`) récapitulant les compteurs (`purgedDeclarations`, `purgedFiles`, `purgedS3Objects`, `failedS3Objects`, `retentionYears`, `cutoffYear`). Le traitement est **idempotent** : relancé sur un état déjà purgé, il ne supprime rien de plus.

**Données concernées** : `declarations` (+ cascade sur `jobCategories`, `employeeCategories`, `cseOpinions`, `cseOpinionFiles`, `files`, `declarationStatusHistory`, `declarationLocks`), objets S3, `audit.action_log`.

### 13.9 Résolution du pays de l'entreprise (registre Weez)

**À quoi ça sert** : attribuer à chaque entreprise un des trois états — **France**, **pays étranger connu**, ou **inconnu** — à partir du registre national (API Weez, qui expose les données INSEE Sirene), sans jamais inventer une géographie.

**Déclenché par** : la connexion ProConnect (`fetchCompanyBySiren`, `~/server/services/weez.ts`), l'import GIP-MDS (même fonction, en boucle sur plusieurs milliers de SIREN), et un Job Kubernetes de réparation post-déploiement (voir [`architecture.md` §14.2](architecture.md#142-kontinuous-déploiement-kubernetes)).

**Règle de résolution** (`legalUnitCountry` puis, si besoin, `headOfficeCountry`, `~/modules/domain/shared/registryCountry.ts`) :

1. le registre déclare un pays étranger pour l'établissement → ce pays est retenu ;
2. sinon, s'il déclare un code ou un libellé de pays mais aucun des deux n'est exploitable → **inconnu** ;
3. sinon, si un code postal est présent → **France** ;
4. sinon → un second appel au registre (siège social) tranche, faute de quoi le pays reste **inconnu**.

**Garde-fou** : une résolution qui échoue ou ne renvoie aucune entité au login **n'écrase jamais** une identité déjà connue en base (`toCompanyRefreshValues`, `~/server/db/companyInsert.ts`) — nom, adresse, NAF, région, département, pays, effectif et statut de diffusion ne sont rafraîchis que par une réponse positive du registre.

**Résilience** : quand l'identité n'a jamais pu être résolue — nom de secours `Entreprise <SIREN>` et aucune autre donnée d'identité (`isCompanyIdentityUnresolved`, `~/modules/domain`) — le cartouche de Mon espace affiche une mention d'indisponibilité avec le SIREN et l'effectif DSN, et la saisie reste possible. Côté back-office, `admin.searchCompany` retombe sur la ligne stockée pendant une panne du registre au lieu de rendre une erreur.

**Données persistées** : `companies.countryCode` / `companies.countryLabel` (voir [`architecture.md` §7.1](architecture.md#71-schéma)).

### 13.10 Purge RGPD des comptes utilisateurs

**À quoi ça sert** : appliquer la durée de conservation annoncée pour les comptes. `/donnees-personnelles` promet « 2 ans à compter de la dernière démarche ou de l'inactivité du compte » ; sans ce traitement, l'engagement n'avait aucun mécanisme (#4770).

**Déclenchement** : un **CronJob Kubernetes** (`user-cleanup-daily`, tous les jours à 02:00 UTC) exécute le script autonome `packages/app/scripts/user-cleanup.ts`. Aucun écran utilisateur ni procédure tRPC. Détail technique et diagramme : [`architecture.md` §9.6](architecture.md#96-traitements-planifiés-crons-de-maintenance-des-données).

**Horloge** : `app_user.last_activity_at`, réécrit à chaque connexion réussie et, pour une session déjà ouverte, à la lecture de session (au plus une écriture par jour). Une démarche exige une session : la date d'activité est toujours au moins aussi récente, et couvre donc la formulation « dernière démarche **ou** inactivité du compte ».

**Fenêtre** : `USER_ACCOUNT_INACTIVITY_RETENTION_YEARS` (`~/modules/domain/shared/retention.ts`, **2 ans**) — la même constante que celle affichée par la page publique, non surchargeable par le script. Borne **stricte** : un compte dont la dernière activité date d'exactement deux ans est conservé.

**Ce qui est anonymisé** : prénom, nom, téléphone ; l'e-mail devient `compte-supprime-<id>@invalid` (non routable, libère l'adresse d'origine) ; `is_admin` repasse à `false` ; les rattachements à une entreprise et les verrous d'édition résiduels sont supprimés. La ligne `app_user` **reste** : les déclarations conservées 6 ans (§13.8), l'historique des statuts, le journal d'impersonation et les paramètres gardent leur référence et restent valides. Cette purge ne supprime **jamais** une déclaration.

**Suppression à la demande** : pas de bouton dans Mon espace ; la demande passe par l'adresse de contact citée sur la page publique, qui le dit explicitement.

**Traçabilité** : chaque exécution écrit une ligne `SYSTEM_USER_CLEANUP` (`system.user_cleanup`, catégorie `system`) avec les compteurs, la durée, la borne et le mode `dryRun` — jamais d'identifiant ni d'adresse. `EGAPRO_USER_CLEANUP_DRY_RUN=true` compte les candidats sans rien modifier.

**Données concernées** : `app_user`, `app_user_company`, `app_declaration_lock`, `app_representation_declaration_lock`, `audit.action_log`.

---

## 14. Annexe : tables Drizzle principales

Tableau de correspondance feature → tables, pour les développeurs qui débarquent.

| Table | Features qui y touchent |
|---|---|
| `users` | Authentification, profil, admin ; anonymisation RGPD (§13.10) |
| `userCompanies` | Authentification (rattachement entreprise), garde d'accès historique ; purgé par l'anonymisation des comptes (§13.10) |
| `companies` | Authentification, déclaration, admin, mails (raison sociale) |
| `declarations` | Déclaration index, parcours conformité, mails (contexte variants), purge RGPD (§13.8) |
| `declarationStatusHistory` | Historique des modifications d'une démarche ; purgé par cascade (§13.8) |
| `declarationLocks` | Verrou collaboratif (§13.7) ; purgé par cascade (§13.8) |
| `jobCategories` | Déclaration index (étape 5, optionnel) ; purge RGPD (§13.8) |
| `employeeCategories` | Déclaration index (indicateur G) ; purge RGPD (§13.8) |
| `cseOpinions` | Avis CSE (avis textuels) ; purge RGPD (§13.8) |
| `files` | Avis CSE (`type = cse_opinion`), évaluation conjointe (`type = joint_evaluation`) ; purge RGPD (§13.8, + objets S3) |
| `cseOpinionFiles` | Avis CSE — associations fichier ↔ type de contenu (`declarationNumber`, `type`) ; purge RGPD (§13.8) |
| `referents` | Annuaire public, gestion admin |
| `campaignDeadlines` | Paramétrage admin (deadlines par année), mails (`pathChoiceDeadline`) |
| `globalSettings` | Paramètres globaux : délai d'expiration du verrou (`declarationLockTimeoutMinutes`) |
| `gipMdsData` | Pré-remplissage GIP |
| `adminImpersonationEvents` | Audit impersonation admin |
| `audit.action_log` | Audit logging (schéma Postgres dédié) ; purgé par `audit-cleanup` (§9.6 architecture) |
| `representationCampaigns` | Déclaration de représentation équilibrée (§6) — surcharge de campagne par année |
| `representationDeclarations` | Déclaration de représentation équilibrée (§6) |

---

## Pour aller plus loin

- **Architecture technique** (stack, modules, Next.js App Router, tRPC, Drizzle, déploiement) : [`docs/architecture.md`](architecture.md)
- **Parcours utilisateurs** (personas et flux end-to-end) : [`docs/parcours-utilisateurs.md`](parcours-utilisateurs.md)
- **Mails transactionnels** (détail des 11 types, sujets, corps, logique d'éligibilité) : [`docs/mails.md`](mails.md)
- **Spécifications réglementaires** : [wiki Spec V2](https://github.com/SocialGouv/egapro/wiki/Spec-V2)
- **Conventions de code** : [`CLAUDE.md`](../CLAUDE.md) racine et [`packages/app/CLAUDE.md`](../packages/app/CLAUDE.md)
</content>
