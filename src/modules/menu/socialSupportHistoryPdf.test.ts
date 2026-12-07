// 07/12/2026 : PDF de l'onglet « Historique » des Cas sociaux, présenté comme celui des Bénéficiaires.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { historyPdfHeading } from "./socialSupportRows";

const none = ["Établissement", "Recherche", "Classe", "Frais", "Motif", "Statut", "Opération"].map((label) => ({ label, value: "" }));

describe("PDF de l'Historique des prises en charge", () => {
  it("toutes les années : le PDF le dit, ne nomme aucune année et n'écrit aucun filtre non choisi", () => {
    const heading = historyPdfHeading({ schoolName: "Complexe scolaire Les Bambins", yearName: null, filters: none });
    expect(heading).toEqual({
      title: "Historique des prises en charge",
      subtitle: "Toutes les années scolaires",
      filename: "Historique-prises-en-charge-Complexe-scolaire-Les-Bambins-toutes-les-années.pdf",
    });
    expect(heading.subtitle + heading.filename).not.toMatch(/\d{4}/);
  });

  it("une année choisie : son nom sous le titre et dans le nom du fichier, puis seulement les filtres choisis", () => {
    const heading = historyPdfHeading({ schoolName: "C.S. Bon/Berger", yearName: "2025-2026", filters: [...none, { label: "Classe", value: "5ème Primaire" }, { label: "Opération", value: "Annulation" }] });
    expect(heading.subtitle).toBe("Année scolaire 2025-2026 · Classe : 5ème Primaire · Opération : Annulation");
    expect(heading.filename).toBe("Historique-prises-en-charge-C.S.-Bon-Berger-2025-2026.pdf");
  });

  it("année choisie mais introuvable : jamais « toutes les années »", () => {
    const heading = historyPdfHeading({ schoolName: "École", yearName: "", filters: none });
    expect(heading).toMatchObject({ subtitle: "", filename: "Historique-prises-en-charge-École.pdf" });
  });

  it("l'écran donne au PDF l'année de son filtre et la date sans les secondes", () => {
    const drawer = readFileSync(new URL("./SocialSupportDrawer.tsx", import.meta.url), "utf8");
    const exportPdf = drawer.slice(drawer.indexOf("async function exportPdf()"), drawer.indexOf("sections: [", drawer.indexOf("async function exportPdf()")));
    expect(exportPdf).toContain('yearName: filterYear ? years.find((y) => y.id === filterYear)?.name ?? "" : null');
    expect(exportPdf).toContain("generatedAtLabel: formatDateAtHour(new Date()),");
    expect(exportPdf).not.toContain("prises-en-charge-${tab}");
    expect(exportPdf).not.toContain('"Toutes"');
  });
});
