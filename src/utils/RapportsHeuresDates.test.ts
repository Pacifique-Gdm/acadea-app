import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, CashInflow, Expense, Payment, School, SchoolYear, Student } from "../types";

const render = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("../firebase", () => ({ auth: undefined, db: undefined, storage: undefined }));
vi.mock("./pdf", async (importOriginal) => ({ ...(await importOriginal<typeof import("./pdf")>()), renderAcadPdfPreview: render }));

import { YearScreen } from "../components/school/YearScreen";
import { ReportsModule } from "../modules/reports/ReportsModule";
import { coordinationYearPeriod } from "../services/coordinationStudentPagination";
import { formatBiometricDate } from "./biometrics";
import { exportReportPdf } from "./reportPdf";
import * as recorded from "./recordedTime";

// Heure et dates des rapports (8/12/2026) : affichage seulement, aucune donnée enregistrée ne change.
const read = (file: string) => readFileSync(`src/${file}`, "utf8").replace(/\r\n/g, "\n");
const school = { id: "s", name: "École fictive", currency: "USD" } as School;
const year = { id: "y", schoolId: "s", name: "2026-2027", status: "active", startsAt: "2026-09-01", endsAt: "2027-07-31", currency: "USD" } as SchoolYear;
const student = { id: "e", schoolId: "s", schoolYearId: "y", nom: "ALPHA", postnom: "", prenom: "Aline", className: "4ème Primaire" } as Student;
const payment = (id: string, extra: Partial<Payment> = {}) => ({ id, schoolId: "s", schoolYearId: "y", studentId: "e", feeTypeId: "f", feeName: "Minerval", amount: 10, currency: "USD", paidAt: "2026-12-08", cashierName: "Caissier", ...extra }) as Payment;
const expense = (id: string, createdAt: string | undefined, extra: Partial<Expense> = {}) => ({ id, schoolId: "s", schoolYearId: "y", amount: 2, currency: "USD", category: "Entretien", description: id, spentAt: "2026-12-08", cashierName: "Caissier", createdAt, ...extra }) as Expense;
const inflow = { id: "i", schoolId: "s", schoolYearId: "y", amount: 5, currency: "USD", category: "Don", source: "Donateur", description: "Don", cashierName: "Caissier", entryDate: "2026-12-08" } as CashInflow;
const arrear = payment("a", { schoolYearId: "ancienne", studentId: "vieux", currentStudentId: "e", collectionSchoolYearId: "y", debtSchoolYearName: "2025-2026" });
const former = payment("p", { schoolYearId: "ancienne", studentId: "parti", formerStudent: true, collectionSchoolYearId: "y", debtSchoolYearName: "2025-2026" });

const zone = process.env.TZ;
beforeAll(() => { process.env.TZ = "Africa/Kinshasa"; });
afterAll(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; });
beforeEach(() => render.mockClear());
afterEach(() => { vi.useRealTimers(); });

describe("heure d'une opération : celle de l'enregistrement, jamais une heure inventée", () => {
  it("PDF du rapport financier : colonne « Heure » des dépenses, dates et période en jour/mois/année", async () => {
    const totals = { CDF: 0, USD: 0, unknownCount: 0 };
    await exportReportPdf(school, year, "2026-12-01", "2026-12-08", "Toutes", false, { ...totals, USD: 10 }, { ...totals, USD: 8 }, null, [payment("p1")],
      [expense("matin", "2026-12-08T07:05:09.000Z"), expense("soir", "2026-12-08T16:42:00.000Z"), expense("jour-seul", "2026-12-08"), expense("sans", undefined)], [student], [arrear], [inflow]);
    const options = render.mock.calls[0][0], html = (options.sections as string[]).join("");
    const hours = ["matin", "soir", "jour-seul", "sans"].map((id) => html.split("<tr").find((row) => row.includes(`>${id}<`))!.match(/class="cell-inner">(\d\d:\d\d|—)</)?.[1]);
    expect(hours).toEqual(["08:05", "17:42", "—", "—"]);
    expect(html).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(html.match(/08\/12\/2026/g)).toHaveLength(7);
    expect(options.subtitle).toBe("Période : 01/12/2026 au 08/12/2026");
    expect(options.filename).toBe("rapport-2026-12-01-2026-12-08.pdf");
  });

  it("date et heure d'une opération : le jour seul quand l'heure n'est pas connue", () => {
    expect(recorded.recordedDateTime("2026-12-08T16:42:00.000Z", "2026-12-08")).toBe("08/12/2026 17:42");
    for (const unknown of [undefined, "", "2026-12-08", "illisible"]) expect(recorded.recordedDateTime(unknown, "2026-12-08")).toBe("08/12/2026");
    for (const [file, call] of [["modules/control/ControlModule.tsx", "recordedDateTime(expense.createdAt, expense.spentAt)"], ["utils/pdf.ts", "recordedDateTime(expense.createdAt, expense.spentAt)"],
      ["modules/dashboard/Dashboard.tsx", "recordedDateTime(transaction.occurredAt, transaction.date)"]]) expect(read(file)).toContain(call);
  });
});

