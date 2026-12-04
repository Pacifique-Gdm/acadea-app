/**
 * Pourcentage écrit à la française (consigne de Pacifique, 4/12/2026) : virgule décimale et espace insécable
 * avant « % », pour que « 30,0 % » ne soit jamais coupé en fin de ligne. `fractionDigits` fixe le nombre de
 * chiffres après la virgule (sinon : jusqu'à 2, sans zéros inutiles).
 */
export function formatPercentFr(value: number, fractionDigits?: number): string {
  const options = fractionDigits === undefined
    ? { maximumFractionDigits: 2 }
    : { minimumFractionDigits: fractionDigits, maximumFractionDigits: fractionDigits };
  return `${new Intl.NumberFormat("fr-FR", options).format(Number.isFinite(value) ? value : 0)}\u00a0%`;
}
