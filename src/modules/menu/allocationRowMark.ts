/**
 * Petit lot 1.53.5 (« Répartition des frais ») : un clic sur un montant ou sur une ligne colore toute la ligne, d'un bout
 * à l'autre, pour la suivre en faisant glisser le tableau. Plusieurs lignes peuvent être colorées ; un nouveau clic retire
 * la couleur. Les éléments cliquables gardent leur fonction : bouton du nom d'une rubrique, nom d'une ligne « ↳ » (qui
 * ouvre son détail), liens et champs. Aucun montant ne change : c'est de l'affichage seul.
 */
type MarkTarget = { closest(selector: string): MarkTarget | null; getAttribute(name: string): string | null; querySelector(selector: string): MarkTarget | null };

const INTERACTIVE = "button, a, input, select, textarea, label, summary";

/** Clé de la ligne à colorer pour ce clic, ou null si le clic doit garder sa fonction habituelle. */
export function markedRowKey(target: MarkTarget | null): string | null {
  if (!target || typeof target.closest !== "function" || target.closest(INTERACTIVE)) return null;
  const cell = target.closest("td"), row = cell?.closest("tr") ?? null;
  const key = row?.getAttribute("data-row-key");
  if (!cell || !row || !key) return null;
  // Ligne « ↳ » cliquable : son nom (1re cellule) ouvre toujours le détail.
  if (row.getAttribute("role") === "button" && row.querySelector("td") === cell) return null;
  return key;
}

/** Ajoute ou retire une ligne colorée (nouvel ensemble, l'ancien n'est pas modifié). */
export function toggleMarkedRow(current: ReadonlySet<string>, key: string): ReadonlySet<string> {
  const next = new Set(current);
  if (next.has(key)) next.delete(key); else next.add(key);
  return next;
}
