import { collection, documentId, getDocs, limit, orderBy, query, startAfter, where, type Firestore, type QueryConstraint, type QueryDocumentSnapshot } from "@firebase/firestore";
import { db } from "../firebase";
import type { CashInflow, Expense, FeeType, Payment, School, Student } from "../types";
import { getStudentFeeSummaries, type StudentFeeSummary } from "../utils/studentFeeSummary";
import { buildControlFeeGroups } from "../utils/controlFilters";
import { COORDINATION_STUDENT_PAGE_SIZE, loadCoordinationStudentPage, type CoordinationStudentCursor, type CoordinationStudentFilters } from "./coordinationStudentPagination";
import { loadCoordinationStudentArrearsBatch } from "./coordinationService";
import { arrearsFilterActive, emptyArrearsFilter, matchesArrearsFilter, type ArrearsFilter, type ArrearsTotals } from "../utils/arrearsFilter";
import { coordinationSchoolBatches, mapCoordinationSchoolBatches } from "./coordinationSchoolBatches";
import { matchesControlHistory } from "../utils/coordinationControlHistory";
import { sumMoney, toMoneyMinor } from "../utils/money";

export type ControlRow = { student: Student; feeSummaries: StudentFeeSummary[]; balance: { expected: number; paid: number; remaining: number }; progress: number };
export type ControlAmountFilter = { comparator: string; threshold: string };
export type CoordinationControlCursor = { studentCursor?: CoordinationStudentCursor; pending: ControlRow[]; exhausted: boolean };
export type CoordinationControlPage = { rows: ControlRow[]; nextCursor?: CoordinationControlCursor; fetchedStudents: number };

async function bySchools<T>(name: string, schoolIds: readonly string[], isDelegate: boolean): Promise<T[]> {
  if (!db || !schoolIds.length) return [];
  const snapshots = await mapCoordinationSchoolBatches(schoolIds, isDelegate, (ids) => getDocs(query(collection(db as unknown as Firestore, name), where("schoolId", "in", ids))));
  return snapshots.flatMap((snapshot) => snapshot.docs.map((item) => ({ id: item.id, ...item.data() } as T)));
}

export const loadCoordinationControlFees = (schoolIds: readonly string[], isDelegate: boolean) => bySchools<FeeType>("feeTypes", schoolIds, isDelegate);

export function buildCoordinationAmountOptions(schools: Pick<School, "id" | "name">[], fees: FeeType[]) {
  return schools.flatMap((school) => {
    const prefix = `school:${encodeURIComponent(school.id)}`;
    const groups = buildControlFeeGroups(fees.filter((fee) => fee.schoolId === school.id), "");
    return [
      { value: `${prefix}:all-fees:gte`, label: `Tous les frais — ${school.name} ≥` },
      { value: `${prefix}:all-fees:lt`, label: `Tous les frais — ${school.name} <` },
      ...groups.flatMap((group) => [
        { value: `${prefix}:fee:${encodeURIComponent(group.key)}:gte`, label: `${group.name} — ${school.name} ≥` },
        { value: `${prefix}:fee:${encodeURIComponent(group.key)}:lt`, label: `${group.name} — ${school.name} <` },
      ]),
      { value: `${prefix}:arrears:gte`, label: `Arriérés — ${school.name} ≥` },
      { value: `${prefix}:arrears:lt`, label: `Arriérés — ${school.name} <` },
    ];
  });
}

export async function loadControlPagePayments(students: readonly Student[]): Promise<Payment[]> {
  if (!db || !students.length) return [];
  const groups = new Map<string, Student[]>();
  for (const student of students) {
    const key = `${student.schoolId}:${student.schoolYearId}`;
    groups.set(key, [...(groups.get(key) ?? []), student]);
  }
  const requests = [...groups.values()].flatMap((group) => Array.from({ length: Math.ceil(group.length / 30) }, (_, i) => {
    const ids = group.slice(i * 30, i * 30 + 30).map((student) => student.id);
    return getDocs(query(collection(db as unknown as Firestore, "payments"), where("schoolId", "==", group[0].schoolId), where("schoolYearId", "==", group[0].schoolYearId), where("studentId", "in", ids)));
  }));
  return (await Promise.all(requests)).flatMap((snapshot) => snapshot.docs.map((item) => ({ id: item.id, ...item.data() } as Payment)));
}

