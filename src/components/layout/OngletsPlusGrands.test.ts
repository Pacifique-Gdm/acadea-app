// 5/12/2026 — petit lot « Onglets plus grands » : onglets de 52 px, 8 px entre deux ; « KPI financier » devient
// « Indicateurs financiers » partout (écran et PDF, école et Coordination).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const styles = read("../../styles.css");
const desktop = styles.slice(styles.indexOf("@media screen and (min-width: 1024px)"));

describe("onglets plus grands et « Indicateurs financiers »", () => {
  it("8 px entre deux onglets, sur ordinateur seulement", () => {
    const grid = desktop.slice(desktop.indexOf(".mobile-bottom-navigation__grid {"));
    expect(grid.slice(0, grid.indexOf("}"))).toContain("gap: 0.5rem;");
    expect(desktop).toContain("padding: 0.625rem 0.875rem;");
    expect(desktop).toContain("line-height: 1.5rem;");
  });

  it("plus aucun « KPI financier » affiché : écran école et Coordination, chargement, PDF", () => {
    for (const path of [
      "../../modules/dashboard/Dashboard.tsx",
      "../../modules/coordination/CoordinationDashboard.tsx",
      "../../modules/coordination/coordinationDashboardPdf.ts",
      "../../utils/dashboardPdf.ts",
      "../ui/Skeleton.tsx",
    ]) {
      const source = read(path);
      expect(source, path).not.toContain("KPI financier");
      expect(source, path).toContain("Indicateurs financiers");
    }
  });
});
