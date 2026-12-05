/**
 * Lot A — résumés pré-calculés pour tenir jusqu'à 15 000 écoles (étape 1 : calcul partagé, en centimes).
 *
 * Code pur, sans Firestore et sans aucune importation : la fonction serveur s'en sert pour tenir les
 * résumés à jour, et l'application le relit dans un test d'égalité permanent (résumé = calcul actuel
 * du Dashboard, au centime). Mêmes règles que src/utils/dashboardStats.ts, coordinationFinancialsByCurrency.ts,
 * coordinationDashboardStats.ts, stats.ts (frais d'un élève), studentFeeSummary.ts (trop-perçu) et
 * api/_lib/socialSupportMath.js (réductions).
 *
 * Chaque élève (ou chaque dépense, chaque autre entrée) produit une « contribution » : une liste de
 * compteurs entiers (centimes ou nombres). Le résumé de l'école est la somme des contributions ; à chaque
 * changement, le serveur recalcule seulement la contribution touchée et ajoute la différence.
 * Aucune donnée financière n'est destinée au Super admin : ces fiches ne sont lisibles par personne
 * tant que les règles de lecture ne sont pas ajoutées (avec le oui de Pacifique).
 */

/** Version du calcul : un résumé d'une autre version n'est jamais utilisé par un écran. */
export const SUMMARY_CALC_VERSION = 1;

export type Counters = Record<string, number>;
export type LineContribution = {
  /** Compteurs de l'année entière. */
  c: Counters;
  /** Compteurs datés (paiements, dépenses, entrées), par jour « AAAA-MM-JJ ». */
  d: Record<string, Counters>;
  /** Nom affiché de chaque frais (clé = nom en minuscules). */
  names: Record<string, string>;
  /** Ligne en erreur seulement : la fiche à vérifier et pourquoi (jamais un montant). */
  e?: { fiche: string; raison: string };
};
export type SummaryCurrency = "CDF" | "USD";
type Doc = Record<string, unknown> & { id: string };

const CURRENCIES: readonly SummaryCurrency[] = ["CDF", "USD"];
const SCALE = 100;

/** Clé d'un compteur : liste JSON, sans ambiguïté même si un nom de classe ou de frais contient « | » ou « . ». */
export const key = (...parts: string[]) => JSON.stringify(parts);
export const parseKey = (value: string) => JSON.parse(value) as string[];

/** Même règle que src/utils/money.ts (toMoneyMinor) : deux décimales au plus, sinon erreur. */
export function toMinor(value: unknown): number {
  if (typeof value !== "number") throw new Error("Montant invalide ou précision supérieure à deux décimales.");
  const scaled = value * SCALE;
  const minor = Math.round(scaled);
  const tolerance = Math.min(1e-4, Math.max(1e-7, Number.EPSILON * Math.abs(scaled) * 4));
  if (!Number.isFinite(value) || !Number.isSafeInteger(minor) || Math.abs(scaled - minor) > tolerance) {
    throw new Error("Montant invalide ou précision supérieure à deux décimales.");
  }
  return minor;
}

/** Montant d'un frais : accepte aussi « 12.50 » écrit en texte, comme supportBalance. */
function recordedMinor(value: unknown) {
  return toMinor(typeof value === "string" && /^\d+(?:\.\d{1,2})?$/.test(value) ? Number(value) : value);
}

export const fromMinor = (minor: number) => minor / SCALE;

const text = (value: unknown) => (typeof value === "string" ? value : "");
const currencyOf = (value: unknown): SummaryCurrency | undefined => (value === "CDF" || value === "USD" ? value : undefined);
export const feeKeyOf = (name: string) => name.trim().toLowerCase();

function add(counters: Counters, name: string, value: number) {
  if (!value) return;
  const next = (counters[name] ?? 0) + value;
  if (!Number.isSafeInteger(next)) throw new Error("Total financier trop élevé.");
  counters[name] = next;
}
function addDay(line: LineContribution, day: string, name: string, value: number) {
  const counters = line.d[day] ?? {};
  add(counters, name, value);
  if (Object.keys(counters).length) line.d[day] = counters;
  add(line.c, name, value);
}
/** Jour « AAAA-MM-JJ » d'une opération ; une date illisible met la ligne en erreur (retour au calcul actuel). */
const dayOf = (value: unknown) => {
  const day = typeof value === "string" ? value.slice(0, 10) : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("Date d'opération illisible.");
  return day;
};

