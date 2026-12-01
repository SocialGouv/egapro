# Base V2 pseudonymisée avec Greenmask

Procédure pour obtenir, hors production, une copie de la base V2 sans donnée personnelle réelle. L'outillage vit dans [`packages/greenmask/`](../packages/greenmask/README.md) : ce qui est masqué, exclu et conservé y est décrit colonne par colonne (`columns.tsv`). Epic : [#5160](https://github.com/SocialGouv/egapro/issues/5160).

> **À valider par le DPO / RSSI avant tout usage sur des données réelles** : la liste des champs masqués, exclus et conservés, la durée de conservation des dumps (proposition : les 3 derniers dumps, `GREENMASK_RETAIN_RECENT=3`) et les droits d'accès au stockage. La V2 n'ayant pas encore de production, seul l'usage local et la CI sont en place ; le job qui copiera la production vers preprod, `rgaa` et `perf` (avec ses secrets scellés) viendra ensuite.

## Principe

1. `bin/dump.sh` lit la base source et écrit un dump **déjà pseudonymisé** : la donnée réelle ne quitte jamais la source. Il refuse de démarrer sans sel valide (`EGAPRO_ANONYMISATION_SALT`, au moins 32 caractères hexadécimaux), puis lance le garde-fou de couverture et `greenmask validate`.
2. `bin/restore.sh` restaure un dump sur une cible **explicitement autorisée** (`GREENMASK_RESTORE_TARGET` : `local` ou `test`), puis lance `sql/verification.sql`. Si un email, un téléphone ou une ligne du journal d'audit subsiste, ou si la vérification échoue ou est interrompue, les tables restaurées sont vidées.
3. Le journal des migrations (`drizzle`) est restauré avec les données : `pnpm db:migrate` reprend la base là où elle en est.

## Variables

| Variable | Rôle |
|---|---|
| `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, `PGPASSWORD`, `PGSSLMODE` | base lue (dump) ou écrite (restore) |
| `EGAPRO_ANONYMISATION_SALT` | sel secret des emails pseudonymisés, obligatoire pour le dump. **Jamais commité ni passé en argument** ; le même sel donne les mêmes masques d'un dump à l'autre |
| `GREENMASK_RESTORE_TARGET` | cible du restore : `local` ou `test` |
| `GREENMASK_STORAGE_TYPE`, `GREENMASK_DUMP_DIR` | stockage des dumps : dossier local (`directory`, par défaut `/tmp/greenmask`) ou `s3` |
| `GREENMASK_S3_*` | stockage S3 (endpoint, bucket, prefix, région, clés) |
| `GREENMASK_RETAIN_RECENT` | nombre de dumps conservés (3 par défaut) |

## En local, en alternative au seed

Depuis la racine du dépôt, avec la stack docker démarrée (`docker compose up -d`, base sur le port 5438) et l'image Greenmask de la CI. L'exemple dumpe la base locale `egapro` et la restaure dans une base `egapro_pseudonymisee` ; quand un dump de référence sera publié, seule l'étape de restauration sera utile.

```sh
GREENMASK_IMAGE=greenmask/greenmask:v0.2.26@sha256:0daaa5f0570dc7d1b701c7e38a3ac86b8d57b44cbf2f2d7292ecfe94e28f9f1d
export PGHOST=localhost PGPORT=5438 PGUSER=postgres PGPASSWORD=postgres
export EGAPRO_ANONYMISATION_SALT="$(openssl rand -hex 32)"
GREENMASK_LOCAL_DUMPS="$HOME/.cache/egapro-greenmask"  # hors du dépôt : un dump ne doit jamais être commité
mkdir -p "$GREENMASK_LOCAL_DUMPS"

# Dump pseudonymisé de la base locale
docker run --rm --network host -v "$PWD/packages/greenmask:/g:ro" -v "$GREENMASK_LOCAL_DUMPS:/dumps" \
  -e PGHOST -e PGPORT -e PGUSER -e PGPASSWORD -e PGDATABASE=egapro \
  -e EGAPRO_ANONYMISATION_SALT -e GREENMASK_DUMP_DIR=/dumps \
  --entrypoint bash "$GREENMASK_IMAGE" /g/bin/dump.sh

# Base cible, migrée comme le ferait l'application, puis restauration vérifiée
docker compose exec db psql -U postgres -c "CREATE DATABASE egapro_pseudonymisee"
DATABASE_URL="postgresql://postgres:postgres@localhost:5438/egapro_pseudonymisee" pnpm --filter app db:migrate
docker run --rm --network host -v "$PWD/packages/greenmask:/g:ro" -v "$GREENMASK_LOCAL_DUMPS:/dumps" \
  -e PGHOST -e PGPORT -e PGUSER -e PGPASSWORD -e PGDATABASE=egapro_pseudonymisee \
  -e GREENMASK_RESTORE_TARGET=local -e GREENMASK_DUMP_DIR=/dumps \
  --entrypoint bash "$GREENMASK_IMAGE" /g/bin/restore.sh latest
```

Pour utiliser cette base, pointer `DATABASE_URL` de `packages/app/.env.local` vers `egapro_pseudonymisee`. Les emails des comptes étant masqués, la connexion ProConnect de test crée ou retrouve son propre compte : le rattachement à une entreprise passe par le SIRET de la session, comme en production.

Les dumps locaux sont gardés hors du dépôt (`~/.cache/egapro-greenmask`) ; les supprimer dès qu'ils ne servent plus.

## Stockage et droits

- Un dump n'est **jamais** publié comme artefact CI : le job « Greenmask · Dump et restauration » le garde dans le conteneur du job.
- Le stockage S3 des futurs dumps de production devra être privé, réservé à l'équipe d'exploitation, avec la rétention validée par le DPO / RSSI.
- Le sel est un secret : sans lui, on ne peut pas retrouver un email connu en recalculant son masque.

## CI

| Job | Ce qu'il prouve |
|---|---|
| Greenmask · Couverture de l'anonymisation | chaque colonne de la base migrée a une décision ; une colonne ajoutée sans décision fait échouer la CI (scénario S4) ; la configuration est valide |
| Greenmask · Dump et restauration | sur une base migrée, seedée et complétée par `test/fixtures.sql` : aucune donnée d'origine ne survit (S1), un même email garde le même masque partout (S2), `pnpm db:migrate` passe sur la base restaurée (S3), les données publiques sont conservées (S5) ; une cible non autorisée, un dump non pseudonymisé et une erreur de vérification sont refusés et la cible vidée |
