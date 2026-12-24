#!/usr/bin/env bash
# Mise en production d'Acadéa — procédure UNIQUE pour tous les agents (Claude Code, Codex) et les humains.
# Usage : bash scripts/release/ship-lot.sh <numéro de PR>
#
# Avant : dans la PR, lancer `node scripts/release/version-bump.mjs <correction|fonctionnalite|majeur> "Changement"`
# (numéro augmenté selon la règle + section ajoutée à CHANGELOG.md). Le contrôle GitHub « version-check » le vérifie.
#
# Étapes : contrôles GitHub tous verts → version et CHANGELOG vérifiés → fusion → construction de production
# (sans domaine) → 9 vérifications → mise en ligne (vercel promote) → 9 vérifications sur le site en ligne →
# journal → site d'essai mis à la même version (règle de paire). Arrêt (code 1) au moindre échec ; rien n'est mis en ligne avant les 9 vérifications réussies.
#
# Variables : ACADEA_DEPLOY_DIR = dossier de déploiement (clone propre de main, lié au projet Vercel acadea-app) ;
#             ACADEA_JOURNAL    = journal local facultatif (en plus de CHANGELOG.md, versionné).
set -u
PR="${1:-}"; REPO="Pacifique-Gdm/acadea-app"
DEPLOY="${ACADEA_DEPLOY_DIR:-C:/Users/Pacifique BILOMBI/Documents/AC-production-deploy}"
stop() { echo "ARRÊT : $1"; exit 1; }

# Contrôles de la PR (24/12/2026). GitHub compte un contrôle SAUTÉ comme réussi, et les contrôles lourds sont sautés
# sur une PR en brouillon. Donc : tout contrôle doit être « pass » (seul offline-staging-e2e, lancé à la demande, peut
# être « skipping »), et chaque contrôle obligatoire doit être présent. Vérifié aussi à la reprise d'une PR déjà fusionnée.
REQUIRED_CHECKS="application-and-functions authenticated-emulator-e2e offline-emulator-e2e firebase-rules version-check"
verify_checks() {
  local checks name
  checks=$(gh pr checks "$PR" --repo "$REPO" 2>&1); echo "$checks" | awk -F'\t' '{print "  " $1 ": " $2}'
  for name in $REQUIRED_CHECKS; do
    echo "$checks" | awk -F'\t' -v n="$name" '$1==n {seen=1; if ($2!="pass") bad=1} END {exit !(seen && !bad)}' \
      || stop "contrôle $name absent, sauté ou non vert"
  done
  echo "$checks" | awk -F'\t' '$2!="pass" && !($1=="offline-staging-e2e" && $2=="skipping") {bad=1} END {exit bad}' || stop "contrôle non vert ou sauté"
}
[ -n "$PR" ] || stop "numéro de PR manquant (bash scripts/release/ship-lot.sh <PR>)"
git -C "$DEPLOY" rev-parse --git-dir >/dev/null 2>&1 || stop "dossier de déploiement introuvable : $DEPLOY (variable ACADEA_DEPLOY_DIR)"

# Reprise : une PR déjà fusionnée dont la construction a échoué (réseau, ressources du poste) reprend à l'étape 4,
# seulement si sa fusion est exactement le dernier état de main (contrôles et version vérifiés avant la fusion).
PRSTATE=$(gh pr view "$PR" --repo "$REPO" --json state,mergeCommit --jq '.state + " " + (.mergeCommit.oid // "")') || stop "PR introuvable"
if [ "${PRSTATE%% *}" = "MERGED" ]; then
  SHA="${PRSTATE#* }"; git -C "$DEPLOY" fetch -q origin main || stop "récupération de main"
  [ -n "$SHA" ] && [ "$(git -C "$DEPLOY" rev-parse origin/main)" = "$SHA" ] || stop "PR déjà fusionnée, mais main a avancé depuis : mettre en ligne la PR suivante"
  NEWV=$(git -C "$DEPLOY" show "$SHA:package.json" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log(JSON.parse(d).version))')
  echo "  reprise : PR déjà fusionnée ($SHA, version $NEWV), étape 4"
  verify_checks
  RESUME=1