/** Même règle que feeAppliesToStudent (src/utils/stats.ts). */
function studentFeeTargetKey(student: Doc) {
  const className = text(student.className);
  const option = text(student.option).trim();
  return option && className.includes("Humanité") ? `${className}::option::${option}` : className;
}
export function feeApplies(fee: Doc, student: Doc) {
  if (fee.schoolId && student.schoolId && fee.schoolId !== student.schoolId) return false;
  if (fee.schoolYearId && student.schoolYearId && fee.schoolYearId !== student.schoolYearId) return false;
  if (fee.classOptionKey) return fee.classOptionKey === studentFeeTargetKey(student);
  return !fee.className || fee.className === student.className;
}

/** Réduction d'un frais pour un élève, en centimes : même calcul et mêmes refus que supportBalance. */
function supportMinor(student: Doc, fee: Doc) {
  const official = recordedMinor(fee.amount);
  const entries = Object.values((student.financialSupport ?? {}) as Record<string, { schoolYearId?: unknown; lines?: Record<string, { reductionMinor?: number; commitmentMinor?: number }> }>)
    .filter((item) => item?.schoolYearId === fee.schoolYearId);
  const reduction = entries.reduce((sum, item) => sum + (item.lines?.[fee.id]?.reductionMinor ?? 0), 0);
  const promised = entries.reduce((sum, item) => sum + (item.lines?.[fee.id]?.commitmentMinor ?? 0), 0);
  if (![official, reduction, promised].every((n) => Number.isSafeInteger(n) && n >= 0) || reduction > official) {
    throw new Error("Projection financière incohérente.");
  }
  return { official, reduction, net: Math.max(0, official - reduction) };
}

/** L'élève est compté dans l'année (même filtre que le Dashboard de la Coordination). */
export function isCountedStudent(student: Doc | undefined, schoolId: string, schoolYearId: string): student is Doc {
  return Boolean(student) && student!.schoolId === schoolId && student!.schoolYearId === schoolYearId
    && (student!.status ?? "ACTIVE") === "ACTIVE";
}

const emptyLine = (): LineContribution => ({ c: {}, d: {}, names: {} });
/** Ligne en erreur (montant illisible…) : comptée à part (compteur « err » = école « à vérifier ») ; les écrans
 * reviennent alors au calcul actuel. La fiche fautive et la raison sont gardées pour les journaux. */
const errorLine = (fiche: string, raison: string): LineContribution => ({ c: { [key("err")]: 1 }, d: {}, names: {}, e: { fiche, raison } });
const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 200);
/** Quelle fiche a mis la ligne en erreur : le premier paiement illisible, sinon l'élève (frais ou réduction). */
function faultyFiche(payments: Doc[], fallback: string) {
  for (const payment of payments) {
    try { dayOf(payment.paidAt); toMinor(payment.amount); } catch (error) { return { fiche: `payments/${payment.id}`, raison: reasonOf(error) }; }
  }
  return { fiche: fallback, raison: "" };
}

/**
 * Contribution d'UN élève à SON école pour UNE année.
 * - Élève compté dans l'année : effectifs, frais (officiel, réduction, net), payé par frais et par monnaie,
 *   trop-perçu (année entière) et paiements de l'année par monnaie.
 * - Sinon (ancien élève, élève effacé ou d'une autre année) : seulement ses paiements « ancien élève »
 *   encaissés pendant l'année (lot 27c-2), qui augmentent le prévu et l'encaissé du même montant.
 * `feeTypes` = frais de l'école pour cette année ; `payments` = paiements de l'élève dans l'école (toutes années).
 */
