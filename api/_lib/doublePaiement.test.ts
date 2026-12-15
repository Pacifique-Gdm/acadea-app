import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OfflineOperation, OfflineScope } from "../../src/services/offlineQueue";

// Garde-fou du double paiement (14/12/2026, demande de Pacifique) : vrai code de l'écran, vrai code du serveur,
// base et stockage du téléphone imités en mémoire. Toujours UN SEUL paiement et UN SEUL reçu, au centime.
const device = vi.hoisted(() => ({ rows: new Map<string, Record<string, unknown>>(), broken: false }));
vi.mock("../../src/firebase", () => ({ auth: { currentUser: { uid: "cashier-a" } } }));
vi.mock("../../src/services/auth", () => ({ getCurrentFirebaseIdToken: async () => "jeton-fictif" }));
vi.mock("../../src/services/offlineAccess", () => ({ readOfflineAccess: async () => ({ userId: "cashier-a", role: "cashier", schoolId: "school-a", schoolYearId: "year-a" }) }));
vi.mock("../../src/services/offlineQueue", () => {
  const list = async () => { if (device.broken) throw new Error("Stockage indisponible"); return [...device.rows.values()].map((row) => structuredClone(row)); };
  return {
    listOfflineOperations: list,
    inspectOfflineOperations: async () => ({ operations: await list(), unreadableCount: 0 }),
    queueOfflineOperation: async (scope: OfflineScope, kind: string, payload: unknown, onlinePaymentId?: string) => {
      const row = { id: onlinePaymentId ?? crypto.randomUUID(), kind, scope, payload: JSON.parse(JSON.stringify(payload)), createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(), ...(onlinePaymentId ? { status: "SYNCING", attempts: 1, online: true } : { status: "LOCAL_PENDING", attempts: 0 }) };
      device.rows.set(row.id, row);
      return row;
    },
    transitionOfflineOperation: async (_scope: OfflineScope, id: string, status: string, error?: string, receiptNumber?: string) => {
      const row = device.rows.get(id);
      const allowed: Record<string, string[]> = { LOCAL_PENDING: ["SYNCING", "REJECTED"], SYNCING: ["SERVER_CONFIRMED", "CONFLICT", "REJECTED", "RETRYABLE_ERROR"],
        SERVER_CONFIRMED: [], CONFLICT: ["LOCAL_PENDING", "REJECTED"], REJECTED: [], RETRYABLE_ERROR: ["LOCAL_PENDING", "SYNCING", "REJECTED"] };
      if (!row || !allowed[row.status as string].includes(status)) throw new Error("Transition invalide");
      device.rows.set(id, { ...row, status, error, ...(receiptNumber ? { receiptNumber } : {}), attempts: Number(row.attempts) + (status === "SYNCING" ? 1 : 0) });
    },
    removeSettledOnlinePayment: async (_scope: OfflineScope, id: string) => { device.rows.delete(id); },
  };
});

import { executeFinancialOperation } from "./financialTransactions.js";

type StoredDocument = Record<string, unknown>;
type Reference = { path: string };
type Query = { collectionName: string; filters: Array<[string, unknown, string?]>; where(field: string, operator: string, value: unknown): Query };

