import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Coordination, School } from "../../types";
import type { CoordinationDashboardStats } from "../../utils/coordinationDashboardStats";
import { pdfInfoGrid, renderAcadPdfPreview } from "../../utils/pdf";
import { exportCoordinationDashboardPdf } from "./coordinationDashboardPdf";

vi.mock("../../utils/pdf", () => ({
  escapePdfHtml: (value: unknown) => String(value),
  pdfInfoGrid: vi.fn(() => "<grid />"),
  pdfSection: vi.fn((title: string, content: string) => `<section>${title}${content}</section>`),
  pdfTable: vi.fn(() => "<table />"),
  renderAcadPdfPreview: vi.fn(async () => undefined),
}));

const coordination: Coordination = { id: "coord-a", name: "Coordination Catholique X", code: "CCX", status: "active", logoUrl: "coordination-logo", referenceSchoolYear: "2026-2027" };
const school: School = { id: "school-a", name: "École Saint Joseph", address: "Adresse école", phone: "1", email: "school@test", logoUrl: "school-logo", currency: "USD", activeSchoolYearId: "year-a", status: "active", subscriptionPlan: "Standard", subscriptionAmount: 0 };
const stats: CoordinationDashboardStats = {
  alignedSchoolIds: ["school-a"], excludedSchoolIds: [], students: [], feeTypes: [], payments: [], expenses: [], cashInflows: [], totalStudents: 3, totalClasses: 1, totalParents: 2, administrators: 1, cashiers: 1, disciplineDirectors: 1,
  classRows: [{ schoolId: "school-a", schoolName: school.name, className: "2ème Primaire", girls: 2, boys: 1, total: 3 }], totalGirls: 2, totalBoys: 1,
  financialGroups: [
    { currency: "USD", official: 100, reduction: 0, expected: 100, paid: 60, expenses: 10, cashInflows: 0, remaining: 40, overpaid: 0, recoveryRate: 60, feeProgressRows: [{ name: "Examen", expected: 0, paid: 0, remaining: 0, rate: 0 }, { name: "Minerval", expected: 100, paid: 60, remaining: 40, rate: 60 }], feeShares: [{ name: "Minerval", amount: 60, percentage: 60 }, { name: "Impayés", amount: 40, percentage: 40 }], payments: [], expenseRows: [], cashInflowRows: [] },
    { currency: "CDF", official: 20000, reduction: 0, expected: 20000, paid: 5000, expenses: 1000, cashInflows: 0, remaining: 15000, overpaid: 0, recoveryRate: 25, feeProgressRows: [{ name: "Examen", expected: 0, paid: 0, remaining: 0, rate: 0 }, { name: "Minerval", expected: 20000, paid: 5000, remaining: 15000, rate: 25 }], feeShares: [{ name: "Minerval", amount: 5000, percentage: 25 }, { name: "Impayés", amount: 15000, percentage: 75 }], payments: [], expenseRows: [], cashInflowRows: [] },
  ],
};

describe("PDF Dashboard Coordination", () => {
  beforeEach(() => vi.clearAllMocks());

  it("conserve l'identité institutionnelle Coordination avec le contexte de l'école filtrée", async () => {
    await exportCoordinationDashboardPdf({
      coordination, schools: [school], selectedSchoolId: school.id, stats,
      sectionLabel: "Toutes les sections", dateLabel: "Année scolaire active", transactions: [],
      chartGroups: [{ currency: "USD", rows: [{ date: "2026-10-13", label: "13 oct.", payments: 60, expenses: 10 }] }],
      transactionPeriodLabel: "5 derniers jours", showTransactionCharts: true,
    });
    expect(renderAcadPdfPreview).toHaveBeenCalledOnce();
    const options = vi.mocked(renderAcadPdfPreview).mock.calls[0][0];
    expect(options.school.name).toBe(coordination.name);
    expect(options.school.logoUrl).toBe(coordination.logoUrl);
    expect(options.subtitle).toContain(school.name);
    expect(options.subtitle).toContain("2026-2027");
    expect(options.throwOnError).toBe(true);
    // 30/11/2026 (accord de l'utilisateur) : le PDF reprend les noms et l'ordre de l'écran.
    const sections = options.sections.join(" ");
    expect(sections).toContain("Indicateurs");
    expect(sections).toContain("Indicateurs financiers · USD");
    expect(sections).toContain("Indicateurs financiers · CDF");
    expect(sections).toContain("Frais · USD");
    expect(sections).toContain("Frais · CDF");
    expect(sections.match(/aria-label="Répartition des montants"/g)).toHaveLength(2);
    expect(sections).not.toContain("Synthèse financière");
    expect(sections).not.toContain("Arriérés des années antérieures");
    expect(sections).toContain("Minerval");
    expect(sections).toContain("Entrées et sorties · USD");
    expect(sections).toContain("Transactions du jour");
    expect(sections).toContain("Élèves par classe");
    const usd = sections.indexOf("Indicateurs financiers · USD");
    const cdf = sections.indexOf("Indicateurs financiers · CDF");
    expect(usd).toBeLessThan(cdf);
    expect(sections.slice(usd, cdf)).toContain('Net exigible</span><strong class="dp-nowrap">100,00\u00a0$');
    expect(sections.slice(usd, cdf)).toContain('Réductions</span><strong class="dp-nowrap">0,00\u00a0$');
    expect(sections.slice(cdf)).toContain('Net exigible</span><strong class="dp-nowrap">20\u202f000,00\u00a0FC');
    expect(vi.mocked(pdfInfoGrid).mock.calls.some(([rows]) => rows.some((row) => row.label === "Recouvrement"))).toBe(false);
  });

  it("imprime le même arriéré encaissé nul que l'indicateur de la période filtrée", async () => {
    await exportCoordinationDashboardPdf({
      coordination, schools: [school], selectedSchoolId: school.id, stats,
      arrearsCollections: [{ currency: "USD", amount: 0 }],
      sectionLabel: "Toutes les sections", dateLabel: "2026-09-01 au 2026-09-30",
      transactions: [], chartGroups: [], transactionPeriodLabel: "5 derniers jours", showTransactionCharts: false,
    });
    const pdf = vi.mocked(renderAcadPdfPreview).mock.calls[0][0];
    expect(pdf.subtitle).toContain("2026-09-01 au 2026-09-30");
    // 30/11/2026 (accord de l'utilisateur) : la bande de l'écran remplace la case de la synthèse.
    const band = pdf.sections.find((section: string) => section.includes("Arriérés encaissés, hors recouvrement de l'année courante"));
    expect(band).toContain("0,00\u00a0$");
  });

  it("imprime un état vide sans ajouter deux montants artificiels", async () => {
    await exportCoordinationDashboardPdf({
      coordination, schools: [school], selectedSchoolId: school.id, stats,
      sectionLabel: "Toutes les sections", dateLabel: "Année scolaire active", transactions: [], chartGroups: [],
      transactionPeriodLabel: "5 derniers jours", showTransactionCharts: false,
    });
    expect(vi.mocked(renderAcadPdfPreview).mock.calls[0][0].sections.join(" ")).not.toContain("Arriérés des années antérieures");
    expect(vi.mocked(pdfInfoGrid).mock.calls.some(([rows]) => rows.some((row) => row.label.startsWith("Dettes historiques")))).toBe(false);
    expect(vi.mocked(pdfInfoGrid).mock.calls.some(([rows]) => rows.some((row) => row.label === "Arriérés encaissés (hors recouvrement)"))).toBe(false);
  });
});
