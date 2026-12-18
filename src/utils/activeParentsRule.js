// Règle unique « Parents actifs » (décision de Pacifique, 17/12/2026), lue par l'écran ET par le serveur
// (api/manage-coordination.js, action « active-parent-counts ») : un parent compte si sa fiche n'est pas
// « inactive » (compte désactivé) ET s'il a au moins un élève actif lié (par la fiche de l'élève ou par la
// liste d'élèves du parent), une seule fois par compte (userId, sinon identifiant de la fiche).

/** Élève actif : ni supprimé, ni archivé (même règle que isArchivedStudent). */
export function isActiveStudentRecord(student) {
  return !student?.deletedAt && (student?.status ?? "ACTIVE") === "ACTIVE";
}

/** Parents rattachés à au moins un élève actif. */
export function parentsWithActiveStudent(parents, students) {
  const activeStudents = students.filter(isActiveStudentRecord);
  const activeStudentIds = new Set(activeStudents.map((student) => student.id));
  const linkedParentIds = new Set(activeStudents.map((student) => student.parentId).filter(Boolean));
  return parents.filter((parent) => linkedParentIds.has(parent.id)
    || (Array.isArray(parent.studentIds) ? parent.studentIds : []).some((studentId) => activeStudentIds.has(studentId)));
}

/** Comptes distincts parmi les fiches non « inactive ». */
export function uniqueActiveParentCount(parents) {
  const identities = new Set();
  parents.filter((parent) => parent.status !== "inactive").forEach((parent) => {
    const identity = (typeof parent.userId === "string" ? parent.userId.trim() : "") || parent.id;
    if (identity) identities.add(identity);
  });
  return identities.size;
}

export function activeParentCount(parents, students) {
  return uniqueActiveParentCount(parentsWithActiveStudent(parents, students));
}

export const ACTIVE_PARENT_SECTIONS = ["Maternelle", "Primaire", "CTEB", "Secondaire"];

/**
 * Nombres seulement (jamais un nom) : toute l'école (`all`) et chaque section, comme le filtre « Section »
 * de l'Accueil (la section d'un élève vient du nom de sa classe).
 */
export function activeParentCountsBySection(parents, students, sectionOf) {
  const counts = { all: activeParentCount(parents, students) };
  for (const section of ACTIVE_PARENT_SECTIONS) {
    counts[section] = activeParentCount(parents, students.filter((student) => sectionOf(student.className) === section));
  }
  return counts;
}