function fakeDb(seed: Record<string, StoredDocument>) {
  const documents = new Map(Object.entries(seed));
  let queue = Promise.resolve();
  const db = {
    documents,
    doc(path: string): Reference { return { path }; },
    collection(collectionName: string): Query {
      const query: Query = {
        collectionName,
        filters: [],
        where(field, operator, value) { this.filters.push([field, value, operator]); return this; },
      };
      return query;
    },
    runTransaction<T>(operation: (transaction: {
      get(target: Reference | Query): Promise<unknown>;
      set(reference: Reference, value: StoredDocument, options?: { merge?: boolean }): void;
      create(reference: Reference, value: StoredDocument): void;
      update(reference: Reference, value: StoredDocument): void;
      delete(reference: Reference): void;
    }) => Promise<T>) {
      const run = queue.then(async () => {
        const pending: Array<() => void> = [];
        let wrote = false;
        const transaction = {
          async get(target: Reference | Query) {
            if (wrote) throw new Error("lecture après écriture");
            if ("path" in target) {
              const value = documents.get(target.path);
              return { exists: Boolean(value), data: () => value };
            }
            const prefix = `${target.collectionName}/`;
            const docs = [...documents.entries()]
              .filter(([path, value]) => path.startsWith(prefix) && target.filters.every(([field, expected, operator]) => operator === "in" ? (expected as unknown[]).includes(value[field]) : value[field] === expected))
              .map(([path, value]) => ({ id: path.slice(prefix.length), data: () => value }));
            return { docs, empty: docs.length === 0, size: docs.length };
          },
          set(reference: Reference, value: StoredDocument, options?: { merge?: boolean }) {
            wrote = true;
            pending.push(() => documents.set(reference.path, options?.merge ? { ...(documents.get(reference.path) ?? {}), ...value } : value));
          },
          create(reference: Reference, value: StoredDocument) {
            pending.push(() => {
              if (documents.has(reference.path)) throw new Error("already-exists");
              documents.set(reference.path, value);
            });
          },
          update(reference: Reference, value: StoredDocument) {
            pending.push(() => documents.set(reference.path, { ...(documents.get(reference.path) ?? {}), ...value }));
          },
          delete(reference: Reference) { pending.push(() => documents.delete(reference.path)); },
        };
        const result = await operation(transaction);
        pending.forEach((commit) => commit());
        return result;
      });
      queue = run.then(() => undefined, () => undefined);
      return run;
    },
  };
  return db;
}

const cashier = { uid: "cashier-a", role: "cashier", schoolId: "school-a", email: "cashier@example.invalid" };
const seed = () => ({
  "schools/school-a": { id: "school-a", status: "active", activeSchoolYearId: "year-a" },
  "schoolYears/year-a": { id: "year-a", schoolId: "school-a", name: "2026-2027", status: "active", startsAt: "2026-09-01", endsAt: "2027-07-31" },
  "users/cashier-a": { id: "cashier-a", schoolId: "school-a", role: "cashier", status: "active", name: "Caissier Test" },
  "students/student-a": { id: "student-a", schoolId: "school-a", schoolYearId: "year-a", status: "ACTIVE", nom: "KABEYA", prenom: "Grâce" },
  "feeTypes/fee-a": { id: "fee-a", schoolId: "school-a", schoolYearId: "year-a", amount: 1_000, name: "Minerval" },
});

type Cut = "before" | "after" | "error500" | null;
let db: ReturnType<typeof fakeDb>;
let cut: Cut;
let sent: Record<string, unknown>[];
const scope = { userId: "cashier-a", schoolId: "school-a", schoolYearId: "year-a" };
const guard = { userId: "cashier-a", schoolId: "school-a", studentName: "KABEYA Grâce", feeName: "Minerval", currency: "USD" as const };
const input = (clientRequestId: string, amount = 125.35) => ({ schoolYearId: "year-a", studentId: "student-a", feeTypeId: "fee-a", amount, note: undefined, clientRequestId });
const payments = () => [...db.documents.entries()].filter(([path]) => path.startsWith("payments/")).map(([, value]) => value);
const rows = () => [...device.rows.values()] as unknown as OfflineOperation[];

/** Rechargement de la page : toute la mémoire de l'application disparaît, le stockage du téléphone reste. */
async function openApplication() {
  vi.resetModules();
  const [transactions, sync, drafts, messages] = await Promise.all([import("../../src/services/financialTransactions"), import("../../src/services/offlineSync"),
    import("../../src/services/offlineDrafts"), import("../../src/services/onlinePaymentGuard")]);
  return { pay: transactions.createPaymentTransaction, sync: () => sync.syncOfflineOperations(scope), capture: drafts.captureOfflineDraft, messages };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-14T16:05:00.000Z") });
  device.rows.clear(); device.broken = false;
  db = fakeDb(seed()); cut = null; sent = [];
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    const mode = cut; cut = null; sent.push(body);
    if (mode === "before") throw new TypeError("Failed to fetch");
    if (mode === "error500") return new Response(JSON.stringify({ error: "Opération financière impossible.", code: "internal" }), { status: 500 });
    try {
      const result = await executeFinancialOperation({ db, caller: cashier, body, now: new Date().toISOString() });
      if (mode === "after") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify(result), { status: 200 });
    } catch (error) {
      const { status, code, message } = error as { status?: number; code?: string; message: string };
      if (!status) throw error;
      return new Response(JSON.stringify({ error: message, code }), { status });
    }
  });
});