describe("Rapports", () => {
  const yearData = { students: [student], parents: [], feeTypes: [], payments: [payment("p1", { receiptNumber: "REC-JOUR" }), payment("veille", { paidAt: "2026-12-07", cashierName: "VEILLE" }), arrear, former], expenses: [expense("d", undefined)], cashInflows: [inflow] };

  it("à 0 h 30 à Kinshasa, l'écran s'ouvre sur le jour même, pas sur la veille", () => {
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-07T23:30:00.000Z"));
    expect(new Date().getHours()).toBe(0);
    const html = renderToStaticMarkup(createElement(ReportsModule, { yearData, school, year }));
    expect(html.match(/type="date"[^>]*value="2026-12-08"/g)).toHaveLength(2);
    expect(html).not.toContain("VEILLE");
  });

  it("toutes les lignes sont en jour/mois/année ; les champs de saisie gardent leur valeur", () => {
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-08T10:00:00.000Z"));
    const html = renderToStaticMarkup(createElement(ReportsModule, { yearData, school, year }));
    expect(html.match(/08\/12\/2026/g)).toHaveLength(5);
    expect(html.replace(/<input[^>]*>/g, "")).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });
});

describe("autres écrans", () => {
  it("Rapport financier de la Coordination, écran et PDF : aucune date brute", () => {
    const menu = read("modules/coordination/CoordinationMenu.tsx");
    expect(menu).not.toMatch(/(=> |, )(item|payment)\.(paidAt|spentAt|entryDate)[ ,]/);
    expect(menu.match(/historyDay\((item|payment)\.(paidAt|spentAt|entryDate)\)/g)).toHaveLength(10);
  });

  it("années scolaires : début et fin en jour/mois/année", () => {
    const none = () => undefined;
    const html = renderToStaticMarkup(createElement(YearScreen, { user: { id: "u", role: "school_admin" } as AppUser, years: [year], activeYearId: "y", onSelect: none, onLogout: none, onCreate: none, createId: () => "x", currency: "USD" }));
    expect(html).toMatch(/01\/09\/2026 au 31\/07\/2027/);
    expect(read("modules/menu/MenuModule.tsx")).toContain("{historyDay(year.startsAt)} au {historyDay(year.endsAt)}");
    expect(read("modules/studies/SchoolCalendarDrawer.tsx")).toContain('{historyDay(year.startsAt) || "non définie"} — {historyDay(year.endsAt) || "non définie"}');
    expect(coordinationYearPeriod({ ...year, name: "" })).toEqual({ value: "dates:2026-09-01:2027-07-31", label: "01/09/2026 – 31/07/2027" });
  });

  it("Années scolaires du Menu : l'état est écrit une seule fois, dans l'étiquette de couleur", () => {
    const menu = read("modules/menu/MenuModule.tsx");
    expect(menu.match(/schoolYearStatusLabel\(year\.status\)/g)).toHaveLength(1);
    expect(menu).toMatch(/year\.status === "active" \? "bg-mint\/10 text-mint" : "bg-slate-100 text-slate-500"\}`\}>\{schoolYearStatusLabel\(year\.status\)\}<\/p>/);
    expect(menu).not.toMatch(/year\.status === "(active|archived)" && <span/);
  });

  it("Contrôle : règlements d'arriérés en jour/mois/année", () => {
    expect(read("modules/control/ControlModule.tsx")).toContain('{historyDay(payment.paidAt)} · {payment.feeName ?? "Frais"}');
  });

  it("plus de secondes : même format partout", () => {
    expect(formatBiometricDate("2026-12-08T13:23:08.000Z")).toMatch(/^08\/12\/2026 à\s14\sh\s23$/);
    expect([formatBiometricDate(null), formatBiometricDate("illisible")]).toEqual(["Jamais", "Non renseignée"]);
    for (const file of ["App.tsx", "components/auth/OfflineAccessScreen.tsx", "components/messages/MessageDrawerContent.tsx", "components/offline/OfflineDraftForms.tsx", "components/offline/OfflineQueuePanel.tsx", "components/platform/BillingControlsDrawer.tsx",
      "components/valves/ValvesDrawerContent.tsx", "modules/discipline/DisciplinePortal.tsx", "modules/platform/CoordinationManagement.tsx", "modules/platform/PlatformModule.tsx", "modules/teacher/TeacherAvailabilityRequestsDrawer.tsx", "utils/biometrics.ts"]) {
      expect(read(file), file).not.toMatch(/toLocaleString\("fr-(FR|CD)"\)/);
      expect(read(file), file).toContain("formatDateAtHour(");
    }
  });
});
