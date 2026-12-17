// 17/12/2026 (lot C, décision de Pacifique) : dans beaucoup d'écoles il n'y a pas de conseiller.
// - Fiches de visite : Préfet d'études, Directeur des études, Directeur primaire, Directrice maternelle (leurs sections).
// - Notes de suivi (orientation) : Préfet d'études et Directeur des études seulement (leurs sections).
// Le serveur vérifie la même chose (api/_lib/advisors.js) : ceci ne sert qu'à montrer ou cacher les boutons.
// Un compte sans fonction enregistrée est un Directeur des études (même règle que partout).
type DirectionUser = { role?: string; studyFunction?: string };

const VISIT_FUNCTIONS = ["prefect_of_studies", "director_of_studies", "primary_director", "nursery_director"];
const NOTE_FUNCTIONS = ["prefect_of_studies", "director_of_studies"];
const directionFunction = (user: DirectionUser) => user.studyFunction?.trim() || "director_of_studies";

/** Vrai si ce compte de la Direction peut écrire des fiches de visite. */
export function directionWritesVisits(user: DirectionUser) {
  return user.role === "study_director" && VISIT_FUNCTIONS.includes(directionFunction(user));
}

/** Vrai si ce compte de la Direction peut écrire des notes de suivi (orientation). */
export function directionWritesNotes(user: DirectionUser) {
  return user.role === "study_director" && NOTE_FUNCTIONS.includes(directionFunction(user));
}
