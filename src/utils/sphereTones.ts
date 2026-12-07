/** Couleurs des sphères de l'Accueil (maquette validée par Pacifique le 7/12/2026) : lumière, couleur, bord.
 * Les mêmes à l'écran (clair et sombre) et dans le PDF. */
export const SPHERE_TONES = {
  bleu: ["#7fb2ff", "#2563eb", "#15358f"],
  vert: ["#6fdcae", "#0b8158", "#05492f"],
  violet: ["#c0a2ff", "#7c3aed", "#471a99"],
  orange: ["#ffbd80", "#c85409", "#7c2f05"],
  ciel: ["#a8e4ff", "#0f8ac4", "#07567f"],
  corail: ["#ffb3a0", "#d1452f", "#85210f"],
  turquoise: ["#7fe3da", "#0e7f7a", "#064846"],
  indigo: ["#a9b0ff", "#4f46e5", "#2b248f"],
  ambre: ["#f7d774", "#98690a", "#5c3c03"],
  rose: ["#f9a8d8", "#be2f82", "#74164c"],
  ardoise: ["#bac6d6", "#56657a", "#2c3747"],
} as const;

export type SphereTone = keyof typeof SPHERE_TONES;