export function controlRowMatches(row: ControlRow, filter: ControlAmountFilter) {
  let comparator = filter.comparator;
  if (comparator.startsWith("school:")) {
    const scoped = comparator.match(/^school:([^:]+):(all-fees|arrears|fee:([^:]+)):(gte|lt)$/);
    if (!scoped || decodeURIComponent(scoped[1]) !== row.student.schoolId) return false;
    comparator = scoped[2] === "all-fees" ? `all-fees-${scoped[4]}` : scoped[2] === "arrears" ? `arrears-${scoped[4]}` : `fee:${decodeURIComponent(scoped[3])}:${scoped[4]}`;
  }
  if (!comparator || !filter.threshold || comparator.startsWith("arrears-")) return true;
  const threshold = Number(filter.threshold);
  let thresholdMinor: number;
  try { thresholdMinor = toMoneyMinor(threshold); } catch { return false; }
  if (thresholdMinor < 0) return false;
  if (comparator === "all-fees-gte") return row.feeSummaries.length > 0 && row.feeSummaries.every((summary) => toMoneyMinor(summary.paid) >= thresholdMinor);
  if (comparator === "all-fees-lt") return row.feeSummaries.some((summary) => toMoneyMinor(summary.paid) < thresholdMinor);
  const match = comparator.match(/^fee:(.+):(gte|lt)$/);
  if (!match) return true;
  const summaries = row.feeSummaries.filter((item) => item.feeName.trim().toLowerCase() === match[1] || item.feeTypeId === match[1]);
  if (!summaries.length) return false;
  const paidMinor = toMoneyMinor(sumMoney(summaries.map((summary) => summary.paid)));
  return match[2] === "gte" ? paidMinor >= thresholdMinor : paidMinor < thresholdMinor;
}

// Calcul d'une ligne de la grille (solde d'un élève). Partagé par le chargement d'une page et
// par la mise à jour d'une seule école (lot lectures 3, étape 3) : mêmes montants au centime.
export function buildControlRow(student: Student, fees: FeeType[], payments: Payment[]): ControlRow {
  // The shared fee helper expects a single school/year scope.
  const scopedFees = fees.filter((fee) => fee.schoolId === student.schoolId && fee.schoolYearId === student.schoolYearId);
  const feeSummaries = getStudentFeeSummaries(student, scopedFees, payments);
  const balance = feeSummaries.reduce((total, item) => ({ expected: sumMoney([total.expected, item.expected]), paid: sumMoney([total.paid, item.paid]), remaining: sumMoney([total.remaining, item.remaining]) }), { expected: 0, paid: 0, remaining: 0 });
  return { student, feeSummaries, balance, progress: balance.expected ? Math.min(100, Math.round(balance.paid / balance.expected * 100)) : 0 };
}

// Lot lectures 3, étape 3 : après un paiement dans une école, relit SEULEMENT les paiements des
// élèves déjà affichés de cette école, et recalcule leur solde avec le même calcul.
export async function refreshControlRowsForSchools(rows: readonly ControlRow[], fees: FeeType[], schoolIds: ReadonlySet<string>): Promise<ControlRow[]> {
  const touched = rows.filter((row) => schoolIds.has(row.student.schoolId));
  if (!touched.length) return [...rows];
  const payments = await loadControlPagePayments(touched.map((row) => row.student));
  return rows.map((row) => schoolIds.has(row.student.schoolId) ? buildControlRow(row.student, fees, payments) : row);
}

export async function loadCoordinationControlPage(filters: CoordinationStudentFilters, fees: FeeType[], amountFilter: ControlAmountFilter, cursor?: CoordinationControlCursor, arrearsFilter: ArrearsFilter = emptyArrearsFilter): Promise<CoordinationControlPage> {
  const rows: ControlRow[] = [];
  const pending = [...(cursor?.pending ?? [])];
  let studentCursor = cursor?.studentCursor, exhausted = cursor?.exhausted ?? false, fetchedStudents = 0;
  while (rows.length < COORDINATION_STUDENT_PAGE_SIZE) {
    if (pending.length) { rows.push(pending.shift()!); continue; }
    if (exhausted) break;
    const page = await loadCoordinationStudentPage(filters, studentCursor);
    fetchedStudents += page.fetchedDocuments;
    studentCursor = page.nextCursor; exhausted = !page.nextCursor;
    const [payments, arrears] = await Promise.all([
      loadControlPagePayments(page.students),
      arrearsFilterActive(arrearsFilter) && page.students.length ? loadCoordinationStudentArrearsBatch(page.students.map((student) => student.id)) : Promise.resolve<ArrearsTotals>({}),
    ]);
    for (const student of page.students) {
      const row = buildControlRow(student, fees, payments);
      const school = filters.schools.find((item) => item.id === student.schoolId);
      if (school && controlRowMatches(row, amountFilter) && matchesArrearsFilter(arrears[student.id], arrearsFilter, school)) pending.push(row);
    }
  }
  return { rows, fetchedStudents, nextCursor: pending.length || !exhausted ? { pending, studentCursor, exhausted } : undefined };
}

