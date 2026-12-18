// Jeu de données commun aux tests « Parents actifs : même nombre partout » (lot A, 17/12/2026) :
// Accueil, fenêtre Parents / Tuteurs et calcul du serveur pour la Coordination.
import type { ParentProfile, Student } from "../types";

export const SCHOOL = "ecole-a";
export const YEAR = "annee-a";

function student(id: string, parentId: string | undefined, status: Student["status"] = "ACTIVE"): Student {
  return { id, schoolId: SCHOOL, schoolYearId: YEAR, matricule: id, nom: `Nom ${id}`, postnom: "", prenom: "", sexe: "F", birthDate: "2015-01-01", className: "1ère Primaire", parentId, status } as Student;
}

function parent(id: string, userId: string, studentIds: string[], status: ParentProfile["status"] = "active"): ParentProfile {
  return { id, schoolId: SCHOOL, schoolYearId: YEAR, userId, fullName: `Parent ${id}`, phone: "", email: "", address: "", studentIds, status };
}

/** Jeu de données commun : chaque cas difficile une fois. */
export const parentsCases = {
  parents: [
    parent("normal-1", "uid-normal-1", ["e1"]),
    parent("normal-2", "uid-normal-2", ["e2", "e3"]),
    // Lié seulement par la liste d'élèves du parent (la fiche de l'élève ne le nomme pas).
    parent("normal-3", "uid-normal-3", ["e4"]),
    parent("sans-enfant", "uid-sans-enfant", []),
    parent("enfants-archives", "uid-archives", ["e5", "e6"]),
    parent("compte-desactive", "uid-desactive", ["e7"], "inactive"),
    // Le même compte rattaché deux fois (deux fiches, un seul compte) : compté une fois.
    parent("double-a", "uid-double", ["e8"]),
    parent("double-b", "uid-double", ["e9"]),
  ],
  students: [
    student("e1", "normal-1"),
    student("e2", "normal-2"),
    student("e3", "normal-2"),
    student("e4", undefined),
    student("e5", "enfants-archives", "TRANSFERRED"),
    student("e6", "enfants-archives", "TRANSFERRED"),
    student("e7", "compte-desactive"),
    student("e8", "double-a"),
    student("e9", "double-b"),
  ],
};
/** normal-1, normal-2, normal-3, et le compte rattaché deux fois (une fois). */
export const EXPECTED_ACTIVE_PARENTS = 4;