export function studentLine({ schoolId, schoolYearId, studentId, student, feeTypes, payments }: {
  schoolId: string; schoolYearId: string; studentId: string; student?: Doc; feeTypes: Doc[]; payments: Doc[];
}): LineContribution {
  try {
    const line = emptyLine();
    const own = payments.filter((payment) => payment.schoolId === schoolId && payment.studentId === studentId);
    const yearFees = feeTypes.filter((fee) => fee.schoolId === schoolId && fee.schoolYearId === schoolYearId);
    if (!isCountedStudent(student, schoolId, schoolYearId)) {
      own.filter((payment) => payment.formerStudent === true && (payment.collectionSchoolYearId ?? payment.schoolYearId) === schoolYearId)
        .forEach((payment) => {
          const currency = currencyOf(payment.currency);
          if (!currency) return; // jamais compté par le Dashboard (filtre par monnaie)
          const name = text(payment.feeName) || text(yearFees.find((fee) => fee.id === payment.feeTypeId)?.name) || "Frais";
          const feeKey = feeKeyOf(name);
          line.names[feeKey] ??= name;
          addDay(line, dayOf(payment.paidAt), key("fm", currency, feeKey), toMinor(payment.amount));
        });
      return line;
    }

    const className = text(student.className);
    const option = text(student.option).trim();
    const sex = student.sexe === "F" || student.sexe === "M" ? student.sexe : "";
    add(line.c, key("n", className, option, sex), 1);
    if (typeof student.parentId === "string" && student.parentId) add(line.c, key("par", className, option, student.parentId), 1);

    const yearPayments = own.filter((payment) => payment.schoolYearId === schoolYearId);
    const applicable = yearFees.filter((fee) => feeApplies(fee, student));
    const applicableIds = new Set(applicable.map((fee) => fee.id));
    const yearFeeIds = new Set(yearFees.map((fee) => fee.id));
    const overpaid: Record<SummaryCurrency, number> = { CDF: 0, USD: 0 };

    for (const payment of yearPayments) {
      const day = dayOf(payment.paidAt);
      const amount = toMinor(payment.amount);
      const currency = currencyOf(payment.currency);
      if (!currency) { addDay(line, day, key("unk", className, option), 1); continue; }
      addDay(line, day, key("pa", className, option, currency), amount);
      addDay(line, day, key("pn", className, option, currency), 1);
      if (applicableIds.has(String(payment.feeTypeId))) {
        const fee = applicable.find((item) => item.id === payment.feeTypeId)!;
        addDay(line, day, key("fp", className, option, feeKeyOf(text(fee.name)), currency), amount);
      } else if (!payment.formerStudent && yearFeeIds.has(String(payment.feeTypeId)) && !payment.refundedByClassChangeId) {
        // Paiement sur un frais qui ne concerne plus l'élève : trop-perçu (getStudentDetachedPaid).
        overpaid[currency] += amount;
      }
    }

    for (const fee of applicable) {
      const name = text(fee.name);
      const feeKey = feeKeyOf(name);
      line.names[feeKey] ??= name;
      const balance = supportMinor(student, fee);
      add(line.c, key("fo", className, option, feeKey), balance.official);
      add(line.c, key("fr", className, option, feeKey), balance.reduction);
      add(line.c, key("fe", className, option, feeKey), balance.net);
      for (const currency of CURRENCIES) {
        const paid = yearPayments.filter((payment) => payment.feeTypeId === fee.id && payment.currency === currency)
          .reduce((sum, payment) => sum + toMinor(payment.amount), 0);
        overpaid[currency] += Math.max(0, paid - balance.net);
      }
    }
    for (const currency of CURRENCIES) add(line.c, key("ov", className, option, currency), overpaid[currency]);
    return line;
  } catch (error) {
    const own = payments.filter((payment) => payment.schoolId === schoolId && payment.studentId === studentId);
    const found = faultyFiche(own, `students/${studentId}`);
    return errorLine(found.fiche, found.raison || reasonOf(error));
  }
}

/** Contribution d'une dépense ou d'une autre entrée à son école et à son année. */
export function operationLine(kind: "expense" | "cashInflow", operation: Doc | undefined, schoolId: string, schoolYearId: string): LineContribution {
  if (!operation || operation.schoolId !== schoolId || operation.schoolYearId !== schoolYearId) return emptyLine();
  try {
    const line = emptyLine();
    const day = dayOf(kind === "expense" ? operation.spentAt : operation.entryDate);
    const amount = toMinor(operation.amount);
    const currency = currencyOf(operation.currency);
    const prefix = kind === "expense" ? "ex" : "ci";
    if (currency) {
      addDay(line, day, key(prefix, currency), amount);
      addDay(line, day, key(`${prefix}n`, currency), 1);
    } else if (kind === "expense" && !operation.currency) {
      // Ancienne dépense sans monnaie : l'écran la fait vérifier par le serveur ; le résumé ne devine pas.
      addDay(line, day, key("exq"), 1);
    } else {
      addDay(line, day, key("unk"), 1);
    }
    return line;
  } catch (error) {
    return errorLine(`${kind === "expense" ? "expenses" : "cashInflows"}/${operation.id}`, reasonOf(error));
  }
}

