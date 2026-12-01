# Pseudonymisation de la base V2 avec Greenmask

Copie d'une base egapro V2 vers les environnements hors production, avec des données pseudonymisées. [Greenmask](https://greenmask.io) (Apache 2.0) remplace les identifiants directs **pendant le dump** : la donnée réelle ne quitte jamais la base source. Même structure que le dossier `packages/greenmask` du dépôt V1 (#5159).

Epic : [#5160](https://github.com/SocialGouv/egapro/issues/5160). Lancement, variables, usage local et stockage : [`docs/anonymisation-greenmask.md`](../../docs/anonymisation-greenmask.md). La V2 n'a pas encore de production : le job qui copiera la production vers les environnements hors production viendra ensuite.

> **À valider par le DPO / RSSI** : la liste des champs masqués, exclus et conservés ci-dessous, et la durée de conservation des dumps. Rien ne restaure de donnée réelle tant que cette validation n'est pas faite.

## Contenu

| Fichier | Rôle |
|---|---|
| `greenmask.yml` | Transformations par table et par colonne, chemins JSONB compris ; liste blanche des schémas exportés |
| `columns.tsv` | Classement de **chaque** colonne : `masked`, `excluded`, `public` ou `technical`, avec sa justification |
| `bin/check-coverage.sh` | Échoue si une colonne de la base n'est pas classée, si une colonne `masked` n'a pas de transformation ou si une colonne transformée manque au registre |
| `test/check-coverage.test.sh` | Prouve que le garde-fou refuse ces trois cas |
| `bin/dump.sh` | Sel valide → couverture → `greenmask validate` → dump pseudonymisé → rétention |
| `bin/restore.sh` | Restore sur une cible autorisée (`local`, `test`) → vérification (`sql/verification.sql`) ; tables vidées en cas d'échec ou d'interruption |
| `sql/verification.sql` | Compte, par colonne, les emails, téléphones et lignes d'audit non pseudonymisés d'une base restaurée |
| `test/run.sh`, `test/fixtures.sql` | Test de bout en bout lancé en CI (job « Greenmask · Dump et restauration ») |

## Ce qui est masqué

| Table | Colonnes | Transformation |
|---|---|---|
| `app_user` | `email` | email pseudonymisé (déterministe) |
| `app_user` | `first_name`, `last_name`, `phone` | prénom et nom aléatoires, téléphone 01 99 00 xx xx |
| `app_referent` | `name`, `substitute_name` | noms aléatoires |
| `app_referent` | `value` (quand `type = email`), `substitute_email` | email pseudonymisé ; une URL reste telle quelle |
| `app_representation_declaration` | `legacy_declarant` (JSONB) | déclarant repris de la V1 : email, nom, prénom, téléphone |
| `app_representation_declaration` | `publish_modalities`, `draft.publishModalities` | `[texte anonymisé]` |
| `app_representation_declaration` | `publish_url`, `draft.publishUrl` | emails et téléphones saisis dans l'URL remplacés, le reste gardé |
| `app_file` | `file_name`, `file_path` | `fichier-anonymise` (extension et dossier `<siren>/<année>/` gardés) ; les fichiers ne sont pas copiés |
| `audit.action_log` | toutes | table copiée **vide** |

**Conservé** : SIREN, données SIRENE des entreprises (registre public), indicateurs et valeurs agrégées, dates, statuts, identifiants techniques (UUID). Les identifiants d'utilisateur sont des UUID sans donnée personnelle.

**Non exporté** : tout schéma hors `public`, `audit` et `drizzle` ; la base pg-boss des notifications. `drizzle` est exporté pour que `pnpm db:migrate` reprenne la base restaurée là où elle en est.

## Emails pseudonymisés

`anonyme-<16 hexa>@egapro.example`, où les 16 caractères sont le début de `sha256("<sel>:<email en minuscules>")`. Le même email donne le même masque dans toutes les tables et tous les JSONB : les liens entre utilisateurs, référents et déclarations sont conservés. Le domaine `.example` est réservé (RFC 2606) : aucun courriel ne peut partir vers une vraie personne. Le sel secret `EGAPRO_ANONYMISATION_SALT` empêche de retrouver un email connu en recalculant son masque ; sans lui, le dump échoue.

## Garde-fou

Le job CI « Greenmask · Couverture de l'anonymisation » applique les migrations Drizzle sur une base vide, puis lance `bin/check-coverage.sh`, `test/check-coverage.test.sh` et `greenmask validate`. La liste des colonnes vient de la base migrée (`pg_attribute`), pas du code : tout ce qu'une migration ajoute est vu.

**Une migration ajoute une colonne ?** Ajouter sa ligne à `columns.tsv` (colonne, traitement, justification). Si elle est `masked`, ajouter sa transformation dans `greenmask.yml`.

En local, depuis la racine du dépôt, sur la stack docker (ports et identifiants de `docker-compose.yml`) :

```sh
docker run --rm --network host -v "$PWD/packages/greenmask:/g:ro" \
  -e PGHOST=localhost -e PGPORT=5438 -e PGUSER=postgres -e PGPASSWORD=postgres -e PGDATABASE=egapro \
  postgres:17.11 /g/bin/check-coverage.sh
```
