// Lot 2 (Direction des études) : fonction affichée d'un compte study_director.
// Le rôle technique reste study_director.
// Un compte sans fonction enregistrée reste un « Directeur des études » (01/12/2026 : affichage seulement,
// la partie « fonction obligatoire » a été retirée par Pacifique).
import type { AppUser } from "../types";

export const STUDY_FUNCTION_LABELS = {
  director_of_studies: "Directeur des études",
  prefect_of_studies: "Préfet d'études",
  primary_director: "Directeur primaire",
  nursery_director: "Directrice maternelle",
} as const;

export type StudyFunction = keyof typeof STUDY_FUNCTION_LABELS;

/** Vrai si la valeur est une des quatre fonctions connues. */
export function isStudyFunction(value: unknown): value is StudyFunction {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(STUDY_FUNCTION_LABELS, value);
}

/** Libellé de la fonction pour un compte de la direction des études ; undefined pour tout autre rôle. */
export function studyFunctionLabel(user: Pick<AppUser, "role"> & { studyFunction?: string }): string | undefined {
  if (user.role !== "study_director") return undefined;
  return isStudyFunction(user.studyFunction) ? STUDY_FUNCTION_LABELS[user.studyFunction] : STUDY_FUNCTION_LABELS.director_of_studies;
}