fi

if [ -z "${RESUME:-}" ]; then
# 1. PR sortie de brouillon, puis contrôles GitHub (dont version-check).
[ "$(gh pr view "$PR" --repo "$REPO" --json isDraft --jq .isDraft)" = "false" ] || stop "PR en brouillon : la sortir de brouillon, attendre les contrôles, puis relancer"
sleep 20
gh pr checks "$PR" --repo "$REPO" --watch --interval 30 >/dev/null 2>&1
verify_checks

# 2. Version et liste des changements de la PR (même règle que le contrôle GitHub).
BR=$(gh pr view "$PR" --repo "$REPO" --json headRefName --jq .headRefName) || stop "branche de la PR introuvable"
git -C "$DEPLOY" fetch -q origin main "$BR" || stop "récupération des branches"
NEWV=$(git -C "$DEPLOY" show "origin/$BR:package.json" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log(JSON.parse(d).version))')
BASEV=$(git -C "$DEPLOY" show origin/main:package.json | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log(JSON.parse(d).version))')
CHANGES=$(git -C "$DEPLOY" show "origin/$BR:CHANGELOG.md" 2>/dev/null) || stop "CHANGELOG.md absent de la PR"
VERDICT=$(cd "$DEPLOY" && git show "origin/$BR:scripts/release/versioning.mjs" > .release-versioning.tmp.mjs && printf '%s' "$CHANGES" | node --input-type=module -e '
  import { checkRelease } from "./.release-versioning.tmp.mjs";
  let changelog = ""; process.stdin.on("data", (c) => changelog += c).on("end", () => {
    const r = checkRelease({ baseVersion: process.argv[1], headVersion: process.argv[2], changelog });
    console.log(r.ok ? `OK ${r.type}` : `KO ${r.problems.join(" / ")}`); });' "$BASEV" "$NEWV"; rm -f .release-versioning.tmp.mjs)
case "$VERDICT" in OK*) echo "  version : $BASEV → $NEWV (${VERDICT#OK })";; *) stop "version ou CHANGELOG non conformes : ${VERDICT#KO }";; esac

# 3. Fusion.
state=$(gh pr view "$PR" --repo "$REPO" --json mergeable,mergeStateStatus --jq '.mergeable + " " + .mergeStateStatus'); echo "  fusion possible : $state"
[ "$state" = "MERGEABLE CLEAN" ] || stop "fusion non propre ($state) — mettre la branche à jour avec main puis relancer"
gh pr merge "$PR" --repo "$REPO" --merge >/dev/null 2>&1 || stop "fusion refusée"
SHA=$(gh pr view "$PR" --repo "$REPO" --json mergeCommit --jq .mergeCommit.oid); [ -n "$SHA" ] || stop "commit de fusion introuvable"
echo "  fusionnée : $SHA"
fi

