# Référence — revue d'une PR d'un autre, publiée sur GitHub

Commandes exactes du mode `verdict` de `/review`. Dépôt : `SocialGouv/egapro` (public — la review publiée est indexée et mirrorée immédiatement, un édit ne l'efface pas). Les commandes se lancent depuis la racine du dépôt principal, sauf mention « dans le worktree ».

## 1. Métadonnées

```bash
PR="<n>"; OUT=$(mktemp -d "${TMPDIR:-/tmp}/review-pr-$PR.XXXXXX")
gh pr view "$PR" --json number,title,author,state,isDraft,baseRefName,headRefName,headRefOid,mergeable,mergeStateStatus,body,files,additions,deletions,closingIssuesReferences > "$OUT/pr.json"
ME=$(gh api user -q .login)
BASE=$(jq -r .baseRefName "$OUT/pr.json"); HEAD=$(jq -r .headRefOid "$OUT/pr.json"); AUTHOR=$(jq -r .author.login "$OUT/pr.json")
```

`$OUT` garde les fichiers de travail (payload, diff, constats) **hors** du worktree : dedans, l'étape 1 du mode gates les compterait dans le diff de la PR.

`state` ≠ `OPEN` → `PR #<n> : <state>, rien à revoir` et PR suivante. Les issues fermées par la PR (`closingIssuesReferences`) portent le spec : `## Analyse PO` de l'epic parent, `## Analyse architecte`, `## Analyse du bug` — c'est la référence des gates fonctionnel et Figma, et des règles métier (§ 7).

## 2. Pré-contrôle de base

```bash
git fetch -q origin "+pull/$PR/head:refs/remotes/origin/pr/$PR" "$BASE"
git cherry "origin/$BASE" "origin/pr/$PR"                          # « - » : commit déjà présent dans la base
git merge-tree --write-tree "origin/$BASE" "origin/pr/$PR" > "$OUT/merge"; echo "merge-tree: $?"   # 1 = conflit
git diff --stat "origin/$BASE" "$(head -1 "$OUT/merge")" | tail -1   # ce que la PR apporterait vraiment
gh pr diff "$PR" --name-only | wc -l                               # ce que GitHub affiche
```

| Constat | Base inexploitable |
|---|---|
| `mergeable` = `CONFLICTING`, ou `merge-tree` sort en code 1 | conflit : à rebaser |
| lignes `-` dans `git cherry` | commits déjà intégrés (squash-merge dans la base, ou base changée) |
| diff effectif (`merge-tree`) nettement plus petit que le diff affiché, ou fichiers sans rapport avec le titre / les issues liées | historique étranger dans la PR : base reciblée |

Base inexploitable → **pas de gates** (le diff ne veut rien dire) : § 7 directement, et le body dit quoi faire — rebaser sur `<base>` (fichiers ou commits en trop cités), ou fermer la PR si le diff effectif est vide (déjà intégrée, obsolète). Event : rebase → `REQUEST_CHANGES` ; fermeture → `COMMENT` (fermer est une décision humaine). `mergeable` = `UNKNOWN` : GitHub calcule encore, relire dans une minute.

## 3. Worktree détaché

```bash
WT=".claude/worktrees/review-pr-$PR"
git worktree add --detach "$WT" "origin/pr/$PR"     # refs du § 2 ; jamais de branche : rien ne peut être poussé
cd "$WT"                                             # la suite, gates compris, dans le worktree
test -f packages/app/.env.local || bash scripts/setup-worktree.sh <index libre>
pnpm install --frozen-lockfile
```

`<index libre>` : même règle que l'étape 2 du mode pr ([SKILL.md](../SKILL.md)). La ref `refs/remotes/origin/pr/<n>` vient de `pull/<n>/head` : elle marche aussi pour une PR de fork et pour dependabot. Le `+` force sa mise à jour : sans lui, un rebase ou un force-push de la PR (réexécution du verdict, ou nettoyage de l'étape 9 sauté) fait rejeter le `fetch` entier, `$BASE` compris.

Nettoyage, à la fin et sur tout chemin d'arrêt (erreur comprise) :

```bash
# dans le worktree : arrêter le dev server démarré (kill du process sur le port de .env.local), puis
bash scripts/teardown-worktree.sh                    # stack docker + .env.local, no-op sans .env.local
cd - && git worktree remove --force "$WT" && git update-ref -d "refs/remotes/origin/pr/$PR"
rm -rf "$OUT"
```

## 4. URL de préversion

La préversion kontinuous est annoncée par `tokenbureau[bot]` dans un commentaire de la PR (« Deployment for commit <sha> ») :

```bash
DEPLOY=$(gh api "repos/SocialGouv/egapro/issues/$PR/comments" \
  --jq '[.[] | select(.user.login == "tokenbureau[bot]") | .body] | last // ""')
echo "$DEPLOY" | grep -q "$HEAD" && PREVIEW=$(echo "$DEPLOY" | grep -oE 'https://egapro-[a-z0-9-]+\.ovh\.fabrique\.social\.gouv\.fr' | head -1)
```