/** Différence à ajouter au résumé de l'école et à ses jours ; vide si rien ne change. */
export function lineDelta(before: Pick<LineContribution, "c" | "d"> | undefined, after: Pick<LineContribution, "c" | "d">) {
  const diff = (old: Counters = {}, next: Counters = {}) => {
    const out: Counters = {};
    for (const name of new Set([...Object.keys(old), ...Object.keys(next)])) {
      const value = (next[name] ?? 0) - (old[name] ?? 0);
      if (value) out[name] = value;
    }
    return out;
  };
  const days: Record<string, Counters> = {};
  for (const day of new Set([...Object.keys(before?.d ?? {}), ...Object.keys(after.d)])) {
    const value = diff(before?.d?.[day], after.d[day]);
    if (Object.keys(value).length) days[day] = value;
  }
  return { c: diff(before?.c, after.c), d: days };
}

export const isEmptyLine = (line: Pick<LineContribution, "c" | "d">) => !Object.keys(line.c).length && !Object.keys(line.d).length;

// ---------------------------------------------------------------------------------------------
// Lecture d'un ou de plusieurs résumés d'école : mêmes chiffres que buildCoordinationDashboardStats.
// ---------------------------------------------------------------------------------------------

export type SchoolSummaryInput = {
  schoolId: string;
  /** Monnaie de l'année de l'école (schoolWithYearCurrency). */
  currency: SummaryCurrency;
  /** Compteurs de l'année (fiche `schoolSummaries`). */
  year: Counters;
  /** Avec un filtre de dates : compteurs des jours choisis (fiches `schoolDaySummaries`). */
  days?: Counters[];
  names?: Record<string, string>;
};
export type SummaryFeeRow = { name: string; official: number; reduction: number; expected: number; paid: number; remaining: number; rate: number };
export type SummaryFinancialGroup = {
  currency: SummaryCurrency; official: number; reduction: number; expected: number; paid: number; expenses: number; cashInflows: number;
  remaining: number; overpaid: number; recoveryRate: number; formerPaid: number; unknownCurrencyCount: number; feeProgressRows: SummaryFeeRow[];
};
export type SummaryClassRow = { schoolId: string; className: string; option: string; girls: number; boys: number; total: number };
export type SummaryView = {
  /** Vrai si un chiffre ne peut pas venir du résumé (ligne en erreur, dépense sans monnaie) : l'écran garde le calcul actuel. */
  needsFullCalculation: boolean;
  totalStudents: number; totalClasses: number; totalParents: number; totalGirls: number; totalBoys: number;
  classRows: SummaryClassRow[];
  financialGroups: SummaryFinancialGroup[];
};

const DATED = new Set(["fp", "pa", "pn", "unk", "fm", "ex", "exn", "ci", "cin", "exq"]);

