import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { pdfTable, relaxOverflowingFitTables, type PdfTableColumn } from "./pdf";

const pdfFitTable = <T,>(columns: PdfTableColumn<T>[], rows: T[], empty: string) => pdfTable(columns, rows, empty, { fitContent: true });

const read = (file: string) => readFileSync(join(__dirname, "..", file), "utf8");

describe("Mise en page des listes PDF (fitContent, 22/12/2026)", () => {
  it("aucun PDF d'argent ne reçoit la nouvelle mise en page tant que Pacifique n'a pas dit oui", () => {
    const moneyFiles = [
      "utils/reportPdf.ts", "utils/dashboardPdf.ts", "modules/coordination/coordinationDashboardPdf.ts", "utils/personnelPayrollPdf.ts",
      "utils/personnelPayrollHistoryExport.ts", "modules/control/ControlModule.tsx", "utils/controlArrearsPdf.ts", "modules/control/historicalArrearsPdf.ts",
      "modules/coordination/CoordinationControl.tsx", "modules/coordination/CoordinationStudentRecord.tsx", "modules/coordination/coordinationFinancialExports.ts",
      "modules/menu/SocialSupportDrawer.tsx", "modules/menu/FeeAllocationDrawer.tsx",
    ];
    for (const file of moneyFiles) expect(read(file), file).not.toMatch(/fitContent/);
    // pdf.ts (reçu, dépense, remboursement) n'active jamais l'option lui-même.
    expect(read("utils/pdf.ts")).not.toMatch(/fitContent: true/);
    // Menu Coordination : seulement personnel, années, historique ; jamais frais ni finances.
    const menu = read("modules/coordination/CoordinationMenu.tsx").split("\n");
    const fitLines = menu.filter((line) => line.includes("fitContent: true"));
    expect(fitLines).toHaveLength(3);
    for (const line of fitLines) expect(line).toMatch(/kind === "personnel"|kind === "years"|pdfSection\("Historique"/);
    for (const line of menu.filter((line) => /Types de frais —|Synthèse financière —|Autres entrées de caisse —/.test(line))) expect(line).not.toContain("fitContent");
  });

  it("les PDF sans argent de la liste A utilisent la nouvelle mise en page pour tous leurs tableaux", () => {
    const files = [
      "components/discipline/DisciplineAttendanceDrawer.tsx", "components/students/YearPassageConsultation.tsx", "modules/advisors/advisorStudentsPdf.ts",
      "modules/biometrics/StaffAttendanceSheet.tsx", "modules/coordination/CoordinationStudents.tsx", "modules/discipline/DisciplinePortal.tsx",
      "modules/secretary/SecretaryMedicalTools.tsx", "modules/secretary/secretaryListPdf.ts", "utils/parentsDirectoryPdf.ts", "utils/personnelPdf.ts", "utils/studentPdf.ts",
    ];
    for (const file of files) {
      const source = read(file);
      const calls = source.split("pdfTable(").length - 1;
      expect(calls, file).toBeGreaterThan(0);
      expect(source.split("fitContent: true").length - 1, file).toBe(calls);
    }
  });

  it("sans l'option, le tableau garde exactement l'ancienne construction", () => {
    const html = pdfTable([{ header: "Matricule", render: (row: { m: string }) => row.m }], [{ m: "ACD-27-0162" }], "Vide");
    expect(html).toContain("<colgroup>");
    expect(html).not.toContain("pdf-table--fit");
    expect(html).not.toContain("pdf-nowrap");
  });

  it("avec l'option : largeur selon le contenu, valeurs courtes sur une ligne, texte long libre", () => {
    const columns = [
      { header: "Matricule", render: (row: { m: string; n: string }) => row.m },
      { header: "Nom complet", render: (row: { m: string; n: string }) => row.n },
    ];
    const html = pdfFitTable(columns, [{ m: "ACD-27-0162", n: "Kabeya Ilunga Béatrice Ngalula Mwamba" }], "Vide");
    expect(html).toContain("pdf-table--fit");
    expect(html).not.toContain("<colgroup>");
    expect(html).toMatch(/<td class=" pdf-nowrap"><span class="cell-inner">ACD-27-0162/);
    expect(html).toMatch(/<td class=""><span class="cell-inner">Kabeya/);
    // Colonnes à largeur imposée (weight partout) : on garde leurs largeurs.
    expect(pdfFitTable([{ header: "A", weight: 1, render: () => "x" }, { header: "B", weight: 3, render: () => "y" }], [{}], "Vide")).toContain("<colgroup>");
  });

  it("filet de sécurité : un tableau plus large que la page reprend l'ancienne règle de coupure", () => {
    const make = (scrollWidth: number) => {
      const classes = new Set<string>();
      return { scrollWidth, parentElement: { clientWidth: 700 }, classList: { add: (name: string) => classes.add(name) }, classes };
    };
    const wide = make(820), fits = make(700);
    const element = { clientWidth: 700, querySelectorAll: () => [wide, fits] } as unknown as HTMLElement;
    relaxOverflowingFitTables(element);
    expect(wide.classes.has("pdf-table--fit-relaxed")).toBe(true);
    expect(fits.classes.has("pdf-table--fit-relaxed")).toBe(false);
  });
});
