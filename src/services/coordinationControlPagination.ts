import { collection, getDocs, query, where, type Firestore } from "@firebase/firestore";
import { db } from "../firebase";
import type { CashInflow, Expense, FeeType, Payment, School, Student } from "../types";
import { getStudentFeeSummaries, type StudentFeeSummary } from "../utils/studentFeeSummary";
import { buildControlFeeGroups, matchesAllFeesPaidFilter } from "../utils/controlFilters";
import { COORDINATION_STUDENT_PAGE_SIZE, loadCoordinationStudentPage, type CoordinationStudentCursor, type CoordinationStudentFilters } from "./coordinationStudentPagination";
import { loadCoordinationStudentArrearsBatch } from "./coordinationService";
import { arrearsFilterActive, emptyArrearsFilter, matchesArrearsFilter, type ArrearsFilter, type ArrearsTotals } from "../utils/arrearsFilter";
import { loadControlArrearsTotals } from "./controlArrearsTotals";
import { mapCoordinationSchoolBatches } from "./coordinationSchoolBatches";
import { sumMoney, toMoneyMinor } from "../utils/money";
import { historyPaymentStudentIds, readSchoolStudentsByIds } from "./controlHistoryStudents";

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
  // « Tous les frais ≥ / < » : total payé sur l'ensemble des frais, au centime (même règle que le Contrôle de l'école).
  if (comparator === "all-fees-gte" || comparator === "all-fees-lt") return matchesAllFeesPaidFilter(row.feeSummaries, comparator, thresholdMinor);
  const match = comparator.match(/^fee:(.+):(gte|lt)$/);
  if (!match) return true;
  const summaries = row.feeSummaries.filter((item) => item.feeName.trim().toLowerCase() === match[1] || item.feeTypeId === match[1]);
  if (!summaries.length) return false;
  const paidMinor = toMoneyMinor(sumMoney(summaries.map((summary) => summary.paid)));
  return match[2] === "gte" ? paidMinor >= thresholdMinor : paidMinor < thresholdMinor;
}

/** Mémoire des arriérés propre à la Coordination : ses écoles et leurs frais (un frais changé recalcule tout). */
function coordinationArrearsScope(filters: CoordinationStudentFilters, fees: readonly FeeType[]) {
  const schoolIds = filters.schools.map((school) => school.id).sort();
  return `coordination\u001f${schoolIds.join("|")}\u001f${JSON.stringify(fees.filter((fee) => schoolIds.includes(fee.schoolId)).map((fee) => JSON.stringify(fee)).sort())}`;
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
    const payments = await loadControlPagePayments(page.students);
    const candidates: Array<{ row: ControlRow; school: CoordinationStudentFilters["schools"][number] }> = [];
    for (const student of page.students) {
      // The shared fee helper expects a single school/year scope.
      const scopedFees = fees.filter((fee) => fee.schoolId === student.schoolId && fee.schoolYearId === student.schoolYearId);
      const feeSummaries = getStudentFeeSummaries(student, scopedFees, payments);
      const balance = feeSummaries.reduce((total, item) => ({ expected: sumMoney([total.expected, item.expected]), paid: sumMoney([total.paid, item.paid]), remaining: sumMoney([total.remaining, item.remaining]) }), { expected: 0, paid: 0, remaining: 0 });
      const row = { student, feeSummaries, balance, progress: balance.expected ? Math.min(100, Math.round(balance.paid / balance.expected * 100)) : 0 };
      const school = filters.schools.find((item) => item.id === student.schoolId);
      if (school && controlRowMatches(row, amountFilter)) candidates.push({ row, school });
    }
    // Correction A (16/12/2026) : arriérés demandés seulement pour les élèves déjà retenus (école du critère),
    // gardés en mémoire par élève, et attente du délai du serveur en cas de « trop de demandes » au lieu d'échouer.
    const arrears: ArrearsTotals = arrearsFilterActive(arrearsFilter) && candidates.length
      ? await loadControlArrearsTotals({ scope: coordinationArrearsScope(filters, fees), schoolYearId: "coordination",
        students: candidates.map(({ row }) => row.student), payments, loader: (_year, ids) => loadCoordinationStudentArrearsBatch(ids) }) ?? {}
      : {};
    for (const { row, school } of candidates) {
      if (matchesArrearsFilter(arrears[row.student.id], arrearsFilter, school)) pending.push(row);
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
  // Une fiche illisible ne fait manquer que son nom : jamais tout l'historique (voir readSchoolStudentsByIds).
  if (db) for (const schoolId of schoolIds) {
    students.push(...await readSchoolStudentsByIds(schoolId, historyPaymentStudentIds(payments.filter((payment) => payment.schoolId === schoolId))));
  }
  return { payments, expenses, cashInflows, students };
}
