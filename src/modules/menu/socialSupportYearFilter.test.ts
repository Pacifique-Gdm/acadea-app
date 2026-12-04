import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SUPPORT_ACTIVE_YEAR, supportDecisionMatchesYear } from "./socialSupportYearFilter";

const schools = [{ id: "a", activeSchoolYearId: "a-2026" }, { id: "b", activeSchoolYearId: "b-2026" }, { id: "c", activeSchoolYearId: "" }];
const drawer = readFileSync(new URL("./SocialSupportDrawer.tsx", import.meta.url), "utf8");
const control = readFileSync(new URL("../coordination/CoordinationControl.tsx", import.meta.url), "utf8");
const controlPage = readFileSync(new URL("../coordination/useCoordinationControlPage.ts", import.meta.url), "utf8");

describe("Cas sociaux : année active par défaut", () => {
  it("l'année active retient, pour chaque école, les décisions de SON année active", () => {
    expect(supportDecisionMatchesYear({ schoolId: "a", schoolYearId: "a-2026" }, SUPPORT_ACTIVE_YEAR, schools)).toBe(true);
    expect(supportDecisionMatchesYear({ schoolId: "b", schoolYearId: "b-2026" }, SUPPORT_ACTIVE_YEAR, schools)).toBe(true);
    expect(supportDecisionMatchesYear({ schoolId: "a", schoolYearId: "a-2025" }, SUPPORT_ACTIVE_YEAR, schools)).toBe(false);
    expect(supportDecisionMatchesYear({ schoolId: "a", schoolYearId: "b-2026" }, SUPPORT_ACTIVE_YEAR, schools)).toBe(false);
    expect(supportDecisionMatchesYear({ schoolId: "c", schoolYearId: "" }, SUPPORT_ACTIVE_YEAR, schools)).toBe(false);
  });
  it("« Toutes les années » et une année précise fonctionnent comme avant", () => {
    expect(supportDecisionMatchesYear({ schoolId: "a", schoolYearId: "a-2025" }, "", schools)).toBe(true);
    expect(supportDecisionMatchesYear({ schoolId: "a", schoolYearId: "a-2025" }, "a-2025", schools)).toBe(true);
    expect(supportDecisionMatchesYear({ schoolId: "a", schoolYearId: "a-2026" }, "a-2025", schools)).toBe(false);
  });
  // 30/11/2026 (accord de l'utilisateur) : « Bénéficiaires » = toujours l'année active, sans choix ;
  // « Historique » = toutes les années par défaut, avec le filtre « Année scolaire » à cet endroit seulement.
  it("Bénéficiaires reste sur l'année active ; le choix d'année n'existe que dans Historique, « Toutes les années » par défaut", () => {
    expect(drawer).toContain('supportDecisionMatchesYear(d, tab === "Historique" ? filterYear : SUPPORT_ACTIVE_YEAR, scopedSchools)');
    expect(drawer).toContain('[filterYear, setFilterYear] = useState("")');
    expect(drawer).toContain('{tab === "Historique" && <option value="year">Par année scolaire</option>}');
    const start = drawer.indexOf('aria-label="Année scolaire"');
    expect(drawer.slice(start - 120, start)).toContain('{tab === "Historique" && <select');
    const list = drawer.slice(start, drawer.indexOf('aria-label="Classe"'));
    expect(list).toContain('<option value="">Toutes les années</option>');
    expect(list).not.toContain("SUPPORT_ACTIVE_YEAR");
  });
});

describe("Contrôle (Coordination) : jamais « Toutes les années »", () => {
  it("la liste des années ne propose plus « Toutes les années »", () => {
    const list = control.slice(control.indexOf('aria-label="Année scolaire"'), control.indexOf("</select>", control.indexOf('aria-label="Année scolaire"')));
    expect(list).not.toContain("Toutes les années");
    expect(list).toContain("COORDINATION_ACTIVE_YEAR");
  });
  it("une année vide revient d'elle-même à l'année active", () => {
    expect(controlPage).toContain("if (!selectedYearId) setSelectedYearId(COORDINATION_ACTIVE_YEAR);");
  });
});
