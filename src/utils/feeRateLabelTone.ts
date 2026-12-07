/** Accueil : l'étiquette « X % » d'un type de frais a la couleur de sa barre, avec les mêmes seuils (100, 80 et 50 %),
 * en fond pâle et texte foncé pour rester lisible. */
export function feeRateLabelTone(rate: number) {
  if (rate >= 100) return "bg-emerald-100 text-emerald-900";
  if (rate >= 80) return "bg-emerald-100 text-emerald-800";
  if (rate >= 50) return "bg-orange-100 text-orange-800";
  return "bg-red-100 text-red-700";
}
