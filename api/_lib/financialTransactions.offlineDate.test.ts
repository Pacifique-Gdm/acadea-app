import { describe, expect, it } from "vitest";
import { executeFinancialOperation } from "./financialTransactions.js";

// Lot « date de saisie hors ligne » (14/12/2026, oui de Pacifique) : un paiement saisi hors ligne
// garde la date de la SAISIE comme date officielle ; refus clair (futur, hors année, trop ancien), rien écrit.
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

function seed(extra: Record<string, StoredDocument> = {}) {
  return {
    "schools/school-a": { id: "school-a", status: "active", activeSchoolYearId: "year-a" },
    "schoolYears/year-a": { id: "year-a", schoolId: "school-a", name: "2026-2027", status: "active", startsAt: "2026-09-01", endsAt: "2027-07-31" },
    "users/cashier-a": { id: "cashier-a", schoolId: "school-a", role: "cashier", status: "active", name: "Caissier Test" },
    "students/student-a": { id: "student-a", schoolId: "school-a", schoolYearId: "year-a", status: "ACTIVE", nom: "KABEYA", prenom: "Grâce" },
    "feeTypes/fee-a": { id: "fee-a", schoolId: "school-a", schoolYearId: "year-a", amount: 1_000, name: "Minerval" },
    ...extra,
  };
}
const cashier = { uid: "cashier-a", role: "cashier", schoolId: "school-a", email: "cashier@example.invalid" };
const SENT = "2026-12-15T08:30:00.000Z";
const offlinePay = (db: ReturnType<typeof fakeDb>, proposedAt: string, id = "offline-date-0001") => executeFinancialOperation({ db, caller: cashier,
  body: { action: "create-payment", schoolYearId: "year-a", studentId: "student-a", feeTypeId: "fee-a", amount: 125.35, note: "",
    expectedCurrency: "USD", expectedFeeAmount: 1_000, clientRequestId: id, proposedAt }, now: SENT });
const payments = (db: ReturnType<typeof fakeDb>) => [...db.documents.entries()].filter(([path]) => path.startsWith("payments/")).map(([, value]) => value);

describe("paiement hors ligne : date officielle = moment de la saisie", () => {
  it("saisi le 14/12 à 16 h 05, envoyé le 15/12 : paidAt = 14/12, heure d'envoi gardée à part, montant au centime", async () => {
    const db = fakeDb(seed());
    const { payment } = await offlinePay(db, "2026-12-14T16:05:00.000Z") as { payment: Record<string, unknown> };
    expect(payment).toMatchObject({ paidAt: "2026-12-14", proposedAt: "2026-12-14T16:05:00.000Z", createdAt: SENT, offlineProposal: true, amount: 125.35 });
    expect(payments(db)).toHaveLength(1);
  });

  it("paiement en ligne (sans saisie hors ligne) : paidAt = jour d'envoi, comme avant", async () => {
    const db = fakeDb(seed());
    const { payment } = await executeFinancialOperation({ db, caller: cashier, body: { action: "create-payment", schoolYearId: "year-a", studentId: "student-a", feeTypeId: "fee-a", amount: 10, clientRequestId: "online-date-0001" }, now: SENT }) as { payment: Record<string, unknown> };
    expect(payment.paidAt).toBe("2026-12-15");
    expect(payment).not.toHaveProperty("proposedAt");
  });

  it.each([
    ["dans le futur", "2026-12-16T09:00:00.000Z", "dans le futur"],
    ["plus ancienne que 30 jours", "2026-11-14T08:00:00.000Z", "plus de 30 jours"],
    ["hors des dates de l'année scolaire (année ouverte le 10/12)", "2026-12-09T10:00:00.000Z", "en dehors de l'année scolaire"],
    ["illisible", "hier", "date de saisie illisible"],
  ])("date de saisie %s : refus clair, rien n'est écrit", async (_label, proposedAt, reason) => {
    const db = fakeDb(seed({ "schoolYears/year-a": { id: "year-a", schoolId: "school-a", name: "2026-2027", status: "active", startsAt: "2026-12-10", endsAt: "2027-07-31" } }));
    const before = new Map(db.documents);
    const error = await offlinePay(db, proposedAt).catch((cause) => cause);
    expect(error).toMatchObject({ status: 409, code: "offline-date-refused" });
    expect(error.message).toContain("Ce paiement n'a pas été enregistré");
    expect(error.message).toContain(reason);
    expect(error.message).toContain("Montrez-le à l'Administrateur");
    expect(db.documents).toEqual(before);
  });

  it("une petite avance de l'horloge du téléphone (moins de 5 minutes) est acceptée", async () => {
    const db = fakeDb(seed());
    const { payment } = await offlinePay(db, "2026-12-15T08:33:00.000Z") as { payment: Record<string, unknown> };
    expect(payment.paidAt).toBe("2026-12-15");
  });
});
