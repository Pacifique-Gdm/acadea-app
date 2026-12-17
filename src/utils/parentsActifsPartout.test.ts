// Lot A (17/12/2026, décision de Pacifique) : règle de l'Accueil PARTOUT pour « Parents actifs ».
// Un parent compte si sa fiche n'est pas « inactive » (compte désactivé) ET s'il a au moins un élève actif lié,
// une seule fois par compte. Avec les mêmes données, l'Accueil, la Coordination et la fenêtre Parents / Tuteurs
// donnent le MÊME nombre actif.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ParentProfile, School, SchoolYear, Student } from "../types";
import { ParentsDirectoryDrawer } from "../components/parents/ParentsDirectoryDrawer";
import { activeParentCount } from "./dashboardPopulationStats";

const SCHOOL = "ecole-a";
const YEAR = "annee-a";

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
    student("e5", "enfants-archives", "ARCHIVED"),
    student("e6", "enfants-archives", "ARCHIVED"),
    student("e7", "compte-desactive"),
    student("e8", "double-a"),
    student("e9", "double-b"),
  ],
};
/** normal-1, normal-2, normal-3, et le compte rattaché deux fois (une fois). */
export const EXPECTED_ACTIVE_PARENTS = 4;

describe("Parents actifs : même règle partout", () => {
  it("Accueil de l'école : règle unique", () => {
    expect(activeParentCount(parentsCases.parents, parentsCases.students)).toBe(EXPECTED_ACTIVE_PARENTS);
  });

  it("fenêtre Parents / Tuteurs : « 8 au total, dont 4 actifs »", () => {
    const html = renderToStaticMarkup(createElement(ParentsDirectoryDrawer, {
      parents: parentsCases.parents,
      students: parentsCases.students,
      school: { id: SCHOOL, name: "École A" } as School,
      year: { id: YEAR, schoolId: SCHOOL, name: "2026-2027", status: "active" } as SchoolYear,
      schoolId: SCHOOL,
      schoolYearId: YEAR,
    }));
    expect(html).toContain(`8 au total, dont ${EXPECTED_ACTIVE_PARENTS} actifs`);
    expect(html).not.toContain("avec un enfant actif");
  });
});