L'hôte de l'app commence par `egapro-` (les autres sont `api-suit-…`, `mailpit-…`, Grafana). Un déploiement d'un autre commit que `$HEAD` est périmé : pas de `PREVIEW`. La préversion de la base et la règle d'usage pour le rendu RGAA : [a11y.md](a11y.md) § 1 ; une base autre qu'`alpha` (`epic/<N>`) n'a pas de préversion → §1b sauté, critères de rendu en risque résiduel.

Fonctionnel et fidélité Figma : `PREVIEW` pour les écrans ouverts sans connexion ; les écrans derrière ProConnect, ou sans `PREVIEW`, sur le dev server local du worktree (`pnpm --filter app dev`) ; ni l'un ni l'autre → `degraded`. Les captures de [design-fidelity.md](design-fidelity.md) ne se téléversent pas par l'API : en mode verdict, le tableau mesuré vs Figma va dans le body, et les captures sont copiées hors du worktree avant le nettoyage, chemin cité dans le rapport chat.

## 5. CI

```bash
gh pr checks "$PR" --required --json name,bucket,workflow,link     # checks requis par la protection de branche
gh pr checks "$PR" --json name,bucket,workflow,link                # tous, pour le body
```

`bucket` : `pass` · `fail` · `pending` · `skipping` · `cancel`. Les checks requis (dont `ci.yaml` et « Test e2e », `AGENTS.md` § Outils) doivent être `pass` ou `skipping`. `a11y/rgaa` (`a11y-review.yaml`) est informatif, jamais bloquant : ses constats se lisent au § 6. Un check requis en `fail` : ouvre son run (`link`) et cite la ligne d'erreur utile, pas le log.

## 6. Retours existants

Threads non résolus : la requête GraphQL `reviewThreads` de [pr-comments.md](pr-comments.md) § 2, avec `PR_LIST="$PR"` ; elle sort aussi les commentaires de niveau PR et les corps de review (bots compris : iterion Revi, SonarCloud, `a11y-review.yaml`, tokenbureau à ignorer).

```bash
gh api --paginate "repos/SocialGouv/egapro/pulls/$PR/reviews" \
  --jq ".[] | select(.user.login == \"$ME\") | {state, commit_id, submitted_at, html_url}"
```

- Une review de `$ME` existe déjà sur `commit_id` = `$HEAD` → le dire et **ne pas republier** (PR suivante), sauf demande explicite.
- Un constat déjà soulevé (thread, bot) ne se répète pas en inline : il va dans `### Déjà signalé`, avec ton avis — d'accord (et s'il est bloquant, il compte comme tel au § 7) ou pas d'accord (et pourquoi).
- Un thread que le code actuel règle : le noter « réglé » dans `### Déjà signalé`, sans le résoudre.

## 7. Décision