export async function loadCoordinationControlHistory(schoolIds: readonly string[], isDelegate: boolean, kind: "payments" | "expenses" | "cashInflows") {
  const [payments, expenses, cashInflows] = await Promise.all([
    kind === "payments" ? bySchools<Payment>("payments", schoolIds, isDelegate) : Promise.resolve([]),
    kind === "expenses" ? bySchools<Expense>("expenses", schoolIds, isDelegate) : Promise.resolve([]),
    kind === "cashInflows" ? bySchools<CashInflow>("cashInflows", schoolIds, isDelegate) : Promise.resolve([]),
  ]);
  const students: Student[] = [];
  if (db) for (const schoolId of schoolIds) {
    const ids = [...new Set(payments.filter((payment) => payment.schoolId === schoolId).map((payment) => payment.studentId))];
    const results = await Promise.all(Array.from({ length: Math.ceil(ids.length / 30) }, (_, i) => getDocs(query(collection(db as unknown as Firestore, "students"), where("schoolId", "==", schoolId), where(documentId(), "in", ids.slice(i * 30, i * 30 + 30))))));
    results.forEach((snapshot) => snapshot.docs.forEach((item) => students.push({ id: item.id, ...item.data() } as Student)));
  }
  return { payments, expenses, cashInflows, students };
}

// Lot lectures 3, étape 1 : l'Historique du Contrôle ne lit plus toutes les opérations de toutes
// les années. La base filtre la période et renvoie 50 opérations à la fois, triées par date.
export type ControlHistoryKind = "payments" | "expenses" | "cashInflows";
export type ControlHistoryOperation = Payment | Expense | CashInflow;
export const CONTROL_HISTORY_PAGE_SIZE = 50;
export const MAX_CONTROL_HISTORY_EXPORT_ROWS = 500;
export const CONTROL_HISTORY_DATE_FIELD = { payments: "paidAt", expenses: "spentAt", cashInflows: "entryDate" } as const;
export type ControlHistoryRequest = { kind: ControlHistoryKind; schoolIds: readonly string[]; isDelegate: boolean; startDate: string; endDate: string };
type ControlHistoryBuffered = { operation: ControlHistoryOperation; snapshot: QueryDocumentSnapshot };
type ControlHistoryBatch = { ids: string[]; buffer: ControlHistoryBuffered[]; last?: QueryDocumentSnapshot; exhausted: boolean };
export type ControlHistoryCursor = { batches: ControlHistoryBatch[] };
export type ControlHistoryPage = { operations: ControlHistoryOperation[]; students: Student[]; nextCursor?: ControlHistoryCursor };

const historyDate = (operation: ControlHistoryOperation, kind: ControlHistoryKind) => String((operation as unknown as Record<string, unknown>)[CONTROL_HISTORY_DATE_FIELD[kind]] ?? "");
// Même ordre que la base : date décroissante, puis identifiant décroissant.
const compareHistoryOrder = (kind: ControlHistoryKind) => (first: ControlHistoryBuffered, second: ControlHistoryBuffered) => {
  const a = historyDate(first.operation, kind), b = historyDate(second.operation, kind);
  if (a !== b) return a < b ? 1 : -1;
  return first.operation.id === second.operation.id ? 0 : first.operation.id < second.operation.id ? 1 : -1;
};

async function fetchHistoryBatch(request: ControlHistoryRequest, batch: ControlHistoryBatch): Promise<ControlHistoryBatch> {
  const field = CONTROL_HISTORY_DATE_FIELD[request.kind];
  const constraints: QueryConstraint[] = [where("schoolId", "in", batch.ids)];
  if (request.startDate) constraints.push(where(field, ">=", request.startDate));
  // Fin incluse : « 2026-10-03T23:59:59Z » est avant « 2026-10-03 » suivi du dernier caractère.
  if (request.endDate) constraints.push(where(field, "<=", `${request.endDate}`));
  constraints.push(orderBy(field, "desc"));
  if (batch.last) constraints.push(startAfter(batch.last));
  constraints.push(limit(CONTROL_HISTORY_PAGE_SIZE));
  const snapshot = await getDocs(query(collection(db as unknown as Firestore, request.kind), ...constraints));
  const received = snapshot.docs.map((item) => ({ operation: { id: item.id, ...item.data() } as ControlHistoryOperation, snapshot: item }));
  return { ids: batch.ids, buffer: [...batch.buffer, ...received], last: snapshot.docs.at(-1) ?? batch.last, exhausted: snapshot.docs.length < CONTROL_HISTORY_PAGE_SIZE };
}

