import { collection, getDocs, limit, query, startAfter, where, type Firestore, type QueryDocumentSnapshot } from "@firebase/firestore";
import { db } from "../firebase";
import type { AppUser, AuditLog, CashInflow, Expense, FeeType, Payment, SchoolYear, Student } from "../types";
import { INTERNAL_PERSONNEL_ROLES, isInternalPersonnel } from "./personnel";
import { mapCoordinationSchoolBatches } from "./coordinationSchoolBatches";

export type CoordinationReadModel = { students: Student[]; feeTypes: FeeType[]; payments: Payment[]; expenses: Expense[]; cashInflows?: CashInflow[]; personnel: AppUser[]; schoolYears: SchoolYear[]; auditLogs: AuditLog[] };
export type CoordinationDashboardReadModel = { students: Student[]; feeTypes: FeeType[]; payments: Payment[]; expenses: Expense[]; cashInflows?: CashInflow[]; personnel: AppUser[]; schoolYears: SchoolYear[] };
const emptyModel = (): CoordinationReadModel => ({ students: [], feeTypes: [], payments: [], expenses: [], cashInflows: [], personnel: [], schoolYears: [], auditLogs: [] });
/** Lot lectures 3, étape 2 : parties du modèle qu'un tiroir du Menu Coordination affiche vraiment. */
export type CoordinationReadPart = "students" | "feeTypes" | "payments" | "expenses" | "cashInflows" | "personnel" | "schoolYears" | "auditLogs";
export const ALL_COORDINATION_READ_PARTS: readonly CoordinationReadPart[] = ["students", "feeTypes", "payments", "expenses", "cashInflows", "personnel", "schoolYears", "auditLogs"];
const MONEY_PARTS: readonly CoordinationReadPart[] = ["students", "feeTypes", "payments", "expenses", "cashInflows"];
const DRAWER_READ_PARTS: Readonly<Record<string, readonly CoordinationReadPart[]>> = {
  fees: MONEY_PARTS, finance: MONEY_PARTS, personnel: ["personnel"], history: ["auditLogs"], socialSupport: ["students", "feeTypes", "payments", "schoolYears"],
};
/** Tiroir inconnu : tout, comme avant (aucun écran ne perd de données). */
export const coordinationDrawerReadParts = (drawer: string): readonly CoordinationReadPart[] => DRAWER_READ_PARTS[drawer] ?? ALL_COORDINATION_READ_PARTS;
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

export async function loadCoordinationReadModel(coordinationId: string, schoolIds: string[], subCoordinationId?: string, parts: readonly CoordinationReadPart[] = ALL_COORDINATION_READ_PARTS): Promise<CoordinationReadModel> {
  if (!db || !coordinationId) return emptyModel();
  const database = db as unknown as Firestore;
  const isDelegate = Boolean(subCoordinationId);
  // Mêmes requêtes qu'avant pour chaque partie lue ; une partie non demandée n'est pas lue (liste vide).
  const wanted = new Set(parts);
  const when = <T,>(part: CoordinationReadPart, load: () => Promise<T[]>) => wanted.has(part) ? load() : Promise.resolve([] as T[]);
  const [students, feeTypes, payments, expenses, cashInflows, personnel, schoolYears, schoolAudit, coordinationAudit] = await Promise.all([
    when("students", () => loadBySchools<Student>("students", schoolIds, isDelegate)), when("feeTypes", () => loadBySchools<FeeType>("feeTypes", schoolIds, isDelegate)), when("payments", () => loadBySchools<Payment>("payments", schoolIds, isDelegate)), when("expenses", () => loadBySchools<Expense>("expenses", schoolIds, isDelegate)), when("cashInflows", () => loadBySchools<CashInflow>("cashInflows", schoolIds, isDelegate)), when("personnel", () => loadPersonnelBySchools(schoolIds)), when("schoolYears", () => loadBySchools<SchoolYear>("schoolYears", schoolIds, isDelegate)), when("auditLogs", () => loadBySchools<AuditLog>("auditLogs", schoolIds, isDelegate)),
    wanted.has("auditLogs") ? getDocs(query(collection(database, "auditLogs"), where(subCoordinationId ? "subCoordinationId" : "coordinationId", "==", subCoordinationId ?? coordinationId))) : undefined,
  ]);
  const audit = new Map<string, AuditLog>();
  schoolAudit.forEach((item) => audit.set(item.id, item));
  coordinationAudit?.docs.forEach((item) => audit.set(item.id, { id: item.id, ...item.data() } as AuditLog));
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

/** Solution 1 (lot « lectures ») : relit seulement les écoles qui ont changé (année active de chacune,
 * mêmes requêtes que le chargement complet). Le personnel et les années ne sont pas relus : les
 * années changées et tout doute passent par le chargement complet (garde-fou du portail).
 * Lève une erreur si une école n'a pas d'année active connue : le portail relit alors tout. */
export async function loadCoordinationChangedSchoolRows(changedSchoolIds: readonly string[], activeYears: Readonly<Record<string, string>>) {
  const scoped = Object.fromEntries([...new Set(changedSchoolIds)].map((schoolId) => [schoolId, activeYears[schoolId] ?? ""]));
  if (!db || !Object.keys(scoped).length || Object.values(scoped).some((yearId) => !yearId)) throw new Error("Relecture d'école impossible : relire tout.");
  const [students, feeTypes, payments, expenses, cashInflows] = await Promise.all([
    loadActiveYearRows<Student>("students", scoped), loadActiveYearRows<FeeType>("feeTypes", scoped), loadActiveYearPayments(scoped),
    loadActiveYearRows<Expense>("expenses", scoped), loadActiveYearRows<CashInflow>("cashInflows", scoped),
  ]);
  return { schoolIds: Object.keys(scoped), students, feeTypes, payments, expenses, cashInflows };
}
export type CoordinationChangedSchoolRows = Awaited<ReturnType<typeof loadCoordinationChangedSchoolRows>>;

/** Remplace les lignes des écoles relues dans le modèle affiché, dans le même ordre que le chargement
 * complet (écoles dans l'ordre de schoolOrder ; paiements de l'année puis arriérés encaissés). */
export function mergeCoordinationChangedSchoolRows(model: CoordinationDashboardReadModel, fresh: CoordinationChangedSchoolRows,
  schoolOrder: readonly string[], activeYears: Readonly<Record<string, string>>): CoordinationDashboardReadModel {
  const changed = new Set(fresh.schoolIds);
  const rank = new Map(schoolOrder.map((schoolId, index) => [schoolId, index]));
  const merge = <T extends { schoolId?: string }>(old: readonly T[], next: readonly T[], group: (row: T) => number = () => 0) => {
    const rows = [...old.filter((row) => !changed.has(row.schoolId ?? "")), ...next];
    const keyed = rows.map((row, index) => ({ row, index, group: group(row), school: rank.get(row.schoolId ?? "") ?? Number.MAX_SAFE_INTEGER }));
    // Tri stable : groupe, puis école ; l'ordre interne de chaque école est gardé.
    keyed.sort((a, b) => a.group - b.group || a.school - b.school || a.index - b.index);
    return keyed.map(({ row }) => row);
  };
  const paymentGroup = (payment: Payment) => payment.schoolYearId === activeYears[payment.schoolId] ? 0 : 1;
  return {
    ...model,
    students: merge(model.students, fresh.students),
    feeTypes: merge(model.feeTypes, fresh.feeTypes),
    payments: merge(model.payments, fresh.payments, paymentGroup),
    expenses: merge(model.expenses, fresh.expenses),
    cashInflows: merge(model.cashInflows ?? [], fresh.cashInflows),
  };
}
