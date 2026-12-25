// 24/12/2026 (Pacifique) : un tableau dont la carte porte déjà la classe en titre ne répète plus « Classe » ni « Option ».
// Seule exception : la carte mélange des sous-classes (A, B…), une petite colonne « Sous-classe » les distingue.
import type { SchoolClassRecord, Student } from "../types";

/** Sous-classe de chaque élève de la carte (« — » sans sous-classe) ; undefined si la carte ne mélange rien. */
export function mixedSubclassLabels(
  students: readonly Pick<Student, "id" | "schoolId" | "schoolYearId" | "subClassId">[],
  classes: readonly SchoolClassRecord[],
): Map<string, string> | undefined {
  // Une sous-classe fermée garde son nom ici : ses élèves restent affichés dans la carte de la classe entière.
  const labels = new Map(students.map((student) => [student.id, (student.subClassId
    && classes.find((item) => item.id === student.subClassId && item.schoolId === student.schoolId && item.schoolYearId === student.schoolYearId)?.subClassLabel?.trim()) || "—"]));
  return new Set(labels.values()).size > 1 ? labels : undefined;
}
