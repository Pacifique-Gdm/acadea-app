import { collection, getDocs, limit, query, startAfter, where, type Firestore, type QueryDocumentSnapshot } from "@firebase/firestore";
import { db } from "../firebase";
import type { AppUser, AuditLog, CashInflow, Expense, FeeType, Payment, SchoolYear, Student } from "../types";
import { INTERNAL_PERSONNEL_ROLES, isInternalPersonnel } from "./personnel";
import { mapCoordinationSchoolBatches } from "./coordinationSchoolBatches";

export type CoordinationReadModel = { students: Student[]; feeTypes: FeeType[]; payments: Payment[]; expenses: Expense[]; cashInflows?: CashInflow[]; personnel: AppUser[]; schoolYears: SchoolYear[]; auditLogs: AuditLog[] };
export type CoordinationDashboardReadModel = { students: Student[]; feeTypes: FeeType[]; payments: Payment[]; expenses: Expense[]; cashInflows?: CashInflow[]; personnel: AppUser[]; schoolYears: SchoolYear[] };
const emptyModel = (): CoordinationReadModel => ({ students: [], feeTypes: [], payments: [], expenses: [], cashInflows: [], personnel: [], schoolYears: [], auditLogs: [] });
const emptyDashboardModel = (): CoordinationDashboardReadModel => ({ students: [], feeTypes: [], payments: [], expenses: [], cashInflows: [], personnel: [], schoolYears: [] });

async function loadBySchools<T>(name: string, schoolIds: string[], isDelegate: boolean) {
  if (!db || schoolIds.length === 0) return [];
  const database = db as unknown as Firestore;
  const batches = await mapCoordinationSchoolBatches(schoolIds, isDelegate, async (ids) => {
    const rows: T[] = [];
    let cursor: QueryDocumentSnapshot | undefined;
    do {
      const snapshot = await getDocs(query(collection(database, name), where("schoolId", "in", ids), ...(cursor ? [startAfter(cursor)] : []), limit(500)));
      snapshot.docs.forEach((item) => rows.push({ id: item.id, ...item.data() } as T));
      cursor = snapshot.docs.at(-1);
      if (snapshot.docs.length < 500) break;
    } while (cursor);
    return rows;
  });
  return batches.flat();
}

/** Personnel des écoles (solution 4) : seuls les 6 rôles du personnel sont lus, jamais les comptes
 * parents (aucun écran de la Coordination ne s'en sert). Une requête par école : Firestore refuse
 * plus de 30 combinaisons (6 écoles × 6 rôles = 36). Le filtre isInternalPersonnel reste appliqué. */
async function loadPersonnelBySchools(schoolIds: string[]) {
  if (!db || schoolIds.length === 0) return [];
  const database = db as unknown as Firestore;
  // Même requête que l'écran Personnel de l'école (personnel.ts) : aucun nouvel index, même règle.
  const perSchool = await Promise.all([...new Set(schoolIds)].map(async (schoolId) => {
    const snapshot = await getDocs(query(collection(database, "users"), where("schoolId", "==", schoolId), where("role", "in", [...INTERNAL_PERSONNEL_ROLES])));
    return snapshot.docs.map((item) => ({ id: item.id, ...item.data() } as AppUser));
  }));
  return perSchool.flat().filter(isInternalPersonnel);
}

