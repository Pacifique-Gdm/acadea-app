import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { AppData } from "../types";
import { dashboardPdfGeneratedAt } from "./dashboardPdf";
import { feeRateLabelTone } from "./feeRateLabelTone";
import { PARENT_NO_CHILDREN_MESSAGE, PARENT_NO_CHILDREN_THIS_YEAR_MESSAGE, parentEmptyChildrenMessage } from "./parentWithoutChildren";
// 29/12/2026 (Pacifique) : un seul bouton « PDF » partagé (PdfButton), icône et mot « PDF », jamais « Télécharger ».

vi.mock("../firebase", () => ({ auth: undefined, db: undefined, storage: undefined }));
const read = (file: string) => readFileSync(file, "utf8").replace(/\r\n/g, "\n");

describe("petit lot d'affichage", () => {
  it.each([[0, "red"], [49, "red"], [50, "orange"], [79, "orange"], [80, "emerald"], [99, "emerald"], [100, "emerald"], [120, "emerald"]])("Accueil : à %i pour cent, l'étiquette du frais est de la couleur de la barre (%s)", (rate, color) => {
    expect(feeRateLabelTone(rate)).toMatch(new RegExp(`^bg-${color}-100 text-${color}-[789]00$`));
  });

  it("Accueil de l'école et de la Coordination : étiquette et barre suivent le même taux et les mêmes seuils", () => {
    for (const [file, bar] of [["src/modules/dashboard/Dashboard.tsx", "progressBarTone"], ["src/modules/coordination/CoordinationDashboard.tsx", "progressTone"]]) {
      const source = read(file);
      expect(source).toContain("${feeRateLabelTone(row.rate)}`}>{formatPercentFr(row.rate)}</span>");
      expect(source).toContain(`className={${bar}(row.rate)}`);
      expect(source).toMatch(/rate >= 100\) return "bg-emerald-700";\s+if \(rate >= 80\) return "bg-emerald-400";\s+if \(rate >= 50\) return "bg-orange-400";\s+return "bg-red-500";/);
    }
  });

  describe("Parent : page « Enfants » vide", () => {
    const parents = [{ id: "p" }] as AppData["parents"], students = [{ id: "e" }] as AppData["students"];
    it("enfants rattachés à une autre année : message de l'année", () => {
      expect(PARENT_NO_CHILDREN_THIS_YEAR_MESSAGE).toBe("Aucun enfant pour cette année scolaire.");
      expect(parentEmptyChildrenMessage({ parents, students }, 0, "p", false)).toBe(PARENT_NO_CHILDREN_THIS_YEAR_MESSAGE);
    });
    it("aucun enfant du tout : message du compte, comme avant", () => {
      expect(parentEmptyChildrenMessage({ parents, students: [] }, 0, "p", false)).toBe(PARENT_NO_CHILDREN_MESSAGE);
    });
    it("aucun message avec un enfant dans l'année, pendant un chargement ou après une erreur", () => {
      expect(parentEmptyChildrenMessage({ parents, students }, 1, "p", false)).toBe("");
      expect(parentEmptyChildrenMessage({ parents: [], students: [] }, 0, "p", false)).toBe("");
      expect(parentEmptyChildrenMessage({ parents, students }, 0, "p", true)).toBe("");
    });
  });

  it("Cas sociaux : au téléphone, la recherche seule puis les listes entières dans la barre commune (24/12/2026)", () => {
    expect(read("src/modules/menu/SocialSupportDrawer.tsx")).toMatch(/aria-label="Rechercher les décisions"[^]*?<ButtonBar phoneOnly className="col-span-3">[^]*?<PdfButton[^]*?aria-label="Filtres"(?:(?!<\/ButtonBar>)[^])*aria-label="Classe"(?:(?!<\/ButtonBar>)[^])*aria-label="Frais"(?:(?!<\/ButtonBar>)[^])*aria-label="Motif"/);
  });

  it("Tous les PDF : date de génération sans les secondes, en haut et en bas de page", () => {
    expect(dashboardPdfGeneratedAt(new Date(2026, 11, 7, 14, 23, 8))).toBe("07/12/2026 14:23");
    for (const file of ["src/utils/dashboardPdf.ts", "src/modules/coordination/coordinationDashboardPdf.ts"]) expect(read(file)).toContain("generatedAtLabel: dashboardPdfGeneratedAt(new Date()),");
    // Les autres PDF aussi : date sans les secondes, en haut et en bas de page.
    expect(read("src/utils/pdf.ts").match(/generatedAtLabel \?\? formatDateAtHour\(generatedAt\)/g)).toHaveLength(2);
  });
});
