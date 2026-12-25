// Technical foundation only: no business operation is sent by this module.
export type OfflineOperationStatus =
  | "LOCAL_PENDING"
  | "SYNCING"
  | "SERVER_CONFIRMED"
  | "CONFLICT"
  | "REJECTED"
  | "RETRYABLE_ERROR";

export type OfflineOperationKind = "grade" | "attendance" | "staff_attendance" | "student_enrollment" | "payment_proposal";
export type OfflineScope = { userId: string; schoolId: string; schoolYearId: string };

export type OfflineOperation<T = unknown> = {
  id: string;
  kind: OfflineOperationKind;
  scope: OfflineScope;
  createdAt: string;
  expiresAt: string;
  status: OfflineOperationStatus;
  attempts: number;
  payload: T;
  error?: string;
  /** Paiement EN LIGNE gardé avant son envoi (14/12/2026) : son `id` est le numéro interne envoyé au serveur. */
  online?: true;
  /** Reçu officiel rendu par le serveur quand un paiement resté sans réponse a été vérifié. */
  receiptNumber?: string;
};

type StoredOperation = Omit<OfflineOperation, "payload"> & { partition: string; iv: number[]; ciphertext: ArrayBuffer };
const DATABASE_NAME = "acadea-offline-operations-v1";
const DATABASE_VERSION = 2;
const RETENTION_DAYS = 30;

function partition(scope: OfflineScope): string {
  for (const value of [scope.userId, scope.schoolId, scope.schoolYearId]) {
    if (!value || value.length > 160 || value.includes("\u0000")) throw new Error("Périmètre hors connexion invalide.");
  }
  return JSON.stringify([scope.userId, scope.schoolId, scope.schoolYearId]);
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Stockage local indisponible."));
  });
}

function finished(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error("Écriture locale interrompue."));
    transaction.onerror = () => reject(transaction.error ?? new Error("Écriture locale impossible."));
  });
}

async function openDatabase(): Promise<IDBDatabase> {
  if (!globalThis.indexedDB || !globalThis.crypto?.subtle) throw new Error("Stockage sécurisé hors connexion indisponible sur cet appareil.");
  const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
  request.onupgradeneeded = () => {
    const database = request.result;
    if (!database.objectStoreNames.contains("operations")) {
      database.createObjectStore("operations", { keyPath: "id" }).createIndex("partition", "partition");
    }
    if (!database.objectStoreNames.contains("keys")) database.createObjectStore("keys", { keyPath: "partition" });
    if (!database.objectStoreNames.contains("snapshots")) database.createObjectStore("snapshots", { keyPath: "partition" });
  };
  return requestResult(request);
}

/** A minimized, encrypted reference snapshot; never an HTTP response cache. */
export async function saveOfflineContext<T>(scope: OfflineScope, context: T): Promise<void> {
  const scopeKey = partition(scope);
  const database = await openDatabase();
  try {
    const key = await partitionKey(database, scopeKey);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key,
      new TextEncoder().encode(JSON.stringify(context)));
    const write = database.transaction("snapshots", "readwrite");
    write.objectStore("snapshots").put({ partition: scopeKey, iv: [...iv], ciphertext,
      expiresAt: new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString() });
    await finished(write);
  } finally { database.close(); }
}

/**
 * P4, lot 2 : efface les copies de référence hors ligne (listes d'élèves préchargées).
 * `onlyExpired` : seulement celles dont les 8 h sont passées. Ne touche JAMAIS aux brouillons ni aux clés.
 */
export async function deleteOfflineContexts({ onlyExpired = false, now = Date.now() }: { onlyExpired?: boolean; now?: number } = {}): Promise<number> {
  if (!globalThis.indexedDB) return 0;
  const database = await openDatabase();
  try {
    const write = database.transaction("snapshots", "readwrite");
    const store = write.objectStore("snapshots");
    const rows = await requestResult(store.getAll()) as { partition: string; expiresAt?: string }[];
    const doomed = rows.filter((row) => !onlyExpired || !(Date.parse(row.expiresAt ?? "") > now));
    for (const row of doomed) store.delete(row.partition);
    await finished(write);
    return doomed.length;
  } finally { database.close(); }
}

