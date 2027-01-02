import { realtimeManagedCollections, type RealtimeManagedCollection } from "../utils/realtimeManagedCollections";
import { isAdvisorRole } from "../utils/advisorRoles";
import { collection, doc, getDoc, getDocs, query, setDoc, where } from "firebase/firestore";
import { deleteField, doc as fieldDoc, updateDoc, type Firestore } from "@firebase/firestore";
import { db, firebaseReady } from "../firebase";
import { conditionalFirestoreWrite } from "./conditionalFirestoreWrite";
import { planCollectionWrites, type PersistableRecord, type PlannedWrite } from "../utils/persistencePlan";
import { loadSuperAdminInitialData } from "./superAdminData";
import type { AppData, AppUser } from "../types";
import { resolveDefaultSchoolYear } from "../utils/schoolYears";
import { userSectionIds } from "../utils/userSections";
import { disciplineAttendanceScope, disciplineParentScope, disciplineSanctionScope, disciplineStudentScope, hasDeclaredSections } from "../utils/disciplineSectionScope";
import { canonicalSchoolOption, normalizeSchoolOptions } from "../utils/schoolOptions";
import { completeParentProfile } from "../utils/completeParentProfile";
import { attendanceRecordId } from "../utils/attendance";

type CollectionKey = keyof AppData;
type PersistableItem = { id: string };
type PersistFirestorePatchOptions = {
  throwOnError?: boolean;
  createIds?: Partial<Record<CollectionKey, readonly string[]>>;
  /** État avant la modification : seules les fiches réellement modifiées sont écrites. */
  previous?: Partial<AppData>;
};
export type SecondarySchoolSection = "messages" | "valves" | "attendance" | "auditLogs";
export type SecondarySchoolResult = (section: SecondarySchoolSection, error: FirestoreDataError | null) => void;

async function readSecondarySchoolData(
  section: SecondarySchoolSection,
  read: () => Promise<FirestoreYearData>,
  report: SecondarySchoolResult,
): Promise<FirestoreYearData> {
  try {
    const data = await read();
    report(section, null);
    return data;
  } catch (error) {
    report(section, error instanceof FirestoreDataError ? error : describeFirestoreError(section, error));
    // A failed read must not replace data we already have with an empty array.
    return {};
  }
}

export type FirestoreYearData = Partial<Pick<AppData, "students" | "parents" | "feeTypes" | "payments" | "expenses" | "cashInflows" | "messages" | "valves" | "attendance" | "attendanceSettings" | "auditLogs">>;
export type DisciplineYearData = Pick<AppData, "students" | "parents" | "messages" | "notifications" | "disciplineSanctions" | "attendance" | "attendanceSettings" | "valves">;
export type ParentPortalData = Pick<AppData, "feeTypes" | "students" | "parents" | "payments" | "messages" | "valves">;
export type PlatformSettings = {
  loginLogoUrl?: string;
  updatedAt?: string;
};

export type FirestoreBootstrapData = Pick<AppData, "users" | "schools" | "schoolYears">;

export { realtimeManagedCollections };
export type { RealtimeManagedCollection };

const collectionMap: Partial<Record<CollectionKey, string>> = {
  users: "users",
  schools: "schools",
  schoolYears: "schoolYears",
  students: "students",
  parents: "parents",
  feeTypes: "feeTypes",
  payments: "payments",
  expenses: "expenses",
  cashInflows: "cashInflows",
  messages: "messages",
  notifications: "notifications",
  valves: "valves",
  disciplineSanctions: "disciplineSanctions",
  attendance: "attendance",
  attendanceSettings: "attendanceSettings",
  biometricTerminals: "biometricTerminals",
};

export function canUseFirestoreData() {
  return firebaseReady && Boolean(db);
}

function emptyFirestoreData(): AppData {
  return {
    users: [],
    schools: [],
    schoolYears: [],
    students: [],
    parents: [],
    feeTypes: [],
    payments: [],
    expenses: [],
    cashInflows: [],
    messages: [],
    notifications: [],
    auditLogs: [],
    valves: [],
    disciplineSanctions: [],
    attendance: [],
    attendanceSettings: [],
    biometricTerminals: [],
  };
}

