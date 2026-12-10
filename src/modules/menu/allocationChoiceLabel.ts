// Petit lot 2 (10/12/2026) : libellé « tout » de la seconde liste de la Répartition des frais.
// Sous 640 px, « Tous » / « Toutes » (à côté de « Frais » / « Classe ») pour ne plus être coupé en « Tou… ».
export function allAllocationChoiceLabel(kind: "fee" | "class", narrow: boolean) {
  if (kind === "fee") return narrow ? "Tous" : "Tous les frais";
  return narrow ? "Toutes" : "Toutes les classes";
}
