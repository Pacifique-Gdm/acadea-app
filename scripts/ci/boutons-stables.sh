#!/usr/bin/env bash
# Essai des boutons (boutons-stables.yml) : téléphone, puis ordinateur avec ses vraies barres de défilement (réglage du navigateur).
# Les deux passent toujours ; le contrôle est rouge si l'un des deux l'est.
fin=0
for tailles in 320,390 1440; do
  ACADEA_STABLES_TAILLES=$tailles npx playwright test e2e/boutons-stables.local.spec.ts --workers=1 --retries=0 --output="test-results/essais-$tailles" || fin=1
done
exit $fin
