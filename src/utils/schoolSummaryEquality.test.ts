import { describe, expect, it } from "vitest";
import type { CashInflow, Expense, FeeType, Payment, School, SchoolYear, Student } from "../types";
import { buildCoordinationDashboardStats } from "./coordinationDashboardStats";
import { getClassSection, formatStudentClassName } from "./studentClasses";
import { buildDashboardClassRows } from "./dashboardClassStats";
import {
  operationLine, studentLine, summaryView, type Counters, type LineContribution, type SchoolSummaryInput,
} from "../../functions/src/summaries/summaryMath";

/**
 * Lot A — test d'égalité permanent : les résumés pré-calculés du serveur donnent EXACTEMENT les chiffres
 * du Dashboard actuel (buildCoordinationDashboardStats), au centime, avec les filtres école, section et dates.
 * Seule exception voulue (décision de Pacifique du 30/11) : le Trop-perçu reste celui de l'année entière.
 */

function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CLASSES = ["1ère Maternelle", "3ème Primaire", "6ème Primaire", "7ème CTEB", "4ème Humanités", "2ème Humanités"] as const;
const OPTIONS = ["", "Scientifique", "Commerciale et Gestion"];
const FEES = ["Minerval", "Frais de bus", "minerval ", "Assurance", "Frais d'examen"];
const DAYS = ["2026-09-02", "2026-09-15", "2026-10-01", "2026-10-20", "2026-11-05"];

function scenario(seed: number) {
  const rnd = random(seed);
  const pick = <T,>(items: readonly T[]) => items[Math.floor(rnd() * items.length)]!;
  const cents = (max: number) => Math.round(rnd() * max * 100) / 100;
  const schools: School[] = [];
  const schoolYears: SchoolYear[] = [];
  const students: Student[] = [];
  const feeTypes: FeeType[] = [];
  const payments: Payment[] = [];
  const expenses: Expense[] = [];
  const cashInflows: CashInflow[] = [];
  let next = 0;
  const id = (prefix: string) => `${prefix}${seed}-${next++}`;

  for (let s = 0; s < 3; s += 1) {
    const schoolId = id("school");
    const currency = pick(["CDF", "USD"] as const);
    const activeYear = id("year");
    const oldYear = id("year");
    // La 3e école a parfois une autre année : elle n'est pas alignée et ne compte pas.
    const yearName = s === 2 && rnd() < 0.5 ? "2025-2026" : "2026-2027";
    schools.push({ id: schoolId, name: `École ${s}`, currency: pick(["CDF", "USD"] as const), activeSchoolYearId: activeYear } as unknown as School);
    schoolYears.push({ id: activeYear, schoolId, name: yearName, currency } as unknown as SchoolYear);
    schoolYears.push({ id: oldYear, schoolId, name: "2025-2026" } as unknown as SchoolYear);

    const fees: FeeType[] = [];
    for (let f = 0; f < 7; f += 1) {
      const className = pick(CLASSES);
      const humanities = className.includes("Humanité");
      const option = humanities ? pick(OPTIONS) : "";
      const fee = {
        id: id("fee"), schoolId, schoolYearId: rnd() < 0.9 ? activeYear : oldYear, name: pick(FEES), amount: cents(300),
        ...(rnd() < 0.2 ? {} : option ? { className, classOptionKey: `${className}::option::${option}` } : { className }),
      } as unknown as FeeType;
      fees.push(fee);
    }
    feeTypes.push(...fees);

    for (let e = 0; e < 14; e += 1) {
      const className = pick(CLASSES);
      const studentId = id("student");
      const yearFees = fees.filter((fee) => fee.schoolYearId === activeYear);
      const supportFee = pick(yearFees);
      const support = rnd() < 0.3 && supportFee ? {
        financialSupport: { d1: { id: "d1", schoolYearId: activeYear, thirdPartyName: "", lines: { [supportFee.id]: { reductionMinor: Math.floor(Math.round(supportFee.amount * 100) * rnd()), commitmentMinor: 0 } } } },
      } : {};
      const student = {
        id: studentId, schoolId, schoolYearId: rnd() < 0.85 ? activeYear : oldYear, className,
        option: className.includes("Humanité") ? pick(OPTIONS) || undefined : undefined,
        sexe: pick(["F", "M", "M", "F", "X"]), status: pick([undefined, "ACTIVE", "ACTIVE", "EXITED"]),
        parentId: rnd() < 0.7 ? `parent-${Math.floor(rnd() * 6)}` : undefined, ...support,
      } as unknown as Student;
      students.push(student);
      const count = Math.floor(rnd() * 5);
      for (let p = 0; p < count; p += 1) {
        const fee = pick(fees);
        const former = rnd() < 0.15;
        payments.push({
          id: id("pay"), schoolId, studentId, feeTypeId: fee.id, schoolYearId: rnd() < 0.85 ? activeYear : oldYear,
          ...(rnd() < 0.2 ? { collectionSchoolYearId: activeYear } : {}),
          ...(former ? { formerStudent: true, feeName: rnd() < 0.5 ? fee.name : undefined } : {}),
          ...(rnd() < 0.05 ? { refundedByClassChangeId: "cc" } : {}),
          currency: pick(["CDF", "USD", "CDF", "USD", "USD", undefined]), amount: cents(200), paidAt: `${pick(DAYS)}T10:00:00.000Z`,
        } as unknown as Payment);
      }
    }
    for (let x = 0; x < 4; x += 1) {
      expenses.push({ id: id("exp"), schoolId, schoolYearId: rnd() < 0.85 ? activeYear : oldYear, amount: cents(90), currency: pick(["CDF", "USD"] as const), spentAt: `${pick(DAYS)}T08:00:00.000Z` } as unknown as Expense);
      cashInflows.push({ id: id("in"), schoolId, schoolYearId: activeYear, amount: cents(90), currency: pick(["CDF", "USD"] as const), entryDate: pick(DAYS) } as unknown as CashInflow);
    }
  }
  return { schools, model: { students, feeTypes, payments, expenses, cashInflows, personnel: [], schoolYears } };
}

