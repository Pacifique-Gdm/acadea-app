import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearPersistentMemo } from "../../hooks/usePersistentMemo";
import type { FeeType, Payment, School, SchoolYear, Student } from "../../types";
import { sumCashReceived } from "../../utils/cashReceived";
import { isInDashboardDateRange, matchesDateFilter } from "../../utils/dashboardDates";
import { buildDashboardFinancialStats, buildDashboardTransactionDayRows } from "../../utils/dashboardStats";
import { Dashboard } from "./Dashboard";

// Un seul paiement sans date (paidAt absent) ne doit plus faire disparaître tout l'écran. Données fictives.
const school = { id: "school", name: "École test", address: "", phone: "", email: "", currency: "USD", activeSchoolYearId: "year", status: "active", subscriptionPlan: "Standard", subscriptionAmount: 0 } as School;
const year: SchoolYear = { id: "year", schoolId: "school", name: "2026-2027", startsAt: "2026-09-01", endsAt: "2027-07-01", status: "active" };
const students = ["s1", "s2"].map((id) => ({ id, schoolId: "school", schoolYearId: "year", matricule: id, nom: "Nom", postnom: "", prenom: id, sexe: "F", birthDate: "2015-01-01", address: "", phone: "", className: "1ère Primaire", status: "ACTIVE" }) as Student);
const feeTypes = [{ id: "fee", schoolId: "school", schoolYearId: "year", name: "Minerval", amount: 100, className: "1ère Primaire" }] as FeeType[];
const base = { schoolId: "school", schoolYearId: "year", feeTypeId: "fee", currency: "USD", cashierName: "Caissier" };
const dated = { ...base, id: "p1", studentId: "s1", amount: 40.15, paidAt: "2026-10-03" } as Payment;
const undated = { ...base, id: "p2", studentId: "s2", amount: 25.1 } as Payment;
/** Le même paiement, avec une date : la référence pour les totaux. */
const withDate = { ...undated, paidAt: "2026-09-10" } as Payment;
const formerUndated = { ...base, id: "p3", studentId: "ancien", amount: 7.05, formerStudent: true, collectionSchoolYearId: "year" } as Payment;
const show = (payments: Payment[]) => { clearPersistentMemo(); return renderToStaticMarkup(createElement(Dashboard, { school, year, data: { students, feeTypes, payments, expenses: [], cashInflows: [], parents: [], users: [] } })); };
const cash = (payments: Payment[], range = {}) => sumCashReceived(payments, [], { yearBySchoolId: new Map([["school", "year"]]), currency: "USD", ...range });

describe("tableau de bord avec un paiement sans date", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-10-03T12:00:00")); });
  afterEach(() => { vi.useRealTimers(); clearPersistentMemo(); });

  it("l'écran reste affiché, au même résultat que si le paiement avait une date plus ancienne", () => {
    expect(show([dated, undated])).toBe(show([dated, withDate]));
    expect(show([dated, undated])).toContain("65,25");
    for (const missing of [undefined, null, ""]) expect(show([dated, { ...undated, paidAt: missing } as unknown as Payment])).toContain("65,25");
  });

  it("ancien élève : son paiement sans date est compté au centime", () => {
    expect(show([dated, undated, formerUndated])).toBe(show([dated, withDate, { ...formerUndated, paidAt: "2026-09-10" }]));
    expect(show([dated, undated, formerUndated])).toContain("72,30");
  });

  it("totaux au centime : comptés sans filtre, absents de tout filtre de date", () => {
    expect(buildDashboardFinancialStats(students, feeTypes, [dated, undated])).toMatchObject({ expected: 200, paid: 65.25, remaining: 134.75 });
    expect(cash([dated, undated])).toBe(65.25);
    expect(cash([dated, undated], { startDate: "2026-10-01" })).toBe(40.15);
    expect(cash([dated, undated], { endDate: "2026-10-31" })).toBe(40.15);
    expect(cash([dated, undated], { startDate: "2026-10-01", endDate: "2026-10-31" })).toBe(40.15);
  });

  it("graphique : seul le paiement daté apparaît, à son jour", () => {
    const rows = buildDashboardTransactionDayRows({ dates: ["2026-10-02", "2026-10-03"], payments: [dated, undated], expenses: [], studentIds: new Set(["s1", "s2"]), includeExpenses: true });
    expect(rows.map((row) => row.payments)).toEqual([0, 40.15]);
  });

  it("filtre de dates : même règle qu'avant pour un paiement daté", () => {
    expect([matchesDateFilter("2026-10-03T09:00:00Z", "2026-10-03", "2026-10-03"), matchesDateFilter("2026-10-03", "2026-10-04", ""), matchesDateFilter("2026-10-03", "", "2026-10-02"), matchesDateFilter("2026-10-03", "", "")]).toEqual([true, false, false, true]);
    expect([matchesDateFilter(undefined, "", ""), matchesDateFilter(undefined, "2026-10-01", ""), matchesDateFilter(undefined, "", "2026-10-31"), isInDashboardDateRange(undefined, "", "")]).toEqual([true, false, false, false]);
  });
});
