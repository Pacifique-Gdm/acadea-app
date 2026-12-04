import { toMoneyMinor } from "./money";

function minorOrNull(value: unknown) {
  if (typeof value !== "number") return null;
  try { return toMoneyMinor(value); } catch { return null; }
}

// Lot « Frais jamais baissés » : vrai seulement si deux montants valides montrent une baisse.
// Un ancien frais sans montant lisible n'est pas bloqué ici (le serveur fait le même choix).
export function isLowerFeeAmount(previousAmount: unknown, nextAmount: unknown) {
  const before = minorOrNull(previousAmount);
  const after = minorOrNull(nextAmount);
  return before !== null && after !== null && after < before;
}
