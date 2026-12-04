import { describe, expect, it } from "vitest";
import type { CashInflow, Expense, FeeType, Payment, School, SchoolYear, Student } from "../types";
import { operationLine, studentLine, type Counters, type LineContribution } from "../../functions/src/summaries/summaryMath";
import { buildCoordinationDashboardStats, type CoordinationDashboardModel } from "./coordinationDashboardStats";
import { coordinationSummaryFigures, summaryWindowKey, type CoordinationSummaryState, type SummaryWindow } from "./coordinationSummaryFigures";
import { buildDashboardCollectedArrears } from "./dashboardCollectedArrears";
import { buildDashboardTransactionDayRows } from "./dashboardStats";
import { getTransactionPeriodDates } from "./dashboardDates";
import { resolveSchoolCurrency } from "./currency";
import { summaryOperationRange, summaryScreensOn } from "../services/coordinationSummaryModel";

/**
 * Lot A, choix A — les DEUX chemins du Dashboard de la Coordination donnent les MÊMES montants, au centime :
 * « résumés » (1 fiche par école + lignes de la période) et « calcul actuel » (modèle complet).
 * Seule différence voulue (décision a de Pacifique, 30/11) : avec un filtre de dates, le trop-perçu reste celui de l'année.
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

const NOW = new Date("2026-10-22T12:00:00");
const TODAY = "2026-10-22";
const CLASSES = ["1ère Maternelle", "3ème Primaire", "6ème Primaire", "7ème CTEB", "4ème Humanités"] as const;
const OPTIONS = ["", "Scientifique", "Commerciale et Gestion"];
const FEES = ["Minerval", "Frais de bus", "minerval ", "Assurance"];
// Jours dans la semaine affichée (18-22/10), juste avant, et loin avant.
const DAYS = ["2026-09-02", "2026-10-01", "2026-10-16", "2026-10-19", "2026-10-21", "2026-10-22"];

function scenario(seed: number, options: { foreign?: boolean } = {}) {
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
  const id = (prefix: string) => `${prefix}${seed}-${String(next++).padStart(4, "0")}`;
  for (let s = 0; s < 3; s += 1) {
    const schoolId = id("school");
    const currency = pick(["CDF", "USD"] as const);
    const activeYear = id("year");
    const oldYear = id("year");
    const yearName = s === 2 && rnd() < 0.4 ? "2025-2026" : "2026-2027";
    // Monnaie de l'école parfois différente de celle de son année (cas réel des anciennes écoles).
    schools.push({ id: schoolId, name: `École ${s}`, currency: rnd() < 0.8 ? currency : pick(["CDF", "USD"] as const), activeSchoolYearId: activeYear } as unknown as School);
    schoolYears.push({ id: activeYear, schoolId, name: yearName, currency } as unknown as SchoolYear);
    schoolYears.push({ id: oldYear, schoolId, name: "2025-2026" } as unknown as SchoolYear);
    const fees: FeeType[] = [];
    for (let f = 0; f < 6; f += 1) {
      const className = pick(CLASSES);
      const option = className.includes("Humanité") ? pick(OPTIONS) : "";
      fees.push({
        id: id("fee"), schoolId, schoolYearId: rnd() < 0.9 ? activeYear : oldYear, name: pick(FEES), amount: cents(300),
        ...(rnd() < 0.2 ? {} : option ? { className, classOptionKey: `${className}::option::${option}` } : { className }),
      } as unknown as FeeType);
    }
    feeTypes.push(...fees);
    for (let e = 0; e < 12; e += 1) {
      const className = pick(CLASSES);
      const studentId = id("student");
      const yearFees = fees.filter((fee) => fee.schoolYearId === activeYear);
      const supportFee = pick(yearFees);
      const support = rnd() < 0.3 && supportFee ? {
        financialSupport: { d1: { id: "d1", schoolYearId: activeYear, thirdPartyName: "", lines: { [supportFee.id]: { reductionMinor: Math.floor(Math.round(supportFee.amount * 100) * rnd()), commitmentMinor: 0 } } } },
      } : {};
      students.push({
        id: studentId, schoolId, schoolYearId: rnd() < 0.85 ? activeYear : oldYear, className, nom: `Nom${e}`, postnom: "", prenom: "",
        option: className.includes("Humanité") ? pick(OPTIONS) || undefined : undefined,
        sexe: pick(["F", "M", "M", "F", "X"]), status: pick([undefined, "ACTIVE", "ACTIVE", "EXITED"]),
        parentId: rnd() < 0.7 ? `parent-${Math.floor(rnd() * 6)}` : undefined, ...support,
      } as unknown as Student);
      for (let p = 0; p < Math.floor(rnd() * 5); p += 1) {
        const fee = pick(fees);
        const arrears = rnd() < 0.2;
        payments.push({
          id: id("pay"), schoolId, studentId, feeTypeId: fee.id, schoolYearId: arrears ? oldYear : rnd() < 0.9 ? activeYear : oldYear,
          ...(arrears ? { collectionSchoolYearId: activeYear, currentStudentId: studentId } : {}),
          ...(rnd() < 0.1 ? { formerStudent: true, feeName: rnd() < 0.5 ? fee.name : undefined } : {}),
          ...(rnd() < 0.05 ? { refundedByClassChangeId: "cc" } : {}),
          currency: options.foreign ? pick(["CDF", "USD"]) : currency, amount: cents(200), cashierName: "Caisse",
          paidAt: `${pick(DAYS)}T10:00:00.000Z`, createdAt: `${pick(DAYS)}T10:00:00.000Z`,
        } as unknown as Payment);
      }
    }
    for (let x = 0; x < 4; x += 1) {
      expenses.push({ id: id("exp"), schoolId, schoolYearId: rnd() < 0.85 ? activeYear : oldYear, amount: cents(90), currency: options.foreign ? pick(["CDF", "USD"] as const) : currency, spentAt: pick(DAYS), category: "autre", cashierName: "Caisse" } as unknown as Expense);
      cashInflows.push({ id: id("in"), schoolId, schoolYearId: activeYear, amount: cents(90), currency: options.foreign ? pick(["CDF", "USD"] as const) : currency, entryDate: pick(DAYS), createdAt: `${pick(DAYS)}T09:00:00.000Z` } as unknown as CashInflow);
    }
  }
  const model: CoordinationDashboardModel = { students, feeTypes, payments, expenses, cashInflows, personnel: [], schoolYears };
  return { schools, model };
}
type Scenario = ReturnType<typeof scenario>;
const asDoc = (row: object) => row as unknown as { id: string } & Record<string, unknown>;

/** Ce que le serveur tient pour chaque école (année active) : fiche de l'année + fiches des jours. */
function serverSummaries({ schools, model }: Scenario) {
  const out = new Map<string, { year: Counters; days: Record<string, Counters>; names: Record<string, string> }>();
  for (const school of schools) {
    const current = { year: {} as Counters, days: {} as Record<string, Counters>, names: {} as Record<string, string> };
    const add = (line: LineContribution) => {
      for (const [name, value] of Object.entries(line.c)) current.year[name] = (current.year[name] ?? 0) + value;
      for (const [day, counters] of Object.entries(line.d)) {
        const target = current.days[day] ?? {};
        for (const [name, value] of Object.entries(counters)) target[name] = (target[name] ?? 0) + value;
        current.days[day] = target;
      }
      Object.assign(current.names, line.names);
    };
    const yearId = school.activeSchoolYearId;
    const ids = new Set([...model.students.filter((s) => s.schoolId === school.id).map((s) => s.id), ...model.payments.filter((p) => p.schoolId === school.id).map((p) => p.studentId)]);
    for (const studentId of ids) add(studentLine({ schoolId: school.id, schoolYearId: yearId, studentId, student: model.students.map(asDoc).find((s) => s.id === studentId), feeTypes: model.feeTypes.map(asDoc), payments: model.payments.map(asDoc) }));
    model.expenses.forEach((row) => add(operationLine("expense", asDoc(row), school.id, yearId)));
    (model.cashInflows ?? []).forEach((row) => add(operationLine("cashInflow", asDoc(row), school.id, yearId)));
    out.set(school.id, current);
  }
  return out;
}

