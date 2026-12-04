import { describe, expect, it } from "vitest";
import { deleteFeeType, FEE_ONLY_INCREASE_MESSAGE, FEE_PAID_CLASS_MESSAGE, FEE_PAID_DELETE_MESSAGE, isLowerAmount, saveFeeTypes } from "./feeTypeMutations.js";

// Lot « Frais jamais baissés » (décisions de Pacifique, 1/12/2026).
type Row = Record<string, unknown>;
type QueryRef = { collection: string; filters: [string, unknown][]; max?: number };
function query(collection: string, filters: [string, unknown][] = []): QueryRef & { where: (f: string, o: string, v: unknown) => ReturnType<typeof query>; limit: (n: number) => QueryRef } {
  return { collection, filters, where: (field, _op, value) => query(collection, [...filters, [field, value]]), limit: (max) => ({ collection, filters, max }) };
}
function fakeDb() {
  const records = new Map<string, Row>([
    ["schools/school-a", { status: "active", activeSchoolYearId: "year-a" }],
    ["schoolYears/year-a", { schoolId: "school-a", status: "active" }],
    ["users/admin-a", { schoolId: "school-a", role: "school_admin", status: "active" }],
    ["schools/school-b", { status: "active", activeSchoolYearId: "year-b" }],
    ["schoolYears/year-b", { schoolId: "school-b", status: "active" }],
    ["users/admin-b", { schoolId: "school-b", role: "school_admin", status: "active" }],
  ]);
  const queries: QueryRef[] = [];
  return {
    records, queries,
    doc: (path: string) => ({ path }),
    collection: (name: string) => query(name),
    runTransaction: async (work: (transaction: Record<string, unknown>) => Promise<unknown>) => {
      const writes: Array<{ action: string; path: string; value?: Row }> = [];
      const transaction = {
        get: async (ref: { path?: string } & Partial<QueryRef>) => {
          if (!ref.collection) return { exists: records.has(ref.path ?? ""), data: () => records.get(ref.path ?? "") };
          queries.push(ref as QueryRef);
          const docs = [...records.entries()].filter(([path, value]) => path.startsWith(`${ref.collection}/`) && (ref.filters ?? []).every(([key, expected]) => value[key] === expected))
            .slice(0, ref.max ?? Infinity).map(([path, value]) => ({ id: path.split("/")[1], data: () => value }));
          return { docs, empty: docs.length === 0 };
        },
        create: (ref: { path: string }, value: Row) => writes.push({ action: "create", path: ref.path, value }),
        update: (ref: { path: string }, value: Row) => writes.push({ action: "update", path: ref.path, value }),
        set: (ref: { path: string }, value: Row) => writes.push({ action: "set", path: ref.path, value }),
        delete: (ref: { path: string }) => writes.push({ action: "delete", path: ref.path }),
      };
      const result = await work(transaction);
      for (const write of writes) if (write.action === "create" && records.has(write.path)) throw new Error("already exists");
      for (const write of writes) {
        if (write.action === "delete") records.delete(write.path);
        else records.set(write.path, write.action === "update" ? { ...records.get(write.path), ...write.value } : write.value ?? {});
      }
      return result;
    },
  };
}

const caller = { uid: "admin-a", role: "school_admin", schoolId: "school-a", name: "Admin E2E" };
const feeId = "fee-minerval-0001";
const create = { schoolYearId: "year-a", requestId: "create-1234567890", fees: [{ id: feeId, name: "Minerval", amount: 100, className: "6ème Primaire" }] };
const edit = (requestId: string, changes: Row) => ({ schoolYearId: "year-a", requestId, editingFeeId: feeId, fees: [{ ...create.fees[0], ...changes }] });
const pay = (db: ReturnType<typeof fakeDb>, extra: Row = {}) => db.records.set("payments/pay-1", { schoolId: "school-a", schoolYearId: "year-a", studentId: "eleve-1", feeTypeId: feeId, amount: 60, ...extra });
const remove = (requestId: string, feeTypeId = feeId) => ({ action: "delete-fee-type", schoolYearId: "year-a", requestId, feeTypeId });
async function seeded() { const db = fakeDb(); await saveFeeTypes({ db, caller, body: create }); return db; }