# 4. Construction et vérifications AVANT la mise en ligne.
PREV=$(cd "$DEPLOY" && MSYS_NO_PATHCONV=1 timeout 90 vercel inspect acadea-app.vercel.app --scope pacifique-gdms-projects 2>&1 | awk '$1=="url"{print $2}')
# Sans l'adresse de la version en ligne, aucun retour arrière n'est possible : un nouvel essai, puis arrêt avant toute mise en ligne.
[ -n "$PREV" ] || { sleep 20; PREV=$(cd "$DEPLOY" && MSYS_NO_PATHCONV=1 timeout 90 vercel inspect acadea-app.vercel.app --scope pacifique-gdms-projects 2>&1 | awk '$1=="url"{print $2}'); }
[ -n "$PREV" ] || stop "version en ligne avant introuvable (réseau ?) : rien n'est mis en ligne ; relancer la mise en ligne plus tard"
echo "  version en ligne avant : $PREV"
git -C "$DEPLOY" fetch -q origin && git -C "$DEPLOY" merge -q --ff-only origin/main || stop "mise à jour du dossier de déploiement"
[ "$(git -C "$DEPLOY" rev-parse HEAD)" = "$SHA" ] || stop "main ne correspond pas à la fusion"
build=$(node "$DEPLOY/scripts/release/deploy-production-manual.cjs" "--cwd=$DEPLOY" 2>&1); out=$(echo "$build" | grep "^{\"status\"" | tail -1); echo "  construction : $out"
[ -n "$out" ] || { echo "  fin du message de la construction :"; echo "$build" | tail -15 | sed 's/^/    /'; }
URL=$(echo "$out" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{try{console.log(JSON.parse(d).url||"")}catch{console.log("")}})')
[ -n "$URL" ] || stop "construction échouée"
# La ligne de commande Vercel peut rendre la main avant la fin de la construction (24/11) : on attend « Ready »
# (15 minutes au plus) avant les vérifications. « Error » ou « Canceled » : arrêt, rien n'est mis en ligne.
for i in $(seq 1 30); do
  BUILD_STATE=$(cd "$DEPLOY" && MSYS_NO_PATHCONV=1 timeout 90 vercel inspect "$URL" --scope pacifique-gdms-projects 2>&1 | awk '$1=="status"{print $NF}')
  case "$BUILD_STATE" in Ready) break;; Error|Canceled) stop "construction $BUILD_STATE chez Vercel (rien n'est en ligne)";; esac
  sleep 30
done
[ "$BUILD_STATE" = "Ready" ] || stop "construction pas prête après 15 minutes (état : ${BUILD_STATE:-inconnu}) — rien n'est en ligne"
echo "  construction prête chez Vercel"
ACADEA_DEPLOY_DIR="$DEPLOY" bash "$DEPLOY/scripts/release/verify-production-build.sh" "$URL" "$SHA" || stop "vérification de la construction (rien n'est en ligne)"

# 5. Mise en ligne puis vérifications du site en ligne.
(cd "$DEPLOY" && timeout 180 vercel promote "$URL" --scope pacifique-gdms-projects --yes 2>&1 | tail -1)
ACADEA_DEPLOY_DIR="$DEPLOY" bash "$DEPLOY/scripts/release/verify-production-build.sh" https://acadea-app.vercel.app "$SHA" >/dev/null 2>&1 || sleep 30
ACADEA_DEPLOY_DIR="$DEPLOY" bash "$DEPLOY/scripts/release/verify-production-build.sh" https://acadea-app.vercel.app "$SHA" || stop "vérification du site en ligne : RETOUR ARRIÈRE = vercel promote $PREV --scope pacifique-gdms-projects --yes"
echo "EN LIGNE : Version $NEWV — $URL ($SHA) ; retour arrière : vercel promote $PREV --scope pacifique-gdms-projects --yes"

# 6. Journal local facultatif (la liste officielle est CHANGELOG.md, versionnée dans le dépôt).
if [ -n "${ACADEA_JOURNAL:-}" ]; then
  TITLE=$(gh pr view "$PR" --repo "$REPO" --json title --jq .title)
  { echo; echo "## Version $NEWV — $(date '+%d/%m/%Y %H:%M') — PR #$PR"; echo "- $TITLE"
    git -C "$DEPLOY" show "$SHA:CHANGELOG.md" | awk -v v="## [$NEWV]" 'index($0,v)==1{f=1;next} /^## \[/{f=0} f && /^- /{print "  " $0}'
    echo "- En ligne : $URL ($SHA) ; retour arrière : vercel promote $PREV --scope pacifique-gdms-projects --yes"; } >> "$ACADEA_JOURNAL"
  echo "  journal : version $NEWV notée"
fi