/** Ce que lit le mode résumés (même règle que loadSummarySchoolRows) : résumés + lignes de la période seulement. */
function summaryRead(data: Scenario, window: SummaryWindow): { state: CoordinationSummaryState; model: CoordinationDashboardModel } {
  const range = summaryOperationRange(window, NOW)!;
  const stored = serverSummaries(data);
  const activeYear = new Map(data.schools.map((school) => [school.id, school.activeSchoolYearId]));
  const inRange = (value: string) => value >= range.start && value <= `${range.end}`;
  const own = (row: { schoolId: string; schoolYearId: string }) => activeYear.get(row.schoolId) === row.schoolYearId;
  const periodPayments = data.model.payments.filter((payment) => own(payment) && inRange(payment.paidAt));
  const arrears = data.model.payments.filter((payment) => activeYear.get(payment.schoolId) === payment.collectionSchoolYearId);
  const wanted = new Set([...periodPayments.map((p) => `${p.schoolId}:${p.studentId}`), ...arrears.map((p) => `${p.schoolId}:${p.currentStudentId ?? ""}`)]);
  return {
    state: {
      window,
      summaries: Object.fromEntries(data.schools.map((school) => [school.id, { schoolId: school.id, schoolYearId: school.activeSchoolYearId, calcVersion: 1, complete: true, screens: true, c: stored.get(school.id)!.year, names: stored.get(school.id)!.names }])),
      days: window.dateFilterActive ? Object.fromEntries(data.schools.map((school) => [school.id, Object.entries(stored.get(school.id)!.days)
        .filter(([day]) => day >= window.startDate && day <= window.endDate).map(([day, c]) => ({ schoolId: school.id, schoolYearId: school.activeSchoolYearId, day, calcVersion: 1, c }))])) : undefined,
    },
    model: {
      students: data.model.students.filter((student) => wanted.has(`${student.schoolId}:${student.id}`)),
      feeTypes: data.model.feeTypes.filter(own),
      payments: [...new Map([...periodPayments, ...arrears].map((payment) => [`${payment.schoolId}:${payment.id}`, payment])).values()],
      expenses: data.model.expenses.filter((expense) => own(expense) && inRange(expense.spentAt)),
      cashInflows: (data.model.cashInflows ?? []).filter((inflow) => own(inflow) && inRange(inflow.entryDate)),
      personnel: [], schoolYears: data.model.schoolYears,
    },
  };
}

