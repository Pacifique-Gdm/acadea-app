import { describe, expect, it } from "vitest";
import { listScopedStudentArrears, listScopedStudentArrearsBatch } from "./financialTransactions.js";
import { listFeeArrearsHistory, saveFeeTypes, setFeeArrearsCarry } from "./feeTypeMutations.js";
import { feeCarriesArrears, carryArrearsPhrase, describeArrearsHistory } from "../../src/utils/feeArrearsCarry.js";
import { calculateArrearsForecast } from "./feeAllocationArrearsForecast.js";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FeeArrearsTag } from "../../src/modules/menu/FeeArrearsTag";

// Lot « Arriérés par type de frais » (Pacifique, 10/12/2026) : exemples de Pacifique, au centime.
type RecordData = Record<string, unknown>;
type Filter = { field: string; operator: string; value: unknown };
type Query = Filter & { collection: string; and?: Filter[]; max?: number };

function store(initial: [string, RecordData][]) {
  const data = new Map<string, RecordData>(initial);
  const snapshot = (path: string) => ({ id: path.split("/")[1], exists: data.has(path), data: () => data.get(path) });
  const run = (value: Query) => {
    const filters = [value, ...(value.and ?? [])];
    return { empty: false, docs: [...data.keys()].filter((path) => path.startsWith(`${value.collection}/`) && filters.every((filter) => {
      const values = filter.operator === "in" ? filter.value as unknown[] : [filter.value];
      return values.includes(data.get(path)![filter.field]);
    })).map(snapshot) };
  };
  const read = async (value: string | Query) => typeof value === "string" ? snapshot(value) : run(value);
  const db = {
    data,
    doc: (path: string) => Object.assign(new String(path), { path, get: async () => snapshot(path) }) as unknown as string,
    collection: (collection: string) => ({ where: (field: string, operator: string, value: unknown) => {
      const query: Query & { where: (f: string, o: string, v: unknown) => typeof query; limit: (n: number) => typeof query; get: () => Promise<ReturnType<typeof run>> } = {
        collection, field, operator, value, and: [],
        where: (f, o, v) => { query.and!.push({ field: f, operator: o, value: v }); return query; },
        limit: (n) => { query.max = n; return query; },
        get: async () => run(query),
      };
      return query;
    } }),
    runTransaction: async <T>(work: (tx: Record<string, unknown>) => Promise<T>) => {
      const writes: Array<{ action: string; path: string; value?: RecordData }> = [];
      const key = (ref: unknown) => String((ref as { path?: string }).path ?? ref);
      const tx = {
        get: (ref: unknown) => read(typeof ref === "object" && ref && "collection" in (ref as object) ? ref as Query : key(ref)),
        getAll: async (...refs: unknown[]) => refs.map((ref) => snapshot(key(ref))),
        create: (ref: unknown, value: RecordData) => writes.push({ action: "create", path: key(ref), value }),
        update: (ref: unknown, value: RecordData) => writes.push({ action: "update", path: key(ref), value }),
        set: (ref: unknown, value: RecordData) => writes.push({ action: "set", path: key(ref), value }),
        delete: (ref: unknown) => writes.push({ action: "delete", path: key(ref) }),
      };
      const result = await work(tx);
      for (const write of writes) if (write.action === "create" && data.has(write.path)) throw new Error("already exists");
      for (const write of writes) {
        if (write.action === "delete") data.delete(write.path);
        else data.set(write.path, write.action === "update" ? { ...data.get(write.path), ...write.value } : write.value ?? {});
      }
      return result;
    },
  };
  return db;
}

