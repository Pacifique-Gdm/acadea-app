/** Onglet « Enfants » (parent et personnel) : l'étiquette « X % payé » a la couleur de la barre, avec les mêmes seuils :
 * 100 % vert, dès 75 % vert clair, dès 50 % orange, en dessous rouge. */
export function childProgressBarTone(percent: number) {
  if (percent >= 100) return "bg-mint";
  if (percent >= 75) return "bg-lime-400";
  if (percent >= 50) return "bg-amber-400";
  return "bg-red-500";
}

/** Même famille de couleur que la barre, en fond pâle et texte foncé pour rester lisible. */
export function childProgressLabelTone(percent: number) {
  if (percent >= 100) return "bg-teal-100 text-teal-800";
  if (percent >= 75) return "bg-lime-100 text-lime-800";
  if (percent >= 50) return "bg-amber-100 text-amber-800";
  return "bg-red-100 text-red-700";
}