const byName = <T extends { name: string }>(rows: T[]) => rows.map((row) => ({ ...row, name: row.name.trim().toLocaleLowerCase("fr") }))
  .sort((a, b) => a.name.localeCompare(b.name) || JSON.stringify(a).localeCompare(JSON.stringify(b)));

/** Ce que le Dashboard affiche (mêmes formules que CoordinationDashboard.tsx), à partir d'un modèle et de chiffres. */
function screen(data: Scenario, scoped: School[], model: CoordinationDashboardModel, window: SummaryWindow, section: "all" | "Primaire" | "Secondaire", figures?: ReturnType<typeof coordinationSummaryFigures>) {
  const filters = { referenceSchoolYear: "2026-2027", section, dateFilterActive: window.dateFilterActive, startDate: window.startDate, endDate: window.endDate };
  const base = buildCoordinationDashboardStats(scoped, model, filters);
  const stats = figures ? { ...base, ...figures } : base;
  const scope = buildCoordinationDashboardStats(scoped, model, { referenceSchoolYear: "2026-2027", section });
  const start = window.dateFilterActive ? window.startDate : window.today;
  const end = window.dateFilterActive ? window.endDate : window.today;
  const byDate = (value: string) => value.slice(0, 10) >= start && value.slice(0, 10) <= end;
  const schoolById = new Map(scoped.map((school) => [school.id, school]));
  const crossCurrency = figures ? figures.crossCurrency : [...base.payments, ...base.expenses, ...base.cashInflows]
    .some((operation) => operation.currency && operation.currency !== resolveSchoolCurrency(schoolById.get(operation.schoolId) ?? {}));
  const arrears = buildDashboardCollectedArrears(model.payments, {
    currentYearBySchoolId: new Map(scoped.filter((school) => stats.alignedSchoolIds.includes(school.id)).map((school) => [school.id, school.activeSchoolYearId] as const)),
    visibleStudentKeys: new Set(stats.students.map((student) => `${student.schoolId}:${student.id}`)), startDate: start, endDate: end, applicableCurrencies: ["CDF", "USD"],
  });
  const chart = (["week", "last5"] as const).map((period) => stats.financialGroups.map((group) => {
    const ids = new Set(scoped.filter((school) => resolveSchoolCurrency(school) === group.currency).map((school) => school.id));
    return buildDashboardTransactionDayRows({ dates: getTransactionPeriodDates(period, NOW), payments: scope.payments.filter((p) => ids.has(p.schoolId)),
      expenses: scope.expenses.filter((e) => ids.has(e.schoolId)), studentIds: new Set(scope.students.filter((s) => ids.has(s.schoolId)).map((s) => s.id)), includeExpenses: section === "all" })
      .map((row) => ({ date: row.date, payments: row.payments, expenses: row.expenses, items: [...row.paymentsForDate, ...row.expensesForDate].map((item) => item.id).sort() }));
  }));
  return {
    totals: [stats.totalStudents, stats.totalClasses, stats.totalParents, stats.totalGirls, stats.totalBoys],
    classRows: stats.classRows,
    // Montants identiques au centime ; l'ORDRE des lignes de frais (et la casse d'un même frais écrit « minerval » /
    // « Minerval ») dépend, dans le calcul actuel, de l'ordre de lecture des élèves : comparé trié par nom.
    groups: stats.financialGroups.map((group) => ({
      currency: group.currency, official: group.official, reduction: group.reduction, expected: group.expected, paid: group.paid,
      expenses: group.expenses, cashInflows: group.cashInflows, remaining: group.remaining, overpaid: group.overpaid,
      recoveryRate: group.recoveryRate, formerPaid: group.formerPaid ?? 0, unknownCurrencyCount: group.unknownCurrencyCount ?? 0,
      feeProgressRows: byName(group.feeProgressRows), feeShares: byName(group.feeShares),
    })),
    transactions: [
      ...stats.payments.filter((p) => byDate(p.paidAt)).map((p) => `P:${p.schoolId}:${p.id}`),
      ...stats.expenses.filter((e) => byDate(e.spentAt)).map((e) => `D:${e.schoolId}:${e.id}`),
      ...stats.cashInflows.filter((i) => byDate(i.entryDate)).map((i) => `E:${i.schoolId}:${i.id}`),
    ].sort(),
    arrears, chart, crossCurrency, aligned: stats.alignedSchoolIds,
  };
}