/** Une école en FC : l'année 2025-2026 est archivée (passage d'année fait), 2026-2027 est active. */
function school(fees: { id: string; amount: number; carryArrears?: boolean; paid: number }[]) {
  const initial: [string, RecordData][] = [
    ["schools/a", { status: "active", currency: "CDF", activeSchoolYearId: "now" }],
    ["schoolYears/now", { schoolId: "a", status: "active", startsAt: "2026-09-01", name: "2026-2027", currency: "CDF" }],
    ["schoolYears/old", { schoolId: "a", status: "archived", startsAt: "2025-09-01", name: "2025-2026", currency: "CDF" }],
    ["students/current", { schoolId: "a", schoolYearId: "now", importedFromStudentId: "old", matricule: "M1", nom: "Kabila", status: "ACTIVE", className: "1ère Primaire" }],
    ["students/old", { schoolId: "a", schoolYearId: "old", matricule: "M1", nom: "Kabila", className: "1ère Primaire" }],
  ];
  for (const fee of fees) {
    initial.push([`feeTypes/${fee.id}`, { schoolId: "a", schoolYearId: "old", amount: fee.amount, name: fee.id, className: "1ère Primaire", ...(fee.carryArrears === undefined ? {} : { carryArrears: fee.carryArrears }) }]);
    if (fee.paid) initial.push([`payments/p-${fee.id}`, { schoolId: "a", schoolYearId: "old", studentId: "old", feeTypeId: fee.id, amount: fee.paid }]);
  }
  return store(initial);
}

describe("arriérés : interrupteur par type de frais, au centime", () => {
  it("frais de 50 000 FC (Oui) payé 30 000 → 20 000 ; frais de 10 000 FC (Non) payé 0 → rien", async () => {
    const db = school([{ id: "Minerval", amount: 50000, carryArrears: true, paid: 30000 }, { id: "Fournitures", amount: 10000, carryArrears: false, paid: 0 }]);
    const result = await listScopedStudentArrears({ db, studentId: "current", schoolIds: ["a"] });
    expect(result.debts).toEqual([expect.objectContaining({ feeTypeId: "Minerval", expected: 50000, paid: 30000, remaining: 20000, currency: "CDF" })]);
    const batch = await listScopedStudentArrearsBatch({ db, studentIds: ["current"], schoolIds: ["a"], includeDetails: true });
    expect(batch.totals.current).toEqual({ USD: 0, CDF: 20000 });
    expect(batch.details.current.map((debt: { feeTypeId: string }) => debt.feeTypeId)).toEqual(["Minerval"]);
  });

  it("élève qui doit 20 000 FC : sur un frais « Non » plus d'arriéré, sur un frais « Oui » exactement 20 000 FC", async () => {
    const non = school([{ id: "Frais", amount: 20000, carryArrears: false, paid: 0 }]);
    expect((await listScopedStudentArrearsBatch({ db: non, studentIds: ["current"], schoolIds: ["a"] })).totals.current).toEqual({ USD: 0, CDF: 0 });
    const oui = school([{ id: "Frais", amount: 20000, carryArrears: true, paid: 0 }]);
    expect((await listScopedStudentArrearsBatch({ db: oui, studentIds: ["current"], schoolIds: ["a"] })).totals.current).toEqual({ USD: 0, CDF: 20000 });
  });

  it("frais sans réglage = Oui, centimes compris", async () => {
    const db = school([{ id: "Ancien", amount: 12345.67, paid: 345.66 }]);
    expect((await listScopedStudentArrearsBatch({ db, studentIds: ["current"], schoolIds: ["a"] })).totals.current).toEqual({ USD: 0, CDF: 12000.01 });
    expect(feeCarriesArrears({})).toBe(true);
    expect(feeCarriesArrears({ carryArrears: false })).toBe(false);
  });
});

const caller = { uid: "admin-a", role: "school_admin", schoolId: "a", name: "Admin Mbuyi" };
function activeYearStore() {
  return store([
    ["schools/a", { status: "active", activeSchoolYearId: "now" }],
    ["schoolYears/now", { schoolId: "a", status: "active" }],
    ["schoolYears/old", { schoolId: "a", status: "archived" }],
    ["users/admin-a", { schoolId: "a", role: "school_admin", status: "active", name: "Admin Mbuyi" }],
    ["feeTypes/fee-now-123456", { schoolId: "a", schoolYearId: "now", amount: 10000, name: "Fournitures", className: "1ère Primaire" }],
    ["feeTypes/fee-old-123456", { schoolId: "a", schoolYearId: "old", amount: 10000, name: "Fournitures", className: "1ère Primaire" }],
  ]);
}
const stop = { schoolYearId: "now", requestId: "arrears-request-0001", feeTypeId: "fee-now-123456", carryArrears: false, confirmation: "NE PLUS REPORTER CE FRAIS" };

