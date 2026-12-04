import { collection, doc, documentId, getDoc, getDocs, limit, query, startAfter, where, type Firestore, type QueryDocumentSnapshot } from "@firebase/firestore";
import { db } from "../firebase";
import type { AppUser, CashInflow, Expense, FeeType, Payment, School, SchoolYear, Student } from "../types";
import { SUMMARY_CALC_VERSION, SUMMARY_PATHS } from "../../functions/src/summaries/summaryMath";
import { getTransactionPeriodDates } from "../utils/dashboardDates";
import type { CoordinationSummaryState, SummaryWindow } from "../utils/coordinationSummaryFigures";
import { loadActiveYearRows, loadBySchools, loadPersonnelBySchools, type CoordinationDashboardReadModel } from "./coordinationReadModel";
import { MAX_SUMMARY_DAYS, summaryDays, summaryUsable, type SummaryDoc } from "./schoolSummaryRead";

/**
 * Lot A, choix A — lecture « résumés » du Dashboard de la Coordination et de la Sous-coordination.
 *
 * INTERRUPTEUR DE BASCULE : un résumé n'est utilisé par l'écran que s'il porte `screens: true`, posé par l'étape
 * « basculer » du script scripts/lotASummaryRebuild.ts (bloc 4, après 3 jours sans écart). La marque « complete »
 * (bloc 2) ne suffit pas. Tant que l'interrupteur n'est pas posé pour TOUTES les écoles, le Dashboard garde le
 * calcul actuel, exactement comme avant.
 *
 * Lectures en mode résumés : 1 résumé par école (+ les fiches des jours d'un filtre de dates), les frais, les
 * années, le personnel, les arriérés encaissés de l'année, et SEULEMENT les paiements, dépenses et entrées de la
 * période affichée (liste « Transactions » et graphique), avec leurs élèves.
 */

/** Le résumé peut-il servir à l'écran ? Complet, bonne version, bonne école et année, ET interrupteur posé. */
export function summaryScreensOn(scope: { schoolId: string; schoolYearId: string }, data: SummaryDoc | undefined): data is SummaryDoc {
  return summaryUsable(scope, data) && (data as { screens?: unknown }).screens === true;
}

/** Jours à lire pour les listes et le graphique (5 derniers jours, semaine, jour ou filtre) ; null = trop long. */
export function summaryOperationRange(window: SummaryWindow, now = new Date()) {
  if (window.dateFilterActive && (!window.startDate || !window.endDate || window.startDate > window.endDate)) return null;
  const chartDays = [...getTransactionPeriodDates("week", now), ...getTransactionPeriodDates("last5", now), window.today];
  const start = [window.dateFilterActive ? window.startDate : window.today, ...chartDays].sort()[0]!;
  const end = [window.dateFilterActive ? window.endDate : window.today, ...chartDays].sort().at(-1)!;
  if (summaryDays(start, end).length === 0) return null; // plus de MAX_SUMMARY_DAYS jours : calcul actuel
  if (window.dateFilterActive && summaryDays(window.startDate, window.endDate).length === 0) return null;
  return { start, end };
}

const store = () => db as unknown as Firestore;

async function readSummary(schoolId: string, schoolYearId: string) {
  return (await getDoc(doc(store(), SUMMARY_PATHS.school, `${schoolId}__${schoolYearId}`))).data() as SummaryDoc | undefined;
}

/** Fiches de jours d'une école : seulement les jours qui existent (pas de lecture d'un jour sans opération). */
async function readDays(schoolId: string, schoolYearId: string, start: string, end: string) {
  const snapshot = await getDocs(query(collection(store(), SUMMARY_PATHS.day), where("schoolId", "==", schoolId), where("schoolYearId", "==", schoolYearId),
    where("day", ">=", start), where("day", "<=", end), limit(MAX_SUMMARY_DAYS + 1)));
  return snapshot.docs.map((item) => item.data() as SummaryDoc & { day?: unknown });
}

/** Lignes d'une école pour son année active, dont la date (texte « AAAA-MM-JJ… ») est dans la période. */
async function loadRangeRows<T extends { id: string }>(name: string, activeYears: Readonly<Record<string, string>>, dateField: string, start: string, end: string) {
  const perSchool = await Promise.all(Object.entries(activeYears).map(async ([schoolId, yearId]) => {
    const rows: T[] = [];
    let cursor: QueryDocumentSnapshot | undefined;
    do {
      const snapshot = await getDocs(query(collection(store(), name), where("schoolId", "==", schoolId), where("schoolYearId", "==", yearId),
        where(dateField, ">=", start), where(dateField, "<=", `${end}`), ...(cursor ? [startAfter(cursor)] : []), limit(500)));
      snapshot.docs.forEach((item) => rows.push({ id: item.id, ...item.data() } as T));
      cursor = snapshot.docs.at(-1);
      if (snapshot.docs.length < 500) break;
    } while (cursor);
    return rows;
  }));
  return perSchool.flat();
}

/** Élèves cités par les paiements lus (par 30, école par école : même règle de lecture que les listes d'élèves). */
async function loadStudentsById(keys: readonly { schoolId: string; studentId: string }[]) {
  const bySchool = new Map<string, Set<string>>();
  keys.forEach(({ schoolId, studentId }) => { if (studentId) bySchool.set(schoolId, (bySchool.get(schoolId) ?? new Set()).add(studentId)); });
  const batches = [...bySchool.entries()].flatMap(([schoolId, ids]) => {
    const list = [...ids].sort();
    return Array.from({ length: Math.ceil(list.length / 30) }, (_, index) => ({ schoolId, ids: list.slice(index * 30, index * 30 + 30) }));
  });
  const rows = await Promise.all(batches.map(async ({ schoolId, ids }) => (await getDocs(query(collection(store(), "students"), where("schoolId", "==", schoolId), where(documentId(), "in", ids))))
    .docs.map((item) => ({ id: item.id, ...item.data() } as Student))));
  return rows.flat();
}

