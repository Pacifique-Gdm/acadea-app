/** Jour écrit « 29/11/2026 » à partir de « 2026-11-29 ». Le texte est découpé, sans passer par un fuseau horaire :
 * le jour affiché est toujours celui qui est enregistré. Une valeur d'une autre forme reste telle quelle. */
export function formatFrenchDay(value: string): string {
  return String(value ?? "").replace(/^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/, "$3/$2/$1");
}
