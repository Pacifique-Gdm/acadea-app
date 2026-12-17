// Lot A (17/12/2026, décision de Pacifique) : règle de l'Accueil PARTOUT pour « Parents actifs ».
// Un parent compte si sa fiche n'est pas « inactive » (compte désactivé) ET s'il a au moins un élève actif lié,
// une seule fois par compte. Avec les mêmes données, l'Accueil, la Coordination et la fenêtre Parents / Tuteurs
// donnent le MÊME nombre actif (Coordination : src/api/manageCoordinationActiveParentCounts.test.ts).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { School, SchoolYear } from "../types";
import { ParentsDirectoryDrawer } from "../components/parents/ParentsDirectoryDrawer";
import { activeParentCount } from "./dashboardPopulationStats";
import { EXPECTED_ACTIVE_PARENTS, parentsCases, SCHOOL, YEAR } from "./parentsActifsCas";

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