export async function loadCoordinationReadModel(coordinationId: string, schoolIds: string[], subCoordinationId?: string): Promise<CoordinationReadModel> {
  if (!db || !coordinationId) return emptyModel();
  const database = db as unknown as Firestore;
  const isDelegate = Boolean(subCoordinationId);
  const [students, feeTypes, payments, expenses, cashInflows, personnel, schoolYears, schoolAudit, coordinationAudit] = await Promise.all([
    loadBySchools<Student>("students", schoolIds, isDelegate), loadBySchools<FeeType>("feeTypes", schoolIds, isDelegate), loadBySchools<Payment>("payments", schoolIds, isDelegate), loadBySchools<Expense>("expenses", schoolIds, isDelegate), loadBySchools<CashInflow>("cashInflows", schoolIds, isDelegate), loadPersonnelBySchools(schoolIds), loadBySchools<SchoolYear>("schoolYears", schoolIds, isDelegate), loadBySchools<AuditLog>("auditLogs", schoolIds, isDelegate), getDocs(query(collection(database, "auditLogs"), where(subCoordinationId ? "subCoordinationId" : "coordinationId", "==", subCoordinationId ?? coordinationId))),
  ]);
  const audit = new Map<string, AuditLog>();
  schoolAudit.forEach((item) => audit.set(item.id, item));
  coordinationAudit.docs.forEach((item) => audit.set(item.id, { id: item.id, ...item.data() } as AuditLog));
  return { students, feeTypes, payments, expenses, cashInflows, personnel, schoolYears, auditLogs: [...audit.values()] };
}

/** Lignes de l'année active de chaque école (lot 11) : une requête par école,
 * filtrée par école ET par année, au lieu de toutes les années de toutes les écoles. */
async function loadActiveYearRows<T extends { id: string }>(name: string, activeYears: Readonly<Record<string, string>>, field = "schoolYearId") {
  if (!db) return [];
  const database = db as unknown as Firestore;
  const perSchool = await Promise.all(Object.entries(activeYears).filter(([, yearId]) => Boolean(yearId)).map(async ([schoolId, yearId]) => {
    const rows: T[] = [];
    let cursor: QueryDocumentSnapshot | undefined;
    do {
      const snapshot = await getDocs(query(collection(database, name), where("schoolId", "==", schoolId), where(field, "==", yearId), ...(cursor ? [startAfter(cursor)] : []), limit(500)));
      snapshot.docs.forEach((item) => rows.push({ id: item.id, ...item.data() } as T));
      cursor = snapshot.docs.at(-1);
      if (snapshot.docs.length < 500) break;
    } while (cursor);
    return rows;
  }));
  return perSchool.flat();
}

/** Paiements de l'année active, plus les arriérés d'années antérieures encaissés cette année. */
async function loadActiveYearPayments(activeYears: Readonly<Record<string, string>>) {
  const [own, collected] = await Promise.all([loadActiveYearRows<Payment>("payments", activeYears), loadActiveYearRows<Payment>("payments", activeYears, "collectionSchoolYearId")]);
  return [...new Map([...own, ...collected].map((payment) => [`${payment.schoolId}:${payment.id}`, payment])).values()];
}

export async function loadCoordinationDashboardReadModel(schoolIds: string[], isDelegate: boolean, activeYears?: Readonly<Record<string, string>>): Promise<CoordinationDashboardReadModel> {
  if (!db || schoolIds.length === 0) return emptyDashboardModel();
  const scoped = activeYears ? Object.fromEntries(schoolIds.map((schoolId) => [schoolId, activeYears[schoolId] ?? ""])) : undefined;
  const [students, feeTypes, payments, expenses, cashInflows, personnel, schoolYears] = await Promise.all([
    scoped ? loadActiveYearRows<Student>("students", scoped) : loadBySchools<Student>("students", schoolIds, isDelegate),
    scoped ? loadActiveYearRows<FeeType>("feeTypes", scoped) : loadBySchools<FeeType>("feeTypes", schoolIds, isDelegate),
    scoped ? loadActiveYearPayments(scoped) : loadBySchools<Payment>("payments", schoolIds, isDelegate),
    scoped ? loadActiveYearRows<Expense>("expenses", scoped) : loadBySchools<Expense>("expenses", schoolIds, isDelegate),
    scoped ? loadActiveYearRows<CashInflow>("cashInflows", scoped) : loadBySchools<CashInflow>("cashInflows", schoolIds, isDelegate),
    loadPersonnelBySchools(schoolIds),
    loadBySchools<SchoolYear>("schoolYears", schoolIds, isDelegate),
  ]);
  return { students, feeTypes, payments, expenses, cashInflows, personnel, schoolYears };
}