async function loadHistoryStudents(operations: readonly ControlHistoryOperation[], knownStudentIds: ReadonlySet<string>) {
  const bySchool = new Map<string, Set<string>>();
  for (const operation of operations) {
    const studentId = (operation as Payment).studentId;
    if (!studentId || knownStudentIds.has(studentId)) continue;
    bySchool.set(operation.schoolId, (bySchool.get(operation.schoolId) ?? new Set<string>()).add(studentId));
  }
  const students: Student[] = [];
  for (const [schoolId, idSet] of bySchool) {
    const ids = [...idSet];
    const results = await Promise.all(Array.from({ length: Math.ceil(ids.length / 30) }, (_, i) => getDocs(query(collection(db as unknown as Firestore, "students"), where("schoolId", "==", schoolId), where(documentId(), "in", ids.slice(i * 30, i * 30 + 30))))));
    results.forEach((snapshot) => snapshot.docs.forEach((item) => students.push({ id: item.id, ...item.data() } as Student)));
  }
  return students;
}

export async function loadCoordinationControlHistoryPage(request: ControlHistoryRequest, cursor?: ControlHistoryCursor, knownStudentIds: ReadonlySet<string> = new Set()): Promise<ControlHistoryPage> {
  if (!db || !request.schoolIds.length || request.startDate && request.endDate && request.startDate > request.endDate) return { operations: [], students: [] };
  const batches = cursor ? cursor.batches.map((batch) => ({ ...batch, buffer: [...batch.buffer] }))
    : coordinationSchoolBatches(request.schoolIds, request.isDelegate).map((ids): ControlHistoryBatch => ({ ids, buffer: [], exhausted: false }));
  // Chaque lot d'écoles garde au moins 50 opérations d'avance : les 50 plus récentes de tous
  // les lots sont alors sûres, sans en oublier aucune entre deux lots.
  const missing = batches.map((batch, index) => ({ batch, index })).filter(({ batch }) => !batch.exhausted && batch.buffer.length < CONTROL_HISTORY_PAGE_SIZE);
  for (let offset = 0; offset < missing.length; offset += 4) {
    const filled = await Promise.all(missing.slice(offset, offset + 4).map(({ batch }) => fetchHistoryBatch(request, batch)));
    filled.forEach((batch, position) => { batches[missing[offset + position].index] = batch; });
  }
  const taken = new Set(batches.flatMap((batch) => batch.buffer).sort(compareHistoryOrder(request.kind)).slice(0, CONTROL_HISTORY_PAGE_SIZE));
  const remaining = batches.map((batch) => ({ ...batch, buffer: batch.buffer.filter((item) => !taken.has(item)) }));
  const operations = [...taken].map((item) => item.operation)
    .filter((operation) => matchesControlHistory(operation, { schoolId: "", startDate: request.startDate, endDate: request.endDate }));
  const students = request.kind === "payments" ? await loadHistoryStudents(operations, knownStudentIds) : [];
  const hasMore = remaining.some((batch) => batch.buffer.length > 0 || !batch.exhausted);
  return { operations, students, nextCursor: hasMore ? { batches: remaining } : undefined };
}

export async function collectControlHistoryForExport(request: ControlHistoryRequest, load = loadCoordinationControlHistoryPage) {
  const operations: ControlHistoryOperation[] = [];
  const students = new Map<string, Student>();
  let cursor: ControlHistoryCursor | undefined;
  do {
    const page = await load(request, cursor, new Set(students.keys()));
    operations.push(...page.operations);
    page.students.forEach((student) => students.set(student.id, student));
    if (operations.length > MAX_CONTROL_HISTORY_EXPORT_ROWS || operations.length === MAX_CONTROL_HISTORY_EXPORT_ROWS && page.nextCursor) {
      throw new Error("L'export dépasse 500 opérations. Réduisez la période ou choisissez une école.");
    }
    if (page.nextCursor && page.nextCursor === cursor) throw new Error("Pagination de l'historique incohérente. Réessayez avec une période plus courte.");
    cursor = page.nextCursor;
  } while (cursor);
  return { operations, students: [...students.values()] };
}
