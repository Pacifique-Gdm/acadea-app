import { describe, expect, it } from "vitest";
import { executeFinancialOperation, DEBT_CURRENCY_MISMATCH_MESSAGE } from "../../api/_lib/financialTransactions.js";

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
        const transaction = {
          async get(target: Reference | Query) {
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

/** École en CDF cette année ; l'ancienne année est en `oldCurrency`. */
function seed(oldCurrency: "CDF" | "USD") {
  return {
    "schools/school-a": { id: "school-a", status: "active", activeSchoolYearId: "year-current", currency: "CDF" },
    "users/cashier-a": { id: "cashier-a", schoolId: "school-a", role: "cashier", status: "active", name: "Caissier Test" },
    "schoolYears/year-a": { id: "year-a", schoolId: "school-a", name: "2026-2027", status: "archived", startsAt: "2026-09-01", currency: oldCurrency },
    "schoolYears/year-current": { id: "year-current", schoolId: "school-a", name: "2027-2028", status: "active", startsAt: "2027-09-01", currency: "CDF" },
    "students/student-a": { id: "student-a", schoolId: "school-a", schoolYearId: "year-a", status: "ACTIVE", matricule: "ACD-26-0001", className: "6ème Primaire", nom: "Élève" },
    "students/student-current": { id: "student-current", schoolId: "school-a", schoolYearId: "year-current", status: "ACTIVE", matricule: "ACD-26-0001", importedFromStudentId: "student-a", className: "7ème CTEB", nom: "Élève" },
    "feeTypes/fee-a": { id: "fee-a", schoolId: "school-a", schoolYearId: "year-a", name: "Minerval", amount: 100000.5, className: "6ème Primaire" },
    "payments/payment-existing": { id: "payment-existing", schoolId: "school-a", schoolYearId: "year-a", studentId: "student-a", feeTypeId: "fee-a", amount: 70000.25, currency: oldCurrency },
  };
}
const payDebt = (clientRequestId: string, amount: number) => ({ action: "create-payment", schoolYearId: "year-current", studentId: "student-current", debtSchoolYearId: "year-a", feeTypeId: "fee-a", amount, clientRequestId });
const payments = (db: ReturnType<typeof fakeDb>) => [...db.documents.entries()].filter(([path]) => path.startsWith("payments/"));

describe("Une école = une seule monnaie (5/12/2026) : ancienne dette", () => {
  it("même monnaie : l'arriéré est encaissé au centime dans la monnaie de l'école", async () => {
    const db = fakeDb(seed("CDF"));
    const result = await executeFinancialOperation({ db, caller: cashier, body: payDebt("debt-same-currency-01", 30000.25), now: "2027-10-01T12:00:00.000Z" });
    expect(result.payment).toMatchObject({ amount: 30000.25, currency: "CDF", schoolYearId: "year-a", collectionSchoolYearId: "year-current" });
    expect(payments(db)).toHaveLength(2);
  });

  it("autre monnaie : encaissement refusé en français simple, rien n'est écrit", async () => {
    const db = fakeDb(seed("USD"));
    const before = JSON.stringify([...db.documents]);
    await expect(executeFinancialOperation({ db, caller: cashier, body: payDebt("debt-other-currency-01", 10), now: "2027-10-01T12:00:00.000Z" }))
      .rejects.toMatchObject({ status: 409, code: "debt-currency-mismatch", message: DEBT_CURRENCY_MISMATCH_MESSAGE });
    expect(DEBT_CURRENCY_MISMATCH_MESSAGE).not.toMatch(/devise|réconciliation/i);
    expect(JSON.stringify([...db.documents])).toBe(before);
  });

  it("hors ligne : une proposition locale d'une autre monnaie est refusée de la même façon, sans doublon au renvoi", async () => {
    const db = fakeDb(seed("USD"));
    const body = { ...payDebt("debt-offline-01", 10), expectedCurrency: "USD" };
    await expect(executeFinancialOperation({ db, caller: cashier, body })).rejects.toMatchObject({ code: "debt-currency-mismatch" });
    await expect(executeFinancialOperation({ db, caller: cashier, body })).rejects.toMatchObject({ code: "debt-currency-mismatch" });
    expect(payments(db)).toHaveLength(1);
  });

  it("paiement normal de l'année : inchangé", async () => {
    const db = fakeDb({ ...seed("USD"), "feeTypes/fee-current": { id: "fee-current", schoolId: "school-a", schoolYearId: "year-current", name: "Minerval", amount: 200, className: "7ème CTEB" } });
    const result = await executeFinancialOperation({ db, caller: cashier, body: { action: "create-payment", schoolYearId: "year-current", studentId: "student-current", feeTypeId: "fee-current", amount: 0.01, clientRequestId: "normal-payment-0001" } });
    expect(result.payment).toMatchObject({ amount: 0.01, currency: "CDF" });
  });
});