describe("double paiement : connexion coupée pendant un paiement en ligne", () => {
  it.each([["après l'enregistrement", "after", 1], ["avant l'enregistrement", "before", 0], ["erreur 500 ambiguë", "error500", 0]] as const)(
    "coupure %s, page rechargée, même saisie refusée hors ligne, puis un seul paiement et un seul reçu", async (_label, mode, alreadySaved) => {
      let app = await openApplication();
      cut = mode;
      await expect(app.pay(input("online-payment-0001"), guard)).rejects.toThrow("La connexion a coupé avant la réponse");
      expect(payments()).toHaveLength(alreadySaved);
      expect(rows()).toMatchObject([{ id: "online-payment-0001", status: "RETRYABLE_ERROR", online: true, payload: { studentName: "KABEYA Grâce", amount: 125.35 } }]);

      app = await openApplication();
      await expect(app.capture("cashier-a", "payment_proposal", { studentId: "student-a", feeTypeId: "fee-a", amount: 125.35, currency: "USD", expectedFeeAmount: 1_000 }))
        .rejects.toThrow(/KABEYA Grâce.*a déjà été envoyé et attend sa vérification/);
      expect(rows()).toHaveLength(1);

      expect(await app.sync()).toBe("DONE");
      expect(payments()).toHaveLength(1);
      expect(payments()[0]).toMatchObject({ amount: 125.35, paidAt: "2026-12-14" });
      expect(rows()).toMatchObject([{ status: "SERVER_CONFIRMED", receiptNumber: payments()[0].receiptNumber }]);
      expect(new Set(sent.map((body) => body.clientRequestId))).toEqual(new Set(["online-payment-0001"]));
    });

  it("ressaisie EN LIGNE après rechargement : le premier numéro repart, jamais le nouveau", async () => {
    cut = "after";
    await expect((await openApplication()).pay(input("online-payment-0001"), guard)).rejects.toThrow("gardé sur cet appareil");
    const payment = await (await openApplication()).pay({ ...input("online-payment-0002"), note: "autre note" }, guard) as unknown as Record<string, unknown>;
    expect(payment).toMatchObject({ recovered: true, receiptNumber: payments()[0].receiptNumber });
    expect(sent.map((body) => body.clientRequestId)).toEqual(["online-payment-0001", "online-payment-0001"]);
    expect(payments()).toHaveLength(1);
    expect(rows()).toHaveLength(0);
  });

  it("vérifié tout seul avant la ressaisie : le reçu est dit une fois, un vrai deuxième versement reste possible", async () => {
    cut = "after";
    await expect((await openApplication()).pay(input("online-payment-0001"), guard)).rejects.toThrow();
    const app = await openApplication();
    await app.sync();
    await expect(app.pay(input("online-payment-0002"), guard)).rejects.toThrow(`est déjà enregistré : reçu ${payments()[0].receiptNumber as string}`);
    expect(payments()).toHaveLength(1);
    await app.pay(input("online-payment-0002"), guard);
    expect(payments()).toHaveLength(2);
    expect(new Set(payments().map((payment) => payment.receiptNumber)).size).toBe(2);
  });

  it("même écran resté ouvert : la vérification automatique puis « Réessayer » rendent le même paiement", async () => {
    const app = await openApplication();
    cut = "before";
    await expect(app.pay(input("online-payment-0001"), guard)).rejects.toThrow();
    await app.sync();
    expect((await app.pay(input("online-payment-0001"), guard)).id).toBe(payments()[0].id);
    expect(payments()).toHaveLength(1);
  });

  it("renvoyé le lendemain : déjà enregistré = date inchangée ; jamais enregistré = daté du jour où l'argent a été reçu", async () => {
    for (const mode of ["after", "before"] as const) {
      vi.setSystemTime(new Date("2026-12-14T16:05:00.000Z"));
      db = fakeDb(seed()); device.rows.clear(); cut = mode;
      await expect((await openApplication()).pay(input("online-payment-0001"), guard)).rejects.toThrow();
      const before = structuredClone(payments());
      vi.setSystemTime(new Date("2026-12-15T08:00:00.000Z"));
      await (await openApplication()).sync();
      expect(sent.at(-1)).toMatchObject({ recoveredAt: "2026-12-14T16:05:00.000Z" });
      expect(payments()).toHaveLength(1);
      expect(payments()[0]).toMatchObject({ paidAt: "2026-12-14", amount: 125.35 });
      expect(payments()[0]).not.toHaveProperty("offlineProposal");
      if (mode === "after") expect(payments()).toEqual(before);
    }
  });

  it("envoi réussi ou refus certain : rien ne reste sur l'appareil ; autre montant : jamais bloqué", async () => {
    const app = await openApplication();
    await app.pay(input("online-payment-0001"), guard);
    await expect(app.pay(input("online-payment-0002", 5_000), guard)).rejects.toThrow("dépasse le solde restant");
    expect(rows()).toHaveLength(0);
    cut = "before";
    await expect(app.pay(input("online-payment-0003", 10), guard)).rejects.toThrow();
    await app.pay(input("online-payment-0004", 20), guard);
    expect(rows()).toHaveLength(1);
    expect(payments().map((payment) => payment.amount)).toEqual([125.35, 20]);
  });

  it("saisie hors ligne en attente : la même saisie en ligne est refusée, rien ne part", async () => {
    const app = await openApplication();
    await app.capture("cashier-a", "payment_proposal", { studentId: "student-a", feeTypeId: "fee-a", amount: 125.35, currency: "USD", expectedFeeAmount: 1_000 });
    await expect(app.pay(input("online-payment-0001"), guard)).rejects.toThrow("attend son envoi");
    expect(sent).toHaveLength(0);
  });

  it("appareil sans stockage sécurisé : le paiement part comme avant", async () => {
    device.broken = true;
    await (await openApplication()).pay(input("online-payment-0001"), guard);
    expect(payments()).toHaveLength(1);
  });

  it("solde payé entre-temps : la vérification dit le refus, sans deuxième paiement", async () => {
    const app = await openApplication();
    cut = "before";
    await expect(app.pay(input("online-payment-0001", 900), guard)).rejects.toThrow();
    await app.pay(input("online-payment-0002", 1_000), guard);
    await app.sync();
    expect(rows()).toMatchObject([{ status: "CONFLICT", error: "Ce type de frais est déjà soldé." }]);
    expect(payments()).toHaveLength(1);
  });

  it("issue d'un échec : dans le doute, toujours incertain", async () => {
    const { paymentFailureOutcome } = (await openApplication()).messages;
    const cases: [unknown, string][] = [[{ status: 409, code: "conflict" }, "refused"], [{ status: 400 }, "refused"], [{ status: 500 }, "uncertain"], [{ status: 408 }, "uncertain"],
      [{ status: 403 }, "notProcessed"], [{ status: 425 }, "notProcessed"], [{ status: 409, code: "cash-balance-conflict" }, "notProcessed"],
      [{ code: "acadea/notSaved" }, "notProcessed"], [{ code: "acadea/unconfirmed" }, "uncertain"], [new Error("Réponse de paiement incomplète."), "uncertain"], [undefined, "uncertain"]];
    for (const [error, outcome] of cases) expect(paymentFailureOutcome(error), JSON.stringify(error)).toBe(outcome);
  });
});