type Scenario = ReturnType<typeof scenario>;
const asDoc = (row: object) => row as unknown as { id: string } & Record<string, unknown>;

/** Ce que tiendrait le serveur : somme des lignes de chaque élève, de chaque dépense et de chaque entrée. */
function summaries({ schools, model }: Scenario) {
  const bySchool = new Map<string, { year: Counters; days: Record<string, Counters>; names: Record<string, string> }>();
  const addLine = (schoolId: string, line: LineContribution) => {
    const current = bySchool.get(schoolId) ?? { year: {}, days: {}, names: {} };
    for (const [name, value] of Object.entries(line.c)) current.year[name] = (current.year[name] ?? 0) + value;
    for (const [day, counters] of Object.entries(line.d)) {
      const target = current.days[day] ?? {};
      for (const [name, value] of Object.entries(counters)) target[name] = (target[name] ?? 0) + value;
      current.days[day] = target;
    }
    Object.assign(current.names, line.names);
    bySchool.set(schoolId, current);
  };
  for (const school of schools) {
    const yearId = school.activeSchoolYearId;
    const studentIds = new Set([...model.students.filter((s) => s.schoolId === school.id).map((s) => s.id), ...model.payments.filter((p) => p.schoolId === school.id).map((p) => p.studentId)]);
    for (const studentId of studentIds) {
      addLine(school.id, studentLine({
        schoolId: school.id, schoolYearId: yearId, studentId,
        student: model.students.map(asDoc).find((s) => s.id === studentId),
        feeTypes: model.feeTypes.map(asDoc), payments: model.payments.map(asDoc),
      }));
    }
    model.expenses.forEach((row) => addLine(school.id, operationLine("expense", asDoc(row), school.id, yearId)));
    model.cashInflows.forEach((row) => addLine(school.id, operationLine("cashInflow", asDoc(row), school.id, yearId)));
  }
  return bySchool;
}

function viewFor(data: Scenario, schoolIds: string[], filters: { section?: string; startDate?: string; endDate?: string }) {
  const stored = summaries(data);
  const inputs: SchoolSummaryInput[] = schoolIds.map((schoolId) => {
    const school = data.schools.find((item) => item.id === schoolId)!;
    const year = data.model.schoolYears.find((item) => item.id === school.activeSchoolYearId)!;
    const summary = stored.get(schoolId) ?? { year: {}, days: {}, names: {} };
    const days = Object.entries(summary.days).filter(([day]) => (!filters.startDate || day >= filters.startDate) && (!filters.endDate || day <= filters.endDate)).map(([, counters]) => counters);
    return { schoolId, currency: (year.currency ?? school.currency) as "CDF" | "USD", year: summary.year, days, names: summary.names };
  });
  return summaryView(inputs, { sectionOf: (className) => getClassSection(className as Student["className"]), section: filters.section, dateFilterActive: Boolean(filters.startDate || filters.endDate) });
}

const rowsByName = (rows: { name: string; official?: number; reduction?: number; expected: number; paid: number; remaining: number; rate: number }[]) =>
  rows.map((row) => ({ name: row.name.trim().toLocaleLowerCase("fr"), official: row.official, reduction: row.reduction, expected: row.expected, paid: row.paid, remaining: row.remaining, rate: row.rate }))
    .sort((a, b) => a.name.localeCompare(b.name));

