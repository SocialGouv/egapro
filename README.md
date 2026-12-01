# EgaPro

Plateforme gouvernementale de déclaration de l'**index de l'égalité professionnelle femmes-hommes**, en application de la [directive européenne sur la transparence salariale (UE) 2023/970](https://eur-lex.europa.eu/eli/dir/2023/970/oj).

## Contexte

La loi impose aux entreprises de mesurer et déclarer les écarts de rémunération entre les femmes et les hommes. EgaPro est l'outil mis à disposition par le ministère du Travail pour effectuer cette déclaration.

Le système repose sur **7 indicateurs** d'égalité. Les 6 premiers sont calculés automatiquement par le GIP-MDS à partir des données DSN (déclaration sociale nominative), rendues disponibles chaque année en mars. Le 7e indicateur est calculé par l'entreprise elle-même.

## Les 7 indicateurs

| ID | Indicateur | Description |
|---|---|---|
| A | Écart de rémunération | Écart moyen de salaire entre femmes et hommes |
| B | Écart de rémunération variable | Écart sur les compléments et suppléments de salaire |
| C | Écart médian de rémunération | Écart médian de salaire |
| D | Écart médian de rémunération variable | Écart médian sur la rémunération variable |
| E | Proportion de bénéficiaires de rémunération variable | Part des salariés percevant une rémunération variable, par sexe |
| F | Répartition par quartile | Distribution des effectifs dans les quartiles de rémunération |
| **G** | **Écart par catégorie de salariés** | **Écart de rémunération (base + variable) par catégorie d'emploi — calculé par l'entreprise** |

### Le 7e indicateur (indicateur G)

L'entreprise définit ses propres catégories d'emploi (par accord collectif ou décision unilatérale). Pour chaque catégorie, elle renseigne :

- Les effectifs par sexe
- La rémunération brute annuelle et horaire (base + variable)

Un **seuil d'alerte à 5%** d'écart déclenche des obligations supplémentaires : les entreprises de 100 salariés et plus dont l'écart dépasse 5% peuvent effectuer une **seconde déclaration** dans les 6 mois suivants.

## Obligations par taille d'entreprise

| Taille | 6 indicateurs | 7e indicateur | Avis CSE | Entrée en vigueur |
|---|---|---|---|---|
| < 50 salariés | Volontaire | Volontaire | Interdit | 2027 |
| 50–99 | Annuel | Triennal | Interdit | 2030 |
| 100–149 | Annuel | Triennal | Obligatoire | 2030 |
| 150–249 | Annuel | Triennal | Obligatoire | 2027 |
| 250 et + | Annuel | Annuel | Obligatoire | 2027 |

## Fonctionnalités

### Déclaration des indicateurs

- Connexion via **ProConnect**
- Consultation des 6 indicateurs pré-calculés par le GIP-MDS
- Saisie du 7e indicateur par catégories d'emploi
- Gestion des brouillons (expiration automatique après 2 mois)
- Validation avec contrôles bloquants (cohérence des périodes, plafond de déclarations)

### Seconde déclaration (indicateur G)

- Accessible aux entreprises de 100+ salariés dont l'écart initial est >= 5%
- Période de référence flexible (entre la date de première déclaration et le 31 décembre)
- Maximum 2 déclarations par année civile

### Avis du CSE

- Réservé aux entreprises de 100 salariés et plus
- Dépôt de PDF (jusqu'à 3 avis par an)
- Disponible après la déclaration des indicateurs, avant le 31 décembre

### Consultation publique

- Publication des indicateurs A à F (l'indicateur G reste confidentiel)
- Recherche par SIREN, nom d'entreprise, région ou secteur d'activité
- Export Excel

## Parcours types

| Scénario | Taille | Résultat | Actions sur la plateforme | Suites |
|---|---|---|---|---|
| Écarts < 5% | 280 sal. | Conforme | 1 déclaration + avis CSE | Aucune obligation supplémentaire |
| Écarts corrigés | 150 sal. | Résolu après 6 mois | 2 déclarations + 2 avis CSE | Mesures correctives internes |
| Petite entreprise | 75 sal. | Écart persistant | 1 déclaration uniquement | Négociation obligatoire hors plateforme |
| Écart persistant | 120 sal. | Non résolu | 2 déclarations + évaluation conjointe | Accord collectif sur 3 ans |

## Architecture

### Monorepo

```
egapro/
  packages/
    app/        ← Application Next.js (tout le code actif)
    api/        ← Placeholder vide
  .github/
    workflows/  ← CI/CD GitHub Actions
```

### Stack technique

- **Framework** : Next.js (App Router)
- **Langage** : TypeScript
- **UI** : [DSFR](https://www.systeme-de-design.gouv.fr/) (Système de Design de l'État)
- **Base de données** : PostgreSQL + Drizzle ORM
- **Authentification** : ProConnect
- **Package manager** : pnpm workspaces (pnpm@10)

### Dépendances externes

| Système | Rôle |
|---|---|
| **GIP-MDS** | Calcul des indicateurs A–F à partir des données DSN |
| **ProConnect** | Authentification des déclarants |
| **INSEE Sirene** | Données d'identification des entreprises |
| **SUIT / Delphes** | Intégration inspection du travail |
| **D@ccords** | Dépôt des accords collectifs |

## Installation

```bash
# Installer les dépendances
pnpm install

# Copier le fichier d'environnement
cp packages/app/.env.example packages/app/.env
```

## Lancer l'application

```bash
# Démarrer la base de données (avec migration automatique)
docker compose up -d

# Lancer le serveur de dev
pnpm dev:app
```

> `docker-compose.yml` est réservé au développement local : ses services portent des identifiants par défaut publics (ceux écrits dans le fichier) et ne publient leurs ports que sur `127.0.0.1`. Ne jamais l'utiliser tel quel sur une machine exposée.

Les deux bases locales (`db` et `db-notifications`) utilisent PostgreSQL 18.7, comme la CI et les tests d'intégration ; les environnements déployés (review apps, alpha) restent en PostgreSQL 17 jusqu'à leur bascule (voir [la procédure](docs/postgresql-v2-upgrade.md)). Depuis PostgreSQL 18, l'image officielle range ses données dans `/var/lib/postgresql/18/docker` : les volumes sont montés sur `/var/lib/postgresql`. Un volume créé par une version antérieure n'est pas repris : PostgreSQL 18 initialise une base vide à côté des anciens fichiers. Pour conserver des données locales, les sauvegarder avec l'ancienne image puis les restaurer ; sinon supprimer volontairement **le volume concerné**. Vérifier séparément les volumes `pgdata` et `notifpgdata`. La configuration ne supprime aucun volume automatiquement.

L'application est accessible sur [http://localhost:3000](http://localhost:3000).

### Connexion ProConnect (environnement de test)

En développement local, l'authentification utilise le fournisseur d'identité de test **FIA1V2** de ProConnect. Pour se connecter :

1. Cliquer sur **S'identifier avec ProConnect**
2. Saisir l'email : `test@fia1.fr`
3. Cliquer sur **Se connecter**

#### Ports locaux autorisés par ProConnect

L'application ne parle pas à ProConnect directement : elle passe par **Charon**, le proxy OAuth de la Fabrique (fournisseur `proconnecttest`). C'est l'URL renseignée dans `EGAPRO_PROCONNECT_ISSUER`, identique à celle des environnements déployés (`.kontinuous/env/*/templates/proconnect.configmap.yaml`).

La configuration egapro de Charon, dans `SocialGouv/infra-apps/charon/projects/charon-egapro/config-map.yaml`, autorise les callbacks locaux sur les ports 3000 à 3010 après son déploiement. Les worktrees applicatifs utilisent 3001 à 3005. Les gates E2E de fin d'epic réservent un index libre parmi 5 à 9, soit les ports 3006 à 3010, et peuvent ainsi tourner en parallèle. Si ces cinq créneaux sont occupés, le lancement échoue clairement. Le serveur, `NEXTAUTH_URL` et `PLAYWRIGHT_BASE_URL` doivent désigner le même port ; changer uniquement le port du serveur casse le callback OAuth.

La suite locale sur un worktree peut être lancée avec `PLAYWRIGHT_BASE_URL=http://localhost:<port> pnpm test:e2e`. La commande racine respecte cette variable ; sans elle, elle utilise `SITE_URL`, puis le port 3000. Le déploiement de la configuration Charon est nécessaire avant de tester la connexion réelle sur les nouveaux ports.

Les identifiants (`EGAPRO_PROCONNECT_CLIENT_ID`, `EGAPRO_PROCONNECT_CLIENT_SECRET`) sont fournis par l'équipe et ne sont jamais commités.

## Scripts utiles

| Commande | Description |
|---|---|
| `pnpm verify` | Tous les gates locaux (patterns, a11y, lint, format, typecheck, tests) ; instantané si ce code exact est déjà vert, `--force` pour rejouer |
| `pnpm check:patterns` | Interdits mécaniques sur le diff |
| `pnpm dev:app` | Serveur de développement (port 3000) |
| `pnpm build` | Build de tous les packages |
| `pnpm lint:check` | Vérification du lint |
| `pnpm format:check` | Vérification du formatage |
| `pnpm typecheck` | Vérification des types TypeScript |
| `pnpm test` | Tests unitaires |
| `pnpm test:e2e` | Tests E2E Playwright (port du serveur via `PLAYWRIGHT_BASE_URL`) |
| `pnpm test:lighthouse` | Audit Lighthouse (nécessite le serveur sur le port 3000) |
| `pnpm db:migrate` | Migrations Drizzle |
| `pnpm db:studio` | Drizzle Studio |

> Lighthouse rapporte un score d'accessibilité en **warning**, pas en gate : l'accessibilité est tranchée par ultra11y, et deux seuils concurrents sur un même sujet donnent deux verdicts à réconcilier à la main.

## CI

| Fichier | Déclencheur | Rôle |
|---|---|---|
| `ci.yaml` | chaque push | build · lint · format · patterns · typecheck · tests |
| `e2e.yaml` | PR → `alpha`, manuel | suite Playwright complète **et** les coordonnées de la grille de recette, en shards parallèles ; le check requis « Test e2e » est le job agrégateur |
| `e2e-grille.yaml` | cron nocturne (02:00 UTC), manuel | grille de recette seule, rapport de recette |
| `lighthouse.yaml` | `deployment_status` (success, hors env `build-*`) | audit Lighthouse sur l'URL déployée |
| `review-auto.yaml` | push sur toute branche sauf `master` et `**-persist` | déploiement des review apps |
| `deactivate.yaml` | PR closed, `delete` de branche | destruction de la review app |
| `preproduction.yaml` | push `beta` | déploiement preprod |
| `production.yaml` | push tag `v*` | déploiement prod |
| `promote-test-env.yaml` | manuel (`release`, `target`) | déploie une release sur un env de test persistant (`rgaa` / `perf`) |
| `release.yml` | manuel (branche `beta`) | semantic-release |
| `release-alpha.yaml` | manuel (branche `alpha`) | semantic-release — prerelease `-alpha.N` |
| `db-schema.yaml` | push `alpha`/`master` sur le schéma, manuel | publie la doc de schéma DB sur le wiki |
| `sync-docs-to-wiki.yaml` | push `alpha`/`master` sur `docs/**`, manuel | miroir `docs/` → wiki |
| `ticket-end-date.yaml` | PR closed | estampille « End date » sur le board |
| `a11y-review.yaml` | PR vers `alpha` / `epic/**` touchant l'interface | revue RGAA statique du diff : commentaires en ligne, synthèse, statut informatif `a11y/rgaa` |

> Accessibilité : dans le dépôt, la revue manuelle `/review gates` (skill `review`, qui lance `review-a11y` sur le diff) ; dans GitHub Actions, `a11y-review.yaml` revoit le diff RGAA de chaque PR (analyse statique seule, sans modèle ni secret ; les critères de jugement que le diff peut affecter sont listés « à évaluer » pour le relecteur ; statut `a11y/rgaa` informatif, jamais requis ; « Re-run jobs » pour relancer) ; sur iterion.cloud, l'audit RGAA complet est le bot `rgaa-audit` (Acci), à la demande seulement (`/acci` en commentaire d'une PR) ; la revue de code des PR passe par le bot Revi d'iterion. Détail : [`docs/accessibilite-ultra11y.md`](docs/accessibilite-ultra11y.md).

## Sécurisation de l'API SUIT (via passerelle APISIX)

L'API privée consommée par SUIT (`GET /api/v1/*`) est sécurisée par une **passerelle APISIX standalone**, déployée en amont de l'application dans le même cluster Kubernetes (manifests Kubernetes générés via Kontinuous, dans `.kontinuous/templates/apisix-suit.*.yaml`).

### Fonctionnement

```
SUIT ──HTTPS──▶ Ingress Kubernetes (api-suit.<host>)
                │
                ▼
             Service apisix-suit-gateway
                │  plugins actifs :
                │   - key-auth        → valide le Bearer
                │   - limit-req       → rate-limit par IP (~10 req/s, burst 5)
                │   - proxy-rewrite   → injecte X-Gateway-Forwarded
                ▼
             Service app (ClusterIP)
                │
                ▼  Edge middleware (src/middleware.ts)
                │   vérifie X-Gateway-Forwarded en constant-time
                │   (défense en profondeur : un pod compromis du cluster
                │    ne peut pas appeler /api/v1/* sans passer par APISIX)
                ▼
             Route handler → withAuditedRoute → business logic
```

- **Authentification** : clé `EGAPRO_SUIT_API_KEY` connue de la passerelle uniquement (plus dans l'app).
- **Shared secret** : `EGAPRO_GATEWAY_SHARED_SECRET` monté à la fois dans le pod APISIX (pour injecter le header) et dans le pod app (pour le vérifier).
- **Côté client SUIT** : un seul en-tête `Authorization: Bearer <clé>`. Plus de signature RSA ni de timestamp à gérer (cf. [docs/SUIT-API.md](docs/SUIT-API.md)).

### Rotation des secrets

1. Rotation de la clé API SUIT :
   - Générer une nouvelle valeur (≥ 32 caractères).
   - Mettre à jour le sealed-secret `suit` (clé `EGAPRO_SUIT_API_KEY`) — la valeur est consommée par le consumer APISIX dans `.kontinuous/templates/apisix-suit.configmap.yaml`.
   - Déployer, transmettre la nouvelle valeur à SUIT.
2. Rotation du shared secret (APISIX↔app) : idem sur la clé `EGAPRO_GATEWAY_SHARED_SECRET`. Pas d'impact SUIT (interne au cluster).

### Démantèlement

Quand l'infra fournira une API Gateway native :
- retirer la dépendance `apisix-suit` dans `.kontinuous/Chart.yaml`
- supprimer les fichiers `.kontinuous/templates/apisix-suit.*.yaml`
- selon la nouvelle gateway, adapter ou supprimer `src/middleware.ts` + la var `EGAPRO_GATEWAY_SHARED_SECRET`

## Configuration AI (Claude Code, OpenCode, Codex)

Le projet est configure pour tout agent de code qui lit `AGENTS.md` — [Claude Code](https://claude.com/claude-code) et [OpenCode](https://opencode.ai) en tete. Toute la configuration est versionnee : chaque developpeur qui clone le repo beneficie de la meme intelligence, quel que soit l'outil ou le modele.

### Comment ca fonctionne

```
AGENTS.md                 <- contexte projet, source unique (toujours charge)
packages/app/AGENTS.md    <- architecture du package app
CLAUDE.md, packages/app/CLAUDE.md   <- "@AGENTS.md" : Claude Code importe AGENTS.md
.agents/skills/           <- les skills (standard Agent Skills : Codex, OpenCode ; Claude via le symlink)
  analyze/   SKILL.md + references/     (spec, board, sizing, PO, architecte, bug, rework)
  implement/ SKILL.md + references/     (workflow, epic, e2e, bug-fix, conventions/ = regles de code)
  review/    SKILL.md + references/     (checklists structure, securite, a11y, design, fonctionnel, PR)
  review-a11y, ultra11y -> symlinks vers la devDependency ultra11y (version epinglee, memes octets partout)
.mcp.json                 <- serveurs MCP, source unique (lu tel quel par Claude Code)
.claude/skills            <- symlink -> ../.agents/skills (Claude Code ne lit pas .agents/)
.claude/settings.json     <- Claude Code : gate ultra11y (hook epingle) + commandes refusees (generees)
opencode.json             <- OpenCode : instructions, plugin ultra11y + MCP et commandes refusees (generes)
.codex/config.toml        <- MCP genere (Codex)
.codex/rules/egapro.rules <- commandes refusees / a confirmer (Codex), generees
scripts/ai/               <- sync-agent-config.mjs : genere MCP et commandes refusees pour les 3 outils, --check en CI
lefthook.yml              <- git hooks pre-commit / pre-push
scripts/quality/          <- check-patterns.sh, verify.sh
```

**Le principe qui structure tout** : ce qu'une machine peut trancher n'est pas laisse a la lecture d'un modele. Les interdits mecaniques, le lint, les types, les tests et l'audit statique RGAA tournent dans le **git pre-commit**, dans **`pnpm verify`** et dans la **CI** — identiques pour un humain, un modele frontier ou un petit modele. Le texte (skills et references, charges a la demande) ne porte que ce qui demande du jugement, et une regle vit a **un seul endroit**.

### Même config pour Claude Code, OpenCode et Codex

| | Claude Code | OpenCode | Codex | Source |
|---|---|---|---|---|
| Instructions | `CLAUDE.md` → `@AGENTS.md` | `AGENTS.md` + `instructions` d'`opencode.json` | `AGENTS.md` | `AGENTS.md` |
| Skills | `.claude/skills` (symlink) | `.agents/skills/` | `.agents/skills/` | `.agents/skills/` |
| MCP | `.mcp.json` | `opencode.json` (`mcp`, généré) | `.codex/config.toml` (généré) | `.mcp.json` |
| Commandes refusées / à confirmer | `.claude/settings.json` (`permissions`, généré) | `opencode.json` (`permission`, généré) | `.codex/rules/egapro.rules` (généré) | `POLICY` de `scripts/ai/sync-agent-config.mjs` |
| Gate ultra11y côté agent | hook de `.claude/settings.json` | plugin d'`opencode.json` | portée utilisateur : `ultra11y install --codex` (`pnpm install` le rappelle) | devDependency |
| git hooks, `pnpm verify`, CI | identiques | identiques | identiques | `lefthook.yml`, `scripts/quality/` |

Ce qui reste propre à chaque développeur (config utilisateur, plugins perso, modèle choisi) ne change rien aux trois dernières lignes : c'est là que se joue la barrière.

### Les 3 skills

| Commande | Ce que ca fait |
|---|---|
| `/analyze [#N] [description]` | conception — detecte epic / task / bug / rework, produit une spec validee par l'utilisateur et la poste sur l'issue |
| `/implement #N` | execution — worktree, code + tests, `pnpm verify`, `/review gates`, E2E, PR draft. Un epic se traite sous-ticket par sous-ticket (une session par sous-ticket pour paralleliser) |
| `/review [gates] \| /review #PR` | gates qualite sur le diff courant (verdict, sans rien modifier), ou traitement des threads de revue non resolus d'une PR |

`--subagents` (optionnel, sur les trois) : delegue les checklists de revue et l'exploration du code a des sous-agents generiques, en parallele. Utile sur un gros diff ; sans le flag, tout se fait dans la session. Detail : [`subagents.md`](.agents/skills/review/references/subagents.md).

### Garde-fous

| Couche | Quand | Ce qui tourne |
|---|---|---|
| **git pre-commit** (`lefthook.yml`, installe par `pnpm install`) | chaque commit | `biome check --write`, `check-patterns.sh --staged`, audit statique ultra11y |
| **git pre-push** | chaque push | typecheck |
| **`pnpm verify`** | avant de declarer une tache terminee | patterns, a11y, lint, format, typecheck, tests |
| **CI** | chaque push / PR | les memes (hors a11y), plus e2e ; revue RGAA du diff de chaque PR (`a11y-review.yaml`, statut informatif `a11y/rgaa`) |
| **iterion** (iterion.cloud) | chaque PR, `/acci` sur une PR | revue de PR par le bot Revi ; audit RGAA complet a la demande par le bot `rgaa-audit` (Acci) |

`scripts/quality/check-patterns.sh` porte les interdits mecaniques sur les lignes ajoutees : suppressions de lint, `: any`, `process.env`, `../../`, `dangerouslySetInnerHTML`, `style={}`, `<svg>`, `<img>`, couleurs en dur et `@media` en SCSS, `zod` dans un routeur ou un composant, helpers `domain` re-inlines, composant sur mesure dans `src/app/`. `--self-test` verifie chaque regle.

### Accessibilite

ultra11y est le dispositif unique, a chaque etage : devDependency (moteur, pre-commit, `pnpm verify`), skills `review-a11y` et `ultra11y` lus depuis la devDependency par les trois outils (symlinks dans `.agents/skills/`), gate commit / push / PR cote agent (hook Claude Code dans `.claude/settings.json`, plugin OpenCode dans `opencode.json`, tous deux charges depuis la devDependency ; Codex : `ultra11y install --codex`, portee utilisateur), revue manuelle par `/review gates` (qui lance `review-a11y`), revue RGAA du diff de chaque PR par le workflow `a11y-review.yaml` (statut informatif `a11y/rgaa`), audit RGAA complet a la demande par le bot iterion `rgaa-audit` (Acci) via `/acci` sur une PR, revue de PR par le bot iterion Revi. Detail : [`docs/accessibilite-ultra11y.md`](docs/accessibilite-ultra11y.md).

> Hooks git : rien a installer a la main. `lefthook` est une devDependency (binaire precompile par plateforme, comme husky), et `pnpm install` pose les hooks ; un `core.hooksPath` local qui pointe vers un repertoire disparu est retire automatiquement.

## Specifications completes

Les specifications detaillees sont disponibles sur le [wiki du projet](https://github.com/SocialGouv/egapro/wiki/Spec-V2).