# 7. PASSATION.md (fichier local, non versionné) mis à jour automatiquement, puis copié à l'identique dans la sauvegarde.
#    Le bloc est placé juste avant le premier titre « ## ÉTAT AU » (sinon après la première ligne). Un échec ici
#    n'annule rien (la version est déjà en ligne) : un message demande la mise à jour à la main.
PASS="${ACADEA_PASSATION:-C:/Users/Pacifique BILOMBI/Documents/AC/PASSATION.md}"
PASS_SAVE="${ACADEA_PASSATION_SAUVEGARDE:-C:/Users/Pacifique BILOMBI/Documents/AC-sauvegardes-donnees/PASSATION.md}"
if [ -f "$PASS" ]; then
  TITLE=$(gh pr view "$PR" --repo "$REPO" --json title --jq .title 2>/dev/null)
  BLOCK=$({ echo "## MISE EN LIGNE $NEWV — $(date '+%d/%m/%Y %H:%M') (automatique, ship-lot.sh) — PR #$PR"
    echo "- $TITLE"
    git -C "$DEPLOY" show "$SHA:CHANGELOG.md" | awk -v v="## [$NEWV]" 'index($0,v)==1{f=1;next} /^## \[/{f=0} f && /^- /{print "  " $0}'
    echo "- En ligne : $URL (fusion $SHA), 9 vérifications avant et 9 après OK."
    echo "- Retour arrière : \`vercel promote $PREV --scope pacifique-gdms-projects --yes\`"; echo; })
  if printf '%s\n' "$BLOCK" | node -e '
    const fs = require("fs"); const f = process.argv[1]; let b = "";
    process.stdin.on("data", (c) => b += c).on("end", () => {
      const lines = fs.readFileSync(f, "utf8").split("\n");
      let i = lines.findIndex((l) => l.startsWith("## ÉTAT AU")); if (i < 0) i = 1;
      lines.splice(i, 0, ...b.replace(/\n+$/, "\n").split("\n"));
      fs.writeFileSync(f, lines.join("\n")); });' "$PASS" && cp "$PASS" "$PASS_SAVE" && cmp -s "$PASS" "$PASS_SAVE"; then
    echo "  PASSATION : version $NEWV notée (et copie de sauvegarde identique)"
  else
    echo "  ATTENTION : PASSATION non mise à jour automatiquement : la mettre à jour à la main (version $NEWV, retour arrière vers $PREV)"
  fi
else
  echo "  ATTENTION : PASSATION introuvable ($PASS) : la mettre à jour à la main"
fi

# 8. Site d'essai DE PAIRE (règle permanente de Pacifique, 23/12/2026) : acadea-staging.vercel.app est mis à la même
#    version que le vrai site, tout de suite après, sans attendre d'accord. Les données d'essai ne sont jamais touchées
#    et aucune règle de la base n'est envoyée. Un échec ici n'annule rien (le vrai site est déjà en ligne) : un message
#    demande la mise à jour à la main (bash scripts/release/sync-staging.sh <commit> <version>).
STAGING=$(ACADEA_DEPLOY_DIR="$DEPLOY" bash "$DEPLOY/scripts/release/sync-staging.sh" "$SHA" "$NEWV" 2>&1); echo "$STAGING" | sed 's/^/  /'
LIVE_PROD=$(curl -s --max-time 60 "https://acadea-app.vercel.app/version.json?t=$RANDOM" | grep -o '"appVersion": *"[^"]*"' | grep -o '[0-9][^"]*')
LIVE_STAGING=$(curl -s --max-time 60 "https://acadea-staging.vercel.app/version.json?t=$RANDOM" | grep -o '"appVersion": *"[^"]*"' | grep -o '[0-9][^"]*')
echo "DEUX SITES : vrai site ${LIVE_PROD:-?} ; site d'essai ${LIVE_STAGING:-?}"
echo "  retour arrière vrai site : vercel promote $PREV --scope pacifique-gdms-projects --yes"
echo "$STAGING" | grep -o "retour arrière : vercel alias set .*" | sed 's/^retour arrière :/  retour arrière site d'\''essai :/'
[ "$LIVE_STAGING" = "$NEWV" ] || echo "  ATTENTION : site d'essai pas à la même version : le mettre à jour à la main (règle de paire)"
