# Architecture EGAPRO V2

Vue d'ensemble des **mécanismes techniques** de la plateforme.

Audience principale : nouveaux développeurs (onboarding). L'équipe métier / PO peut utiliser ce document en survol pour situer les composants cités lors des arbitrages.

> Ce document complète [`docs/features.md`](features.md) (vue fonctionnelle) et [`docs/parcours-utilisateurs.md`](parcours-utilisateurs.md) (flux end-to-end). Pour les **conventions de code** détaillées, voir [`packages/app/CLAUDE.md`](../packages/app/CLAUDE.md).

## Sommaire

1. [Vue d'ensemble](#1-vue-densemble)
2. [Stack technique](#2-stack-technique)
3. [Structure du repo](#3-structure-du-repo)
4. [Couche domain](#4-couche-domain)
5. [Authentification, autorisation, impersonation](#5-authentification-autorisation-impersonation)
6. [API tRPC](#6-api-trpc)
7. [Base de données (Drizzle + PostgreSQL)](#7-base-de-données-drizzle--postgresql)
8. [Stockage de fichiers (S3-compatible)](#8-stockage-de-fichiers-s3-compatible)
9. [Audit logging](#9-audit-logging)
10. [Sécurité](#10-sécurité)
11. [UI, DSFR, accessibilité](#11-ui-dsfr-accessibilité)
12. [Observabilité](#12-observabilité)
13. [Tests](#13-tests)
14. [CI/CD et déploiement](#14-cicd-et-déploiement)
15. [Dépendances externes](#15-dépendances-externes)

---

## 1. Vue d'ensemble

EGAPRO V2 est une **application Next.js 16** (App Router, React 19) servant un site public et un espace authentifié, déployée dans un cluster Kubernetes via [Kontinuous](https://github.com/SocialGouv/kontinuous). Le code applicatif vit dans un **monorepo pnpm** (`packages/app/`) ; le package `packages/api/` est un placeholder vide hérité de la V1. Le package `packages/notifications/` contient le worker de mails (pg-boss + React Email), `packages/healthcheck/` le sondeur de supervision et `packages/suit-transport/` le transport mTLS vers SUIT, partagé par l'application et le sondeur.

```mermaid
flowchart LR
    subgraph "Utilisateur"
      U[Navigateur]
    end
    subgraph "Cluster Kubernetes"
      I[Ingress]
      A[Pod app — Next.js]
      AP[Pod APISIX-suit]
      DB[(PostgreSQL)]
      S3[(MinIO / S3)]
      AV[clamavd]
      CR[CronJobs<br/>audit + purge déclarations]
    end
    subgraph "Externes"
      PC[ProConnect]
      GIP[GIP-MDS]
      SI[Weez / INSEE Sirene]
      ST[SUIT]
    end

    U -->|HTTPS| I
    I --> A
    ST -->|/api/v1| AP --> A
    A <--> DB
    A <--> S3
    A --> AV
    A <--> PC
    A --> GIP
    A --> SI
    CR --> DB
    CR --> S3
```

Trois grandes catégories de surface technique :

- **Pages publiques** (recherche, FAQ, mentions légales) : Server Components, lecture seule, pas d'authentification
- **Espace déclarant** (`/mon-espace`, `/declaration-remuneration/*`, `/avis-cse/*`) : authentifié via ProConnect, écritures protégées par tRPC
- **API privées** : tRPC interne (`/api/trpc/*`) pour le front, et REST-like (`/api/v1/*`, `/api/export/*`, `/api/pdf/*`, `/api/upload`, `/api/declaration-lock/release`) pour les intégrations externes et les uploads

À côté de la surface HTTP, des **traitements planifiés** (CronJobs Kubernetes) assurent la maintenance des données : purge du log d'audit et **purge RGPD des déclarations expirées** (voir §9.6).

---

## 2. Stack technique

| Couche | Outil | Version | Rôle |
|---|---|---|---|
| Framework | Next.js (App Router) | ^16 | Serveur rendu, routing, RSC |
| UI | React | ^19 | Composants serveur + client |
| Langage | TypeScript | ^5 (strict) | Typage fort, `noUncheckedIndexedAccess` |
| Design system | DSFR | ^1.14 | Système officiel de l'État (sans `react-dsfr`) |
| Styling | SCSS Modules + DSFR | sass | Mixins DSFR auto-injectés |
| API interne | tRPC | ^11 | RPC typé bout-en-bout |
| ORM | Drizzle | ^0.45 | SQL typé, migrations versionnées |
| BDD | PostgreSQL | 18.7 dans `docker-compose.yml`, la CI et les tests d'intégration ; 17 sur les environnements déployés | Deux conteneurs locaux ; bascule des environnements déployés à valider (voir §7) |
| Auth | NextAuth | 4.x | Wrap ProConnect (OAuth/OIDC) |
| Validation | Zod | ^4 | Schemas partagés front + back |
| Lint / Format | Biome | ^2 | Remplace ESLint + Prettier |
| Tests unit | Vitest | ^4 | + coverage ≥ 75% global, 100% sur `domain/` |
| Tests E2E | Playwright | ^1.58 | Une E2E par `page.tsx` minimum |
| Observabilité | Sentry | — | Erreurs serveur + client |
| Mails | Nodemailer + mailpit | — | Transactionnel ; mailpit en local ; rendu HTML par React Email (`packages/notifications`) |
| File d'attente mails | pg-boss | — | Jobs persistés en PostgreSQL ; worker dans `packages/notifications` |
| Stockage fichiers | MinIO local / S3 prod | — | Accessible via `@aws-sdk/client-s3` |
| Antivirus | ClamAV (`clamavd`) | — | Scan des PDF avant stockage |
| Cache (optionnel) | Valkey (Redis-compat) | — | Présent en docker-compose |
| Package manager | pnpm workspaces | ^10 | Workspace `packages/*` |

---

## 3. Structure du repo

```
egapro/
├── packages/
│   ├── app/                 # Application Next.js (tout le code actif)
│   │   ├── src/
│   │   │   ├── app/         # Routes Next.js (App Router) — wrappers fins
│   │   │   ├── modules/     # Logique métier + composants par domaine
│   │   │   ├── server/      # Code server-only (api, auth, db, audit, services)
│   │   │   ├── trpc/        # Client tRPC (react, server, query-client)
│   │   │   ├── env.js       # Variables d'env typées (@t3-oss/env-nextjs)
│   │   │   ├── middleware.ts        # Edge middleware (admin guard + APISIX defense)
│   │   │   ├── instrumentation.ts   # Sentry server + edge
│   │   │   └── instrumentation-client.ts  # Sentry client
│   │   ├── e2e/             # Tests Playwright
│   │   ├── public/dsfr/     # Assets DSFR copiés (git-ignored)
│   │   └── scripts/         # Scripts utilitaires (audit-cleanup.ts,
│   │                        #   declaration-cleanup.ts, copy-dsfr.ts)
│   ├── notifications/       # Worker de mails (pg-boss + React Email)
│   │   └── src/
│   │       ├── mails/
│   │       │   ├── builders/  # 11 builders React Email (un par type de notification)
│   │       │   ├── shared/    # Composants et URLs partagés
│   │       │   └── types.ts   # NotificationType, variants, payloads
│   │       └── queue.ts       # Publisher pg-boss
│   └── api/                 # Placeholder vide (héritage V1)
├── .kontinuous/             # Manifests Kubernetes (Helm-like) pour dev/preprod/prod
├── .github/workflows/       # CI/CD GitHub Actions
├── docs/                    # Cette documentation
├── docker-compose.yml       # Stack locale (db, minio, clamavd, mailpit, valkey)
└── CLAUDE.md                # Instructions globales (agents IA + devs)
```

### Modules (`src/modules/`)

Organisation **par domaine fonctionnel**, pas par type de fichier. Chaque module expose un `index.ts` (barrel) ; les consommateurs importent **uniquement** depuis le barrel.

```
modules/
  domain/         # Règles métier pures (cf. §4)
  layout/         # Header, Footer, SkipLinks
  home/           # Page d'accueil
  login/          # Page de connexion ProConnect
  auth/           # SessionProvider, useReadOnlyGuard, useIsImpersonating
  profile/        # Profil utilisateur (téléphone)
  my-space/       # /mon-espace
  declaration-remuneration/  # Wizard déclaration index
  cseOpinion/     # Avis CSE (formulaires + upload PDF)
  declarationPdf/ # Génération PDF récap & reçu
  export/         # Exports XLSX + API publique
  admin/          # Espace administrateur DGT
  referents/      # Annuaire référents (public)
  aide/           # Pages d'aide + contact
  faq/            # FAQ statique
  legal/          # Pages légales
  audit/          # Constantes & types audit
  mail/           # Mails transactionnels
                  #   enqueueReceipt.ts  — wrapper d'envoi (4 kinds event-driven)
                  #   sendRules.ts       — moteur de sélection des variants
                  #   buildReceiptAttachments.ts — pièces jointes PDF
                  #   types.ts           — MailAttachment
  analytics/      # Matomo
  shared/         # Hooks et composants transverses (useZodForm, useFileUploadForm,
                  #   FileUpload, uploadFile, fileNameValidation, …)
```

Règle d'or : **pas de composant custom dans `src/app/`**. Les fichiers `page.tsx` sont des wrappers fins qui importent depuis un module. Cette règle est **bloquée par `scripts/quality/check-patterns.sh`** (pre-commit + CI).

### Server (`src/server/`)

```
server/
  api/
    routers/      # Procédures tRPC, une par domaine
                  #   (declaration, admin, cseOpinion, declarationLock, …)
    trpc.ts       # Builder + procédures (publicProcedure, protectedProcedure,
                  #   declarationLockedWriteProcedure, …)
    root.ts       # Composition : appRouter
  auth/           # Configuration NextAuth (ProConnect provider + callbacks)
  audit/          # Middleware tRPC + withAuditedRoute + cachedAuth + logAction
  db/             # Schéma Drizzle + connexion PostgreSQL
  services/       # Intégrations tierces (gipMds, uploadPipeline,
                  #   declarationLockService, …)
```

### Scripts hors-application (`packages/app/scripts/`)

Des scripts Node autonomes, exécutés en dehors du serveur Next.js (typiquement par un CronJob Kubernetes ou en tâche ponctuelle) :

| Script | Rôle |
|---|---|
| `audit-cleanup.ts` | Purge les lignes d'`audit.action_log` au-delà de leur fenêtre de rétention (§9.6) et les incidents de supervision clos |
| `declaration-cleanup.ts` | Purge RGPD des déclarations dont l'année est antérieure au seuil de rétention (§9.6) |
| `copy-dsfr.ts` | Copie les assets DSFR dans `public/dsfr/` (au `dev` / `build`) |

Ces scripts se connectent directement à PostgreSQL (`postgres`-js) et — pour la purge de déclarations — à S3 (`@aws-sdk/client-s3`) via des variables d'environnement, sans passer par la couche tRPC.

---

## 4. Couche domain

`src/modules/domain/` concentre toutes les **règles métier pures** : isomorphes (utilisables côté serveur ET client), aucune dépendance React / tRPC / Drizzle.

```
domain/
  index.ts        # Barrel — point d'import unique
  types.ts        # GapLevel, DeclarationStatus, …
  shared/
    constants.ts            # GAP_ALERT_THRESHOLD, MAX_CSE_FILES, COMPANY_SIZE_*
    campaign.ts             # getCurrentYear, getWorkforceYear, getReferenceYearFor (règles temporelles)
    companySize.ts          # isCseRequired, COMPANY_SIZE_RANGES
    declarationFlags.ts     # isComplianceProcessRequired, isComplianceProcessRevisionRequired
    declarationLock.ts      # DEFAULT_LOCK_TIMEOUT_MINUTES, LOCK_HEARTBEAT_INTERVAL_MS
    declarationStatus.ts    # computeDeclarationStatus, isCancelled, isDeclarationSubmitted
    format.ts               # formatGap, formatCount, formatCurrency, formatLongDate, … (tout l'affichage)
    gap.ts                  # computeGap, computeGapBetween, computeGapRatio, gapLevel
    percentage.ts           # percentageOf, proportionOf
    siren.ts                # extractSiren, formatSiren, validateSiren
    workforce.ts            # computeWorkforceTotal, sumQuartileWorkforce, sumCategoryWorkforce
    …                       # (submissionRate, quartile, regions, number, …)
  __tests__/      # 100% coverage sur toutes les fonctions
```

`format.ts` est le **seul endroit** où une valeur devient du texte affichable — nombres, pourcentages, montants, durées, tailles de fichier, dates et heures. Un composant n'appelle jamais `toLocaleString`, `Intl.*` ni `toFixed` lui-même : la règle de nommage et la discipline associées vivent dans `.agents/skills/implement/references/conventions/code-quality.md` (« Formatage d'affichage »), et `scripts/quality/check-patterns.sh` refuse le motif hors du domaine.

**Pourquoi cette discipline** :

- Les règles changent peu souvent mais sont **critiques** (un bug ici impacte 100% des déclarations).
- Centraliser permet de **tester exhaustivement** sans monter une page.
- Les contraintes du règlement (seuils, calendriers) sont **lisibles à un endroit unique**, ce qui simplifie l'audit métier.
- La source unique évite les divergences silencieuses entre le wizard, l'export et les routers tRPC.

Garde-fous — `scripts/quality/check-patterns.sh` (pre-commit + CI) bloque les patterns suivants en dehors de `domain/` et des tests :

| Pattern bloqué | Alternative obligatoire |
|---|---|
| `new Date().getFullYear()` | `getCurrentYear()` / `getWorkforceYear()` depuis `~/modules/domain` |
| `siret.slice(0, 9)`, `.substring(0, 9)`, `.substr(0, 9)` | `extractSiren(siret)` depuis `~/modules/domain` |
| `.getMonth()` / `.getDate()` | helpers de campagne depuis `~/modules/domain` |
| `cancelledAt !== null` (réimplémentation de `isCancelled`) | `isCancelled({ cancelledAt })` depuis `~/modules/domain` |
| `workforce >= 100` (réimplémentation de `isCseRequired`) | `isCseRequired(workforce)` / `isComplianceProcessRequired(...)` depuis `~/modules/domain` |
| Seuils hardcodés (5, 50, 100) | constantes nommées (`GAP_ALERT_THRESHOLD`, `COMPANY_SIZE_ANNUAL_MIN`, …) |

Toujours importer depuis le barrel :

```ts
import {
  getCurrentYear, GAP_ALERT_THRESHOLD,
  isCseRequired, isCancelled, isDeclarationSubmitted,
  isComplianceProcessRequired, isComplianceProcessRevisionRequired,
  computeWorkforceTotal, sumQuartileWorkforce,
  percentageOf, proportionOf,
} from "~/modules/domain";
```

---

## 5. Authentification, autorisation, impersonation

### 5.1 ProConnect (OAuth / OIDC)

Auth déléguée à **[ProConnect](https://proconnect.gouv.fr)**, le SSO de l'État. Configuration dans `src/server/auth/`. NextAuth 4.x stocke la session dans un **JWT cookie** (pas de table `sessions` côté DB).

En **local**, le fournisseur de test est **FIA1V2** (compte `test@fia1.fr` sans mot de passe).

### 5.2 Cycle de vie de la session

```mermaid
sequenceDiagram
    participant User as Utilisateur
    participant App as App Next.js
    participant PC as ProConnect
    participant DB as PostgreSQL

    User->>App: GET /login
    App->>PC: Redirect (OAuth code)
    PC-->>User: Login form
    User->>PC: Submit credentials
    PC-->>App: Callback ?code=...
    App->>PC: POST /token
    PC-->>App: id_token + access_token
    App->>DB: upsert users (email, firstName, lastName)
    Note over App: signIn vérifie l'acr MFA<br/>jwt callback enrichit le token
    App-->>User: Set-Cookie next-auth.session-token<br/>Redirect /mon-espace
```

### 5.3 JWT enrichissement

Le callback `jwt` (NextAuth) :

1. À la connexion : upsert dans `users` (email, prénom, nom), récupère `id`.
2. À la connexion : réaligne `app_user_company` sur le SIRET ProConnect (`syncUserCompanyLink`, `src/server/auth/companyLink.ts`). Une transaction, sérialisée par utilisateur, crée le lien courant et supprime les autres ; un SIRET absent ou invalide supprime tous les liens. Les verrous d'édition détenus sur un SIREN révoqué sont libérés. Chaque révocation (`auth.company_link_revoked`, motif `siret_changed` / `siret_missing`) et chaque verrou libéré (`declaration.lock_released`) est journalisé **dans la même transaction**. Base indisponible : la connexion échoue.
3. Calcule `isAdmin` : l'email doit figurer dans `ADMIN_EMAILS` **et** le claim ProConnect `roles` doit contenir `agent_public` — sauf si `EGAPRO_ADMIN_REQUIRE_PUBLIC_AGENT` vaut `false`, qui lève seulement cette seconde condition. Un compte « listé » (dans `ADMIN_EMAILS`) mais pas « accordé » (sans le rôle, flag à `true`) a `isAdmin = false`. La colonne `users.is_admin` suit la même valeur.
4. Injecte `userId`, `email`, `isAdmin`, `siret` dans le token.
5. Si l'utilisateur est admin et qu'une **impersonation** est active (via `session.update({ siren })`), injecte `impersonation: { siren, startedAt }`.

Le `siret` du token est une **déclaration**, pas une autorisation : un JWT ouvert sur un autre appareil le garde après une révocation. Toute surface qui agit pour une entreprise vérifie donc le lien en base à chaque requête : `canAccessCompany` / `resolveAuthorizedSiren` (`src/server/auth/companyAccess.ts`), utilisés par `companyProcedure`, les procédures qui reçoivent un `siren` en entrée, `getSessionSiren` (route handlers) et les pages. Seule exception, l'impersonation admin effective (fenêtre MFA ouverte), qui ne demande pas de lien sur le SIREN incarné. La requête porte sur la clé primaire `(user_id, siren)`.

### 5.4 Edge middleware (`src/middleware.ts`)

Deux responsabilités, deux scopes URL :

| Scope | Garde | Comportement si KO |
|---|---|---|
| `/admin/*` | Décode le JWT, exige `isAdmin === true` | Redirect `/login?callbackUrl=...` si pas de token, ou `/mon-espace` si token sans isAdmin |
| `/api/v1/*` | Vérifie le header `X-Gateway-Forwarded` (constant-time) | 403 si présent mais invalide |

**Defense in depth** : `src/app/admin/layout.tsx` re-vérifie la session côté Node runtime pour les tokens dépourvus du flag `isAdmin` (fallback de migration).

### 5.5 Niveaux eIDAS : plancher déclarant et double authentification admin

Depuis #4961, **toute** connexion ProConnect demande une double authentification : la requête `/authorize` du bouton `/login` porte `claims.id_token.acr` en `essential: true` avec `["eidas0-mfa", "eidas1-mfa", "eidas2", "eidas3"]` (`USER_MFA_ACR_VALUES`, `src/modules/domain/shared/userMfa.ts`). Le niveau retourné est vérifié côté serveur dans `callbacks.signIn` : un `acr` hors de cette liste (`eidas0`, `eidas1`, `certification-dirigeant`, ou l'absence d'`id_token`) ne crée aucune session et renvoie sur `/login`. Un utilisateur sans second facteur est donc pris en charge par ProConnect (configuration d'un facteur, ou OTP mail qui produit `eidas1-mfa`), pas par Egapro.

`/admin` va plus loin. `isAdmin === true` ouvre la navigation dans `/admin/*`, mais pas les actions sensibles : celles-ci exigent en plus une authentification `eidas2` ou `eidas3`, récente (`adminMfaAt`, fenêtre de 8h — `ADMIN_MFA_WINDOW_SECONDS`, `src/modules/domain/shared/adminMfa.ts`, `ADMIN_MFA_ACR_VALUES`). `eidas2`/`eidas3` imposent une identité substantielle, une MFA forte et un lien à l'organisation certifié ; `eidas1-mfa` ne prouve qu'un second facteur sur une identité faible et ne suffit plus. Restent refusés `eidas0`, `eidas0-mfa`, `eidas1` et `certification-dirigeant`. Un agent dont l'identité ProConnect ne peut pas atteindre `eidas2` (FI de niveau 1, OTP mail plafonné à `eidas1-mfa`) ne peut pas entrer dans le backoffice — conséquence assumée de #4961.

Un seul point d'entrée déclenche cette connexion renforcée, `triggerAdminStepUp()` (`src/modules/admin/access/adminStepUp.ts`), appelé par le bouton ProConnect du `/login` quand la destination cible le backoffice, par l'écran de reprise `/acces-backoffice`, et par le menu admin. Il attache deux paramètres à la requête d'autorisation OIDC :

- `claims` avec `id_token.acr` (sous forme `values`, l'ensemble complet de `ADMIN_MFA_ACR_VALUES`) et `auth_time` marqués `essential: true` — un `claims` essentiel est contraignant côté fournisseur, contrairement à `acr_values` qui n'est qu'une préférence qu'un fournisseur peut ignorer silencieusement ;
- `max_age` borné à la fenêtre de fraîcheur (8h), pour qu'un fournisseur qui rejoue une session déjà ouverte renvoie un `auth_time` que la règle de fraîcheur refuse plutôt que de rouvrir une fenêtre sur une authentification ancienne.

Le niveau réellement obtenu n'est jamais présumé côté client : `resolveAdminAccess` (le tableau de décision partagé par le middleware Edge, `src/app/admin/layout.tsx` et l'écran de reprise) ne date `adminMfaAt` qu'à partir de l'`id_token` que `openid-client` a déjà vérifié côté serveur (signature, émetteur, audience, nonce) au retour du callback ProConnect — jamais d'un paramètre de requête, d'un header, ni d'une mise à jour de session côté client.

### 5.6 Impersonation admin

L'admin DGT peut **incarner** une entreprise pour la dépanner. Le flux :

```mermaid
sequenceDiagram
    participant Admin
    participant App
    participant DB

    Admin->>App: /admin/impersonate (search siren)
    App->>App: session.update({ impersonation: { siren } })
    Note over App: jwt callback re-fire<br/>persiste impersonation dans le token
    App->>DB: insert adminImpersonationEvents
    Admin->>App: navigate /mon-espace<br/>(en tant que l'entreprise)
    Note over App: useReadOnlyGuard + companyWriteProcedure<br/>bloquent les mutations
    Note over App: useDeclarationLock désactivé<br/>(pas d'acquisition de verrou)
```

L'écriture est bloquée à **deux niveaux** : front (`useReadOnlyGuard`) et back (`companyWriteProcedure` rejette si impersonation). Tracé dans `adminImpersonationEvents` + audit log. Le verrou collaboratif est également désactivé en mode impersonation.

### 5.7 Provenance de `ADMIN_EMAILS` et condition d'agent public

`ADMIN_EMAILS` (liste d'emails séparés par des virgules, `src/env.js`) ne suffit plus seule : depuis #4560, `isAdmin` exige en plus que ProConnect reconnaisse le compte comme **agent public** (claim `roles` contenant `agent_public`, scope demandé par le provider ProConnect). Un compte « listé » (dans `ADMIN_EMAILS`) mais pas « accordé » (sans le rôle) n'est pas admin. Synchronisation bidirectionnelle à chaque connexion sur cette double condition : l'un ou l'autre côté qui change (liste, ou rôle ProConnect) promeut ou rétrograde dès la connexion suivante.

Le flag `EGAPRO_ADMIN_REQUIRE_PUBLIC_AGENT` (`src/env.js`, `"true"`/`"false"`, défaut `"true"`) lève **seulement** l'exigence `agent_public` — jamais `ADMIN_EMAILS`, ni la double authentification (§5.5). Il vaut `"false"` sur les review apps et en preprod (`.kontinuous/env/{dev,preprod}/values.yaml`, sous `app.vars`), pour garder l'accès aux prestataires de l'équipe dont l'organisation ProConnect n'est pas publique. Rien en production, où le défaut s'applique.

La ligne d'audit `auth.admin_mfa` (`AUDIT_ACTIONS.AUTH_ADMIN_MFA`) est écrite pour tout compte **listé**, accordé ou non, et porte `roles` (`string[]`, ou `null` si le claim n'est pas arrivé) ainsi que `publicAgentRequired` (la valeur du flag à cette connexion) — ce qui permet de distinguer un claim non activé côté ProConnect d'un compte simplement non public.

Deux listes distinctes pour `ADMIN_EMAILS`, chacune scellée avec le certificat de son propre cluster :

| Environnements | Manifeste(s) | Scope sealed-secret |
|---|---|---|
| Review apps, `alpha`, `rgaa-persist`, `perf-persist`, preprod (`beta`) | `.kontinuous/env/dev/templates/admin.sealed-secret.yaml` et `.kontinuous/env/preprod/templates/admin.sealed-secret.yaml` (même chiffré dans les deux : même cluster, même contrôleur) | `cluster-wide` — les namespaces de review app sont dynamiques (un par branche), un scope `namespace-wide`/`strict` ne se déchiffrerait que dans un seul |
| Prod (tags `v*`) | `.kontinuous/env/prod/templates/admin.sealed-secret.yaml` | `namespace-wide`, `namespace: egapro` — cluster de prod, contrôleur et certificat distincts |

Un sealed-secret **ne se complète pas** : il n'existe pas d'opération d'ajout, on re-scelle toujours la liste entière. La prise en compte a lieu à la **prochaine connexion** de l'utilisateur concerné.

Pour ajouter ou retirer un admin :

1. **dev/preprod** :
   - relire la valeur courante depuis le Secret `admin` du namespace `egapro-alpha` sur le cluster `ovh-dev` (`kubectl --context ovh-dev -n egapro-alpha get secret admin -o jsonpath='{.data.ADMIN_EMAILS}' | base64 -d`) ;
   - modifier la liste (ajout/retrait d'un email) ;
   - re-sceller la liste complète, en lisant depuis stdin pour ne jamais l'écrire en clair sur disque :
     ```bash
     curl -s https://kubeseal.ovh.fabrique.social.gouv.fr/v1/cert.pem -o /tmp/cert-dev.pem
     printf '%s' "$LIST" | kubeseal --raw --scope cluster-wide \
       --cert /tmp/cert-dev.pem --name admin \
       --from-file=/dev/stdin
     ```
   - remplacer `encryptedData.ADMIN_EMAILS` dans **les deux** fichiers (`env/dev` et `env/preprod`) par le chiffré obtenu.
   - tant que le sealed-secret n'a pas été déployé sur `alpha`, la liste vit encore dans la ConfigMap `admin` de ce namespace : la relire avec `kubectl --context ovh-dev -n egapro-alpha get configmap admin -o jsonpath='{.data.ADMIN_EMAILS}'`.
2. **prod** :
   - relire la valeur courante depuis le Secret `admin` du namespace `egapro` sur le cluster `ovh-prod` (`kubectl --context ovh-prod -n egapro get secret admin -o jsonpath='{.data.ADMIN_EMAILS}' | base64 -d`) ;
   - modifier la liste ;
   - re-sceller la liste complète :
     ```bash
     curl -s https://kubeseal.ovh-prod.fabrique.social.gouv.fr/v1/cert.pem -o /tmp/cert-prod.pem
     printf '%s' "$LIST" | kubeseal --raw --scope namespace-wide --namespace egapro \
       --cert /tmp/cert-prod.pem --name admin \
       --from-file=/dev/stdin
     ```
   - remplacer `encryptedData.ADMIN_EMAILS` dans `.kontinuous/env/prod/templates/admin.sealed-secret.yaml`.

Le Secret `admin` du namespace `egapro` sur `ovh-prod` n'existe qu'à partir de la première release V2 qui embarque le sealed-secret correspondant — avant ce tag, la lecture préalable de l'étape prod n'a rien à lire.

---

## 6. API tRPC

Une procédure tRPC = un appel typé bout-en-bout (input Zod, output inféré). Le client React utilise `@trpc/react-query` pour bénéficier de SWR / cache.

### 6.1 Procédures de base

| Builder | Middleware appliqués | Audience |
|---|---|---|
| `publicProcedure` | rien | Public (non authentifié) |
| `protectedProcedure` | session valide | Utilisateur connecté |
| `companyProcedure` | session + binding SIREN (depuis le contexte) + lien `app_user_company` vérifié en base (sauf impersonation effective) | Utilisateur agissant pour une entreprise |
| `companyWriteProcedure` | + read-only guard (refus si impersonation) | Utilisateur, écriture |
| `declarationProcedure` | `companyProcedure` + résolution déclaration | Utilisateur, lecture déclaration |
| `declarationWriteProcedure` | + read-only guard | Utilisateur, écriture déclaration |
| `declarationLockedWriteProcedure` | `declarationWriteProcedure` + vérification verrou actif | Utilisateur, écriture déclaration (gardée par le verrou collaboratif) |
| `adminProcedure` | session + `isAdmin === true` | Admin DGT |

Définies dans `src/server/api/trpc.ts`. Les routers (un par domaine) composent ces builders selon le besoin.

**`declarationLockedWriteProcedure`** : rejette avec `CONFLICT` si aucun verrou actif n'est tenu par l'utilisateur courant sur `ctx.declarationId`. Utilisé par les procédures de mutation du wizard (`updateStep1`…`submit`) pour garantir qu'aucune écriture concurrente n'est possible.

### 6.2 Routers tRPC

| Router | Fichier | Principales procédures |
|---|---|---|
| `declaration` | `routers/declaration.ts` | `getOrCreate`, `updateStep1`…`updateStep4`, `updateEmployeeCategories`, `submit`, `saveCompliancePath`, `submitSecondDeclaration`, `submitJointEvaluation` |
| `declarationLock` | `routers/declarationLock.ts` | `getActiveLockForCurrentDeclaration`, `acquireLock`, `heartbeat`, `releaseLock`, `getLockState` |
| `declarationDraft` | `routers/declarationDraft.ts` | Gestion du brouillon |
| `cseOpinion` | `routers/cseOpinion.ts` | `get`, `saveOpinions`, `uploadFile`, `deleteFile`, `getFiles`, `getFileContentTypes`, `setFileContentTypes`, `finalize` |
| `admin` | `routers/admin.ts` | Gestion admin générale |
| `adminDeclarations` | `routers/adminDeclarations.ts` | `search`, `getById`, `getRecap`, `releaseLock` |
| `adminSettings` | `routers/adminSettings.ts` | `getOverview`, `getDeadlinesByYear`, `upsertRemunerationDeadlines`, `updateCommonCalendar`, `getLockTimeout`, `updateLockTimeout`, `getRepresentationCampaignByYear`, `upsertRepresentationCampaign` |
| `adminReferents` | `routers/adminReferents.ts` | CRUD référents |
| `adminStats` | `routers/adminStats.ts` | Statistiques campagne |
| `profile` | `routers/profile.ts` | `get`, `updatePhone` |
| `company` | `routers/company.ts` | `get`, `list`, `getWithDeclarations`, `updateHasCse` |
| `publicReferents` | `routers/publicReferents.ts` | `search`, `getById` |
| `gipMds` | `routers/gipMds.ts` | `importFromUrl` |
| `mail` | `routers/mail.ts` | `resendReceipt` |
| `representationDeclaration` | `routers/representationDeclaration.ts` | `get`, `saveDraft`, `submit` — déclaration de représentation équilibrée (loi Rixain), scopée SIREN via `companyProcedure`/`companyWriteProcedure` |

### 6.3 Schémas Zod partagés

Les schémas Zod sont la **single source of truth** : utilisés à la fois par le formulaire React (`useZodForm`) et par la procédure tRPC (`.input(schema)`). Ils vivent dans `src/modules/{domain}/schemas.ts`, **jamais inline dans `src/server/api/routers/`** (règle bloquée par `check-patterns.sh`).

### 6.4 Audit middleware

Un middleware tRPC global lit la map `PROCEDURE_TO_ACTION` (dans `src/server/audit/trpcMiddleware.ts`). Si la procédure courante y figure, un appel à `logAction(...)` est ajouté **après** l'exécution (succès ou échec). Voir §9.

---

## 7. Base de données (Drizzle + PostgreSQL)

La stack locale, la CI et les tests d’intégration utilisent PostgreSQL 18.7 pour l’application et les notifications ; les environnements de développement déployés (`.kontinuous/env/dev`, CloudNativePG) restent en PostgreSQL 17 jusqu’à une bascule validée avec l’équipe. Le kit de reprise V1 (`scripts/migration-v1/`) reste en 17.11, la majeure de la V1 de production. Le 15 octobre 2026, le cluster `pg` de développement (`ovh-dev/egapro-alpha`) exécutait PostgreSQL 14.18 avec l’image CloudNativePG/PostGIS 14. La V2 n’est pas encore en production ; les namespaces `egapro-preprod` et `egapro` observés correspondent à la V1. L’inventaire, la cible, les contrôles et les conditions de bascule V2 sont suivis dans la [procédure de montée de version V2](postgresql-v2-upgrade.md) et la [Feature #4824](https://github.com/SocialGouv/egapro/issues/4824).

### 7.1 Schéma

Définition dans `src/server/db/`. Tables principales :

| Table | Rôle |
|---|---|
| `users` | Utilisateurs (email ProConnect, firstName, lastName, isAdmin) |
| `userCompanies` | N-N user × siren (rattachement) |
| `companies` | Entreprises (siren, name, nafCode, workforce, hasCse, region/department/country) |
| `declarations` | Déclarations index (id, siren, year, status, currentStep, …) |
| `declarationLocks` | Verrou collaboratif d'édition (un seul par déclaration) |
| `jobCategories` | Catégories d'emploi (déclaration, optionnel) |
| `employeeCategories` | Indicateur G (par catégorie) |
| `cseOpinions` | Avis CSE (deux types : exactitude + écarts) |
| `cseOpinionFiles` | Associations fichier ↔ type de contenu (par `declarationNumber` + `type`) |
| `files` | PDF stockés sur S3 (cse_opinion, joint_evaluation) |
| `referents` | Annuaire référents régionaux |
| `campaignDeadlines` | Deadlines par année (configuration admin) |
| `globalSettings` | Paramètres globaux (table à une seule ligne, `id = 1`) : `declarationLockTimeoutMinutes` |
| `gipMdsData` | Pré-remplissage GIP-MDS (par siren + year) |
| `adminImpersonationEvents` | Trace des impersonations admin |
| `representationCampaigns` (`representation_campaign`) | Surcharge de campagne par année pour la déclaration de représentation équilibrée (`year` PK, `campaignStartDate`, `campaignEndDate`, `declarationDeadline`) |
| `representationDeclarations` (`representation_declaration`) | Déclaration de représentation équilibrée : une ligne par `(siren, year)` (index unique), pourcentages F/H cadres dirigeants et instances dirigeantes, motifs de non-calculabilité, infos de publication, `draft`/`status`/`currentStep`. `status` ∈ `draft` / `submitted` / `not_subject` (enum Postgres `representation_declaration_status`) |
| `audit.action_log` | Log d'audit (schéma Postgres dédié `audit`) |

**Audit — actions représentation équilibrée** : `REPRESENTATION_GET`/`REPRESENTATION_SAVE_DRAFT`/`REPRESENTATION_SUBMIT`/`REPRESENTATION_DECLARE_NOT_SUBJECT`, `ADMIN_SETTINGS_GET_REPRESENTATION_CAMPAIGN`/`ADMIN_SETTINGS_UPSERT_REPRESENTATION_CAMPAIGN`, `PDF_REPRESENTATION_DOWNLOAD`, `EXPORT_API_REPRESENTATIONS` (`~/modules/audit/shared/actionKeys.ts`). La projection de `audit.action_log.metadata` est fermée par défaut et autorise uniquement les champs validés pour chaque action. Les actions `representationDeclaration.*` ne conservent que l'année, plus le drapeau `resubmission` pour `REPRESENTATION_SUBMIT` ; les pourcentages et le texte libre du brouillon sont écartés.

**SUIT — export représentation** : `GET /api/v1/export/representations` (route `suit-export-representations` dans `.kontinuous/templates/apisix-suit.configmap.yaml`, même `plugin_config_id: suit-api` — `key-auth` + `X-Gateway-Forwarded` — que l'export `declarations` existant, voir §10.1). Contrairement aux canaux publics, cet export **ne filtre pas** la non-diffusion : SUIT est une autorité de contrôle, les champs d'identité/localisation sont renvoyés en clair même pour les entreprises non diffusibles.

**SUIT — export déclarations, objet `Parcours` (v3.0.0)** : `GET /api/v1/export/declarations` (module `~/modules/export`, route `src/app/api/v1/export/declarations/route.ts`, fonction `assembleDeclaration()` dans `fetchDeclarations.ts`) regroupe, depuis la version OpenAPI `3.0.0` du contrat (`modules/export/openapi.ts`), les données déduites du parcours de la déclaration (année, effectif, tranche d'effectif, régime d'obligations, statut FSM, flags d'obligation figés, version du ruleset) sous un objet unique `Parcours` — rupture de compatibilité, URL inchangée, aucun doublon déprécié laissé à la racine. `Parcours.Prochaines_etapes_possibles` liste les transitions FSM offertes depuis `Parcours.Statut`, calculées à l'export par `listNextTransitions()` (nouveau module `src/server/rules/nextSteps.ts`) : un évaluateur **tri-valué** (`true` / `false` / `unknown`) qui élague récursivement les gardes composites (`all`/`any`/`not`) déjà décidées et ne remonte que le fait résiduel qui départagerait une garde encore `unknown`. `~/modules/export/shared/nextStepsPayload.ts` traduit chaque transition candidate en payload français (`Identifiant_transition`, `Action`, `Etat_cible`, `Libelle`, `Condition?`). Détail exhaustif du cycle de vie (8 états, table des transitions, sémantique des champs) : [`docs/SUIT-API.md`](SUIT-API.md#interprétation-des-champs-et-cycle-de-vie).

#### Table `declarationLocks`

Table `declaration_lock` — au plus une ligne par `declaration_id` (unique index).

| Colonne | Type | Rôle |
|---|---|---|
| `id` | `varchar(255) PK` | UUID généré automatiquement |
| `declarationId` | `varchar(255) FK → declarations.id` | Déclaration concernée (cascade delete) |
| `lockedByUserId` | `varchar(255) FK → users.id` | Détenteur du verrou |
| `lockedAt` | `timestamp tz` | Horodatage de l'acquisition initiale |
| `lastHeartbeatAt` | `timestamp tz` | Dernier heartbeat reçu |
| `expiresAt` | `timestamp tz` | Date d'expiration (index pour lectures rapides) |

#### Table `globalSettings`

Table `global_setting` — table à **une seule ligne** (`id = 1`).

| Colonne | Type | Rôle |
|---|---|---|
| `id` | `integer PK` | Toujours `1` |
| `activeCampaignYear` | `integer` | Année de campagne active (optionnel) |
| `declarationLockTimeoutMinutes` | `integer NOT NULL DEFAULT 30` | Délai d'expiration du verrou en minutes |
| `updatedAt` | `timestamp tz` | Date de dernière mise à jour |
| `updatedBy` | `varchar FK → users.id` | Admin ayant effectué la dernière mise à jour |

### 7.2 Convention de casing

Toutes les propriétés de schéma sont **camelCase** côté TypeScript, automatiquement mappées en **snake_case** côté SQL via `casing: "snake_case"` (configuré dans `src/server/db/index.ts` et `drizzle.config.ts`). Ne **jamais** spécifier de nom de colonne explicite.

### 7.3 Migrations (Drizzle Kit)

```bash
pnpm db:generate   # génère un fichier SQL après modif schéma
pnpm db:migrate    # applique les migrations en attente
pnpm db:push       # applique le schéma directement (dev only, sans migration)
pnpm db:studio     # UI Drizzle Studio (inspection)
```

Les migrations sont **versionnées dans le repo** (`packages/app/drizzle/`). En CI/CD, le job `migrate` applique les migrations en attente avant de démarrer l'app.

### 7.4 Transactions

Toute opération qui touche **plusieurs tables** doit utiliser `db.transaction(...)`. Règle vérifiée par les checklists structure et sécurité de `/review gates`. La purge RGPD des déclarations (§9.6) illustre le pattern : toutes les suppressions BDD relationnelles sont exécutées dans **une seule transaction**, tandis que les effets non transactionnels (suppression S3, écriture de la ligne d'audit) sont volontairement rejetés **hors** de la transaction.

---

## 8. Stockage de fichiers (S3-compatible)

Les PDF (avis CSE, évaluation conjointe) sont stockés sur **MinIO** en local (service docker-compose `minio`) et sur **S3** en cluster. L'accès se fait via `@aws-sdk/client-s3`.

### 8.1 Flux upload

L'upload est centralisé dans la Route Handler `POST /api/upload` (`src/app/api/upload/route.ts`). Le flux de traitement s'exécute en une seule requête, sans fenêtre d'orphelin S3 :

```mermaid
sequenceDiagram
    participant User
    participant App
    participant AV as clamavd
    participant S3
    participant DB

    User->>App: POST /api/upload<br/>(X-Flow-Type, X-Filename, Content-Type, body=stream)
    App->>App: auth (401 si pas de session)
    App->>App: validation nom de fichier (400 si invalide)
    App->>App: validation MIME (400 si type non autorisé)
    App->>AV: scan du flux
    alt Virus détecté
        AV-->>App: virus detected
        App-->>User: 422 + nom du virus
    else Fichier sain
        AV-->>App: clean
        App->>S3: PutObject (key = siren/year/<flow>/<uuid>.pdf)
        App->>DB: insert files (declarationId, type, s3Key, fileName)
        App->>App: enqueueReceipt (mail de confirmation)
        App-->>User: { fileId, fileName }
    end
```

**En-têtes requis** :

| En-tête | Rôle |
|---|---|
| `X-Flow-Type` | `cse_opinion` ou `joint_evaluation` — sélectionne la logique métier |
| `X-Filename` | Nom du fichier (validé côté serveur) |
| `Content-Type` | MIME type déclaré (vérifié contre la liste autorisée) |

**Module interne** : `src/app/api/upload/uploadAudit.ts` extrait les helpers d'audit de la route (`mapFailureToHttp`, `writeFailure`, `uploadAuditMetadataSchema`). Ce fichier est **privé** à la Route Handler — ne pas l'importer depuis d'autres modules.

### 8.2 Validation du nom de fichier

Le module `~/modules/shared/fileNameValidation.ts` fournit `validateFileName(fileName, mimeType)`. Cette validation est appliquée :

- **Côté client** : dans le composant `FileUpload.tsx`, avant la vérification MIME et la vérification de taille.
- **Côté serveur** : dans la Route Handler `POST /api/upload`, après la vérification MIME déclarée, avant de lancer le pipeline (ClamAV + S3).

| Vérification | Détail |
|---|---|
| Non vide | Refus si la valeur trimmée est vide |
| Longueur | Refus si > `MAX_FILENAME_LENGTH` (200 caractères) |
| Caractères interdits | `< > : " \| ? * ; / \` et caractères de contrôle (U+0000–U+001F, U+007F) |
| Caractères de format Unicode | Toute la catégorie Cf est rejetée : largeur nulle (U+200B–U+200D, U+FEFF) et contrôles bidirectionnels (RLO/LRO/RLE/LRE/PDF, LRI/RLI/FSI/PDI) |
| Cohérence extension-MIME | L'extension (`EXTENSION_MIME_MAP`) doit correspondre au MIME déclaré |

Le schéma Zod `fileNameSchema` (exporté depuis le même module) encapsule ces règles pour les réutiliser dans des formulaires ou des procédures.

### 8.3 Antivirus ClamAV

Le service `clamavd` scanne les uploads via le protocole ClamAV (TCP). Si le scanner est indisponible, le fichier est rejeté (503). Si un virus est détecté, le fichier est rejeté avant tout stockage S3 (422 + nom de la signature).

### 8.4 Téléchargement

Les fichiers sont servis via une Route Handler `/api/v1/files/:fileId` qui fait du **streaming** depuis S3. Auth duale : header APISIX (côté SUIT) ou session NextAuth (côté front).

### 8.5 Suppression (purge RGPD)

Lors de la purge RGPD des déclarations (§9.6), les objets S3 rattachés aux déclarations expirées sont supprimés (`DeleteObjectCommand`) **après** le commit des suppressions BDD. S3 n'étant pas transactionnel, cette étape est **best-effort** : chaque échec est loggé et comptabilisé (`failedS3Objects`) sans annuler les suppressions déjà committées.

---

## 9. Audit logging

Module : `src/modules/audit/` (constantes, types) + `src/server/audit/` (runtime). Documentation détaillée : [`audit-logging.md`](../.agents/skills/implement/references/conventions/audit-logging.md).

### 9.1 Pourquoi

Conformité **CNIL / DGT** : tracer toutes les actions de mutation et toutes les lectures de données sensibles (PII, données entreprise, PDF), avec rétention bornée.

### 9.2 Schéma `audit.action_log`

```
id, user_id, user_email, siren, action, category, status,
ip_address, user_agent, metadata (jsonb), error_message, created_at
```

Les nouvelles lignes conservent les identifiants `user_id` et `siren` lorsqu'ils sont nécessaires à l'attribution d'une action. `user_email` et `user_agent` ne sont plus enregistrés. L'adresse IP est tronquée (IPv4 /16, IPv6 /48), le message d'erreur est réduit à un code contrôlé et `metadata` ne garde que des champs explicitement autorisés et validés pour chaque action. Le worker de notifications et les scripts de purge appliquent la même règle à leurs écritures SQL directes. Le schéma reste compatible avec les colonnes historiques ; la purge par catégorie reste inchangée.

### 9.3 Catégories et rétention

Définies dans `src/modules/audit/shared/constants.ts` :

| Catégorie | Rétention | Exemples |
|---|---|---|
| `mutation` | 365 j | Toutes les écritures (déclaration, CSE, admin, verrou, enqueue notification) |
| `read_sensitive` | 180 j | `profile.get`, `declaration.getOrCreate`, `declaration.getStatusHistory`, recherche admin, PDF, état du verrou |
| `public_search` | 180 j | Recherche / vue de référents publics |
| `auth` | 365 j | Login OK / KO, logout |
| `export` | 365 j | API publique d'export |
| `system` | 365 j | Import GIP, crons de purge (audit + déclarations) |

`AUDIT_RETENTION_DAYS_SHORT = 180`, `AUDIT_RETENTION_DAYS_LONG = 365`. Surchargeables via les variables d'environnement `EGAPRO_AUDIT_RETENTION_SHORT_DAYS` / `EGAPRO_AUDIT_RETENTION_LONG_DAYS`. La rétention **des déclarations** (distincte de celle du log d'audit) est pilotée par `EGAPRO_DECLARATION_RETENTION_YEARS` (défaut **6 ans**, voir §9.6).

Vue d'ensemble de tous les journaux produits par l'application (pas seulement celui-ci) et de leur durée de conservation, y compris celles non définies dans le dépôt : [`journaux-et-conservation.md`](journaux-et-conservation.md).

### 9.4 Wire-up obligatoire

Toute nouvelle action audited requiert **3 points** :

1. Constante dans `actionKeys.ts` (`AUDIT_ACTIONS.NEW_THING`)
2. Catégorie dans `AUDIT_ACTION_CATEGORIES` (drives la rétention)
3. Surface :
   - Pour une procédure tRPC → entrée dans `PROCEDURE_TO_ACTION` (middleware auto)
   - Pour une Route Handler → wrapper `withAuditedRoute({ action, resolveContext }, handler)`
   - Pour un événement auth ou un cron → appel direct à `logAction(...)` (ou, pour les scripts autonomes hors runtime app, un `INSERT` direct dans `audit.action_log`)

### 9.5 Actions du verrou collaboratif

| Clé `AUDIT_ACTIONS` | Valeur en BDD | Catégorie | Surface |
|---|---|---|---|
| `DECLARATION_LOCK_ACQUIRED` | `declaration.lock_acquired` | `mutation` | `declarationLock.acquireLock` (tRPC, logAction direct) |
| `DECLARATION_LOCK_RELEASED` | `declaration.lock_released` | `mutation` | `declarationLock.releaseLock` (tRPC) + `POST /api/declaration-lock/release` (withAuditedRoute) + libération forcée à la révocation d'un lien entreprise (connexion, `logActionInTransaction`, `metadata.reason = "company_link_revoked"`) |
| `ADMIN_DECLARATION_RELEASE_LOCK` | `admin_declaration.release_lock` | `mutation` | `adminDeclarations.releaseLock` (tRPC, PROCEDURE_TO_ACTION) |
| `DECLARATION_LOCK_STATE_READ` | `declaration.lock_state_read` | `read_sensitive` | `declarationLock.getLockState` (tRPC, PROCEDURE_TO_ACTION) |
| `ADMIN_SETTINGS_UPDATE_LOCK_TIMEOUT` | `admin_settings.update_lock_timeout` | `mutation` | `adminSettings.updateLockTimeout` (tRPC, PROCEDURE_TO_ACTION) |

### 9.6 Traitements planifiés (crons de maintenance des données)

Six CronJobs Kubernetes assurent la maintenance et l'alimentation des données. Tous partagent `concurrencyPolicy: Forbid` et un `run` par jour (`.kontinuous/templates/*-cron.yaml`) ; ils diffèrent par leur exécutant :

- **image applicative**, `backoffLimit: 0`, `restartPolicy: Never` : les trois purges, qui écrivent leur propre ligne d'audit et doivent échouer franchement plutôt que réessayer ;
- **`curlimages/curl`**, `backoffLimit: 3`, `restartPolicy: OnFailure` : les trois déclencheurs, qui n'appellent qu'une route de l'application — le travail réel est fait par l'appel HTTP, pas par le Job.

| CronJob | Exécutant | Horaire (UTC) | Trace applicative | Rôle |
|---|---|---|---|---|
| `export-generate-daily` | `POST /api/export/generate` | `0 2 * * *` (02:00) | `EXPORT_GENERATE` (`export.generate`), corroborée par une ligne `app_export` | Génère l'export annuel des indicateurs consommé par la DGT et data.gouv |
| `user-cleanup-daily` | `packages/app/scripts/user-cleanup.ts` | `0 2 * * *` (02:00) | `SYSTEM_USER_CLEANUP` (`system.user_cleanup`) | Anonymise les comptes inactifs au-delà de la durée annoncée |
| `gip-mds-import-daily` | `POST /api/gip-mds/import` | `0 3 * * *` (03:00) | `GIP_MDS_IMPORT` (`gip_mds.import`) | Importe le fichier GIP-MDS de la campagne (effectifs, indicateurs A–F) |
| `declaration-cleanup-daily` | `packages/app/scripts/declaration-cleanup.ts` | `0 3 * * *` (03:00) | `SYSTEM_DECLARATION_CLEANUP` (`system.declaration_cleanup`) | Purge RGPD des déclarations dont l'année est antérieure au seuil de rétention |
| `audit-cleanup-daily` | `packages/app/scripts/audit-cleanup.ts` | `0 4 * * *` (04:00) | `SYSTEM_AUDIT_CLEANUP` (`system.audit_cleanup`) | Purge les lignes d'`audit.action_log` au-delà de leur fenêtre de rétention, et les incidents de supervision clos depuis plus de 365 jours |
| `data-gouv-refresh-daily` | `PUT` sur l'API data.gouv | `30 4 * * *` (04:30) | aucune — Job `curl` pur | Repointe la ressource data.gouv vers l'export CSV public, qui est régénéré à la demande |

Les trois purges sont de catégorie `system` (rétention 365 j). Toute modification de ces scripts → **test d'intégration obligatoire** (`*.integration.test.ts`, cf. §13).

Le sondeur (`packages/healthcheck`) surveille la fraîcheur des CronJobs qui écrivent une trace en lisant `audit.action_log` — il ne lit pas l'état des Jobs Kubernetes, faute de RBAC. `data-gouv-refresh-daily`, qui n'écrit aucune trace applicative, n'est donc pas couvert : c'est une limite assumée, écrite dans [`supervision.md` §8](supervision.md#8-limites-assumées).

Le journal de dédoublonnage des relances n'est pas purgé par un CronJob : la table appartient au worker de notifications, qui la crée et la purge lui-même (`reminder-log-purge-daily`, `0 3 * * *` Europe/Paris, action `SYSTEM_REMINDER_LOG_CLEANUP` / `system.reminder_log_cleanup`, catégorie `system`). Voir [`docs/journaux-et-conservation.md`](journaux-et-conservation.md) §4.6.

#### Purge RGPD des déclarations (`declaration-cleanup.ts`)

Objectif : supprimer les déclarations (et toutes leurs données rattachées) au-delà de la durée légale de conservation.

**Seuil de rétention** : `EGAPRO_DECLARATION_RETENTION_YEARS` (Zod, entier positif, **défaut 6**). Le script recalcule l'année de coupe :

```
cutoffYear = (année UTC courante) − retentionYears
```

Sont éligibles les déclarations telles que `year < cutoffYear`. La borne est **stricte** : une déclaration dont `year === cutoffYear` est **conservée**, celle dont `year === cutoffYear − 1` est purgée.

**Suppression relationnelle (dans une transaction)** — l'ordre respecte les dépendances de clés étrangères :

```mermaid
flowchart TD
    A[SELECT id FROM app_declaration<br/>WHERE year &lt; cutoffYear] --> B{ids vides ?}
    B -->|oui| Z[Rien à purger]
    B -->|non| C[Collecte des file_path S3<br/>via app_file]
    C --> D[DELETE app_employee_category]
    D --> E[DELETE app_job_category]
    E --> F[DELETE app_cse_opinion_file]
    F --> G[DELETE app_cse_opinion]
    G --> H[DELETE app_file]
    H --> I[DELETE app_declaration]
    I --> J[(commit)]
```

`app_declaration_status_history` et `app_declaration_lock` sont supprimés **par cascade** lors du `DELETE` sur `app_declaration` (pas de `DELETE` explicite).

**Effets non transactionnels (best-effort, hors transaction)** — S3 et le log d'audit ne sont pas rollbackables, et une donnée RGPD déjà supprimée en base ne doit jamais être « ressuscitée » par un échec en aval :

1. **Suppression S3** : chaque `file_path` collecté est supprimé sur S3 après le commit. Les échecs sont loggés et comptés (`failedS3Objects`), sans interrompre la boucle.
2. **Auto-audit** : une ligne `system.declaration_cleanup` (`status = success`) est insérée dans `audit.action_log`, avec un `metadata` récapitulatif : `purgedDeclarations`, `purgedFiles`, `purgedS3Objects`, `failedS3Objects`, `retentionYears`, `cutoffYear`. En cas d'échec global du script, une ligne `status = failure` est écrite avec le message d'erreur.

**Propriétés** :

- **Idempotent** : relancé sur le même état, il ne purge rien de plus et écrit une nouvelle ligne d'audit `success` avec des compteurs à zéro.
- **Connexion directe** : le script se connecte à PostgreSQL (`DATABASE_URL`, ou reconstruit depuis `POSTGRES_*`) et à S3 (`S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET_NAME`, clés) via des variables d'environnement — sans passer par la couche applicative Next.js/tRPC.

#### Purge des comptes utilisateurs (`user-cleanup.ts`)

Objectif : appliquer la durée annoncée par la politique de confidentialité pour les comptes — « 2 ans à compter de la dernière démarche ou de l'inactivité du compte » (#4770). Le texte public et le script lisent la même constante, `USER_ACCOUNT_INACTIVITY_RETENTION_YEARS` (`packages/app/src/modules/domain/shared/retention.ts`) ; le script ne peut pas la surcharger.

**Horloge** : `app_user.last_activity_at`, réécrit à chaque connexion réussie par le callback `jwt` de `~/server/auth/config.ts` — et, pour une session déjà ouverte, à la lecture de session (au plus une écriture par jour). Une démarche exigeant une session, cette date est toujours au moins aussi récente que la dernière démarche : elle couvre les deux termes du texte. Les comptes existants sont backfillés au déploiement (migration `0066_backfill-user-last-activity`) avec le signal le plus récent disponible — inscription, dernière connexion encore présente dans `audit.action_log`, dernière déclaration créée ou modifiée, dernier statut, dernière représentation créée ou modifiée, dernier rattachement ; un compte sans signal garde la date de migration.

**Seuil** : `last_activity_at < now() − N ans`, calculé par PostgreSQL (`make_interval`, exact les années bissextiles). La borne est **stricte** : un compte dont la dernière activité date d'exactement N ans est conservé.

**Anonymisation, jamais de suppression de ligne** — huit clés étrangères pointent vers `app_user.id`, dont plusieurs `NOT NULL`, et les déclarations conservées 6 ans doivent rester attribuables. Dans une transaction unique :

```mermaid
flowchart TD
    A[SELECT id FROM app_user<br/>WHERE anonymized_at IS NULL<br/>AND last_activity_at &lt; cutoff] --> B{ids vides ou dry-run ?}
    B -->|oui| Z[Rien à modifier]
    B -->|non| F[UPDATE app_user<br/>données vidées, email @invalid<br/>anonymized_at = now<br/>RETURNING id]
    F --> C[DELETE app_user_company]
    C --> D[DELETE app_declaration_lock]
    D --> E[DELETE app_representation_declaration_lock]
    E --> G[(commit)]
```

- `first_name`, `last_name`, `phone` → `NULL` ; `email` → `compte-supprime-<id>@invalid` (TLD réservé RFC 2606 : non routable, unique, libère l'adresse d'origine) ; `is_admin` → `false` ; `anonymized_at` → `now()`.
- Supprimés : rattachements à une entreprise et verrous d'édition résiduels. **Conservés** : `app_declaration`, `app_representation_declaration`, `app_declaration_status_history`, `app_admin_impersonation_event`, `app_global_setting` — tous gardent l'identifiant, donc leurs liens restent valides. **Aucune déclaration n'est supprimée** par cette purge.
- Aucun effet externe : ni S3, ni file de notification.

**Propriétés** : idempotent (`anonymized_at IS NULL`), compteurs seuls sur stdout (jamais un e-mail ni un identifiant), `EGAPRO_USER_CLEANUP_DRY_RUN=true` pour compter sans modifier, auto-audit hors transaction (`system.user_cleanup`, `metadata = { anonymizedAccounts, retentionYears, cutoff, dryRun }`), échec écrit `USER_CLEANUP_FAILED` et sort en code non nul.

**Embarquement** : les scripts de purge sont dans la liste `esbuild` du builder **et** dans les `COPY` du runner — les CronJobs les trouvent dans l'image.

---

## 10. Sécurité

### 10.1 Sécurisation `/api/v1/*` (intégration SUIT)

L'API privée consommée par **SUIT** est protégée par une **passerelle APISIX standalone** :

```mermaid
flowchart LR
    SUIT -->|HTTPS<br/>Authorization: Bearer| I[Ingress<br/>api-suit.host]
    I --> AP[apisix-suit<br/>gateway]
    AP -->|key-auth<br/>limit-req<br/>proxy-rewrite| AP2{plugins}
    AP2 -->|+ X-Gateway-Forwarded| APP[Pod app]
    APP -->|Edge middleware<br/>vérifie en constant-time| RH[Route Handler]
    RH --> BL[Business logic]
```

**Plugins APISIX actifs** : `key-auth`, `limit-req` (~10 req/s, burst 5), `proxy-rewrite` (injecte `X-Gateway-Forwarded`).

### 10.2 Appels sortants vers SUIT (mTLS)

Le sens **inverse** — EGAPRO qui appelle l'API SUIT — est authentifié par un **certificat client**. Ne pas confondre les deux directions :

| Sens | Mécanisme | Variables |
|---|---|---|
| SUIT → EGAPRO (`/api/v1/*`) | Passerelle APISIX : `key-auth` + `X-Gateway-Forwarded` | `EGAPRO_SUIT_API_KEY`, `EGAPRO_GATEWAY_SHARED_SECRET` |
| EGAPRO → SUIT (CSE, GIP-MDS) | mTLS, certificat client `.p12` | `EGAPRO_SUIT_CLIENT_CERT_P12_BASE64`, `EGAPRO_SUIT_CLIENT_CERT_PASSWORD` |

Deux appels sortants sont concernés, tous deux servis par le même hôte SUIT :

| Appel | Chemin | Point de sortie | État côté SUIT |
|---|---|---|---|
| Récupération du fichier GIP-MDS | `/suit/api/externe/egapro/gipmds/latest` | `gipMds.ts` → `suitAwareFetch()` | ouvert |
| Existence d'un CSE | `/suit/api/externe/portail/CSE/{siren}` | `suit.ts` → `suitFetch()` | pas encore développé (404) |

Le second part de `src/server/services/suit.ts` via `suitFetch()`, qui construit le chemin sous `EGAPRO_SUIT_API_URL`. Le premier cible une URL **configurable** (`EGAPRO_GIP_MDS_API_URL`), qui pointe sur un mock interne hors production : il passe donc par `suitAwareFetch()`, qui n'attache le certificat que si l'URL est sur la même origine que `EGAPRO_SUIT_API_URL`. Les deux fonctions vivent dans `src/server/services/suitClient.ts`, adaptateur de `~/env` au-dessus du paquet partagé `packages/suit-transport`.

L'endpoint CSE n'étant pas encore développé côté SUIT, `fetchCseBySiren` reçoit un 404 et renvoie `null` — le champ `hasCse` reste simplement non renseigné. Le statut HTTP est journalisé (`[suit] CSE lookup: HTTP 404`) précisément pour le distinguer d'un échec de certificat, qui lui ne produit aucune réponse et remonte en exception. Le certificat est transporté **encodé en base64 dans une variable d'environnement** (aucun volume à monter), décodé une seule fois, et transformé en dispatcher undici mémoïsé. Ce dispatcher n'est **jamais exporté** : le lier à l'URL construite depuis `EGAPRO_SUIT_API_URL` est ce qui garantit que le certificat client ne peut être présenté qu'à SUIT, et à aucun autre hôte. La construction de l'agent et ce contrôle d'origine vivent dans `packages/suit-transport`, seul endroit du dépôt qui les porte ; l'application les atteint par `suitClient.ts`, le sondeur `packages/healthcheck` par ses sondes SUIT. Dupliquer ce garde-fou dans le worker est exclu, précisément parce qu'une copie dérive. Les appels posent aussi `redirect: "error"` — une redirection suivie réutilise le même dispatcher et présenterait donc le certificat à l'hôte cible ; l'API JSON de SUIT ne redirige pas, refuser une 3xx transforme une fuite silencieuse en échec journalisé. L'option `dispatcher` traverse le `fetch` patché de Next.js et n'entre pas dans la clé du cache de données : la revalidation de 24 h des deux appels est préservée.

En cluster, les deux variables viennent d'un sealed-secret dédié `suit-client-cert` (un par environnement sous `.kontinuous/env/*/templates/`), monté avec `optional: true`. Il est volontairement distinct du secret `suit` : ce dernier est monté sans `optional`, donc un scellement incomplet y empêcherait le pod de démarrer. En local, `pnpm --filter app suit:encode-cert <cert.p12>` produit les deux lignes à coller dans `.env`.

Les deux variables sont **optionnelles** : quand elles sont absentes, les appels partent sans certificat client — c'est le mode dev local et review app. Comme les options TLS ne sont appliquées qu'à l'ouverture de la socket, un certificat expiré ou un mot de passe erroné ne se manifeste qu'au premier appel ; les fonctions dégradent en `null` mais **journalisent** l'erreur (`[suit] …`), sans quoi la panne se lirait comme un simple « CSE inconnu ».

### 10.3 Validation Zod aux frontières

Toute entrée externe est validée via **Zod** : formulaires, procédures tRPC, Route Handlers, variables d'environnement (`src/env.js`).

### 10.4 Variables d'environnement

Déclarées et validées dans `src/env.js`. **Jamais lire `process.env` directement** (bloqué par `check-patterns.sh`). Les scripts autonomes de `packages/app/scripts/` (crons) font exception : n'étant pas des modules du bundle app, ils lisent `process.env` et re-valident eux-mêmes leurs entrées (ex. `EGAPRO_DECLARATION_RETENTION_YEARS` re-parsé en entier positif par la purge, avec repli sur le défaut 6).

### 10.5 Secrets

Aucune valeur secrète **dans le repo**. Gérés via des [sealed-secrets](https://github.com/bitnami-labs/sealed-secrets) sous `.kontinuous/`. Les CronJobs récupèrent leurs credentials PostgreSQL et S3 via `secretKeyRef` / `secretRef` (jamais en clair dans les manifests).

**Secrets de la CI E2E** (`e2e.yaml`, `e2e-grille.yaml`) — ces jobs exécutent le code de la branche testée, scripts d'installation compris, donc aucun secret du dépôt n'y est posé au niveau du job (#4699) :

| Variable | Source | Exposée à |
|---|---|---|
| `AUTH_SECRET` | générée à chaque run (`openssl rand`, masquée) — aucun secret GitHub | tout le job |
| `EGAPRO_PROCONNECT_CLIENT_ID` / `_CLIENT_SECRET` / `_ISSUER` | secrets GitHub — la connexion E2E est une vraie connexion ProConnect (FIA1V2 via Charon) | steps `Build` (env.js refuse un build de production sans ProConnect) et exécution des tests |
| `EGAPRO_WEEZ_API_URL` | secret GitHub — appelé à chaque connexion pour renseigner l'entreprise | idem |
| `EGAPRO_SUIT_API_URL` | valeur factice `https://suit.invalid` — exigée par env.js, jamais jointe en CI (pas de certificat mTLS) | tout le job |

Une nouvelle variable secrète nécessaire aux E2E se pose de la même façon : au niveau des steps qui lancent l'app, jamais du job.

### 10.6 Verrou collaboratif — sécurité IDOR

Le router `declarationLock` résout toujours l'ID de déclaration côté serveur à partir du SIREN de la session (`resolveOwnDeclarationId`) — jamais depuis le seul input client. Cela empêche un co-déclarant de verrouiller ou libérer une déclaration appartenant à une autre entreprise en forgeant un `declarationId` arbitraire.

---

## 11. UI, DSFR, accessibilité

### 11.1 DSFR sans `react-dsfr`

Le **Système de Design de l'État** est utilisé en mode "natif" : on importe le CSS et le JS DSFR directement, sans wrapper React (`react-dsfr` n'est pas utilisé). Concrètement :

- **Assets** : copiés dans `public/dsfr/` par `scripts/copy-dsfr.ts` (git-ignored, regénéré sur `dev` / `build`).
- **CSS** : chargé via `<link>` dans `src/app/layout.tsx`.
- **JS** : chargé via `<Script type="module" strategy="beforeInteractive">`. Gère modales, dropdowns, theme toggle, navigation clavier. **Ne jamais dupliquer** ce comportement en React — utiliser les attributs `data-fr-*`.

### 11.2 Composants

Discipline RSC stricte : **Server Component par défaut**. `"use client"` uniquement pour les hooks, événements navigateur ou Web APIs. Isoler la partie interactive au niveau le plus bas possible.

### 11.3 Styling cascade

Priorité stricte : 1) classes DSFR → 2) utilities DSFR + CSS variables → 3) SCSS Module scopé (dernier recours).

`style={}` inline est **bloqué par `check-patterns.sh`**. Les `@media (width|screen)` en SCSS aussi (forcer `@include respond-from(md)`).

### 11.4 Dark mode

Activé via `data-fr-scheme="system"` sur `<html>`. Cookie `fr-theme` lu par un script inline en tête. Modale `ThemeModal` pour le choix utilisateur.

### 11.5 RGAA 4.1.2 / WCAG 2.2 AA

Toute l'accessibilité passe par **ultra11y**, en trois surfaces : le skill `review-a11y`, lancé par `/review gates` sur le code sous changement (après l'audit statique du pre-commit et de `pnpm verify`), le workflow GitHub Actions `a11y-review.yaml`, qui revoit le diff RGAA de chaque PR (analyse statique seule ; les critères de jugement que le diff peut affecter restent « à évaluer » pour le relecteur ; statut informatif `a11y/rgaa`, non bloquant), et iterion (iterion.cloud) — le bot `rgaa-audit` (Acci) audite et adjuge la grille RGAA complète à la demande seulement (`/acci` sur une PR), et le bot Revi revoit les PR. Lighthouse rapporte un score d'accessibilité en avertissement, ce n'est pas une gate. Aucun système a11y parallèle. Règle canonique : `AGENTS.md` § Accessibilité, et `.agents/skills/review/references/a11y.md` pour la revue.

---

## 12. Observabilité

Trois dispositifs, chacun avec sa question : **Sentry** dit *pourquoi* quelque chose a échoué, la **supervision** dit *si* le service répond et si les traitements tournent, les **lignes stdout** fournissent l'historique et les courbes.

### 12.1 Sentry — les erreurs

Quatre entrées Sentry, une par runtime :

| Fichier | Runtime | Rôle |
|---|---|---|
| `src/instrumentation.ts` | Server (Node) | Erreurs SSR, Server Components, tRPC |
| `src/sentry.edge.config.ts` | Edge | Middleware `src/middleware.ts` |
| `src/instrumentation-client.ts` | Client (browser) | Erreurs React + global handlers |
| `packages/notifications/src/worker/sentry.ts` | Worker `notifications` | Connexion à la file, rendu et envoi des e-mails |

`src/app/global-error.tsx` capture les erreurs non gérées de l'arbre React et les remonte à Sentry.

Les trois initialisations de l'application étalent les options du module `src/modules/observability`, qui anonymise ce qui part vers Sentry : collecte minimale côté SDK, filtrage des e-mails et SIREN/SIRET dans les erreurs, traces et breadcrumbs, et Session Replay entièrement masqué. Les traces sont échantillonnées à 10 % en production et à 100 % ailleurs ; `SENTRY_TRACES_SAMPLE_RATE` règle le taux côté serveur (`src/modules/observability/sampling.ts`).

Les pannes de dépendances avalées par l'appelant (WEEZ, SUIT, S3, Valkey, Matomo, file de messages) passent par `captureDependencyFailure` (`src/server/observability/captureDependency.ts`), qui les regroupe par dépendance, n'ajoute qu'un contexte borné et plafonne à un événement par dépendance et par minute. Le worker ne partage pas ce module : son `beforeSend` supprime la requête, le message libre et la valeur des exceptions, et vide les breadcrumbs.

### 12.2 Supervision — le service répond-il, les traitements tournent-ils ?

Un worker dédié, `packages/healthcheck`, sonde les services internes, les partenaires, la chaîne exposée et la fraîcheur des traitements planifiés. Il vit **hors du processus Next.js** : un sondeur embarqué mourrait avec l'application, consommerait sa mémoire et ne verrait jamais la chaîne ingress → passerelle → pods.

Ses trois sorties : l'écran `/admin/etat-des-services` (état courant, traitements en retard, incidents des 30 derniers jours), le **canal Mattermost** (une alerte par panne, un retour par rétablissement), et une ligne JSON `health_check` par relève sur stdout. Le worker écrit son état dans `app_health_probe` (une ligne par sonde, mise à jour) et ses transitions dans `app_health_incident` ; **seules les transitions sont conservées**, jamais un point par relève.

Le runbook, les seuils, la configuration et les limites de périmètre vivent dans [`supervision.md`](supervision.md) et [`runbook-supervision.md`](runbook-supervision.md) — cette section ne les recopie pas.

### 12.3 Lignes stdout — l'historique

Deux familles de lignes JSON partent sur la sortie standard, collectées par la plateforme d'hébergement :

| Ligne | Émetteur | Contenu |
|---|---|---|
| `health_check` | worker de supervision | clé de sonde, état, latence, horodatage — la seule matière des tableaux de bord Grafana |
| `user_activity` | application (tRPC et routes) | action, catégorie, route, statut, code d'erreur, durée, identifiant utilisateur, SIREN, IP tronquée |

Les tableaux de bord Grafana, la conservation de ces lignes et le canal Mattermost sont hors du dépôt ; la liste de ce qui reste à faire est en [`supervision.md` §9](supervision.md#9-ce-qui-reste-à-faire-hors-dépôt). Le détail des journaux et de leurs durées est dans [`journaux-et-conservation.md` §4](journaux-et-conservation.md#4-journaux).

---

## 13. Tests

| Type | Outil | Localisation | Couverture cible |
|---|---|---|---|
| Unit | Vitest | `src/modules/**/__tests__/` | ≥ 75% global, **100%** sur `domain/` |
| E2E | Playwright | `packages/app/src/e2e/` | Au moins une E2E par `page.tsx` |
| RGAA / a11y | ultra11y · `a11y-review.yaml` · bot iterion `rgaa-audit` | `pnpm --filter app test:a11y` · `src/e2e/a11y/` · GitHub Actions · iterion.cloud | Audit statique **bloquant** (`fail-on: blocking`) au pre-commit et dans `pnpm verify` ; revue du diff de chaque PR (`a11y/rgaa`) et audit complet à la demande par Acci (`/acci`), non bloquants |
| Intégration BDD | Vitest + Docker | `*.integration.test.ts` | Obligatoire pour code touchant `audit.action_log` ou les scripts de purge (audit, déclarations) |

### 13.1 Mocks centralisés

Les mocks standards (`next/link`, `next/navigation`, `next/image`, `next-auth/react`, `server-only`, `~/trpc/server`) sont définis **une seule fois** dans `src/test/setup.ts` et auto-chargés par Vitest. Ne **jamais** les dupliquer dans les fichiers de test.

### 13.2 Lancer les tests

```bash
pnpm test              # Vitest (watch mode interactif)
pnpm test:e2e          # Playwright (nécessite pnpm dev sur :3000)
pnpm test:lighthouse   # Lighthouse CI (nécessite pnpm dev sur :3000)
pnpm test:integration  # Tests intégration BDD (nécessite Docker)
```

> La purge RGPD des déclarations (§9.6) est couverte par un test d'intégration (`declarationCleanupScript.integration.test.ts`) qui vérifie la cascade, la borne d'année stricte, la best-effort S3 et l'idempotence sur une vraie base Postgres.

---

## 14. CI/CD et déploiement

### 14.1 Workflows GitHub Actions

| Workflow | Trigger | Rôle |
|---|---|---|
| `ci.yaml` | push | Build + lint + format + typecheck + tests |
| `e2e.yaml` | push | Tests E2E Playwright |
| `lighthouse.yaml` | `deployment_status` | Audit Lighthouse sur l'env de review |
| `db-schema.yaml` | push (master, alpha) | Génération doc schéma BDD |
| `review-auto.yaml` | push branches | Déploiement environnement de review (par PR) |
| `deactivate.yaml` | PR closed / branch deleted | Cleanup environnement de review |
| `preproduction.yaml` | push branche `beta` | Déploiement preprod |
| `production.yaml` | push tag | Déploiement prod |
| `release.yml` | manuel | semantic-release (versionnement automatique) |

### 14.2 Kontinuous (déploiement Kubernetes)

[Kontinuous](https://github.com/SocialGouv/kontinuous) templatise les manifests Kubernetes. Structure dans `.kontinuous/` :

```
.kontinuous/
  Chart.yaml          # Sub-charts (app, postgres, apisix-suit, …)
  config.yaml         # Config par défaut
  values.yaml         # Valeurs par défaut
  templates/          # Manifests (Deployment, Service, ConfigMap, sealed-secrets,
                      #   CronJobs audit-cleanup / declaration-cleanup / …)
  env/
    dev/              # Surcharges dev
    preprod/          # Surcharges preprod
    prod/             # Surcharges prod
```

Trois environnements gérés : **dev** (review apps), **preprod** (branche `beta`), **prod** (tags Git).

**CronJobs** : les traitements planifiés (§9.6) sont déployés comme `kind: CronJob` sous `.kontinuous/templates/*-cron.yaml`. La purge de déclarations lit un override optionnel de la fenêtre de rétention via la ConfigMap `declaration-retention` (`optional: true` — non déployée = repli sur le défaut 6 ans).

**Job post-déploiement** : `company-location-backfill` (`.kontinuous/templates/company-location-backfill-job.yaml`) est un `kind: Job` — pas un CronJob — câblé sur les hooks Helm `post-install,post-upgrade`, supprimé après succès (`hook-delete-policy`), et activé via le flag `global.companyLocationBackfillEnabled`. Il rejoue `scripts/backfill-company-region-department.ts` pour réparer en masse la ville, la région, le département et le pays des entreprises dont la géographie est incomplète — voir [`features.md` §13.9](features.md#139-résolution-du-pays-de-lentreprise-registre-weez).

### 14.3 Stack locale

`docker-compose.yml` à la racine lance les services nécessaires au dev :

| Service | Image | Rôle |
|---|---|---|
| `db` | `postgres:18.7` | Base applicative locale |
| `db-notifications` | `postgres:18.7` | Base locale dédiée au worker de notifications |
| `migrate` | `node:26-slim` | Synchronise le schéma local avec `db:push` au démarrage |
| `minio` | `minio/minio` | Stockage S3-compatible |
| `mailpit` | `axllent/mailpit` | Capteur de mails dev (web UI sur :1080, SMTP :1025) |
| `clamavd` | — | Antivirus pour l'upload de PDF |
| `valkey` | — | Cache Redis-compatible (optionnel) |

```bash
docker compose up -d   # démarre tout
pnpm dev:app           # lance Next.js sur :3000
```

---

## 15. Dépendances externes

| Système | Rôle | Critique ? |
|---|---|---|
| **ProConnect** | SSO d'État (auth utilisateurs) | Oui (pas de fallback en prod) |
| **GIP-MDS** | Calcul des indicateurs A–F (CSV importé chaque mars) | Non (déclaration possible sans pré-remplissage) |
| **Weez** (API exposant le registre INSEE Sirene) | Identification des entreprises (raison sociale, NAF, effectif, localisation, pays) — `EGAPRO_WEEZ_API_URL`, `~/server/services/weez.ts` | Lecture (cache 24h) |
| **SUIT / Delphes** | Inspection du travail (consomme `/api/v1/*`) | Non (intégration sortante) |
| **D@ccords** | Dépôt des accords collectifs | Non (lien externe) |
| **AWS S3** (ou MinIO) | Stockage des PDF (upload + purge RGPD) | Oui pour l'upload CSE |
| **Mailer SMTP** (prod) | Envoi des reçus de déclaration | Important (pas bloquant si défaillant) |

Les pannes de ProConnect bloquent **complètement** la connexion ; aucune procédure de secours côté app.

---

## Pour aller plus loin

- **Conventions de code** détaillées : [`packages/app/CLAUDE.md`](../packages/app/CLAUDE.md)
- **Règles de qualité** automatisées : [`conventions/`](../.agents/skills/implement/references/conventions/) (audit logging, code-quality, database-drizzle, react-components, styling-dsfr, testing, trpc-api, …)
- **Wiki Spec V2** (réglementation) : <https://github.com/SocialGouv/egapro/wiki/Spec-V2>
- **Features** (vue fonctionnelle) : [`docs/features.md`](features.md)
- **Parcours utilisateurs** : [`docs/parcours-utilisateurs.md`](parcours-utilisateurs.md)
- **Mails transactionnels** (détail des 11 types) : [`docs/mails.md`](mails.md)
