// Lot 2 (Direction des études) : fonction affichée d'un compte study_director.
// Le rôle technique reste study_director.
// 01/12/2026 (maquette validée par Pacifique) : la fonction est obligatoire ; un compte qui n'en a pas
// affiche « Fonction à compléter » au lieu d'un « Directeur des études » deviné. Les droits ne changent pas.
import type { AppUser } from "../types";

export const STUDY_FUNCTION_LABELS = {
  director_of_studies: "Directeur des études",
  prefect_of_studies: "Préfet d'études",
  primary_director: "Directeur primaire",
  nursery_director: "Directrice maternelle",
} as const;

export type StudyFunction = keyof typeof STUDY_FUNCTION_LABELS;

/** Texte affiché pour un compte de la Direction des études sans fonction enregistrée. */
export const STUDY_FUNCTION_MISSING_LABEL = "Fonction à compléter";

/** Vrai si la valeur est une des quatre fonctions connues. */
export function isStudyFunction(value: unknown): value is StudyFunction {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(STUDY_FUNCTION_LABELS, value);
}

/** Libellé de la fonction pour un compte de la direction des études ; undefined pour tout autre rôle. */
export function studyFunctionLabel(user: Pick<AppUser, "role"> & { studyFunction?: string }): string | undefined {
  if (user.role !== "study_director") return undefined;
  return isStudyFunction(user.studyFunction) ? STUDY_FUNCTION_LABELS[user.studyFunction] : STUDY_FUNCTION_MISSING_LABEL;
}