function bothPaths(data: Scenario, scoped: School[], window: SummaryWindow, section: "all" | "Primaire" | "Secondaire") {
  const read = summaryRead(data, window);
  const full = screen(data, scoped, data.model, window, section);
  const figures = coordinationSummaryFigures({ schools: scoped, schoolYears: read.model.schoolYears, alignedSchoolIds: full.aligned, summary: read.state, section });
  return { full, figures, light: figures ? screen(data, scoped, read.model, window, section, figures) : undefined };
}

const WINDOWS: SummaryWindow[] = [
  { dateFilterActive: false, startDate: TODAY, endDate: TODAY, today: TODAY },
  { dateFilterActive: true, startDate: "2026-10-01", endDate: "2026-10-21", today: TODAY },
  { dateFilterActive: true, startDate: "2026-10-19", endDate: "2026-10-19", today: TODAY },
];

describe("Lot A, choix A — Dashboard Coordination : résumés = calcul actuel, au centime", () => {
  const seeds = Array.from({ length: 30 }, (_, index) => index + 1);

  it.each(seeds)("toutes les écoles puis chaque école, sections et périodes (cas %i)", (seed) => {
    for (const foreign of [false, true]) {
      const data = scenario(seed, { foreign });
      for (const scoped of [data.schools, ...data.schools.map((school) => [school])]) {
        for (const window of WINDOWS) {
          for (const section of ["all", "Primaire", "Secondaire"] as const) {
            const { full, figures, light } = bothPaths(data, scoped, window, section);
            if (!full.aligned.length) continue;
            expect(figures, `cas ${seed} ${foreign} ${summaryWindowKey(window)} ${section}`).not.toBeNull();
            const groups = window.dateFilterActive ? full.groups.map((group) => ({ ...group, overpaid: 0 })) : full.groups;
            const lightGroups = window.dateFilterActive ? light!.groups.map((group) => ({ ...group, overpaid: 0 })) : light!.groups;
            expect({ ...light!, groups: lightGroups }).toEqual({ ...full, groups });
          }
        }
      }
    }
  });

  it("filtre de dates : le trop-perçu reste celui de l'année entière (décision a), sans rien changer d'autre", () => {
    const data = scenario(3);
    const year = bothPaths(data, data.schools, WINDOWS[0]!, "all");
    const dated = bothPaths(data, data.schools, WINDOWS[2]!, "all");
    expect(dated.figures!.financialGroups.map((group) => group.overpaid)).toEqual(year.figures!.financialGroups.map((group) => group.overpaid));
  });

  it("garde-fou : résumé incomplet, ligne en erreur, monnaie inconnue ou dépense sans monnaie ⇒ calcul actuel", () => {
    const data = scenario(5);
    const read = summaryRead(data, WINDOWS[0]!);
    const aligned = screen(data, data.schools, data.model, WINDOWS[0]!, "all").aligned;
    const run = (change: (summary: CoordinationSummaryState["summaries"][string]) => object) => coordinationSummaryFigures({
      schools: data.schools, schoolYears: data.model.schoolYears, alignedSchoolIds: aligned, section: "all",
      summary: { ...read.state, summaries: { ...read.state.summaries, [aligned[0]!]: change(read.state.summaries[aligned[0]!]!) } },
    });
    expect(run((summary) => summary)).not.toBeNull();
    expect(run((summary) => ({ ...summary, complete: false }))).toBeNull();
    expect(run((summary) => ({ ...summary, calcVersion: 2 }))).toBeNull();
    expect(run((summary) => ({ ...summary, c: { ...(summary.c as Counters), [JSON.stringify(["err"])]: 1 } }))).toBeNull();
    expect(run((summary) => ({ ...summary, c: { ...(summary.c as Counters), [JSON.stringify(["unk"])]: 1 } }))).toBeNull();
    expect(run((summary) => ({ ...summary, c: { ...(summary.c as Counters), [JSON.stringify(["exq"])]: 1 } }))).toBeNull();
    // Filtre de dates sans fiches de jours lues : calcul actuel.
    expect(coordinationSummaryFigures({ schools: data.schools, schoolYears: data.model.schoolYears, alignedSchoolIds: aligned, section: "all", summary: { ...read.state, window: WINDOWS[1]!, days: undefined } })).toBeNull();
  });
});