export function summaryView(schools: SchoolSummaryInput[], options: {
  /** Section d'une classe (getClassSection de l'application). */
  sectionOf: (className: string) => string;
  section?: string;
  dateFilterActive?: boolean;
}): SummaryView {
  const allSections = !options.section || options.section === "all";
  const inScope = (className: string) => allSections || options.sectionOf(className) === options.section;
  let needsFullCalculation = false;
  const classRows = new Map<string, SummaryClassRow>();
  const classes = new Set<string>();
  const parents = new Set<string>();
  type Money = { official: number; reduction: number; expected: number; paid: number; overpaid: number; formerPaid: number };
  type FeeMoney = { name: string; official: number; reduction: number; expected: number; paid: number };
  const groups = new Map<SummaryCurrency, { aggregates: { money: Money; rows: Map<string, FeeMoney> }[]; foreignPaid: number; expenses: number; cashInflows: number }>();
  const group = (currency: SummaryCurrency) => {
    const current = groups.get(currency) ?? { aggregates: [], foreignPaid: 0, expenses: 0, cashInflows: 0 };
    groups.set(currency, current);
    return current;
  };
  let unknown = 0;
  // Ordre des groupes : monnaies des écoles, puis monnaies vues dans les opérations.
  for (const school of schools) group(school.currency);

  for (const school of schools) {
    const dated: Counters = {};
    for (const source of options.dateFilterActive ? (school.days ?? []) : [school.year]) {
      for (const [name, value] of Object.entries(source)) if (DATED.has(parseKey(name)[0] ?? "")) dated[name] = (dated[name] ?? 0) + value;
    }
    const money: Money = { official: 0, reduction: 0, expected: 0, paid: 0, overpaid: 0, formerPaid: 0 };
    const rows = new Map<string, FeeMoney>();
    const row = (feeKey: string) => {
      const current = rows.get(feeKey) ?? { name: school.names?.[feeKey] ?? feeKey, official: 0, reduction: 0, expected: 0, paid: 0 };
      rows.set(feeKey, current);
      return current;
    };
    const visit = (counters: Counters, dateSource: boolean) => {
      for (const [name, value] of Object.entries(counters)) {
        if (!value) continue;
        const [kind = "", ...rest] = parseKey(name);
        if (DATED.has(kind) !== dateSource) continue;
        if (kind === "err") { needsFullCalculation = true; continue; }
        if (kind === "exq") { if (allSections) needsFullCalculation = true; continue; }
        if (kind === "ex" || kind === "exn" || kind === "ci" || kind === "cin") {
          if (!allSections) continue;
          const target = group(rest[0] as SummaryCurrency);
          if (kind === "ex") target.expenses += value;
          if (kind === "ci") target.cashInflows += value;
          continue;
        }
        if (kind === "unk" && rest.length === 0) { if (allSections) unknown += value; continue; }
        if (kind === "fm") {
          if (!allSections || rest[0] !== school.currency) continue;
          const fee = row(rest[1] ?? "");
          fee.official += value; fee.expected += value; fee.paid += value;
          money.official += value; money.expected += value; money.paid += value; money.formerPaid += value;
          continue;
        }
        const [className = "", option = "", third = "", fourth = ""] = rest;
        if (!inScope(className)) continue;
        if (kind === "n") {
          const rowKey = key(school.schoolId, className, option);
          const current = classRows.get(rowKey) ?? { schoolId: school.schoolId, className, option, girls: 0, boys: 0, total: 0 };
          current.total += value; if (third === "F") current.girls += value; if (third === "M") current.boys += value;
          classRows.set(rowKey, current);
          classes.add(key(school.schoolId, className));
        } else if (kind === "par") parents.add(key(school.schoolId, third));
        else if (kind === "fo") { row(third).official += value; money.official += value; }
        else if (kind === "fr") { row(third).reduction += value; money.reduction += value; }
        else if (kind === "fe") { row(third).expected += value; money.expected += value; }
        else if (kind === "ov") { if (third === school.currency) money.overpaid += value; }
        else if (kind === "fp") { if (fourth === school.currency) { row(third).paid += value; money.paid += value; } }
        else if (kind === "unk") unknown += value;
        else if (kind === "pa" || kind === "pn") {
          const currency = third as SummaryCurrency;
          if (currency === school.currency) continue;
          const target = group(currency);
          if (kind === "pa") target.foreignPaid += value;
        }
      }
    };
    visit(school.year, false);
    visit(dated, true);
    group(school.currency).aggregates.push({ money, rows });
  }

  const financialGroups = [...groups.entries()].map(([currency, value]): SummaryFinancialGroup => {
    const sum = (pick: (money: Money) => number) => value.aggregates.reduce((total, aggregate) => total + pick(aggregate.money), 0);
    const paid = sum((money) => money.paid);
    const expected = sum((money) => money.expected);
    const merged = new Map<string, FeeMoney>();
    for (const aggregate of value.aggregates) {
      for (const fee of aggregate.rows.values()) {
        if (!(fee.official > 0 || fee.paid > 0)) continue; // même filtre que l'écran, école par école
        const rowKey = fee.name.trim().toLocaleLowerCase("fr");
        const current = merged.get(rowKey) ?? { name: fee.name, official: 0, reduction: 0, expected: 0, paid: 0 };
        current.official += fee.official; current.reduction += fee.reduction; current.expected += fee.expected; current.paid += fee.paid;
        merged.set(rowKey, current);
      }
    }
    const feeProgressRows = [...merged.values()]
      .sort((first, second) => Number(second.name.trim().toLowerCase() === "minerval") - Number(first.name.trim().toLowerCase() === "minerval")
        || first.name.localeCompare(second.name, "fr"))
      .map((fee) => ({
        name: fee.name, official: fromMinor(fee.official), reduction: fromMinor(fee.reduction), expected: fromMinor(fee.expected), paid: fromMinor(fee.paid),
        remaining: fromMinor(Math.max(0, fee.expected - fee.paid)), rate: fee.expected > 0 ? Math.round((fee.paid / fee.expected) * 100) : 0,
      }));
    return {
      currency,
      official: fromMinor(sum((money) => money.official)),
      reduction: fromMinor(sum((money) => money.reduction)),
      expected: fromMinor(expected),
      paid: fromMinor(paid + value.foreignPaid),
      expenses: fromMinor(value.expenses),
      cashInflows: fromMinor(value.cashInflows),
      remaining: fromMinor(Math.max(0, expected - paid)),
      overpaid: fromMinor(sum((money) => money.overpaid)),
      recoveryRate: expected > 0 ? Math.round((paid / expected) * 100) : 0,
      formerPaid: fromMinor(sum((money) => money.formerPaid)),
      unknownCurrencyCount: unknown,
      feeProgressRows,
    };
  });

  const rows = [...classRows.values()];
  return {
    needsFullCalculation,
    totalStudents: rows.reduce((total, row) => total + row.total, 0),
    totalClasses: classes.size,
    totalParents: parents.size,
    totalGirls: rows.reduce((total, row) => total + row.girls, 0),
    totalBoys: rows.reduce((total, row) => total + row.boys, 0),
    classRows: rows,
    financialGroups,
  };
}

