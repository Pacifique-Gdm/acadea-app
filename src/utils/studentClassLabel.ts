import type { SchoolClass, SchoolClassRecord, Student } from "../types";
import { formatOperationalStudentClassName, resolveStudentSubclass } from "../services/schoolSubclasses";
import { canonicalSchoolOption, schoolOptionDisplayName } from "./schoolOptions";
import { getClassSection } from "./studentClasses";
import { compareStudentsAlphabetically } from "./studentSearch.js";

// Demande de Pacifique (30/12/2026) : partout, une seule colonne « Classe » et un seul calcul.
// « 1ère Sciences », « 3ème Commerciale et Gestion », « 7ème CTEB A », « 1ère Sciences A », « 8ème CTEB » ;
// option manquante : « 1ère Humanité », sans tiret ni vide. Aucun écran, PDF ou export n'écrit sa propre règle.
type StudentClassFields = Pick<Student, "className"> & Partial<Pick<Student, "schoolId" | "schoolYearId" | "classId" | "subClassId" | "classOptionKey" | "option">>;
/** Un élève, une fiche en attente ou une ligne de liste : le nom de classe y est un simple texte. */
type LabelFields = Partial<Record<"className" | "schoolId" | "schoolYearId" | "classId" | "subClassId" | "classOptionKey" | "option", string>>;
type SchoolLabels = { schoolOptionDisplayNames?: Record<string, string> };

function shownOption(student: StudentClassFields, school: SchoolLabels) {
  const option = student.option?.trim();
  return option ? schoolOptionDisplayName(school, option) : undefined;
}

function classReference(student: StudentClassFields) {
  return { ...student, schoolId: student.schoolId ?? "", schoolYearId: student.schoolYearId ?? "" };
}

export function studentClassLabel(fields: LabelFields, school: SchoolLabels = {}, classes: readonly SchoolClassRecord[] = []) {
  if (!fields.className) return "";
  const student = fields as StudentClassFields;
  return formatOperationalStudentClassName({ ...classReference(student), option: shownOption(student, school) }, classes);
}

/** Clé pour REGROUPER ou FILTRER par classe et option (sans la sous-classe) : jamais le nom affiché, qui ne sert qu'à être lu.
 *  Deux options différentes qui porteraient le même nom ne sont donc jamais mélangées. */
export function classGroupKey(student: { className?: string; option?: string }) {
  const className = student.className ?? "";
  const option = getClassSection(className as SchoolClass) === "Secondaire" ? canonicalSchoolOption(student.option ?? "") : "";
  return option ? `${className}::${option}` : className;
}

/** Nom de classe déjà enregistré en toutes lettres (sanctions, décisions) : « 3ème Humanité Sciences » se lit « 3ème Sciences ».
 *  La donnée enregistrée ne change pas. */
export function savedClassLabel(className?: string) {
  const label = (className ?? "").trim();
  return label.replace(/^(\d+\s*(?:ère|ere|ème|eme|e))\s+Humanit[ée]s?\s+(?=\S)/i, "$1 ");
}

const CLASS_ORDER: SchoolClass[] = [
  "Maternelle 1", "Maternelle 2", "Maternelle 3",
  "1ère Primaire", "2ème Primaire", "3ème Primaire", "4ème Primaire", "5ème Primaire", "6ème Primaire",
  "7ème CTEB", "8ème CTEB",
  "1ère Humanité", "2ème Humanité", "3ème Humanité", "4ème Humanité",
];
const french = new Intl.Collator("fr", { numeric: true, sensitivity: "base" });

/** Ordre commun des PDF classés par classe : niveau, option, sous-classe, puis nom de l'élève (ordre alphabétique français). */
export function sortByStudentClass<T>(
  rows: readonly T[],
  studentOf: (row: T) => StudentClassFields & Pick<Student, "id" | "nom" | "postnom" | "prenom">,
  school: SchoolLabels = {},
  classes: readonly SchoolClassRecord[] = [],
): T[] {
  return rows
    .map((row) => {
      const student = studentOf(row);
      const level = CLASS_ORDER.indexOf(student.className);
      return {
        row,
        student,
        level: level === -1 ? CLASS_ORDER.length : level,
        option: getClassSection(student.className) === "Secondaire" ? shownOption(student, school) ?? "" : "",
        subclass: resolveStudentSubclass(classes, classReference(student))?.subClassLabel?.trim() ?? "",
      };
    })
    .sort((first, second) => first.level - second.level
      || french.compare(first.student.className, second.student.className)
      || french.compare(first.option, second.option)
      || french.compare(first.subclass, second.subclass)
      || compareStudentsAlphabetically(first.student, second.student))
    .map(({ row }) => row);
}
