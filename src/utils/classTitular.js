import { operationalBaseClassId, operationalClassOptionKey } from "./studentYearTransition.js";

// Cotes par section (accord de Pacifique, 15/12/2026) : qui est le titulaire d'une classe ?
// 1. Le titulaire désigné aux affectations (`classTitulars`), s'il est encore actif.
// 2. Sinon, en Maternelle et au Primaire seulement : l'enseignant UNIQUE de la classe, d'office.
// 3. Sinon personne : le Directeur (de sa section) ou le Préfet valide à sa place (décision de Pacifique, choix B).
// Module partagé par l'application (carte de l'Accueil) et par le serveur (aucun accès à la base ici).
const SINGLE_TEACHER_SECTIONS = new Set(["Maternelle", "Primaire"]);
/** Maternelle et Primaire : titulaire d'office ; CTEB et Secondaire : tous les cours doivent être encodés. */
export const singleTeacherSection = (section) => SINGLE_TEACHER_SECTIONS.has(section);

/** Le cours (affectation) concerne-t-il cette classe ? Cours de la classe de base compris, selon l'option. */
export function assignmentCoversClass(assignment, schoolClass) {
  if (!assignment || assignment.active !== true || !schoolClass) return false;
  if (assignment.classId === schoolClass.id) return true;
  if (assignment.classId !== operationalBaseClassId(schoolClass)) return false;
  const targets = Array.isArray(assignment.targetOptionIds) ? assignment.targetOptionIds : [];
  return !targets.length || targets.includes(operationalClassOptionKey(schoolClass) ?? schoolClass.id);
}

/** Calcul pur. `activeTeacherIds` : enseignants actifs de l'école et de l'année. */
export function resolveClassTitular({ schoolClass, section, titulars, assignments, activeTeacherIds }) {
  const named = titulars.find((item) => item.active === true && item.classId === schoolClass.id && activeTeacherIds.has(item.teacherId));
  if (named) return { teacherId: named.teacherId, designated: true };
  if (!singleTeacherSection(section)) return undefined;
  const teacherIds = [...new Set(assignments.filter((item) => assignmentCoversClass(item, schoolClass)).map((item) => item.teacherId))].filter((id) => activeTeacherIds.has(id));
  return teacherIds.length === 1 ? { teacherId: teacherIds[0], designated: false } : undefined;
}
