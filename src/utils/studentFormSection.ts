import type { SchoolClassRecord, SchoolSection, Student } from "../types";
import { classSectionFromName, createClassSectionResolver, storedClassSection } from "./classSection.js";

/**
 * 14/12/2026 : section envoyée par la fiche élève. Plus de « Primaire » par défaut pour une classe au nom ambigu.
 * Nom certain (les 15 classes proposées) : même section qu'avant. Sinon la section enregistrée de la classe ou de
 * ses parentes, puis celle déjà enregistrée pour l'élève si sa classe ne change pas. Sinon rien n'est envoyé :
 * le serveur refuse avec un message clair.
 */
export function studentFormSection(form: Pick<Student, "className" | "classId" | "subClassId" | "classOptionKey">, classes: readonly SchoolClassRecord[],
  previous?: Pick<Student, "className" | "section">): SchoolSection | undefined {
  const named = classSectionFromName(form.className);
  if (named) return named;
  const resolve = createClassSectionResolver({ classes });
  for (const id of [form.subClassId, form.classOptionKey, form.classId]) {
    const section = id ? resolve(id) : undefined;
    if (section) return section;
  }
  return previous && previous.className === form.className ? storedClassSection(previous.section) : undefined;
}