/**
 * P4, lot 2 (correction 6) : retire seulement les opérations CONFIRMÉES par le serveur depuis plus de 30 jours.
 * Un brouillon non envoyé (en attente, en erreur, en conflit ou refusé) n'est jamais supprimé ici.
 */
export async function deleteOldConfirmedOperations(now = Date.now()): Promise<number> {
  if (!globalThis.indexedDB) return 0;
  const database = await openDatabase();
  try {
    const write = database.transaction("operations", "readwrite");
    const store = write.objectStore("operations");
    const rows = await requestResult(store.getAll()) as StoredOperation[];
    const doomed = confirmedOperationsToForget(rows, now);
    for (const row of doomed) store.delete(row.id);
    await finished(write);
    return doomed.length;
  } finally { database.close(); }
}

/** Partie pure (testée sans IndexedDB) : confirmées par le serveur ET arrivées à expiration (30 jours). */
export function confirmedOperationsToForget<T extends Pick<OfflineOperation, "id" | "status" | "expiresAt">>(rows: readonly T[], now: number): T[] {
  return rows.filter((row) => row.status === "SERVER_CONFIRMED" && Date.parse(row.expiresAt) <= now);
}

export async function readOfflineContext<T>(scope: OfflineScope): Promise<T | null> {
  const scopeKey = partition(scope);
  const database = await openDatabase();
  try {
    const read = database.transaction("snapshots", "readonly");
    const stored = await requestResult(read.objectStore("snapshots").get(scopeKey)) as
      { partition: string; iv: number[]; ciphertext: ArrayBuffer; expiresAt: string } | undefined;
    if (!stored || stored.partition !== scopeKey || Date.parse(stored.expiresAt) <= Date.now()) return null;
    const key = await partitionKey(database, scopeKey);
    const decoded = await crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(stored.iv) }, key, stored.ciphertext);
    return JSON.parse(new TextDecoder().decode(decoded)) as T;
  } catch { return null; }
  finally { database.close(); }
}

async function partitionKey(database: IDBDatabase, scopeKey: string): Promise<CryptoKey> {
  const read = database.transaction("keys", "readonly");
  const existing = await requestResult(read.objectStore("keys").get(scopeKey)) as { key: CryptoKey } | undefined;
  if (existing) return existing.key;
  const generated = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  const write = database.transaction("keys", "readwrite");
  const store = write.objectStore("keys");
  const raced = await requestResult(store.get(scopeKey)) as { key: CryptoKey } | undefined;
  if (raced) return raced.key;
  store.put({ partition: scopeKey, key: generated });
  await finished(write);
  return generated;
}

const nextStatus: Record<OfflineOperationStatus, OfflineOperationStatus[]> = {
  LOCAL_PENDING: ["SYNCING", "REJECTED"],
  SYNCING: ["SERVER_CONFIRMED", "CONFLICT", "REJECTED", "RETRYABLE_ERROR"],
  SERVER_CONFIRMED: [],
  CONFLICT: ["LOCAL_PENDING", "REJECTED"],
  REJECTED: [],
  RETRYABLE_ERROR: ["LOCAL_PENDING", "SYNCING", "REJECTED"],
};