describe("changement de l'interrupteur par le serveur", () => {
  it("exige la phrase exacte, écrit le frais et une ligne d'historique sans montant", async () => {
    const db = activeYearStore();
    await expect(setFeeArrearsCarry({ db, caller, body: { ...stop, confirmation: "NE PLUS REPORTER" } })).rejects.toMatchObject({ status: 400 });
    await expect(setFeeArrearsCarry({ db, caller, body: { ...stop, confirmation: "REPORTER CE FRAIS" } })).rejects.toMatchObject({ status: 400 });
    expect(db.data.get("feeTypes/fee-now-123456")?.carryArrears).toBeUndefined();
    const result = await setFeeArrearsCarry({ db, caller, body: stop });
    expect(result).toMatchObject({ carryArrears: false, idempotent: false, entry: { previous: true, carryArrears: false, actorName: "Admin Mbuyi" } });
    expect(db.data.get("feeTypes/fee-now-123456")).toMatchObject({ carryArrears: false, amount: 10000 });
    const history = [...db.data.entries()].filter(([path]) => path.startsWith("feeTypeArrearsHistory/")).map(([, value]) => value);
    expect(history).toHaveLength(1);
    expect(JSON.stringify(history)).not.toMatch(/amount|10000/);
    // Réponse perdue : la même demande ne crée pas une deuxième ligne.
    expect(await setFeeArrearsCarry({ db, caller, body: stop })).toMatchObject({ idempotent: true });
    const back = { ...stop, requestId: "arrears-request-0002", carryArrears: true, confirmation: carryArrearsPhrase(true) };
    expect(await setFeeArrearsCarry({ db, caller, body: back })).toMatchObject({ carryArrears: true, entry: { previous: false, carryArrears: true } });
    const listed = await listFeeArrearsHistory({ db, caller, body: { action: "list-fee-arrears-history", feeTypeId: "fee-now-123456" } });
    expect(listed.carryArrears).toBe(true);
    expect(listed.entries.map((entry: { carryArrears: boolean }) => entry.carryArrears).sort()).toEqual([false, true]);
  });

  it("refuse une année archivée, un autre rôle et un frais d'une autre école", async () => {
    const db = activeYearStore();
    await expect(setFeeArrearsCarry({ db, caller, body: { ...stop, schoolYearId: "old", feeTypeId: "fee-old-123456" } })).rejects.toMatchObject({ status: 409 });
    expect(db.data.get("feeTypes/fee-old-123456")?.carryArrears).toBeUndefined();
    for (const role of ["cashier", "super_admin", "coordination_admin"]) {
      await expect(setFeeArrearsCarry({ db, caller: { ...caller, role }, body: stop })).rejects.toMatchObject({ status: 403 });
    }
    db.data.set("feeTypes/fee-other-123456", { schoolId: "b", schoolYearId: "now", amount: 5000, name: "Autre" });
    await expect(setFeeArrearsCarry({ db, caller, body: { ...stop, feeTypeId: "fee-other-123456" } })).rejects.toMatchObject({ status: 409 });
    await expect(listFeeArrearsHistory({ db, caller: { ...caller, role: "cashier" }, body: { feeTypeId: "fee-now-123456" } })).rejects.toMatchObject({ status: 403 });
  });

  it("modifier le montant d'un frais « Non » garde « Non »", async () => {
    const db = activeYearStore();
    await setFeeArrearsCarry({ db, caller, body: stop });
    const saved = await saveFeeTypes({ db, caller, body: { schoolYearId: "now", requestId: "edit-request-000001", editingFeeId: "fee-now-123456",
      fees: [{ id: "fee-now-123456", name: "Fournitures", amount: 12000, className: "1ère Primaire" }] } });
    expect(saved.fees[0]).toMatchObject({ amount: 12000, carryArrears: false });
    expect(db.data.get("feeTypes/fee-now-123456")).toMatchObject({ amount: 12000, carryArrears: false });
  });
});

