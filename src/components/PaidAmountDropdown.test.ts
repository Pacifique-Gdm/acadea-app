import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { arrearsFilterActive, arrearsFilterForCriterion } from "../utils/arrearsFilter";

const dropdown = readFileSync("src/components/PaidAmountDropdown.tsx", "utf8");
const control = readFileSync("src/modules/control/ControlModule.tsx", "utf8");
const coordination = readFileSync("src/modules/coordination/CoordinationControl.tsx", "utf8");

// Demande de Pacifique (16/12/2026) : la liste « Montant payé » commence à « Tous les frais ≥ »,
// sans « Tous les critères » ; rien de choisi = « Montant payé » affiché et aucun filtre.
describe("liste « Montant payé » du Contrôle", () => {
  it("ne propose plus « Tous les critères » et affiche « Montant payé » quand rien n'est choisi", () => {
    expect(dropdown).not.toContain("Tous les critères");
    expect(dropdown).toContain('{selected ?? "Montant payé"}');
  });

  it("commence à « Tous les frais ≥ » dans l'école et à la Coordination", () => {
    const options = control.slice(control.indexOf("const amountOptions = ["));
    expect(options.indexOf('label: "Tous les frais ≥"')).toBeGreaterThan(0);
    expect(options.indexOf('label: "Tous les frais ≥"')).toBeLessThan(options.indexOf('label: "Tous les frais <"'));
    const pagination = readFileSync("src/services/coordinationControlPagination.ts", "utf8");
    const coordinationOptions = pagination.slice(pagination.indexOf("export function buildCoordinationAmountOptions"));
    expect(coordinationOptions.indexOf("all-fees:gte")).toBeLessThan(coordinationOptions.indexOf("all-fees:lt"));
  });

  it("Réinitialiser remet le champ à vide, partout", () => {
    const reset = control.slice(control.indexOf("function resetControlFilters()"), control.indexOf("async function printFilteredStudents"));
    expect(reset).toContain('setAmountComparator("")');
    expect(coordination.match(/<ResetFiltersButton onClick=\{\(\) => \{ setClassKey\(""\); setAmountComparator\(""\)/g)).toHaveLength(1);
    expect(control).toContain('const [amountComparator, setAmountComparator] = useState("");');
    expect(coordination).toContain('const [amountComparator, setAmountComparator] = useState("");');
  });

  it("sans choix, la liste et le PDF ne filtrent rien", () => {
    expect(control).toContain('if (!deferredAmountComparator || deferredAmountComparator === "all" || !deferredAmountThreshold');
    expect(control).toContain('!amountComparator || amountComparator === "all" || !amountThreshold');
    expect(arrearsFilterActive(arrearsFilterForCriterion("", "100"))).toBe(false);
    expect(arrearsFilterActive(arrearsFilterForCriterion("", ""))).toBe(false);
  });
});
