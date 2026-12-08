// 8/12/2026 — lot « Accueil plat » : ni ombre ni dégradé hors de l'anneau ; le détail par type de frais ne
// s'affiche, à l'écran comme dans le PDF, qu'à partir de deux types.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Coordination, School, SchoolYear } from "../../types";
import type { CoordinationDashboardStats } from "../../utils/coordinationDashboardStats";

const render = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("../../utils/pdf", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../utils/pdf")>()), renderAcadPdfPreview: render }));

import { dashboardPdfStyles, exportDashboardReportPdf } from "../../utils/dashboardPdf";
import { exportCoordinationDashboardPdf } from "../coordination/coordinationDashboardPdf";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const school = { id: "s", name: "École fictive", currency: "CDF" } as School;
const year = { id: "y", schoolId: "s", name: "2026-2027", currency: "CDF" } as SchoolYear;
const fee = (name: string) => ({ name, official: 100, reduction: 0, expected: 100, paid: 60, remaining: 40, rate: 60 });
const tables = () => ((render.mock.calls[0]?.[0].sections as string[]).join(" ").match(/Net exigible<\/th>/g) ?? []).length;

const schoolPdf = (names: string[]) => exportDashboardReportPdf({
  school, year, sectionLabel: "Toutes", dateLabel: "Année", transactionsDateLabel: "08/12/2026", recoveryRate: 60, totalPayments: 60,
  arrearsCollections: [], totalExpenses: 0, official: 100, reduction: 0, expected: 100, remaining: 40, transactions: [], classRows: [],
  totalGirls: 0, totalBoys: 0, totalStudents: 0, totalClasses: 0, totalParents: 0, administrators: 0, cashiers: 0, disciplineDirectors: 0,
  feeProgressRows: names.map(fee), feeShares: [], transactionChartRows: [], transactionPeriodLabel: "5 derniers jours",
});
const coordinationPdf = (groups: string[][]) => exportCoordinationDashboardPdf({
  coordination: { id: "c", name: "Coordination fictive", referenceSchoolYear: "2026-2027" } as Coordination,
  schools: [school], selectedSchoolId: "", exclusions: [], schoolsLabel: "Toutes", sectionLabel: "Toutes", dateLabel: "Année",
  stats: {
    alignedSchoolIds: ["s"], excludedSchoolIds: [], students: [], feeTypes: [], payments: [], expenses: [], cashInflows: [], classRows: [],
    totalStudents: 0, totalClasses: 0, totalParents: 0, administrators: 0, cashiers: 0, disciplineDirectors: 0, totalGirls: 0, totalBoys: 0,
    financialGroups: groups.map((names, index) => ({
      currency: index ? "USD" : "CDF", official: 100, reduction: 0, expected: 100, paid: 60, expenses: 0, cashInflows: 0, remaining: 40,
      overpaid: 0, recoveryRate: 60, feeProgressRows: names.map(fee), feeShares: [],
    })),
  } as unknown as CoordinationDashboardStats,
  transactions: [], chartGroups: [], transactionPeriodLabel: "5 derniers jours", showTransactionCharts: true,
});

describe("Accueil plat", () => {
  beforeEach(() => render.mockClear());

  it("aucune ombre ni dégradé hors de l'anneau, à l'écran et dans les cartes du PDF", () => {
    const styles = read("../../styles.css");
    const rules = styles.slice(styles.indexOf("/* « Accueil plat »")).split("\n");
    const raised = rules.filter((rule) => /gradient|box-shadow/.test(rule) && !/anneau|relief-centre/.test(rule));
    // Les traits fins (« inset 0 0 0 1px ») sont des bordures, pas des ombres.
    expect(raised.filter((rule) => !rule.includes("box-shadow: inset 0 0 0 1px var(--relief-trait)") && !rule.startsWith("/*"))).toEqual([]);
    expect(dashboardPdfStyles).not.toMatch(/gradient|shadow/);
  });

  it.each([[[], 1], [["Minerval"], 0], [["Minerval", "Examen"], 1]] as [string[], number][])("PDF de l'école : %j donne %i tableau de frais", async (names, count) => {
    await schoolPdf(names);
    expect(tables()).toBe(count);
  });

  it("PDF de la Coordination : la règle suit chaque monnaie", async () => {
    await coordinationPdf([["Minerval"], ["Minerval", "Examen"]]);
    expect(tables()).toBe(1);
  });

  it("écrans de l'école et de la Coordination : même règle", () => {
    expect(read("./Dashboard.tsx")).toContain('{feeProgressRows.length !== 1 && <div className="relief-liste grid">');
    expect(read("../coordination/CoordinationDashboard.tsx")).toContain('{financial.feeProgressRows.length !== 1 && <div className="relief-liste grid">');
  });
});