describe("Lot A — interrupteur de bascule et période lue", () => {
  const scope = { schoolId: "s", schoolYearId: "y" };
  const summary = { schoolId: "s", schoolYearId: "y", calcVersion: 1, complete: true, c: {} };

  it("le résumé ne sert à l'écran que si l'interrupteur est posé, en plus de la marque « complete »", () => {
    expect(summaryScreensOn(scope, summary)).toBe(false);
    expect(summaryScreensOn(scope, { ...summary, screens: false })).toBe(false);
    expect(summaryScreensOn(scope, { ...summary, screens: "true" } as never)).toBe(false);
    expect(summaryScreensOn(scope, { ...summary, screens: true })).toBe(true);
    expect(summaryScreensOn(scope, { ...summary, screens: true, complete: false })).toBe(false);
    expect(summaryScreensOn(scope, undefined)).toBe(false);
  });

  it("période lue : semaine et 5 derniers jours du graphique, plus le filtre ; trop longue ou vide ⇒ calcul actuel", () => {
    expect(summaryOperationRange(WINDOWS[0]!, NOW)).toEqual({ start: "2026-10-18", end: "2026-10-25" });
    expect(summaryOperationRange(WINDOWS[1]!, NOW)).toEqual({ start: "2026-10-01", end: "2026-10-25" });
    expect(summaryOperationRange({ ...WINDOWS[1]!, startDate: "" }, NOW)).toBeNull();
    expect(summaryOperationRange({ ...WINDOWS[1]!, startDate: "2026-01-01" }, NOW)).toBeNull();
    expect(summaryOperationRange({ ...WINDOWS[1]!, startDate: "2026-10-22", endDate: "2026-10-01" }, NOW)).toBeNull();
  });
});
