/**
 * 07/12/2026 : filtres « École » et « Année scolaire » des onglets Élèves et Contrôle. « Toutes les écoles (12) » et
 * « Toutes mes écoles (12) » doivent se lire en entier sur téléphone :
 * - moins de 375 px : l'un sous l'autre, sur toute la largeur ;
 * - de 375 à 439 px : côte à côte, texte et marges un peu plus petits ;
 * - au-delà (tablette, ordinateur) : inchangé.
 */
export const SCOPE_FILTER_LABEL = "grid min-w-0 gap-1 max-[374px]:col-span-2";
export const SCOPE_FILTER_SELECT = "input min-w-0 w-full min-[375px]:max-[439px]:px-1 min-[375px]:max-[439px]:text-xs";