function compare(data: Scenario, scopedSchools: School[], filters: { section?: string; startDate?: string; endDate?: string }) {
  const dateFilterActive = Boolean(filters.startDate || filters.endDate);
  const actual = buildCoordinationDashboardStats(scopedSchools, data.model, { referenceSchoolYear: "2026-2027", section: (filters.section ?? "all") as "all", dateFilterActive, startDate: filters.startDate, endDate: filters.endDate });
  const view = viewFor(data, actual.alignedSchoolIds, filters);
  expect(view.needsFullCalculation).toBe(false);
  expect(view.totalStudents).toBe(actual.totalStudents);
  expect(view.totalClasses).toBe(actual.totalClasses);
  expect(view.totalParents).toBe(actual.totalParents);
  expect(view.totalGirls).toBe(actual.totalGirls);
  expect(view.totalBoys).toBe(actual.totalBoys);
  const name = (schoolId: string) => data.schools.find((school) => school.id === schoolId)?.name ?? schoolId;
  const summaryClassRows = buildDashboardClassRows(view.classRows.flatMap((row) => Array.from({ length: row.total }, (_, index) => ({
    schoolId: row.schoolId, className: row.className, option: row.option || undefined, sexe: index < row.girls ? "F" : index < row.girls + row.boys ? "M" : "X",
  }) as unknown as Student)), name);
  expect(summaryClassRows).toEqual(actual.classRows);
  expect(view.classRows.every((row) => formatStudentClassName({ className: row.className as Student["className"], option: (row.option || undefined) as Student["option"] }).length > 0)).toBe(true);

  const sortGroups = <T extends { currency: string }>(groups: T[]) => [...groups].sort((a, b) => a.currency.localeCompare(b.currency));
  const expectedGroups = sortGroups(actual.financialGroups);
  const summaryGroups = sortGroups(view.financialGroups);
  expect(summaryGroups.map((group) => group.currency)).toEqual(expectedGroups.map((group) => group.currency));
  expectedGroups.forEach((group, index) => {
    const summary = summaryGroups[index]!;
    expect({ official: summary.official, reduction: summary.reduction, expected: summary.expected, paid: summary.paid, expenses: summary.expenses, cashInflows: summary.cashInflows, remaining: summary.remaining, recoveryRate: summary.recoveryRate, formerPaid: summary.formerPaid, unknownCurrencyCount: summary.unknownCurrencyCount })
      .toEqual({ official: group.official, reduction: group.reduction, expected: group.expected, paid: group.paid, expenses: group.expenses, cashInflows: group.cashInflows, remaining: group.remaining, recoveryRate: group.recoveryRate, formerPaid: group.formerPaid ?? 0, unknownCurrencyCount: group.unknownCurrencyCount ?? 0 });
    // Trop-perçu : toujours celui de l'année entière (décision a) ; identique quand aucune date n'est choisie.
    if (!dateFilterActive) expect(summary.overpaid).toBe(group.overpaid);
    expect(rowsByName(summary.feeProgressRows)).toEqual(rowsByName(group.feeProgressRows));
  });
  return { actual, view };
}

describe("Lot A — résumés de l'école = calcul actuel du Dashboard, au centime", () => {
  const seeds = Array.from({ length: 40 }, (_, index) => index + 1);

  it.each(seeds)("toutes les écoles, toutes les sections, sans dates (cas %i)", (seed) => {
    const data = scenario(seed);
    compare(data, data.schools, {});
  });

  it.each(seeds)("une école à la fois et chaque section (cas %i)", (seed) => {
    const data = scenario(seed);
    for (const school of data.schools) {
      for (const section of ["all", "Maternelle", "Primaire", "CTEB", "Secondaire"]) compare(data, [school], { section });
    }
  });

  it.each(seeds)("filtre de dates, avec et sans section (cas %i)", (seed) => {
    const data = scenario(seed);
    compare(data, data.schools, { startDate: "2026-09-10", endDate: "2026-10-20" });
    compare(data, data.schools, { startDate: "2026-10-01", endDate: "2026-10-01", section: "Primaire" });
    compare(data, [data.schools[0]!], { startDate: "2026-11-01" });
  });

  it("le trop-perçu reste celui de l'année entière, même avec un filtre de dates (décision a)", () => {
    const data = scenario(7);
    const allYear = viewFor(data, [data.schools[0]!.id], {});
    const dated = viewFor(data, [data.schools[0]!.id], { startDate: "2026-11-05", endDate: "2026-11-05" });
    expect(dated.financialGroups[0]!.overpaid).toBe(allYear.financialGroups[0]!.overpaid);
  });

  it("une dépense sans monnaie ou un montant illisible : l'écran garde le calcul actuel", () => {
    const missingCurrency = operationLine("expense", { id: "e", schoolId: "s", schoolYearId: "y", amount: 10, spentAt: "2026-10-01" }, "s", "y");
    const view = summaryView([{ schoolId: "s", currency: "USD", year: missingCurrency.c }], { sectionOf: () => "Primaire" });
    expect(view.needsFullCalculation).toBe(true);
    const badAmount = studentLine({ schoolId: "s", schoolYearId: "y", studentId: "a", student: { id: "a", schoolId: "s", schoolYearId: "y", className: "3ème Primaire" },
      feeTypes: [], payments: [{ id: "p", schoolId: "s", studentId: "a", schoolYearId: "y", feeTypeId: "f", amount: 10.005, currency: "USD", paidAt: "2026-10-01" }] });
    expect(summaryView([{ schoolId: "s", currency: "USD", year: badAmount.c }], { sectionOf: () => "Primaire" }).needsFullCalculation).toBe(true);
  });
});
