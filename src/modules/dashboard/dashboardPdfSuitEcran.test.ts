// 30/11/2026 — Le PDF du Dashboard suit l'écran : même nombre d'élèves, « anciens élèves » écrit
// une seule fois (écran et PDF), aucun montant coupé, aucun saut de page forcé.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Coordination, School, SchoolYear } from "../../types";
import type { CoordinationDashboardStats } from "../../utils/coordinationDashboardStats";

const render = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("../../utils/pdf", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../utils/pdf")>()), renderAcadPdfPreview: render }));

import { exportDashboardReportPdf, formerStudentsNote } from "../../utils/dashboardPdf";
import { exportCoordinationDashboardPdf } from "../coordination/coordinationDashboardPdf";

const src = resolve(__dirname, "../..");
const read = (path: string) => readFileSync(resolve(src, path), "utf8");
const school = { id: "s", name: "École fictive", currency: "CDF" } as School;
const year = { id: "y", schoolId: "s", name: "2026-2027", currency: "CDF" } as SchoolYear;
const schoolOptions = {
  school, year, sectionLabel: "Toutes les sections", dateLabel: "Année scolaire complète", transactionsDateLabel: "30/11/2026",
  recoveryRate: 70, totalPayments: 81_115_500, arrearsCollections: [], totalExpenses: 18_730_250,
  official: 123_000_000, reduction: 6_700_000, expected: 116_300_000, formerPaid: 1_240_000, remaining: 35_184_500,
  transactions: [], classRows: [{ className: "1ère", girls: 1, boys: 1, total: 3 }],
  totalGirls: 1, totalBoys: 1, totalStudents: 2, activeStudents: 3, totalClasses: 1, totalParents: 2,
  administrators: 1, cashiers: 1, disciplineDirectors: 1,
  feeProgressRows: [{ name: "Frais scolaires", official: 98_400_000, reduction: 6_200_000, expected: 92_200_000, paid: 61_850_000, remaining: 30_350_000, rate: 67 }, { name: "Frais d'examen", official: 24_600_000, reduction: 500_000, expected: 24_100_000, paid: 19_265_500, remaining: 4_834_500, rate: 80 }],
  feeShares: [], transactionChartRows: [], transactionPeriodLabel: "5 derniers jours",
};
const sectionsOf = () => (render.mock.calls[0]?.[0].sections as string[]).join(" ");

describe("PDF du Dashboard de l'école", () => {
  beforeEach(() => render.mockClear());

  it("écrit le nombre d'élèves actifs de la carte de l'écran, pas filles + garçons", async () => {
    await exportDashboardReportPdf(schoolOptions);
    expect(sectionsOf()).toMatch(/Nombre total d&#039;élèves<\/span>\s*<strong>3<\/strong>/);
    expect(read("modules/dashboard/Dashboard.tsx")).toContain("activeStudents: totalActiveStudents");
  });

  it("écrit « anciens élèves » une seule fois et ne coupe aucun montant", async () => {
    await exportDashboardReportPdf(schoolOptions);
    const html = sectionsOf();
    expect(html.match(/anciens élèves/g)).toHaveLength(1);
    expect(html).toContain('<td class="dp-right dp-nowrap">98');
    expect(html).toContain('.dp-nowrap, .acadea-pdf .dashboard-pdf .dp-nowrap * { white-space: nowrap !important;');
    expect(html).not.toContain("pdf-page-break");
    expect(render.mock.calls[0]?.[0].subtitle).toContain("Transactions du jour : 30/11/2026");
  });
});

describe("PDF du Dashboard de la Coordination", () => {
  beforeEach(() => render.mockClear());

  it("ajoute le trop-perçu, nomme les écoles exclues et écrit « anciens élèves » une fois par monnaie", async () => {
    const stats = {
      alignedSchoolIds: ["s"], excludedSchoolIds: ["x"], students: [], feeTypes: [], payments: [], expenses: [], cashInflows: [],
      totalStudents: 1210, totalClasses: 2, totalParents: 3, administrators: 1, cashiers: 1, disciplineDirectors: 1,
      classRows: [], totalGirls: 600, totalBoys: 610,
      financialGroups: [{ currency: "USD", official: 120, reduction: 20, expected: 100, paid: 60, formerPaid: 5, expenses: 10, cashInflows: 4, remaining: 40, overpaid: 7, recoveryRate: 60, feeProgressRows: [], feeShares: [], payments: [], expenseRows: [], cashInflowRows: [] }],
    } as unknown as CoordinationDashboardStats;
    await exportCoordinationDashboardPdf({
      coordination: { id: "c", name: "Coordination fictive", referenceSchoolYear: "2026-2027" } as Coordination,
      schools: [{ ...school, currency: "USD" }], selectedSchoolId: "", stats,
      exclusions: [{ schoolId: "x", schoolName: "École Mont Vert", activeYearName: "2025-2026", reason: "not-aligned" }],
      schoolsLabel: "Toutes mes écoles (2)", sectionLabel: "Toutes les sections", dateLabel: "Année scolaire active",
      transactions: [], chartGroups: [], transactionPeriodLabel: "5 derniers jours", showTransactionCharts: true,
    });
    const html = sectionsOf();
    expect(html).toContain("Trop-perçu des élèves");
    expect(html).toContain("École Mont Vert");
    expect(html).toContain("2025-2026");
    expect(html.match(/anciens élèves/g)).toHaveLength(1);
    expect(html).toMatch(/Nombre total d&#039;élèves<\/span>\s*<strong>1[^0-9]210<\/strong>/);
    expect(html).not.toContain("pdf-page-break");
    expect(render.mock.calls[0]?.[0].subtitle).toContain("Écoles : Toutes mes écoles (2)");
  });
});

describe("écran du Dashboard", () => {
  it("écrit « anciens élèves » une seule fois, avec le même texte que le PDF", () => {
    for (const path of ["modules/dashboard/Dashboard.tsx", "modules/coordination/CoordinationDashboard.tsx"]) {
      const source = read(path);
      expect(source).toContain("formerStudentsNote(");
      expect(source).not.toContain("dont anciens élèves :");
      expect(source.match(/formerStudentsNote\(/g)).toHaveLength(1);
    }
    expect(formerStudentsNote("$5,00")).toBe("Dont paiements d'anciens élèves : $5,00 (déjà compris dans « Net exigible » et dans « Frais de l'année encaissés »).");
  });
});
