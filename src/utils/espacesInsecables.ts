/** Français : « : », « ; », « ? », « ! » et « » » ne commencent jamais une ligne.
 * L'espace placée devant (ou après « « ») devient insécable. Affichage seulement. */
export function espacesInsecables(texte: string): string {
  return texte.replace(/ (?=[:;?!»])/g, " ").replace(/« /g, "« ");
}
