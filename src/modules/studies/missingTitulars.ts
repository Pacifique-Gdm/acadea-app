import { createClassSectionResolver } from "../../utils/classSection.js";
import { resolveClassTitular } from "../../utils/classTitular.js";
import type { ClassTitular, PedagogicalAssignment, StudyClass, StudyTeacher } from "./studyTypes";

/** Données du portail, déjà limitées aux sections du compte. `sourceClasses` : les fiches « classe » enregistrées. */
export type TitularData = { classes: StudyClass[]; sourceClasses: StudyClass[]; teachers: StudyTeacher[]; assignments: PedagogicalAssignment[]; titulars: ClassTitular[] };

/** Classes ouvertes sans titulaire, avec la même règle que le serveur. Une classe sans fiche enregistrée ne peut pas en recevoir. */
export function classesWithoutTitular({ classes, sourceClasses, teachers, assignments, titulars }: TitularData) {
  const activeTeacherIds = new Set(teachers.filter((item) => item.status !== "inactive").map((item) => item.id));
  // Section CERTAINE, comme au serveur (jamais « Primaire » par défaut).
  const sectionOf = createClassSectionResolver({ classes: sourceClasses });
  const recorded = new Set(sourceClasses.map((item) => item.id));
  return classes.filter((item) => item.active !== false && recorded.has(item.id)).map((item) => ({ item, section: sectionOf(item) }))
    .filter(({ item, section }) => !resolveClassTitular({ schoolClass: item, section, titulars, assignments, activeTeacherIds }))
    .map(({ item, section }) => ({ id: item.id, name: item.name, section }));
}

export const missingTitularsTitle = (count: number) => count === 1 ? "1 classe sans titulaire" : `${count} classes sans titulaire`;