| Event | Quand |
|---|---|
| `APPROVE` | **toutes** : gates global PASS (`MINOR` / `HARDENING NEEDED` permis, listés en nits) ; checks requis terminés et verts ; pas `CONFLICTING` ni base reciblée ; pas draft ; aucune `QUESTION MÉTIER` ouverte ; aucune gate `degraded` si le diff change l'UI ou le comportement ; `AUTHOR` ≠ `$ME` |
| `REQUEST_CHANGES` | **une seule suffit** : `verify` FAIL ; une gate NEEDS WORK / VULNERABLE / RETRY / REFACTO (accessibilité NEEDS WORK comprise) ; un check requis rouge ; `CONFLICTING` ou base reciblée à rebaser ; un constat bloquant, y compris confirmé depuis un thread existant |
| `COMMENT` | sinon : checks requis encore `pending` ; PR draft ; `QUESTION MÉTIER` ouverte (l'humain tranche, `AGENTS.md` § Décisions métier) ; gate `degraded` sur un diff UI / comportement ; `AUTHOR` = `$ME` (GitHub refuse APPROVE / REQUEST_CHANGES sur sa propre PR) ; recommandation qui relève d'un humain (« fermer cette PR, obsolète ») |

Priorité : `REQUEST_CHANGES` l'emporte sur `COMMENT` — sauf `AUTHOR` = `$ME`, toujours `COMMENT`. Dans le doute entre `APPROVE` et autre chose : pas `APPROVE`.

**Règles métier** : chaque règle que le diff introduit ou change (liste dans `AGENTS.md` § Décisions métier) doit être tranchée par le spec ou `packages/app/src/modules/domain/` — cite la source. Muet, ambigu ou contradictoire → constat `QUESTION MÉTIER` avec les options et leur conséquence concrète, jamais une décision du relecteur. Une hypothèse métier du code absente de la section « Hypothèses à valider » du body = constat.

**Body vs diff** : chaque affirmation de la section « Vérification » (ou équivalente) du body doit se retrouver dans le code ou les tests ; une affirmation que le diff ne soutient pas est un constat.

## 8. Rédaction

Body, en français, sections vides omises :

```markdown
Revue : ✅ approuvée | ⚠️ commentaires | ❌ modifications demandées — <raison en une ligne>

| Gate | Verdict |
|---|---|
| verify | PASS |
| structure | PASS |
| sécurité | SECURE |
| accessibilité | MINOR |
| fidélité Figma | skip — pas d'UI |
| fonctionnel | PASS |
| CI (requis) | verte |

### Bloquant
- `path/file.ts:42` — <constat> → <correctif> (source : <convention / section du spec / fichier domain>)

### À corriger
### Mineur / nits
### Questions métier
- QUESTION MÉTIER — <question> : option A → <conséquence> ; option B → <conséquence>

### Risques résiduels
- <critères RGAA de rendu non mesurés, écrans non rendus, gate degraded et ce qui n'a pas été vérifié>

### Déjà signalé
- <lien du thread ou du bot> — d'accord / pas d'accord : <raison> · réglé
```

Base inexploitable (§ 2) : le tableau des gates est remplacé par le constat de base et l'action attendue (rebase sur `<base>`, ou fermeture si obsolète).

**Inline** : un commentaire par constat dont la ligne est **dans un hunk** de la PR, côté nouveau (`RIGHT`) ; `line` = la ligne, `start_line` en plus pour une plage. Lignes commentables :

```bash
gh pr diff "$PR" | awk '
  /^diff --git /{f=""; next}
  /^\+\+\+ b\//{f=substr($0,7); next}
  /^@@ /{split($3,a,","); n=substr(a[1],2)+0; next}
  f!="" && /^[ +]/{print f":"n; n++}
' > "$OUT/commentable.txt"                  # path:ligne, lignes « - » exclues
```

Un constat hors hunk (ou sur une ligne supprimée) va dans le body avec son `fichier:ligne`, jamais perdu. Chaque inline commence par `**Bloquant**`, `**À corriger**`, `Mineur :` ou `Nit :`, puis le constat, le correctif et sa source. Court, factuel, sans formule.

Interdits dans tout texte publié (`AGENTS.md` § Hygiène git) : mention d'un outil d'IA, d'un modèle ou d'un agent, lien de session, secret, PII, infra interne, log brut.

## 9. Filtre anti-secret

Le body **et chaque** inline passent le filtre d'`AGENTS.md` § Hygiène git (comme [pr-comments.md](pr-comments.md) § 4), puis une relecture à la main. Un match → ne rien publier, corriger le texte.

## 10. Publication

`$OUT/comments.json` : tableau `[{path, line, body}]`, `start_line` en plus pour une plage, chaque `path:line` (et `path:start_line`) présent dans `commentable.txt`.

```bash
jq -n --arg commit "$HEAD" --arg event "$EVENT" --rawfile body "$OUT/body.md" --slurpfile c "$OUT/comments.json" \
  '{commit_id: $commit, event: $event, body: $body,
    comments: [$c[0][] | {path, line, side: "RIGHT", body}
               + (if .start_line then {start_line, start_side: "RIGHT"} else {} end)]}' > "$OUT/review.json"

test "$(gh pr view "$PR" --json headRefOid -q .headRefOid)" = "$HEAD" || { echo "HEAD MOVED — reprendre à l'étape 3" >&2; exit 1; }   # bougé → la commande échoue, rien n'est publié
REVIEW_ID=$(gh api "repos/SocialGouv/egapro/pulls/$PR/reviews" --input "$OUT/review.json" -q .id)
```

Jamais sans `commit_id` : la review porterait sur un head que tu n'as pas relu. Un refus ne crée rien : on corrige et on relance, sans doublon. `422` (« line could not be resolved », « must be part of the diff ») → le commentaire fautif passe dans le body avec son `fichier:ligne` (si l'erreur ne le nomme pas : tous les inline), puis on relance — jamais un constat supprimé.

## 11. Contrôle

```bash
gh api "repos/SocialGouv/egapro/pulls/$PR/reviews/$REVIEW_ID" -q '{state, commit_id, html_url}'
```

`state` attendu : `APPROVED` · `CHANGES_REQUESTED` · `COMMENTED`, `commit_id` = `$HEAD` (par l'id : la liste des reviews est paginée, son dernier élément n'est pas forcément le tien). Écart → le dire dans le rapport, ne pas republier en aveugle.

## 12. Rapport (chat), par PR

```
## Review verdict: #<n> — APPROVE | REQUEST_CHANGES | COMMENT

<html_url de la review>  ·  Base: origin/<base>  ·  Head: <sha court>  ·  Auteur: <login>

| Gate | Verdict | Constats |
|---|---|---|
| … même tableau que le mode gates … |
| CI (requis) | verte / rouge (<check>) / en cours | — |

Constats : bloquants <a> · à corriger <b> · mineurs <c> · questions métier <d> · déjà signalés <e> (dont <f> en body faute de hunk)
Worktree : nettoyé  ·  Captures : <chemin ou —>
```
