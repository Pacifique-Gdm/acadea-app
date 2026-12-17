import type { AppUser, ParentProfile, Student } from "../types";
import { isArchivedPersonnel } from "../services/personnel";
import { isArchivedStudent } from "./studentUtils";

const DASHBOARD_ROLES = ["school_admin", "cashier", "discipline_director"] as const;
type DashboardRole = typeof DASHBOARD_ROLES[number];

export function uniqueActiveParentCount(parents: readonly ParentProfile[]) {
  const identities = new Set<string>();
  parents.filter((parent) => parent.status !== "inactive").forEach((parent) => {
    const identity = parent.userId?.trim() || parent.id;
    if (identity) identities.add(identity);
  });
  return identities.size;
}

/** Parents rattachés à au moins un élève actif (par la fiche de l'élève ou par la liste d'élèves du parent). */
export function parentsWithActiveStudent<P extends Pick<ParentProfile, "id" | "studentIds">>(
  parents: readonly P[],
  students: readonly Student[],
) {
  const activeStudents = students.filter((student) => !isArchivedStudent(student));
  const activeStudentIds = new Set(activeStudents.map((student) => student.id));
  const linkedParentIds = new Set(activeStudents.map((student) => student.parentId).filter(Boolean));
  return parents.filter((parent) => linkedParentIds.has(parent.id) || (parent.studentIds ?? []).some((studentId) => activeStudentIds.has(studentId)));
}

/**
 * Règle unique « Parents actifs » (décision de Pacifique, 17/12/2026), pour l'Accueil, la fenêtre Parents / Tuteurs,
 * la Coordination et les PDF : un parent compte si sa fiche n'est pas « inactive » (compte désactivé) ET s'il a au
 * moins un élève actif lié ; compté une seule fois par compte.
 */
export function activeParentCount(parents: readonly ParentProfile[], students: readonly Student[]) {
  return uniqueActiveParentCount(parentsWithActiveStudent(parents, students));
}

export function activeDashboardPersonnelCounts(users: readonly AppUser[], schoolId: string) {
  const counts: Record<DashboardRole, number> = { school_admin: 0, cashier: 0, discipline_director: 0 };
  const seen = new Set<string>();
  users.forEach((user) => {
    if (user.schoolId !== schoolId || !DASHBOARD_ROLES.includes(user.role as DashboardRole) || isArchivedPersonnel(user)) return;
    const identity = user.id.trim();
    if (!identity || seen.has(identity)) return;
    seen.add(identity);
    counts[user.role as DashboardRole] += 1;
  });
  return counts;
}
