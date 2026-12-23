#!/usr/bin/env bash
# Site d'essai DE PAIRE avec le vrai site — règle permanente de Pacifique (23/12/2026) :
# acadea-staging.vercel.app et acadea-app.vercel.app sont toujours à la même version.
# Appelé par ship-lot.sh juste après chaque mise en ligne ; peut aussi se lancer seul :
#   bash scripts/release/sync-staging.sh <commit de main> [version attendue]
#
# Ce que fait le script (aucune donnée de la base d'essai n'est touchée, aucune règle de la base n'est envoyée) :
#   1. dossier propre (worktree à part) placé sur le commit demandé ;
#   2. lien au projet Vercel « acadea-staging » (copie de Documents/AC/.vercel/project.json, contrôlée) ;
#   3. préversion construite chez Vercel (npm run build:staging, contrôle d'environnement « staging ») ;
#   4. contrôle du code envoyé : bonne version, et projectId "acadea-staging" uniquement ;
#   5. ancienne adresse notée pour le retour arrière, puis branchement de acadea-staging.vercel.app ;
#   6. lecture publique de version.json.
# Arrêt (code 1) au moindre doute : le site d'essai reste alors sur sa version d'avant.
# Ne jamais ajouter --debug aux commandes vercel : le secret de contournement de la protection s'afficherait.
set -u
SHA="${1:-}"; EXPECT="${2:-}"
SCOPE=pacifique-gdms-projects
DEPLOY="${ACADEA_DEPLOY_DIR:-C:/Users/Pacifique BILOMBI/Documents/AC-production-deploy}"
SDIR="${ACADEA_STAGING_DIR:-C:/Users/Pacifique BILOMBI/Documents/AC-staging-deploy}"
LINK="${ACADEA_STAGING_PROJECT_JSON:-C:/Users/Pacifique BILOMBI/Documents/AC/.vercel/project.json}"
export MSYS_NO_PATHCONV=1
stop() { echo "SITE D'ESSAI NON MIS À JOUR : $1 — il reste sur sa version d'avant ; le mettre à jour à la main (règle de paire)"; exit 1; }
[ -n "$SHA" ] || stop "commit manquant (bash scripts/release/sync-staging.sh <commit> [version])"

# 1. Dossier propre.
grep -Eq '"projectName": *"acadea-staging"' "$LINK" 2>/dev/null || stop "lien du projet d'essai introuvable ou faux ($LINK)"
if ! git -C "$SDIR" rev-parse --git-dir >/dev/null 2>&1; then
  git -C "$DEPLOY" fetch -q origin || stop "récupération de main"
  git -C "$DEPLOY" worktree add -q --detach "$SDIR" "$SHA" || stop "création du dossier $SDIR"
fi
git -C "$SDIR" fetch -q origin || stop "récupération de main"
git -C "$SDIR" checkout -q --detach "$SHA" || stop "commit $SHA introuvable"
git -C "$SDIR" clean -fdq -e .vercel
[ -z "$(git -C "$SDIR" status --short)" ] || stop "dossier du site d'essai pas propre"
V=$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).version)' "$SDIR/package.json")
[ -z "$EXPECT" ] || [ "$V" = "$EXPECT" ] || stop "version $V au lieu de $EXPECT"

# 2. Lien au projet d'essai.
mkdir -p "$SDIR/.vercel" && cp "$LINK" "$SDIR/.vercel/project.json" || stop "copie du lien du projet"
grep -Eq '"projectName": *"acadea-staging"' "$SDIR/.vercel/project.json" || stop "le dossier n'est pas lié au projet d'essai"

# 3. Ancienne adresse (retour arrière), puis préversion.
PREV=$(cd "$SDIR" && timeout 90 vercel alias ls --scope "$SCOPE" 2>/dev/null | grep "acadea-staging.vercel.app" | grep -o 'acadea-staging-[a-z0-9]*-pacifique-gdms-projects\.vercel\.app' | head -1)
[ -n "$PREV" ] || stop "ancienne adresse du site d'essai introuvable (réseau ?) : pas de retour arrière possible"
echo "  site d'essai avant : https://$PREV"
OUT=$(cd "$SDIR" && timeout 1200 vercel deploy --yes --scope "$SCOPE" 2>&1)
URL=$(echo "$OUT" | grep -o 'https://acadea-staging-[a-z0-9]*-pacifique-gdms-projects\.vercel\.app' | tail -1)
[ -n "$URL" ] || { echo "$OUT" | tail -15 | sed 's/^/    /'; stop "préversion non construite"; }
echo "$OUT" | grep -q "Deployment environment check OK (staging / acadea-staging)" && echo "  contrôle d'environnement : staging / acadea-staging"
for i in $(seq 1 30); do
  ST=$(cd "$SDIR" && timeout 90 vercel inspect "$URL" --scope "$SCOPE" 2>&1 | awk '$1=="status"{print $NF}')
  case "$ST" in Ready) break;; Error|Canceled) stop "construction $ST chez Vercel";; esac
  sleep 30
done
[ "$ST" = "Ready" ] || stop "préversion pas prête après 15 minutes"
echo "  préversion prête : $URL"

# 4. Contrôle du code envoyé.
D="${URL#https://}"; TMP=$(mktemp -d)
PV=$(cd "$SDIR" && timeout 90 vercel curl /version.json --deployment "$D" --scope "$SCOPE" --yes 2>/dev/null | grep -o '"appVersion": *"[^"]*"' | grep -o '[0-9][^"]*')
[ "$PV" = "$V" ] || { rm -rf "$TMP"; stop "la préversion annonce ${PV:-rien} au lieu de $V"; }
for js in $(cd "$SDIR" && timeout 90 vercel curl / --deployment "$D" --scope "$SCOPE" --yes 2>/dev/null | grep -o '/assets/[^"]*\.js' | sort -u); do
  (cd "$SDIR" && timeout 90 vercel curl "$js" --deployment "$D" --scope "$SCOPE" --yes 2>/dev/null) > "$TMP/$(basename "$js")"
done
IDS=$(cat "$TMP"/*.js 2>/dev/null | grep -o 'projectId:"[^"]*"' | sort -u | tr '\n' ' ')
rm -rf "$TMP"
[ "$IDS" = 'projectId:"acadea-staging" ' ] || stop "projet Firebase du code envoyé : ${IDS:-introuvable} (attendu : acadea-staging seul)"
echo "  code envoyé : version $V, projectId acadea-staging seul"

# 5. Branchement, puis 6. lecture publique.
(cd "$SDIR" && timeout 120 vercel alias set "$URL" acadea-staging.vercel.app --scope "$SCOPE" 2>&1 | tail -1)
for i in 1 2 3 4 5 6; do
  LIVE=$(curl -s --max-time 60 "https://acadea-staging.vercel.app/version.json?t=$RANDOM" | grep -o '"appVersion": *"[^"]*"' | grep -o '[0-9][^"]*')
  [ "$LIVE" = "$V" ] && break; sleep 20
done
[ "$LIVE" = "$V" ] || stop "acadea-staging.vercel.app annonce ${LIVE:-rien} au lieu de $V. RETOUR ARRIÈRE = vercel alias set https://$PREV acadea-staging.vercel.app --scope $SCOPE"
echo "SITE D'ESSAI : Version $V — $URL ; retour arrière : vercel alias set https://$PREV acadea-staging.vercel.app --scope $SCOPE"
