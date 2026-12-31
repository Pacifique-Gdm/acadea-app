import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync("src/modules/control/ControlModule.tsx", "utf8");

describe("recherche des élèves dans le Contrôle Administrateur et Caissier", () => {
  it("place la recherche avant « Réinitialiser » et le bouton PDF en dernier dans la barre partagée", () => {
    const searchInput = source.indexOf('aria-label="Rechercher un élève dans le contrôle"');
    const resetButton = source.indexOf("onClick={resetControlFilters}", searchInput);
    const exportButton = source.indexOf("onClick={() => void printFilteredStudents()}", resetButton);

    expect(searchInput).toBeGreaterThan(-1);
    expect(resetButton).toBeGreaterThan(searchInput);
    expect(exportButton).toBeGreaterThan(resetButton);
  });

  it("filtre et pagine uniquement les cartes visibles tout en conservant les lignes PDF complètes", () => {
    expect(source).toContain("filterControlStudentRows(rows, controlStudentSearch)");
    expect(source).toContain("!amountSearching && !filterArrearsError && paginatedControlRows.map(({ student, balance, progress, hasApplicableFees }) => (");
    // 30/12/2026 : ordre commun (sortByStudentClass) ; le PDF reçoit toujours TOUS les résultats, jamais une page.
    expect(source).toContain("controlPaymentsPdfSections(rows,");
    expect(source).toContain("sortByStudentClass(rows,");
    expect(source).not.toMatch(/(?:controlPaymentsPdfSections|sortByStudentClass)\((?:visibleRows|paginatedControlRows)/);
    expect(source).not.toContain("[...visibleRows].sort(");
    expect(source).not.toContain("[...paginatedControlRows].sort(");
  });

  it("affiche un état vide financier seulement après le calcul des arriérés", () => {
    expect(source).toContain("!amountSearching && !filterArrearsError && visibleRows.length === 0");
    expect(source).toContain("Aucun élève ne correspond aux filtres appliqués.");
  });
});