export async function queueOfflineOperation<T>(scope: OfflineScope, kind: OfflineOperationKind, payload: T,
  onlinePaymentId?: string): Promise<OfflineOperation<T>> {
  const scopeKey = partition(scope);
  if (!["grade", "attendance", "staff_attendance", "student_enrollment", "payment_proposal"].includes(kind)) throw new Error("Type d'opération locale invalide.");
  const database = await openDatabase();
  try {
    const key = await partitionKey(database, scopeKey);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(payload)));
    const createdAt = new Date().toISOString();
    const operation: OfflineOperation<T> = { id: onlinePaymentId ?? crypto.randomUUID(), kind, scope, createdAt,
      expiresAt: new Date(Date.now() + RETENTION_DAYS * 86_400_000).toISOString(), 
      // Paiement en ligne : il part tout de suite, il est donc déjà « en cours de vérification ».
      ...(onlinePaymentId ? { status: "SYNCING", attempts: 1, online: true } : { status: "LOCAL_PENDING", attempts: 0 }), payload };
    const write = database.transaction("operations", "readwrite");
    const metadata = { id: operation.id, kind: operation.kind, scope: operation.scope,
      createdAt: operation.createdAt, expiresAt: operation.expiresAt, status: operation.status, attempts: operation.attempts,
      ...(operation.online ? { online: operation.online } : {}) };
    write.objectStore("operations").add({ ...metadata, partition: scopeKey, iv: [...iv], ciphertext } satisfies StoredOperation);
    await finished(write);
    return operation;
  } finally { database.close(); }
}

/** Invalid historical rows are retained verbatim; valid neighbours remain readable. */
export async function inspectOfflineOperations<T = unknown>(scope: OfflineScope): Promise<{ operations: OfflineOperation<T>[]; unreadableCount: number }> {
  const scopeKey = partition(scope);
  const database = await openDatabase();
  try {
    const read = database.transaction("operations", "readonly");
    const rows = await requestResult(read.objectStore("operations").index("partition").getAll(scopeKey)) as StoredOperation[];
    if (!rows.length) return { operations: [], unreadableCount: 0 };
    const key = await partitionKey(database, scopeKey);
    const settled = await Promise.allSettled(rows.map(async ({ partition: storedScope, iv, ciphertext, ...row }) => {
      if (storedScope !== scopeKey) throw new Error("Périmètre local incohérent.");
      const decoded = await crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(iv) }, key, ciphertext);
      return { ...row, payload: JSON.parse(new TextDecoder().decode(decoded)) as T };
    }));
    return { operations: settled.filter((item): item is PromiseFulfilledResult<OfflineOperation<T>> => item.status === "fulfilled")
      .map((item) => item.value), unreadableCount: settled.filter((item) => item.status === "rejected").length };
  } finally { database.close(); }
}

/** P4, lot 1 : états d'un brouillon qui n'est pas (encore) arrivé au serveur. */
export const UNSENT_OFFLINE_STATUSES: readonly OfflineOperationStatus[] = ["LOCAL_PENDING", "SYNCING", "RETRYABLE_ERROR", "CONFLICT", "REJECTED"];

/**
 * P4, lot 1 : nombre de brouillons non envoyés de ce compte sur cet appareil, toutes écoles et années confondues.
 * Lecture seule des métadonnées en clair (rien n'est déchiffré, modifié ni supprimé).
 */
export async function countUnsentOfflineOperations(userId: string): Promise<number> {
  if (!userId || !globalThis.indexedDB) return 0;
  const database = await openDatabase();
  try {
    const read = database.transaction("operations", "readonly");
    const rows = await requestResult(read.objectStore("operations").getAll()) as StoredOperation[];
    return countUnsentRows(rows, userId);
  } finally { database.close(); }
}

/**
 * Brouillons non envoyés de ce compte, avec leur contenu, pour dire leur nature avant la déconnexion (14/12/2026).
 * Lecture seule ; un contenu illisible garde sa ligne, sans `payload`.
 */
export async function listUnsentOfflineOperations(userId: string): Promise<(Pick<OfflineOperation, "kind" | "status"> & { payload?: unknown })[]> {
  if (!userId || !globalThis.indexedDB) return [];
  const database = await openDatabase();
  try {
    const read = database.transaction("operations", "readonly");
    const rows = await requestResult(read.objectStore("operations").getAll()) as StoredOperation[];
    const unsent = rows.filter((row) => countUnsentRows([row], userId) === 1);
    return await Promise.all(unsent.map(async (row) => {
      try {
        const key = await partitionKey(database, row.partition);
        const decoded = await crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(row.iv) }, key, row.ciphertext);
        return { kind: row.kind, status: row.status, payload: JSON.parse(new TextDecoder().decode(decoded)) as unknown };
      } catch { return { kind: row.kind, status: row.status }; }
    }));
  } finally { database.close(); }
}

