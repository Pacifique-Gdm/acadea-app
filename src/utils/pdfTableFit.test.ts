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
      // 22/12/2026 : les tableaux des deux fiches de présence (DisciplineAttendanceDrawer, StaffAttendanceSheet) vivent dans utils/attendancePdf.ts.
      "utils/attendancePdf.ts", "components/students/YearPassageConsultation.tsx", "modules/advisors/advisorStudentsPdf.ts",
      "modules/coordination/CoordinationStudents.tsx", "modules/discipline/DisciplinePortal.tsx",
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

  it("filet de sécurité : d'abord retour à la ligne entre les mots, puis texte plus petit, et coupure des mots en dernier", () => {
    globalThis.getComputedStyle ??= (() => ({ fontSize: "11px" })) as never;
    const make = (width: (table: { classes: Set<string>; style: { fontSize: string } }) => number) => {
      const table = {
        classes: new Set<string>(), style: { fontSize: "" }, parentElement: { clientWidth: 700 },
        classList: { add: (name: string) => table.classes.add(name) },
        querySelectorAll: () => [],
        get scrollWidth() { return width(table); },
      };
      return table;
    };
    const fits = make(() => 700);
    const wrapEnough = make((t) => (t.classes.has("pdf-table--fit-wrap") ? 690 : 760));
    const smallerEnough = make((t) => (t.style.fontSize && Number.parseFloat(t.style.fontSize) <= 10 ? 699 : 820));
    const never = make(() => 2000);
    const element = { clientWidth: 700, querySelectorAll: () => [fits, wrapEnough, smallerEnough, never] } as unknown as HTMLElement;
    relaxOverflowingFitTables(element);
    expect([...fits.classes]).toEqual([]);
    expect([...wrapEnough.classes]).toEqual(["pdf-table--fit-wrap"]);
    expect(smallerEnough.classes.has("pdf-table--fit-relaxed")).toBe(false);
    expect(Number.parseFloat(smallerEnough.style.fontSize)).toBeLessThanOrEqual(10);
    expect(never.classes.has("pdf-table--fit-relaxed")).toBe(true);
    expect(Number.parseFloat(never.style.fontSize)).toBe(8.5);
  });
  it("e-mail : coupure seulement après « @ » ou avant un point, jamais au tiret", () => {
    const html = pdfFitTable([{ header: "E-mail", render: (row: { e: string }) => row.e }], [{ e: "beatrice.kabeya@ecole-fictive.test" }], "Vide");
    expect(html).toContain('<span class="pdf-email-part">beatrice</span><wbr><span class="pdf-email-part">.kabeya@</span><wbr><span class="pdf-email-part">ecole-fictive</span><wbr><span class="pdf-email-part">.test</span>');
    // Sans l'option, aucun changement ; texte ordinaire jamais découpé.
    expect(pdfTable([{ header: "E-mail", render: (row: { e: string }) => row.e }], [{ e: "a@b.cd" }], "Vide")).not.toContain("pdf-email-part");
    expect(pdfFitTable([{ header: "Nom", render: (row: { e: string }) => row.e }], [{ e: "Kabeya Ilunga" }], "Vide")).not.toContain("pdf-email-part");
  });

  it("tableau sans cadre de section : mesuré contre la marge, pas contre toute la page", () => {
    const original = globalThis.getComputedStyle;
    globalThis.getComputedStyle = (() => ({ fontSize: "11px", marginLeft: "18px", marginRight: "18px" })) as never;
    try {
      const classes = new Set<string>();
      // 700 px de page, 36 px de marges : 680 px dépasse la marge (664 px disponibles).
      const table = { classes, style: { fontSize: "" }, parentElement: { clientWidth: 700 }, classList: { add: (name: string) => classes.add(name) }, querySelectorAll: () => [], scrollWidth: 680 };
      relaxOverflowingFitTables({ clientWidth: 700, querySelectorAll: () => [table] } as unknown as HTMLElement);
      expect(classes.has("pdf-table--fit-wrap")).toBe(true);
    } finally {
      globalThis.getComputedStyle = original;
    }
  });
  it("montants et téléphones jamais coupés, même quand le tableau est trop large", () => {
    const html = pdfFitTable([{ header: "Valeur", render: (row: { v: string }) => row.v }], [{ v: "450 000,50 FC" }, { v: "+243 99 000 11 22" }, { v: "1 212,75 $" }, { v: "Kabeya Ilunga" }], "Vide");
    expect(html.match(/pdf-keepline/g)).toHaveLength(3);
    expect(html).not.toMatch(/pdf-keepline"><span class="cell-inner">Kabeya/);
  });
  it("mot composé jamais coupé au tiret dans un tableau selon le contenu", () => {
    const html = pdfFitTable([{ header: "Nom", render: (row: { v: string }) => row.v }], [{ v: "Tshibangu Ange-Désiré" }, { v: "Kalala <b>" }], "Vide");
    expect(html).toContain('<span>Tshibangu <span class="pdf-email-part">Ange-Désiré</span></span>');
    expect(html).toContain("Kalala &lt;b&gt;");
    expect(pdfTable([{ header: "Nom", render: (row: { v: string }) => row.v }], [{ v: "Ange-Désiré" }], "Vide")).not.toContain("pdf-email-part");
  });
  it("nom de personne (sans virgule ni chiffre, 26 signes au plus) gardé sur une ligne", () => {
    const html = pdfFitTable([{ header: "Nom", render: (row: { v: string }) => row.v }], [{ v: "Tshibangu Mwamba Ange-Désiré" }, { v: "Tshibangu Ange-Désiré" }, { v: "Kabeya Émilie, Kabeya Noël" }], "Vide");
    expect(html.match(/pdf-nowrap/g)).toHaveLength(1);
    expect(html).toMatch(/pdf-nowrap"><span class="cell-inner"><span>Tshibangu <span class="pdf-email-part">Ange-Désiré/);
  });
});