describe("frais jamais baissés : serveur", () => {
  it("compare au centime et ignore un ancien montant illisible", () => {
    expect(isLowerAmount(100, 99.99)).toBe(true);
    expect(isLowerAmount(100, 100)).toBe(false);
    expect(isLowerAmount(100, 150)).toBe(false);
    expect(isLowerAmount(undefined, 50)).toBe(false);
  });

  // Décision de Pacifique du 4/12 : erreur de frappe corrigeable tant qu'aucun paiement n'a été reçu.
  it("accepte et enregistre la baisse d'un frais sans aucun paiement, avec son journal", async () => {
    const db = await seeded();
    await expect(saveFeeTypes({ db, caller, body: edit("lower-1234567890", { amount: 50 }) })).resolves.toMatchObject({ idempotent: false });
    expect(db.records.get(`feeTypes/${feeId}`)?.amount).toBe(50);
    expect([...db.records.keys()].filter((path) => path.startsWith("auditLogs/"))).toHaveLength(2);
    expect(db.queries.filter((item) => item.collection === "payments" && item.max === 1)).toHaveLength(1);
  });

  it("refuse la baisse d'un frais qui a reçu un paiement (même annulé), sans rien écrire", async () => {
    const db = await seeded();
    pay(db);
    await expect(saveFeeTypes({ db, caller, body: edit("lower-2234567890", { amount: 99.99 }) })).rejects.toMatchObject({ status: 409, message: FEE_ONLY_INCREASE_MESSAGE });
    db.records.set("payments/pay-1", { ...db.records.get("payments/pay-1"), status: "cancelled" });
    await expect(saveFeeTypes({ db, caller, body: edit("lower-3234567890", { amount: 50, className: "5ème Primaire" }) })).rejects.toMatchObject({ status: 409, message: FEE_ONLY_INCREASE_MESSAGE });
    expect(db.records.get(`feeTypes/${feeId}`)).toMatchObject({ amount: 100, className: "6ème Primaire" });
    expect([...db.records.keys()].filter((path) => path.startsWith("auditLogs/"))).toHaveLength(1);
    expect(FEE_ONLY_INCREASE_MESSAGE).toContain("déjà été payé");
  });

  it("accepte le même montant (nom corrigé) et la hausse, sans lire les paiements", async () => {
    const db = await seeded();
    pay(db);
    await expect(saveFeeTypes({ db, caller, body: edit("rename-1234567890", { name: "Minerval annuel" }) })).resolves.toMatchObject({ idempotent: false });
    await expect(saveFeeTypes({ db, caller, body: edit("raise-12345678901", { name: "Minerval annuel", amount: 150 }) })).resolves.toMatchObject({ idempotent: false });
    expect(db.records.get(`feeTypes/${feeId}`)?.amount).toBe(150);
    expect(db.queries.filter((item) => item.collection === "payments")).toHaveLength(0);
  });

  it("refuse de changer la classe ou l'option d'un frais déjà payé, même annulé", async () => {
    const db = await seeded();
    pay(db, { status: "cancelled" });
    await expect(saveFeeTypes({ db, caller, body: edit("class-12345678901", { className: "5ème Primaire" }) })).rejects.toMatchObject({ status: 409, message: FEE_PAID_CLASS_MESSAGE });
    expect(db.records.get(`feeTypes/${feeId}`)?.className).toBe("6ème Primaire");
    expect(db.queries.filter((item) => item.collection === "payments").every((item) => item.max === 1)).toBe(true);
  });

  it("laisse changer la classe d'un frais que personne n'a payé", async () => {
    const db = await seeded();
    await expect(saveFeeTypes({ db, caller, body: edit("class-22345678901", { className: "5ème Primaire" }) })).resolves.toMatchObject({ idempotent: false });
    expect(db.records.get(`feeTypes/${feeId}`)?.className).toBe("5ème Primaire");
  });

  it("refuse de supprimer un frais déjà payé et le garde intact", async () => {
    const db = await seeded();
    pay(db);
    await expect(deleteFeeType({ db, caller, body: remove("delete-1234567890") })).rejects.toMatchObject({ status: 409, message: FEE_PAID_DELETE_MESSAGE });
    expect(db.records.has(`feeTypes/${feeId}`)).toBe(true);
  });

  it("supprime un frais non payé avec son journal et sa clé, puis le laisse recréer au bon montant", async () => {
    const db = await seeded();
    const result = await deleteFeeType({ db, caller, body: remove("delete-2234567890") }) as { audit: Row; idempotent: boolean };
    expect(result.idempotent).toBe(false);
    expect(result.audit).toMatchObject({ eventType: "finance.fee_type.deleted", resourceId: feeId, schoolId: "school-a", source: "server" });
    expect(db.records.has(`feeTypes/${feeId}`)).toBe(false);
    expect([...db.records.keys()].filter((path) => path.startsWith("feeTypeKeys/"))).toHaveLength(0);
    // Erreur de saisie : on supprime puis on recrée au montant plus bas.
    await expect(saveFeeTypes({ db, caller, body: { ...create, requestId: "recreate-123456789", fees: [{ ...create.fees[0], id: "fee-minerval-0002", amount: 50 }] } })).resolves.toMatchObject({ idempotent: false });
  });

  it("confirme un double clic sans erreur et refuse une demande réutilisée pour un autre frais", async () => {
    const db = await seeded();
    await deleteFeeType({ db, caller, body: remove("double-1234567890") });
    await expect(deleteFeeType({ db, caller, body: remove("double-1234567890") })).resolves.toMatchObject({ idempotent: true });
    await expect(deleteFeeType({ db, caller, body: remove("double-1234567890", "fee-other-000001") })).rejects.toMatchObject({ status: 409 });
    expect([...db.records.keys()].filter((path) => path.startsWith("auditLogs/") && path.includes("delete"))).toHaveLength(1);
  });

  it("refuse la suppression pour une autre école, un autre rôle, des champs inconnus ou un frais verrouillé", async () => {
    const db = await seeded();
    const other = { uid: "admin-b", role: "school_admin", schoolId: "school-b", name: "Admin B" };
    await expect(deleteFeeType({ db, caller: other, body: { ...remove("foreign-1234567890"), schoolYearId: "year-b" } })).rejects.toMatchObject({ status: 409 });
    await expect(deleteFeeType({ db, caller: { ...caller, role: "cashier" }, body: remove("cashier-1234567890") })).rejects.toMatchObject({ status: 403 });
    await expect(deleteFeeType({ db, caller, body: { ...remove("extra-12345678901"), amount: 1 } })).rejects.toMatchObject({ status: 400 });
    db.records.set(`feeAllocationFeeGuards/${feeId}`, { schoolId: "school-a" });
    await expect(deleteFeeType({ db, caller, body: remove("guard-12345678901") })).rejects.toMatchObject({ status: 409 });
    db.records.delete(`feeAllocationFeeGuards/${feeId}`);
    db.records.set(`socialSupportFeeLocks/${feeId}`, { schoolId: "school-a" });
    await expect(deleteFeeType({ db, caller, body: remove("social-1234567890") })).rejects.toMatchObject({ status: 409 });
    expect(db.records.has(`feeTypes/${feeId}`)).toBe(true);
  });

  it("la création groupée ne modifie jamais un frais existant", async () => {
    const db = await seeded();
    const grouped = { schoolYearId: "year-a", requestId: "grouped-123456789", editingFeeId: feeId, fees: [{ ...create.fees[0], amount: 120 }, { id: feeId, name: "Minerval", amount: 10, className: "5ème Primaire" }] };
    await expect(saveFeeTypes({ db, caller, body: grouped })).rejects.toMatchObject({ status: 400 });
    expect(db.records.get(`feeTypes/${feeId}`)?.amount).toBe(100);
  });
});