// ---------------------------------------------------------------------------------------------
// Écritures d'une ligne (sans Firestore) : partagées par la fonction serveur et le script de remplissage.
// ---------------------------------------------------------------------------------------------

export const SUMMARY_PATHS = {
  studentLines: "summaryStudentLines",
  operationLines: "summaryOperationLines",
  school: "schoolSummaries",
  day: "schoolDaySummaries",
} as const;

export type SummaryWrite =
  | { kind: "set"; path: string; data: Record<string, unknown> }
  | { kind: "delete"; path: string }
  | { kind: "increment"; path: string; fields: Record<string, unknown>; increments: Counters };

/**
 * Écritures à faire pour remplacer une ligne : la ligne elle-même, puis la différence sur le résumé de
 * l'école et sur chaque jour touché. Rien si la ligne ne change pas (aucune écriture inutile).
 */
export function lineWrites(linePath: string, scope: { schoolId: string; schoolYearId: string }, extra: Record<string, unknown>, old: LineContribution | undefined, next: LineContribution, now: string): SummaryWrite[] {
  const delta = lineDelta(old, next);
  const namesChanged = JSON.stringify(old?.names ?? {}) !== JSON.stringify(next.names);
  if (!Object.keys(delta.c).length && !Object.keys(delta.d).length && !namesChanged) return [];
  const writes: SummaryWrite[] = [isEmptyLine(next)
    ? { kind: "delete", path: linePath }
    : { kind: "set", path: linePath, data: { ...extra, ...scope, calcVersion: SUMMARY_CALC_VERSION, c: next.c, d: next.d, names: next.names, ...(next.e ? { e: next.e } : {}), updatedAt: now } }];
  const base = `${scope.schoolId}__${scope.schoolYearId}`;
  if (Object.keys(delta.c).length || (namesChanged && Object.keys(next.names).length)) {
    writes.push({ kind: "increment", path: `${SUMMARY_PATHS.school}/${base}`, fields: { ...scope, calcVersion: SUMMARY_CALC_VERSION, updatedAt: now, names: next.names }, increments: delta.c });
  }
  for (const [day, increments] of Object.entries(delta.d)) {
    writes.push({ kind: "increment", path: `${SUMMARY_PATHS.day}/${base}__${day}`, fields: { ...scope, day, calcVersion: SUMMARY_CALC_VERSION, updatedAt: now }, increments });
  }
  return writes;
}