/** Partie pure du comptage (testée sans IndexedDB). */
export function countUnsentRows(rows: readonly Pick<OfflineOperation, "scope" | "status">[], userId: string): number {
  return rows.filter((row) => row.scope?.userId === userId && UNSENT_OFFLINE_STATUSES.includes(row.status)).length;
}

export async function listOfflineOperations<T = unknown>(scope: OfflineScope): Promise<OfflineOperation<T>[]> {
  return (await inspectOfflineOperations<T>(scope)).operations;
}

export async function transitionOfflineOperation(scope: OfflineScope, id: string, status: OfflineOperationStatus, error?: string, receiptNumber?: string): Promise<void> {
  const scopeKey = partition(scope);
  const database = await openDatabase();
  try {
    const write = database.transaction("operations", "readwrite");
    const store = write.objectStore("operations");
    const row = await requestResult(store.get(id)) as StoredOperation | undefined;
    if (!row || row.partition !== scopeKey) throw new Error("Opération locale introuvable dans ce périmètre.");
    if (!nextStatus[row.status].includes(status)) throw new Error("Transition de synchronisation invalide.");
    store.put({ ...row, status, attempts: status === "SYNCING" ? row.attempts + 1 : row.attempts, error: error?.slice(0, 300),
      ...(receiptNumber ? { receiptNumber: receiptNumber.slice(0, 60) } : {}) });
    await finished(write);
  } finally { database.close(); }
}

export async function removeConfirmedOfflineOperation(scope: OfflineScope, id: string): Promise<void> {
  const scopeKey = partition(scope);
  const database = await openDatabase();
  try {
    const write = database.transaction("operations", "readwrite");
    const store = write.objectStore("operations");
    const row = await requestResult(store.get(id)) as StoredOperation | undefined;
    if (!row || row.partition !== scopeKey || row.status !== "SERVER_CONFIRMED") throw new Error("Seule une opération confirmée de ce compte peut être nettoyée.");
    store.delete(id);
    await finished(write);
  } finally { database.close(); }
}

/**
 * Paiement EN LIGNE réglé devant le Caissier (reçu affiché, ou refus certain affiché) : la copie gardée avant l'envoi
 * ne sert plus. Ne touche jamais à une saisie faite hors connexion.
 */
export async function removeSettledOnlinePayment(scope: OfflineScope, id: string): Promise<void> {
  const scopeKey = partition(scope);
  const database = await openDatabase();
  try {
    const write = database.transaction("operations", "readwrite");
    const store = write.objectStore("operations");
    const row = await requestResult(store.get(id)) as StoredOperation | undefined;
    if (row && (row.partition !== scopeKey || !row.online)) throw new Error("Seul un paiement en ligne de ce compte peut être retiré ici.");
    if (row) store.delete(id);
    await finished(write);
  } finally { database.close(); }
}

/** Explicit human abandonment only after a definitive server refusal; never for an uncertain network outcome. */
export async function abandonFailedOfflineOperation(scope: OfflineScope, id: string, confirmation: string): Promise<void> {
  if (confirmation !== "ABANDONNER LE BROUILLON") throw new Error("Confirmation d'abandon incorrecte.");
  const scopeKey = partition(scope);
  const database = await openDatabase();
  try {
    const write = database.transaction("operations", "readwrite");
    const store = write.objectStore("operations");
    const row = await requestResult(store.get(id)) as StoredOperation | undefined;
    if (!row || row.partition !== scopeKey || !["CONFLICT", "REJECTED"].includes(row.status)) {
      throw new Error("Seul un brouillon définitivement refusé de ce compte peut être abandonné.");
    }
    // 14/12/2026 : un paiement refusé représente de l'argent déjà reçu en main : jamais effacé de l'appareil.
    if (row.kind === "payment_proposal") throw new Error("Un paiement refusé reste sur cet appareil : montrez-le à l'Administrateur.");
    store.delete(id);
    await finished(write);
  } finally { database.close(); }
}