// Conditions de Pacifique pour la règle (11/12/2026) : C1 frais anciens = Oui partout ; C2 historique visible.
describe("C1 : un frais sans réglage (créé avant l'interrupteur) compte comme Oui partout", () => {
  it("étiquette de la liste : « Arriéré : oui » sans champ, « non » seulement si Non est enregistré", () => {
    expect(renderToStaticMarkup(createElement(FeeArrearsTag, { fee: {} }))).toContain("Arriéré : oui");
    expect(renderToStaticMarkup(createElement(FeeArrearsTag, { fee: { carryArrears: true } }))).toContain("Arriéré : oui");
    expect(renderToStaticMarkup(createElement(FeeArrearsTag, { fee: { carryArrears: false } }))).toContain("Arriéré : non");
  });
  it("prévision de la répartition : frais sans champ compté (70 000 au centime), frais Non sauté", () => {
    const old = { id: "old", schoolId: "s", name: "2025-2026", status: "archived", currency: "CDF" };
    const record = { id: "r1", schoolId: "s", schoolYearId: "old", className: "1ère Primaire", matricule: "M", nom: "NOM" };
    const ancien = { id: "ancien", schoolId: "s", schoolYearId: "old", name: "Minerval", amount: 100000, className: "1ère Primaire" };
    const non = { ...ancien, id: "non", name: "Fournitures", amount: 10000, carryArrears: false };
    const rows = calculateArrearsForecast({ activeYearId: "year", linkedRecords: [record], years: [{ year: old, fees: [ancien, non], payments: [{ studentId: "r1", feeTypeId: "ancien", amount: 30000 }], configs: [], versions: [] }] });
    expect(rows.map((row: { feeTypeId: string; amountMinor: number }) => [row.feeTypeId, row.amountMinor])).toEqual([["ancien", 7000000]]);
  });
});

describe("C2 : historique visible par l'Administrateur dans le formulaire", () => {
  it("ancien frais sans historique : « Oui (avant l'interrupteur) » ; frais créé : ligne de création puis changements", () => {
    expect(describeArrearsHistory([])).toEqual(["Oui (avant l'interrupteur)"]);
    expect(describeArrearsHistory([{ kind: "change", previous: true, carryArrears: false, actorName: "Admin Mbuyi", createdAt: "2026-12-11T10:00:00.000Z" }]))
      .toEqual(["11/12/2026 · Oui → Non · Admin Mbuyi", "Oui (avant l'interrupteur)"]);
    expect(describeArrearsHistory([
      { kind: "change", previous: true, carryArrears: false, actorName: "Admin Mbuyi", createdAt: "2026-12-11T10:00:00.000Z" },
      { kind: "creation", previous: true, carryArrears: true, actorName: "Admin Mbuyi", createdAt: "2026-09-05T08:00:00.000Z" },
    ])).toEqual(["11/12/2026 · Oui → Non · Admin Mbuyi", "05/09/2026 · Oui (création du frais) · Admin Mbuyi"]);
  });
  it("le serveur écrit la ligne « création » d'un nouveau frais et la rend par la route d'historique", async () => {
    const db = activeYearStore();
    await saveFeeTypes({ db, caller, body: { schoolYearId: "now", requestId: "create-request-00001", fees: [{ id: "fee-created-1234", name: "Minerval", amount: 50000, className: "1ère Primaire" }] } });
    expect(db.data.get("feeTypes/fee-created-1234")?.carryArrears).toBeUndefined();
    const created = await listFeeArrearsHistory({ db, caller, body: { feeTypeId: "fee-created-1234" } });
    expect(created.entries).toEqual([expect.objectContaining({ kind: "creation", carryArrears: true, actorName: "Admin Mbuyi" })]);
    expect(JSON.stringify(created)).not.toMatch(/50000|amount/);
    const legacy = await listFeeArrearsHistory({ db, caller, body: { feeTypeId: "fee-now-123456" } });
    expect(legacy).toMatchObject({ carryArrears: true, entries: [] });
  });
});
