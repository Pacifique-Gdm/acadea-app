// 9/12/2026 (Pacifique) : initiales de la personne connectée, pour le rond de l'en-tête.
// « Marie KABILA » → « MK » ; un seul mot → sa première lettre ; nom vide → « A » (Acadéa).
// Première lettre du premier mot et du dernier mot (les mots sans lettre, comme « - », sont ignorés).
export function userInitials(name: string | undefined | null) {
  const words = String(name ?? "").trim().split(/\s+/).map((word) => word.match(/\p{L}/u)?.[0] ?? "").filter(Boolean);
  if (words.length === 0) return "A";
  const letters = words.length === 1 ? words[0] : `${words[0]}${words[words.length - 1]}`;
  return letters.toLocaleUpperCase("fr-FR");
}