export function withFirestoreTimeout<T>(operation: Promise<T>, context: string) {
  return new Promise<T>((resolve, reject) => {
    const timer = globalThis.setTimeout(() => {
      reject(Object.assign(new Error(`Chargement Firestore trop long : ${context}.`), { code: "client-timeout", durationMs: 15000 }));
    }, 15000);
    operation.then(
      (value) => {
        globalThis.clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        globalThis.clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export class FirestoreDataError extends Error {
  readonly code: string;
  readonly collectionPath: string;
  readonly durationMs?: number;

  constructor(collectionPath: string, error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    super(`Chargement Firestore impossible pour ${collectionPath} : ${message}`);
    this.name = "FirestoreDataError";
    this.collectionPath = collectionPath;
    if (typeof error === "object" && error !== null && "durationMs" in error && typeof error.durationMs === "number") this.durationMs = error.durationMs;
    this.code = typeof error === "object" && error !== null && "code" in error ? String(error.code)
      : message.startsWith("Chargement Firestore trop long") ? "deadline-exceeded" : "unknown";
  }
}

function describeFirestoreError(collectionName: string, error: unknown) {
  return new FirestoreDataError(collectionName, error);
}

export function getYearRefreshScope(role: AppUser["role"]) {
  return role === "secretary" ? "secretary" : "school";
}

async function loadCollection<T>(collectionName: string, filters: [string, unknown][], serverOnly = false, deadline = true) {
  if (!db) return [];

  const constraints = filters.map(([field, value]) => where(field, "==", value));
  const collectionQuery = query(collection(db, collectionName), ...constraints);
  const operation = getDocs(collectionQuery);
  const snapshot = await (deadline ? withFirestoreTimeout(operation, collectionName) : operation).catch((error) => {
    throw describeFirestoreError(collectionName, error);
  });
  if (serverOnly && (snapshot.metadata?.fromCache || snapshot.metadata?.hasPendingWrites)) throw describeFirestoreError(collectionName, { code: "unavailable", message: "Réponse non confirmée par le serveur." });
  return snapshot.docs.map((item) => normalizeSchoolDomainDocument(collectionName, { id: item.id, ...item.data() })) as T[];
}

export type SchoolRefreshSection = "financial" | SecondarySchoolSection;
export type SchoolRefreshResult = {
  section: SchoolRefreshSection;
  data?: FirestoreYearData;
  error?: FirestoreDataError;
  durationMs: number;
};

/** A deadline reports uncertainty; it must NOT discard a later server response.
 * No retries or writes here. stop() invalidates callbacks on logout/year change.
 * `only`: after a failure, read again only the groups that failed.
 * Each group settles independently so messages cannot hold financial PDFs hostage.
 */
export function startSchoolRefresh(user: AppUser, schoolYearId: string, report: (result: SchoolRefreshResult) => void, only?: readonly SchoolRefreshSection[]) {
  if (!canUseFirestoreData() || !user.schoolId || !schoolYearId || !["school_admin", "cashier"].includes(user.role)) {
    throw new Error("Périmètre d’actualisation scolaire indisponible.");
  }
  let active = true;
  const cancellations: Array<() => void> = [];
  const school: [string, unknown][] = [["schoolId", user.schoolId]];
  const annual: [string, unknown][] = [...school, ["schoolYearId", schoolYearId]];
  const group = (section: SchoolRefreshSection, entries: Array<{ name: string; key: keyof FirestoreYearData; filters: [string, unknown][]; load?: () => Promise<Array<{ id: string }>> }>) => {
    if (only && !only.includes(section)) return Promise.resolve();
    const started = Date.now();
    const pending = new Set(entries.map((entry, index) => `${entry.name}:${index}`));
    let settle!: () => void;
    const done = new Promise<void>(resolve => { settle = resolve; });
    const timer = globalThis.setTimeout(() => {
      if (!active) return;
      const names = [...new Set([...pending].map(key => key.split(":")[0]))].join(",");
      report({ section, durationMs: Date.now() - started, error: describeFirestoreError(names || section,
        { code: "client-timeout", durationMs: Date.now() - started, message: "Confirmation serveur en attente." }) });
      settle();
    }, 15000);
    cancellations.push(() => { globalThis.clearTimeout(timer); settle(); });
    Promise.all(entries.map(async (entry, index) => {
      try {
        const rows = entry.load ? await entry.load() : await loadCollection<{ id: string }>(entry.name, entry.filters, true, false);
        return { key: entry.key, rows };
      } finally { pending.delete(`${entry.name}:${index}`); }
    })).then(results => {
      if (!active) return;
      const data: FirestoreYearData = {};
      for (const { key, rows } of results) {
        // Annual payments and collected arrears can contain the same document.
        data[key] = [...new Map([...(data[key] ?? []), ...rows].map(row => [row.id, row])).values()] as never;
      }
      report({ section, data, durationMs: Date.now() - started });
    }, error => {
      if (active) report({ section, error: error instanceof FirestoreDataError ? error : describeFirestoreError(section, error), durationMs: Date.now() - started });
    }).finally(() => { globalThis.clearTimeout(timer); settle(); });
    return done;
  };
  const groups = [group("financial", [
    ...(["students", "feeTypes", "payments", "expenses", "cashInflows"] as const).map(key => ({ key, name: key, filters: annual })),
    { key: "parents", name: "parents", filters: school },
    { key: "payments", name: "payments", filters: [...school, ["collectionSchoolYearId", schoolYearId]] },
  ])];
  if (!only || only.includes("messages")) {
    // Messages need array/in constraints, unlike the equality-only collections.
    const started = Date.now();
    let settleMessages!: () => void;
    groups.push(new Promise<void>(resolve => { settleMessages = resolve; }));
    const messagesTimer = globalThis.setTimeout(() => {
      if (active) report({ section: "messages", durationMs: Date.now() - started,
        error: describeFirestoreError("messages", { code: "client-timeout", durationMs: Date.now() - started }) });
      settleMessages();
    }, 15000);
    cancellations.push(() => { globalThis.clearTimeout(messagesTimer); settleMessages(); });
    loadSchoolMessages(user, user.schoolId, schoolYearId, true, false).then(messages => {
      if (active) report({ section: "messages", data: { messages }, durationMs: Date.now() - started });
    }, error => {
      if (active) report({ section: "messages", error, durationMs: Date.now() - started });
    }).finally(() => { globalThis.clearTimeout(messagesTimer); settleMessages(); });
  }
  groups.push(group("valves", [{ key: "valves", name: "valves", filters: annual }]));
  groups.push(group("auditLogs", [{ key: "auditLogs", name: "auditLogs", filters: user.role === "cashier" ? [...school, ["actorId", user.id]] : school }]));
  if (user.role === "school_admin") groups.push(group("attendance", [
    // Gain 2 « Alléger Acadéa » (23/12/2026) : l'Administrateur n'a aucun écran qui lit les fiches de présence
    // (passages et fiche du personnel viennent du serveur) ; seuls les réglages (jours de classe) sont lus.
    { key: "attendanceSettings", name: "attendanceSettings", filters: annual },
  ]));
  return { done: Promise.all(groups).then(() => undefined), stop: () => { active = false; cancellations.forEach(cancel => cancel()); } };
}

async function loadPaymentsForYear(schoolId: string, schoolYearId: string, serverOnly = false) {
  const [annual, collected] = await Promise.all([
    loadCollection<AppData["payments"][number]>("payments", [["schoolId", schoolId], ["schoolYearId", schoolYearId]], serverOnly),
    loadCollection<AppData["payments"][number]>("payments", [["schoolId", schoolId], ["collectionSchoolYearId", schoolYearId]], serverOnly),
  ]);
  return [...new Map([...annual, ...collected].map((payment) => [payment.id, payment])).values()];
}

/** Valves lisibles par un parent : « Tous les parents » + publications où il est dans le public. */
async function loadParentValves(annualFilter: [string, unknown][], parentId: string) {
  if (!db || !parentId) return [];
  const [all, targeted] = await Promise.all([
    loadCollection<AppData["valves"][number]>("valves", [...annualFilter, ["audienceAll", true]]),
    (async () => {
      const constraints = [...annualFilter.map(([field, value]) => where(field, "==", value)), where("audienceParentIds", "array-contains", parentId)];
      const snapshot = await withFirestoreTimeout(getDocs(query(collection(db!, "valves"), ...constraints)), "valves").catch((error) => {
        throw describeFirestoreError("valves", error);
      });
      return snapshot.docs.map((item) => normalizeSchoolDomainDocument("valves", { id: item.id, ...item.data() })) as unknown as AppData["valves"];
    })(),
  ]);
  return [...new Map([...all, ...targeted].map((publication) => [publication.id, publication])).values()];
}

async function loadCollectionInSections<T>(collectionName: string, filters: [string, unknown][], sections: readonly string[]) {
  if (!db) return [];
  const constraints = [...filters.map(([field, value]) => where(field, "==", value)), where("section", "in", [...sections])];
  const snapshot = await withFirestoreTimeout(getDocs(query(collection(db, collectionName), ...constraints)), collectionName).catch((error) => {
    throw describeFirestoreError(collectionName, error);
  });
  return snapshot.docs.map((item) => normalizeSchoolDomainDocument(collectionName, { id: item.id, ...item.data() })) as T[];
}

function normalizeSchoolDomainDocument(collectionName: string, value: Record<string, unknown>) {
  if (collectionName === "parents") return completeParentProfile(value);
  if (collectionName === "schools") return { ...value, schoolOptions: normalizeSchoolOptions(value.schoolOptions) };
  if (collectionName === "students" && typeof value.option === "string") return { ...value, option: canonicalSchoolOption(value.option) };
  return value;
}

/*
 * Lot lectures 2 : les présences de TOUTE l'année étaient lues à chaque ouverture (Directeur de discipline,
 * Administrateur, mode hors ligne), soit jusqu'à une fiche par élève et par jour. On ne lit plus au départ que
 * la fenêtre utile : les 31 derniers jours (aujourd'hui compris) et les 7 prochains (semaine en cours). Une
 * semaine plus ancienne est lue à la demande par l'écran « Présence ».
 */
export const ATTENDANCE_WINDOW_PAST_DAYS = 31;
export const ATTENDANCE_WINDOW_FUTURE_DAYS = 7;
const FIRESTORE_IN_LIMIT = 30;

function localDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Dates (AAAA-MM-JJ, heure locale) des présences lues au départ. */
export function attendanceWindowDates(today = new Date()) {
  const dates: string[] = [];
  for (let offset = -(ATTENDANCE_WINDOW_PAST_DAYS - 1); offset <= ATTENDANCE_WINDOW_FUTURE_DAYS; offset += 1) {
    dates.push(localDateKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset)));
  }
  return dates;
}

export function attendanceDateInWindow(dateKey: string, today = new Date()) {
  return attendanceWindowDates(today).includes(dateKey);
}

/** Présences de dates précises : `attendanceDate in [...]`, au plus 30 dates par requête (limite de Firestore). */
async function loadAttendanceForDates(filters: [string, unknown][], dates: readonly string[], serverOnly = false, deadline = true, studentIds?: readonly string[]) {
  if (!db || dates.length === 0) return [];
  const batches: string[][] = [];
  for (let index = 0; index < dates.length; index += FIRESTORE_IN_LIMIT) batches.push(dates.slice(index, index + FIRESTORE_IN_LIMIT));
  const rows = await Promise.all(batches.map(async (batch) => {
    const constraints = [...filters.map(([field, value]) => where(field, "==", value)), where("attendanceDate", "in", batch), ...(studentIds ? [where("studentId", "in", studentIds)] : [])];
    const operation = getDocs(query(collection(db!, "attendance"), ...constraints));
    const snapshot = await (deadline ? withFirestoreTimeout(operation, "attendance") : operation).catch((error) => {
      throw describeFirestoreError("attendance", error);
    });
    if (serverOnly && (snapshot.metadata?.fromCache || snapshot.metadata?.hasPendingWrites)) throw describeFirestoreError("attendance", { code: "unavailable", message: "Réponse non confirmée par le serveur." });
    return snapshot.docs.map((item) => ({ id: item.id, ...item.data() }) as AppData["attendance"][number]);
  }));
  return [...new Map(rows.flat().map((record) => [record.id, record])).values()];
}

/** Présences de la fenêtre de départ (31 jours passés et 7 à venir). */
export function loadAttendanceWindow(filters: [string, unknown][], serverOnly = false, deadline = true) {
  return loadAttendanceForDates(filters, attendanceWindowDates(), serverOnly, deadline);
}

/** Écran « Présence » : une semaine hors de la fenêtre, lue à la demande. */
export async function loadAttendanceDates(schoolId: string, schoolYearId: string, dates: readonly string[]) {
  if (!canUseFirestoreData()) return [];
  return loadAttendanceForDates([["schoolId", schoolId], ["schoolYearId", schoolYearId]], dates);
}

/**
 * Présence manuelle : les fiches de ces élèves un jour, confirmées par le serveur, jamais la mémoire du téléphone (31/12/2026).
 * Par recherche, pas fiche par fiche : les règles refusent la lecture d'une fiche qui n'existe pas encore.
 */
export async function readAttendanceDay(schoolId: string, schoolYearId: string, date: string, studentIds: readonly string[]) {
  if (!canUseFirestoreData()) return [];
  const ids = [...new Set(studentIds)], lots = Array.from({ length: Math.ceil(ids.length / FIRESTORE_IN_LIMIT) }, (_, index) => ids.slice(index * FIRESTORE_IN_LIMIT, (index + 1) * FIRESTORE_IN_LIMIT));
  const base: [string, unknown][] = [["schoolId", schoolId], ["schoolYearId", schoolYearId]];
  return (await Promise.all(lots.map((lot) => loadAttendanceForDates(base, [date], true, true, lot)))).flat();
}

/**
 * Identifiants des fiches de présence qui existent déjà, une recherche par jour (01/01/2027) : lue fiche par fiche, une fiche qui
 * n'existe pas était refusée par les règles et l'enregistrement d'un jour de plus de 31 jours échouait. Une panne arrête l'enregistrement.
 */
export async function existingAttendanceRecordIds(schoolId: string, schoolYearId: string, wanted: readonly { studentId: string; attendanceDate: string }[]) {
  const dates = [...new Set(wanted.map((item) => item.attendanceDate))];
  const rows = await Promise.all(dates.map((date) => readAttendanceDay(schoolId, schoolYearId, date, wanted.filter((item) => item.attendanceDate === date).map((item) => item.studentId))));
  return new Set(rows.flat().flatMap((record) => [record.id, attendanceRecordId(schoolId, schoolYearId, record.studentId, record.attendanceDate)]));
}

async function loadAttendanceCollection(filters: [string, unknown][]) {
  try {
    return await loadAttendanceWindow(filters);
  } catch (error) {
    console.warn("Chargement des présences impossible. Vérifiez le déploiement des règles Firestore attendance.", error);
    return [];
  }
}

async function loadAttendanceSettingsCollection(filters: [string, unknown][]) {
  try {
    return await loadCollection<AppData["attendanceSettings"][number]>("attendanceSettings", filters);
  } catch (error) {
    console.warn("Chargement des paramètres de présence impossible. Vérifiez le déploiement des règles Firestore attendanceSettings.", error);
    return [];
  }
}

export function disciplineStudentQuerySections(user: Pick<AppUser, "role" | "section" | "sectionIds">) {
  if (user.role !== "discipline_director") return null;
  const sections = userSectionIds(user);
  return sections.length ? sections : null;
}

async function loadValvesCollection(filters: [string, unknown][]) {
  try {
    return await loadCollection<AppData["valves"][number]>("valves", filters);
  } catch (error) {
    console.warn("Chargement des Valves impossible. Vérifiez le déploiement des règles Firestore valves.", error);
    return [];
  }
}

async function loadDocument<T>(collectionName: string, id?: string) {
  if (!db || !id) return [];

  const snapshot = await withFirestoreTimeout(getDoc(doc(db, collectionName, id)), `${collectionName}/${id}`).catch((error) => {
    throw describeFirestoreError(`${collectionName}/${id}`, error);
  });
  return snapshot.exists() ? ([normalizeSchoolDomainDocument(collectionName, { id: snapshot.id, ...snapshot.data() })] as T[]) : [];
}

export class SchoolSuspendedError extends Error {
  constructor() {
    super("École suspendue.");
    this.name = "SchoolSuspendedError";
  }
}

export async function loadFirestoreBootstrapData(user: AppUser): Promise<FirestoreBootstrapData | null> {
  if (!canUseFirestoreData() || !db) return null;
  if (!user.schoolId) {
    throw new Error("Chargement Firestore impossible : schoolId manquant dans les Custom Claims.");
  }

  const schoolFilter: [string, unknown][] = [["schoolId", user.schoolId]];
  const [schoolsResult, schoolYearsResult] = await Promise.allSettled([
    loadDocument<AppData["schools"][number]>("schools", user.schoolId),
    loadCollection<AppData["schoolYears"][number]>("schoolYears", schoolFilter),
  ]);
  if (schoolsResult.status === "rejected") throw schoolsResult.reason;
  const schools = schoolsResult.value;
  if (schools.length === 0) {
    throw new Error("Chargement Firestore impossible : ecole introuvable pour ce schoolId.");
  }
  if (schools[0].status === "suspended") {
    throw new SchoolSuspendedError();
  }
  if (schools[0].status === "deleting" || schools[0].status === "inactive") {
    throw new Error("Connexion refusee : cette ecole n'est pas active.");
  }
  if (schoolYearsResult.status === "rejected") throw schoolYearsResult.reason;
  const schoolYears = schoolYearsResult.value;

  return { users: [user], schools, schoolYears };
}

async function loadSchoolMessages(user: AppUser, schoolId: string, schoolYearId: string, serverOnly = false, deadline = true) {
  if (!db) return [];
  const base = [where("schoolId", "==", schoolId), where("schoolYearId", "==", schoolYearId)];
  const legacyRecipients = schoolMessageLegacyRecipients(user.role);
  const queries = [
    getDocs(query(collection(db, "messages"), ...base, where("participantIds", "array-contains", user.id))),
  ];
  if (legacyRecipients) {
    queries.push(getDocs(query(collection(db, "messages"), ...base, where("schoolRecipient", "in", legacyRecipients))));
  }
  const operation = Promise.all(queries);
  const snapshots = await (deadline ? withFirestoreTimeout(operation, "messages") : operation).catch((error) => { throw describeFirestoreError("messages", error); });
  if (serverOnly && snapshots.some((snapshot) => snapshot.metadata?.fromCache || snapshot.metadata?.hasPendingWrites)) throw describeFirestoreError("messages", { code: "unavailable", message: "Réponse non confirmée par le serveur." });
  return Array.from(new Map(snapshots.flatMap((snapshot) => snapshot.docs).map((item) => [item.id, { id: item.id, ...item.data() } as AppData["messages"][number]])).values());
}

export function schoolMessageLegacyRecipients(role: AppUser["role"]): string[] | null {
  if (role === "school_admin") return ["admin", "both"];
  if (role === "cashier") return ["cashier", "both"];
  if (role === "discipline_director") return ["discipline"];
  return null;
}

export async function loadFirestoreData(
  user?: AppUser,
  schoolYearId?: string,
  bootstrapData?: FirestoreBootstrapData,
  options: { omitRealtimeManagedCollections?: boolean; onSecondaryResult?: SecondarySchoolResult } = {},
) {
  if (!canUseFirestoreData() || !db) return null;

  if (user?.role === "super_admin") {
    const { data } = await loadSuperAdminInitialData(user.id);
    return data;
  }

  if (user?.role) {
    const scopedData = emptyFirestoreData();
    const schoolFilter: [string, unknown][] = [["schoolId", user.schoolId]];
    const parentFilter: [string, unknown][] = [
      ["schoolId", user.schoolId],
      ["parentId", user.parentId],
    ];

    if (!user.schoolId) {
      throw new Error("Chargement Firestore impossible : schoolId manquant dans les Custom Claims.");
    }

    if (bootstrapData) {
      scopedData.users = bootstrapData.users;
      scopedData.schools = bootstrapData.schools;
      scopedData.schoolYears = bootstrapData.schoolYears;
    } else {
      scopedData.users = await loadDocument<AppData["users"][number]>("users", user.id);
      if (scopedData.users.length === 0) {
        throw new Error("Chargement Firestore impossible : profil users/{uid} introuvable.");
      }
      const bootstrap = await loadFirestoreBootstrapData(user);
      if (!bootstrap) return null;
      scopedData.schools = bootstrap.schools;
      scopedData.schoolYears = bootstrap.schoolYears;
    }
    const requestedYear = schoolYearId ? scopedData.schoolYears.find((year) => year.id === schoolYearId && year.schoolId === user.schoolId) : undefined;
    const defaultYear = resolveDefaultSchoolYear(scopedData.schools[0], scopedData.schoolYears);
    const targetSchoolYearId = requestedYear?.id ?? defaultYear?.id;
    const annualFilter: [string, unknown][] = targetSchoolYearId
      ? [
          ["schoolId", user.schoolId],
          ["schoolYearId", targetSchoolYearId],
        ]
      : schoolFilter;

    if (user.role === "study_director" || user.role === "teacher") return scopedData;
    // Lots 10 et 11 : un conseiller ne lance aucune requête globale ; son module lit par le serveur.
    if (isAdvisorRole(user.role)) return scopedData;

    const omitted = options.omitRealtimeManagedCollections ? new Set(realtimeManagedCollections(user.role)) : new Set<RealtimeManagedCollection>();
    const maybeLoad = <T>(key: RealtimeManagedCollection, operation: () => Promise<T[]>) => omitted.has(key) ? Promise.resolve([] as T[]) : operation();

    if (user.role === "parent") {
      if (!user.parentId) {
        throw new Error("Chargement Firestore impossible : parentId manquant dans les Custom Claims.");
      }

      [scopedData.feeTypes, scopedData.students, scopedData.parents, scopedData.payments, scopedData.messages, scopedData.valves] = await Promise.all([
        loadCollection<AppData["feeTypes"][number]>("feeTypes", schoolFilter),
        loadCollection<AppData["students"][number]>("students", parentFilter),
        loadDocument<AppData["parents"][number]>("parents", user.parentId),
        loadCollection<AppData["payments"][number]>("payments", parentFilter),
        loadCollection<AppData["messages"][number]>("messages", [["schoolId", user.schoolId], ["threadParentId", user.parentId]]),
        // Valves de l'année affichée seulement (comme l'écoute en temps réel), et seulement celles
        // dont le parent fait partie du public (règles de sécurité) : « Tous » + sa liste.
        maybeLoad("valves", () => loadParentValves(annualFilter, user.parentId ?? "")),
      ]);
      return scopedData;
    }

    if (user.role === "discipline_director") {
      const disciplineSections = disciplineStudentQuerySections(user);
      [scopedData.students, scopedData.parents, scopedData.messages, scopedData.notifications, scopedData.disciplineSanctions, scopedData.attendance, scopedData.attendanceSettings, scopedData.valves] = await Promise.all([
        omitted.has("students") ? Promise.resolve([]) : disciplineSections ? loadCollectionInSections<AppData["students"][number]>("students", annualFilter, disciplineSections) : hasDeclaredSections(user) ? Promise.resolve([]) : loadCollection<AppData["students"][number]>("students", annualFilter),
        maybeLoad("parents", () => loadCollection<AppData["parents"][number]>("parents", schoolFilter)),
        loadCollection<AppData["messages"][number]>("messages", [...annualFilter, ["schoolRecipient", "discipline"]]),
        loadCollection<AppData["notifications"][number]>("notifications", [...annualFilter, ["recipientRole", "school"], ["schoolRecipient", "discipline"]]),
        maybeLoad("disciplineSanctions", () => loadCollection<AppData["disciplineSanctions"][number]>("disciplineSanctions", annualFilter)),
        loadAttendanceCollection(annualFilter),
        loadAttendanceSettingsCollection(annualFilter),
        maybeLoad("valves", () => loadValvesCollection(annualFilter)),
      ]);
      return scopedData;
    }

    if (user.role === "secretary") {
      [scopedData.students, scopedData.parents, scopedData.feeTypes, scopedData.payments, scopedData.auditLogs] = await Promise.all([
        maybeLoad("students", () => loadCollection<AppData["students"][number]>("students", annualFilter)),
        maybeLoad("parents", () => loadCollection<AppData["parents"][number]>("parents", schoolFilter)),
        loadCollection<AppData["feeTypes"][number]>("feeTypes", annualFilter),
        loadCollection<AppData["payments"][number]>("payments", annualFilter),
        loadCollection<AppData["auditLogs"][number]>("auditLogs", [...schoolFilter, ["actorId", user.id]]),
      ]);
      return scopedData;
    }

    const commonLoads = await Promise.all([
      maybeLoad("feeTypes", () => loadCollection<AppData["feeTypes"][number]>("feeTypes", annualFilter)),
      maybeLoad("students", () => loadCollection<AppData["students"][number]>("students", annualFilter)),
      maybeLoad("parents", () => loadCollection<AppData["parents"][number]>("parents", schoolFilter)),
      maybeLoad("payments", () => targetSchoolYearId ? loadPaymentsForYear(user.schoolId!, targetSchoolYearId) : loadCollection<AppData["payments"][number]>("payments", annualFilter)),
      maybeLoad("expenses", () => loadCollection<AppData["expenses"][number]>("expenses", annualFilter)),
      maybeLoad("cashInflows", () => loadCollection<NonNullable<AppData["cashInflows"]>[number]>("cashInflows", annualFilter)),
      options.onSecondaryResult
        ? readSecondarySchoolData("messages", async () => ({ messages: await loadSchoolMessages(user, user.schoolId!, targetSchoolYearId ?? "", true) }), options.onSecondaryResult)
        : loadSchoolMessages(user, user.schoolId, schoolYearId as string).then(messages => ({ messages })),
      maybeLoad("valves", () => loadCollection<AppData["valves"][number]>("valves", annualFilter)),
    ]);
    const [fees, students, parents, payments, expenses, cashInflows, messages, valves] = commonLoads;
    Object.assign(scopedData, { feeTypes: fees, students, parents, payments, expenses, cashInflows, valves }, messages);
    if (options.onSecondaryResult && (user.role === "school_admin" || user.role === "cashier")) {
      const filters: [string, unknown][] = user.role === "school_admin" ? schoolFilter : [...schoolFilter, ["actorId", user.id]];
      const [audit, presence] = await Promise.all([
        readSecondarySchoolData("auditLogs", async () => ({
          auditLogs: await loadCollection<AppData["auditLogs"][number]>("auditLogs", filters, true),
        }), options.onSecondaryResult),
        // Gain 2 : réglages de présence seulement (jours de classe des écrans d'études), jamais les fiches.
        user.role === "school_admin" ? loadAttendanceSettingsCollection(annualFilter).then((attendanceSettings) => ({ attendanceSettings })) : Promise.resolve({}),
      ]);
      Object.assign(scopedData, audit, presence);
    } else if (user.role === "school_admin") {
      // Gain 2 : plus de fiches de présence pour l'Administrateur (cette branche lisait toute l'année).
      [scopedData.auditLogs, scopedData.attendanceSettings] = await Promise.all([
        loadCollection<AppData["auditLogs"][number]>("auditLogs", schoolFilter),
        loadAttendanceSettingsCollection(annualFilter),
      ]);
    } else if (user.role === "cashier") {
      scopedData.auditLogs = await loadCollection<AppData["auditLogs"][number]>("auditLogs", [...schoolFilter, ["actorId", user.id]]);
    }
    return scopedData;
  }

  return emptyFirestoreData();

}

export async function loadDisciplineYearData(user: AppUser, schoolYearId: string) {
  if (!canUseFirestoreData() || !db) return null;
  if (!user.schoolId) {
    throw new Error("Chargement Firestore impossible : schoolId manquant dans les Custom Claims.");
  }
  if (!schoolYearId) {
    throw new Error("Chargement Firestore impossible : schoolYearId manquant.");
  }

  const annualFilter: [string, unknown][] = [
    ["schoolId", user.schoolId],
    ["schoolYearId", schoolYearId],
  ];
  const schoolFilter: [string, unknown][] = [["schoolId", user.schoolId]];
  const assignedSections = userSectionIds(user);

  const [loadedStudents, loadedParents, loadedMessages, loadedNotifications, loadedSanctions, loadedAttendance, loadedAttendanceSettings, loadedValves] = await Promise.all([
    assignedSections.length ? loadCollectionInSections<AppData["students"][number]>("students", annualFilter, assignedSections) : hasDeclaredSections(user) ? Promise.resolve([]) : loadCollection<AppData["students"][number]>("students", annualFilter),
    loadCollection<AppData["parents"][number]>("parents", schoolFilter),
    loadCollection<AppData["messages"][number]>("messages", [...annualFilter, ["schoolRecipient", "discipline"]]),
    loadCollection<AppData["notifications"][number]>("notifications", [...annualFilter, ["recipientRole", "school"], ["schoolRecipient", "discipline"]]),
    loadCollection<AppData["disciplineSanctions"][number]>("disciplineSanctions", annualFilter),
    loadAttendanceCollection(annualFilter),
    loadAttendanceSettingsCollection(annualFilter),
    loadValvesCollection(annualFilter),
  ]);
  const students = disciplineStudentScope(user, loadedStudents);
  const allowedSanctions = disciplineSanctionScope(user, loadedSanctions, students);
  const allowedSanctionIds = new Set(allowedSanctions.map((sanction) => sanction.id));
  return {
    students,
    parents: disciplineParentScope(user, loadedParents, students),
    messages: user.role === "discipline_director" ? loadedMessages.filter((message) => !message.disciplineSanctionId || allowedSanctionIds.has(message.disciplineSanctionId)) : loadedMessages,
    notifications: user.role === "discipline_director" ? loadedNotifications.filter((notification) => !notification.disciplineSanctionId || allowedSanctionIds.has(notification.disciplineSanctionId)) : loadedNotifications,
    disciplineSanctions: allowedSanctions,
    attendance: disciplineAttendanceScope(user, loadedAttendance, students),
    // Règle unique des sections : sans section = toute l'école ; sections invalides = rien.
    attendanceSettings: user.role === "discipline_director" && assignedSections.length === 0 && hasDeclaredSections(user) ? [] : loadedAttendanceSettings,
    valves: loadedValves,
  };
}

/**
 * Lot lectures 2 : le mode hors ligne du Directeur de discipline relisait TOUT `loadDisciplineYearData` (parents,
 * messages, notifications, sanctions, valves). Il n'a besoin que des élèves et des présences récentes.
 */
export async function loadDisciplineOfflineData(user: AppUser, schoolYearId: string) {
  if (!canUseFirestoreData() || !db) return null;
  if (!user.schoolId) throw new Error("Chargement Firestore impossible : schoolId manquant dans les Custom Claims.");
  if (!schoolYearId) throw new Error("Chargement Firestore impossible : schoolYearId manquant.");
  const annualFilter: [string, unknown][] = [["schoolId", user.schoolId], ["schoolYearId", schoolYearId]];
  const assignedSections = userSectionIds(user);
  const [loadedStudents, loadedAttendance] = await Promise.all([
    assignedSections.length ? loadCollectionInSections<AppData["students"][number]>("students", annualFilter, assignedSections) : hasDeclaredSections(user) ? Promise.resolve([]) : loadCollection<AppData["students"][number]>("students", annualFilter),
    loadAttendanceCollection(annualFilter),
  ]);
  const students = disciplineStudentScope(user, loadedStudents);
  return { students, attendance: disciplineAttendanceScope(user, loadedAttendance, students) };
}

export async function loadParentPortalData(user: AppUser) {
  if (!canUseFirestoreData() || !db) return null;
  if (!user.schoolId) {
    throw new Error("Chargement Firestore impossible : schoolId manquant dans les Custom Claims.");
  }
  if (!user.parentId) {
    throw new Error("Chargement Firestore impossible : parentId manquant dans les Custom Claims.");
  }

  const schoolFilter: [string, unknown][] = [["schoolId", user.schoolId]];
  const parentFilter: [string, unknown][] = [
    ["schoolId", user.schoolId],
    ["parentId", user.parentId],
  ];

  const parentData: ParentPortalData = {
    feeTypes: await loadCollection<AppData["feeTypes"][number]>("feeTypes", schoolFilter),
    students: await loadCollection<AppData["students"][number]>("students", parentFilter),
    parents: await loadDocument<AppData["parents"][number]>("parents", user.parentId),
    payments: await loadCollection<AppData["payments"][number]>("payments", parentFilter),
    messages: await loadCollection<AppData["messages"][number]>("messages", [
      ["schoolId", user.schoolId],
      ["threadParentId", user.parentId],
    ]),
    valves: await loadParentValves(schoolFilter, user.parentId ?? ""),
  };

  return parentData;
}

export async function loadFirestoreYearData(user: AppUser, schoolYearId: string, reportSecondary?: SecondarySchoolResult) {
  if (!canUseFirestoreData() || !db) return null;
  if (!user.schoolId) {
    throw new Error("Chargement Firestore impossible : schoolId manquant dans les Custom Claims.");
  }
  if (!schoolYearId) {
    throw new Error("Chargement Firestore impossible : schoolYearId manquant.");
  }

  // Studies and Teacher portals own their scoped listeners. The refresh token
  // reconnects those listeners; neither role may run global school queries.
  if (user.role === "study_director" || user.role === "teacher") return {};
  if (isAdvisorRole(user.role)) return {};

  const annualFilter: [string, unknown][] = [
    ["schoolId", user.schoolId],
    ["schoolYearId", schoolYearId],
  ];

  if (getYearRefreshScope(user.role) === "secretary") {
    const schoolFilter: [string, unknown][] = [["schoolId", user.schoolId]];
    const [students, parents, feeTypes, payments] = await Promise.all([
      loadCollection<AppData["students"][number]>("students", schoolFilter, true),
      loadCollection<AppData["parents"][number]>("parents", schoolFilter, true),
      loadCollection<AppData["feeTypes"][number]>("feeTypes", annualFilter, true),
      loadCollection<AppData["payments"][number]>("payments", annualFilter, true),
    ]);
    return { students, parents, feeTypes, payments };
  }

  const secondary = (section: SecondarySchoolSection, read: () => Promise<FirestoreYearData>) =>
    reportSecondary ? readSecondarySchoolData(section, read, reportSecondary) : read();
  const [students, feeTypes, payments, expenses, cashInflows, messages, valves, attendance, audit] = await Promise.all([
    loadCollection<AppData["students"][number]>("students", annualFilter, true),
    loadCollection<AppData["feeTypes"][number]>("feeTypes", annualFilter, true),
    loadPaymentsForYear(user.schoolId, schoolYearId, true),
    loadCollection<AppData["expenses"][number]>("expenses", annualFilter, true),
    loadCollection<NonNullable<AppData["cashInflows"]>[number]>("cashInflows", annualFilter, true),
    secondary("messages", async () => ({ messages: await loadSchoolMessages(user, user.schoolId!, schoolYearId, true) })),
    secondary("valves", async () => ({ valves: user.role === "parent" ? await loadParentValves(annualFilter, user.parentId ?? "") : await loadCollection<AppData["valves"][number]>("valves", annualFilter, true) })),
    secondary("attendance", async () => {
      // Gain 2 : l'Administrateur ne relit que les réglages ; les autres rôles gardent la fenêtre de présences.
      const [attendance, attendanceSettings] = await Promise.all([
        user.role === "school_admin" ? Promise.resolve(undefined) : loadAttendanceWindow(annualFilter, true),
        loadCollection<AppData["attendanceSettings"][number]>("attendanceSettings", annualFilter, true),
      ]);
      return attendance ? { attendance, attendanceSettings } : { attendanceSettings };
    }),
    reportSecondary && (user.role === "school_admin" || user.role === "cashier") ? secondary("auditLogs", async () => ({
      auditLogs: await loadCollection<AppData["auditLogs"][number]>(
        "auditLogs", user.role === "school_admin" ? [["schoolId", user.schoolId]] : [["schoolId", user.schoolId], ["actorId", user.id]], true,
      ),
    })) : Promise.resolve({}),
  ]);
  return { students, feeTypes, payments, expenses, cashInflows, ...messages, ...valves, ...attendance, ...audit };
}

export async function loadPlatformSettings() {
  if (!canUseFirestoreData() || !db) return null;

  const snapshot = await withFirestoreTimeout(getDoc(doc(db, "publicConfig", "appConfig")), "publicConfig/appConfig").catch((error) => {
    throw describeFirestoreError("publicConfig/appConfig", error);
  });
  return snapshot.exists() ? (snapshot.data() as PlatformSettings) : {};
}

export async function savePlatformSettings(settings: PlatformSettings) {
  if (!canUseFirestoreData() || !db) return false;

  const documentRef = doc(db, "publicConfig", "appConfig");
  const snapshot = await getDoc(documentRef);
  const currentSettings = snapshot.exists() ? (snapshot.data() as PlatformSettings) : {};
  await setDoc(documentRef, { ...currentSettings, ...settings });
  return true;
}

/** Écrit une fiche modifiée champ par champ, pour ne pas écraser la modification
 * simultanée d'un collègue sur d'autres champs de la même fiche. */
async function writePlanned(collectionName: string, write: PlannedWrite) {
  if (!db) return;
  if (write.mode !== "fields") {
    if (write.mode === "create") return conditionalFirestoreWrite(collectionName, write.id, write.item, false);
    return setDoc(doc(db, collectionName, write.id), write.item);
  }
  const reference = fieldDoc(db as unknown as Firestore, collectionName, write.id);
  const fields: Record<string, unknown> = { ...write.changed };
  for (const key of write.removed) fields[key] = deleteField();
  // Une fiche supprimée entre-temps n'est jamais recréée : updateDoc échoue (not-found) et l'erreur remonte.
  await updateDoc(reference, fields);
}

export async function persistFirestorePatch(patch: Partial<AppData>, options: PersistFirestorePatchOptions = {}) {
  if (!canUseFirestoreData() || !db) return false;

  if (options.previous) {
    const previous = options.previous;
    await Promise.all(
      (Object.entries(patch) as [CollectionKey, AppData[CollectionKey]][])
        .filter(([key, items]) => collectionMap[key] && Array.isArray(items))
        .flatMap(([key, items]) => {
          const collectionName = collectionMap[key]!;
          const before = previous[key] as unknown as PersistableRecord[] | undefined;
          return planCollectionWrites(Array.isArray(before) ? before : undefined, items as unknown as PersistableRecord[], options.createIds?.[key] ?? [])
            .map((write) => writePlanned(collectionName, write).catch((error) => {
              if (options.throwOnError) throw error;
              console.warn(`Document Firestore ignoré (${collectionName}/${write.id}).`, error);
            }));
        }),
    );
    return true;
  }

  await Promise.all(
    (Object.entries(patch) as [CollectionKey, AppData[CollectionKey]][])
      .filter(([key, items]) => collectionMap[key] && Array.isArray(items))
      .map(async ([key, items]) => {
        const collectionName = collectionMap[key];
        if (!collectionName) return;
        await Promise.all(
          (items as PersistableItem[]).map((item) =>
            (options.createIds?.[key]?.includes(item.id)
              ? conditionalFirestoreWrite(collectionName, item.id, item, false)
              : setDoc(doc(db, collectionName, item.id), item)).catch((error) => {
              if (options.throwOnError) {
                throw error;
              }
              console.warn(`Document Firestore ignoré (${collectionName}/${item.id}).`, error);
            }),
          ),
        );
      }),
  );

  return true;
}
