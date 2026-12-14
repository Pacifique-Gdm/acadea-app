import type { PedagogicalAssignment, StudyTeacher, TeacherAvailability } from "./studyTypes";

/**
 * 14/12/2026 (Lot B Directeurs et Conseillers) : enseignants comptés sur l'Accueil.
 *
 * Règle unique des sections : `sectionScope` vide = le compte couvre toute l'école (tous les enseignants) ;
 * sinon seulement les enseignants de ses sections : section de l'enseignant dans le périmètre (déjà vérifiée
 * par `useStudyData`) ou au moins un cours dans une classe de ses sections. Un enseignant sans section et
 * sans cours reste visible dans l'onglet Enseignants (pour l'affecter) mais n'est pas compté sur l'Accueil.
 * Les indisponibilités et jours de repos ne comptent que ces enseignants-là.
 */
export function dashboardScopedTeachers(input: { sectionScope?: readonly string[]; teachers: StudyTeacher[]; assignments: PedagogicalAssignment[] }): StudyTeacher[] {
  if (!input.sectionScope?.length) return input.teachers;
  const withCourse = new Set(input.assignments.filter((item) => item.active !== false).map((item) => item.teacherId));
  return input.teachers.filter((teacher) => Boolean(teacher.sectionIds?.length || teacher.section) || withCourse.has(teacher.id));
}

export function dashboardScopedAvailabilities(teachers: StudyTeacher[], availabilities: TeacherAvailability[]): TeacherAvailability[] {
  const ids = new Set(teachers.map((teacher) => teacher.id));
  return availabilities.filter((item) => ids.has(item.teacherId));
}

export const NO_TEACHER_IN_SECTION = "Aucun enseignant dans votre section";
