# Process de release

> Comment une version part en production.

## En bref

Sur EGAPRO, **la branche `alpha` est la branche par défaut et le canal de livraison**. `master` est dormant (on n'y touche pas). Une release **alpha** n'est plus automatique : c'est un **geste manuel intentionnel**.

## Livrer une version (prod)

1. Les PR sont mergées sur `alpha` au fil de l'eau — **rien ne part en prod tout seul**.
2. Quand on décide de livrer, lancer le workflow **🔖 Prerelease (alpha)** (`release-alpha.yaml`) → onglet **Actions** → **Run workflow** (branche `alpha`).
3. `semantic-release` calcule le prochain tag `-alpha.N` et publie une prerelease GitHub. Le résumé du run indique la version publiée (ou « aucune release » s'il n'y a pas de commit `feat`/`fix` depuis le dernier tag).
4. Le tag déclenche automatiquement **`production.yaml`** (push tag `v*`) → déploiement en **production**. Le corps de la release porte les notes générées par semantic-release (voir « Preset conventional-commits »).

> ⚠️ Invariant : `release-alpha.yaml` crée la release avec le **token GitHub App** (token-bureau), pas `GITHUB_TOKEN`. Une release créée par `GITHUB_TOKEN` ne déclenche aucun workflow downstream → le déploiement prod s'arrêterait silencieusement.

## Env de test

`promote-test-env.yaml` (manuel) déploie une release **existante** sur un env de test persistant. Il ne crée pas de release.

Le workflow prend un tag (`release`) et une cible (`target` : `rgaa` ou `perf`), vérifie que le tag correspond bien à une release GitHub publiée, construit l'image `app:<tag>` **depuis le tag**, puis la déploie avec `deploy-via-github`. `KS_GIT_BRANCH=<target>-persist` pilote le nommage kontinuous — namespace `egapro-<target>-persist`, labels `kontinuous/ref` et exemption janitor (convention `*-persist`) — et `inlineSet: global.imageTag` force les pods sur le tag promu plutôt que sur le `persist-<sha>` calculé par défaut.

**Aucune branche git n'intervient** : `rgaa` et `perf` ne sont que des refs de nommage pour les préreleases. Le job `deploy` déclare l'URL de l'environnement, ce qui la propage dans `deployment_status.environment_url` — sans quoi l'audit Lighthouse, déclenché sur cet événement, ciblerait l'env de la branche du workflow (`alpha`) au lieu de l'env promu.

## Canal beta / master

`release.yml` (manuel, `workflow_dispatch`) gère le canal **beta** (préprod). `master` n'est ni dans son trigger ni dans son gate : aucune release stable n'est produite dans le flux courant.

### Preset conventional-commits

`.releaserc.cjs` utilise le preset `conventionalcommits` avec un `presetConfig.types` qui rend visibles, dans les notes générées par semantic-release, les types autrement cachés par le preset angular par défaut (`refactor`, `docs`, `perf`, `revert`), sous des sections françaises. Les types purement techniques (`chore`, `ci`, `build`, `style`, `test`) restent masqués. Le **déclenchement** des releases est inchangé : `@semantic-release/commit-analyzer` dérive le niveau de bump de ses `default-release-rules` (breaking→major, feat→minor, fix|perf|revert→patch), indépendantes du preset.