export type SummarySchoolRows = { schoolIds: string[]; summaries: Record<string, SummaryDoc>; days?: Record<string, SummaryDoc[]>; students: Student[]; feeTypes: FeeType[]; payments: Payment[]; expenses: Expense[]; cashInflows: CashInflow[] };

/** Résumés et lignes de la période pour quelques écoles ; null = garde-fou refusé (calcul actuel). */
export async function loadSummarySchoolRows(schoolIds: readonly string[], activeYears: Readonly<Record<string, string>>, window: SummaryWindow, now = new Date()): Promise<SummarySchoolRows | null> {
  if (!db || !schoolIds.length) return null;
  const range = summaryOperationRange(window, now);
  const scoped = Object.fromEntries([...new Set(schoolIds)].map((schoolId) => [schoolId, activeYears[schoolId] ?? ""]));
  if (!range || Object.values(scoped).some((yearId) => !yearId)) return null;
  try {
    const entries = Object.entries(scoped);
    const docs = await Promise.all(entries.map(([schoolId, yearId]) => readSummary(schoolId, yearId)));
    if (docs.some((data, index) => !summaryScreensOn({ schoolId: entries[index]![0], schoolYearId: entries[index]![1] }, data))) return null;
    const days = window.dateFilterActive ? await Promise.all(entries.map(([schoolId, yearId]) => readDays(schoolId, yearId, window.startDate, window.endDate))) : undefined;
    if (days?.some((list) => list.length > MAX_SUMMARY_DAYS || list.some((day) => day.calcVersion !== SUMMARY_CALC_VERSION))) return null;
    const [feeTypes, arrears, payments, expenses, cashInflows] = await Promise.all([
      loadActiveYearRows<FeeType>("feeTypes", scoped),
      // Arriérés encaissés cette année : tous (peu nombreux), comme le calcul actuel (bandeau et contrôle des monnaies).
      loadActiveYearRows<Payment>("payments", scoped, "collectionSchoolYearId"),
      loadRangeRows<Payment>("payments", scoped, "paidAt", range.start, range.end),
      loadRangeRows<Expense>("expenses", scoped, "spentAt", range.start, range.end),
      loadRangeRows<CashInflow>("cashInflows", scoped, "entryDate", range.start, range.end),
    ]);
    const students = await loadStudentsById([
      ...payments.map((payment) => ({ schoolId: payment.schoolId, studentId: payment.studentId })),
      ...arrears.map((payment) => ({ schoolId: payment.schoolId, studentId: payment.currentStudentId ?? "" })),
    ]);
    const allPayments = [...new Map([...payments, ...arrears].map((payment) => [`${payment.schoolId}:${payment.id}`, payment])).values()];
    return {
      schoolIds: entries.map(([schoolId]) => schoolId),
      summaries: Object.fromEntries(entries.map(([schoolId], index) => [schoolId, docs[index]!])),
      days: days ? Object.fromEntries(entries.map(([schoolId], index) => [schoolId, days[index]!])) : undefined,
      students, feeTypes, payments: allPayments, expenses, cashInflows,
    };
  } catch {
    return null; // réseau, droit de lecture, index absent : calcul actuel
  }
}

/** Chargement complet du Dashboard en mode résumés ; null = calcul actuel. */
export async function loadCoordinationSummaryModel(schools: readonly Pick<School, "id">[], activeYears: Readonly<Record<string, string>>, isDelegate: boolean, window: SummaryWindow, now = new Date())
  : Promise<{ model: CoordinationDashboardReadModel; summary: CoordinationSummaryState } | null> {
  const schoolIds = schools.map((school) => school.id);
  const [rows, personnel, schoolYears] = await Promise.all([
    loadSummarySchoolRows(schoolIds, activeYears, window, now),
    loadPersonnelBySchools(schoolIds).catch(() => null),
    loadBySchools<SchoolYear>("schoolYears", schoolIds, isDelegate).catch(() => null),
  ]);
  if (!rows || !personnel || !schoolYears) return null;
  return {
    model: { students: rows.students, feeTypes: rows.feeTypes, payments: rows.payments, expenses: rows.expenses, cashInflows: rows.cashInflows, personnel: personnel as AppUser[], schoolYears },
    summary: { window, summaries: rows.summaries, days: rows.days },
  };
}

/** Avant d'écouter : toutes les écoles ont-elles l'interrupteur posé ? (1 lecture par école.) */
export async function coordinationSummaryScreensOn(schools: readonly Pick<School, "id">[], activeYears: Readonly<Record<string, string>>) {
  if (!db || !schools.length) return false;
  try {
    const checks = await Promise.all(schools.map(async (school) => {
      const yearId = activeYears[school.id] ?? "";
      return Boolean(yearId) && summaryScreensOn({ schoolId: school.id, schoolYearId: yearId }, await readSummary(school.id, yearId));
    }));
    return checks.every(Boolean);
  } catch {
    return false;
  }
}

/** Remplace, dans le modèle et l'état affichés, les écoles relues (même ordre que le chargement complet). */
export function mergeSummaryState(state: CoordinationSummaryState, fresh: SummarySchoolRows): CoordinationSummaryState {
  return {
    window: state.window,
    summaries: { ...state.summaries, ...fresh.summaries },
    days: state.days || fresh.days ? { ...(state.days ?? {}), ...(fresh.days ?? {}) } : undefined,
  };
}
