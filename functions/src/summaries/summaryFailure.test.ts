import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Conditions de Pacifique (4/12/2026) pour publier le lot A :
 * 1. si l'écriture d'un résumé échoue, le paiement, la dépense ou l'entrée réussit quand même normalement ;
 * 2. un résumé raté est réparable (bon total au centime ensuite).
 * Une petite base en mémoire remplace Firestore : chaque transaction n'écrit RIEN si elle échoue.
 */
type Row = Record<string, unknown>;
const fake = vi.hoisted(() => {
  const state = { docs: new Map<string, Row>(), failCommits: 0, commits: 0 };
  const ref = (path: string) => ({ path, id: path.split("/").at(-1)! });
  type Filter = [string, unknown];
  const query = (collection: string, filters: Filter[] = []) => ({
    collection, filters,
    where: (field: string, _op: string, value: unknown) => query(collection, [...filters, [field, value]]),
    select: () => query(collection, filters),
  });
  const snapshotOf = (path: string) => {
    const data = state.docs.get(path);
    return { id: path.split("/").at(-1)!, exists: data !== undefined, data: () => (data === undefined ? undefined : structuredClone(data)), get: (field: string) => data?.[field] };
  };
  const run = (target: { path?: string; collection?: string; filters?: Filter[] }) => {
    if (target.path) return snapshotOf(target.path);
    const docs = [...state.docs.keys()].filter((path) => path.startsWith(`${target.collection}/`) && path.split("/").length === 2)
      .filter((path) => (target.filters ?? []).every(([field, value]) => state.docs.get(path)?.[field] === value)).map(snapshotOf);
    return { docs, empty: !docs.length };
  };
  const merge = (current: Row, data: Row): Row => {
    const out: Row = { ...current };
    for (const [name, value] of Object.entries(data)) {
      if (value && typeof value === "object" && "increment" in (value as Row)) out[name] = Number(out[name] ?? 0) + Number((value as { increment: number }).increment);
      else if (value && typeof value === "object" && !Array.isArray(value)) out[name] = merge((out[name] ?? {}) as Row, value as Row);
      else out[name] = value;
    }
    return out;
  };
  const db = {
    doc: ref,
    collection: (name: string) => query(name),
    runTransaction: async (work: (tx: unknown) => Promise<void>) => {
      const writes: (() => void)[] = [];
      const tx = {
        get: async (target: { path?: string }) => run(target),
        set: (target: { path: string }, data: Row, options?: { merge?: boolean }) => writes.push(() => {
          state.docs.set(target.path, options?.merge ? merge(state.docs.get(target.path) ?? {}, data) : structuredClone(data));
        }),
        delete: (target: { path: string }) => writes.push(() => { state.docs.delete(target.path); }),
      };
      await work(tx);
      if (state.failCommits > 0) { state.failCommits -= 1; throw new Error("Réseau coupé pendant l'écriture du résumé (essai)."); }
      writes.forEach((write) => write());
      state.commits += 1;
    },
  };
  return { state, db };
});

vi.mock("firebase-admin/firestore", () => ({ FieldValue: { increment: (value: number) => ({ increment: value }) }, getFirestore: () => fake.db }));
vi.mock("firebase-functions", () => ({ logger: { info: () => undefined, warn: () => undefined } }));
const triggerOptions = vi.hoisted(() => new Map<string, Record<string, unknown>>());
vi.mock("firebase-functions/v2/firestore", () => ({
  onDocumentWritten: (options: Record<string, unknown>, handler: unknown) => { triggerOptions.set(String(options.document), options); return handler; },
}));

const summaries = await import("./schoolSummaries.js");
const { key } = await import("./summaryMath.js");
type Handler = (event: unknown) => Promise<void>;
const fire = (handler: unknown, path: string, before: Row | undefined) => (handler as Handler)({
  params: { id: path.split("/")[1] },
  data: { before: { data: () => before }, after: { data: () => fake.state.docs.get(path) } },
});

const school = { currency: "USD" };
const student = { schoolId: "s", schoolYearId: "y", className: "3ème Primaire", sexe: "F", status: "ACTIVE" };
const fee = { schoolId: "s", schoolYearId: "y", name: "Minerval", amount: 100, className: "3ème Primaire" };
const payment = (amount: number) => ({ schoolId: "s", studentId: "a", schoolYearId: "y", feeTypeId: "f1", amount, currency: "USD", paidAt: "2026-10-01T09:00:00Z", receiptNumber: "R-1" });
const paid = () => (fake.state.docs.get("schoolSummaries/s__y")?.c as Record<string, number> | undefined)?.[key("fp", "3ème Primaire", "", "minerval", "USD")];

beforeEach(() => {
  fake.state.docs = new Map([["schools/s", school], ["students/a", student], ["feeTypes/f1", fee]].map(([path, data]) => [path as string, structuredClone(data as Row)]));
  fake.state.failCommits = 0;
});

describe("Lot A — un résumé raté ne fait jamais échouer un paiement, une dépense ou une entrée", () => {
  it("les 5 fonctions sont des déclencheurs lancés APRÈS l'écriture, avec relance automatique en cas d'échec", () => {
    for (const document of ["payments/{id}", "students/{id}", "feeTypes/{id}", "expenses/{id}", "cashInflows/{id}"]) {
      expect(triggerOptions.get(document)?.retry).toBe(true);
    }
    // Le serveur Acadéa qui enregistre paiements, dépenses et entrées ne connaît pas les résumés : il n'attend jamais ces fonctions.
    for (const file of ["../../../api/manage-financial-transaction.js", "../../../api/_lib/financialTransactions.js"]) {
      const source = readFileSync(new URL(file, import.meta.url), "utf8");
      expect(source).not.toMatch(/schoolSummaries|schoolDaySummaries|summaryStudentLines|summaryOperationLines|onSummary/);
    }
  });

  it("paiement : le résumé échoue (réseau) → le paiement reste écrit et intact, rien de partiel dans les résumés", async () => {
    fake.state.docs.set("payments/p1", payment(12.34));
    const before = structuredClone(fake.state.docs.get("payments/p1"));
    fake.state.failCommits = 1;
    await expect(fire(summaries.onSummaryPaymentWritten, "payments/p1", undefined)).rejects.toThrow(/Réseau coupé/);
    expect(fake.state.docs.get("payments/p1")).toEqual(before);
    expect(fake.state.docs.get("students/a")).toEqual(student);
    expect(fake.state.docs.get("feeTypes/f1")).toEqual(fee);
    expect([...fake.state.docs.keys()].filter((path) => /^(schoolSummaries|schoolDaySummaries|summaryStudentLines)\//.test(path))).toEqual([]);
  });

  it("réparation : la relance automatique refait le résumé, juste au centime", async () => {
    fake.state.docs.set("payments/p1", payment(12.34));
    fake.state.failCommits = 2;
    await expect(fire(summaries.onSummaryPaymentWritten, "payments/p1", undefined)).rejects.toThrow();
    await expect(fire(summaries.onSummaryPaymentWritten, "payments/p1", undefined)).rejects.toThrow();
    await fire(summaries.onSummaryPaymentWritten, "payments/p1", undefined); // 3e essai : réussi
    expect(paid()).toBe(1234);
    // Une relance de trop (doublon) ne compte jamais deux fois.
    await fire(summaries.onSummaryPaymentWritten, "payments/p1", undefined);
    expect(paid()).toBe(1234);
  });

  it("réparation sans relance : le paiement suivant du même élève recalcule toute sa ligne (le raté est compté)", async () => {
    fake.state.docs.set("payments/p1", payment(12.34));
    fake.state.failCommits = 1;
    await expect(fire(summaries.onSummaryPaymentWritten, "payments/p1", undefined)).rejects.toThrow();
    fake.state.docs.set("payments/p2", payment(0.66));
    await fire(summaries.onSummaryPaymentWritten, "payments/p2", undefined);
    expect(paid()).toBe(1300);
    expect(fake.state.docs.get("schoolDaySummaries/s__y__2026-10-01")?.c).toMatchObject({ [key("fp", "3ème Primaire", "", "minerval", "USD")]: 1300 });
  });

  it("dépense et autre entrée : résumé raté → opération intacte ; relance → bon total au centime", async () => {
    const expense = { schoolId: "s", schoolYearId: "y", amount: 7.05, currency: "USD", spentAt: "2026-10-02T08:00:00Z", category: "Fournitures" };
    const inflow = { schoolId: "s", schoolYearId: "y", amount: 3.1, currency: "USD", entryDate: "2026-10-02", category: "Don" };
    fake.state.docs.set("expenses/e1", structuredClone(expense));
    fake.state.docs.set("cashInflows/i1", structuredClone(inflow));
    fake.state.failCommits = 2;
    await expect(fire(summaries.onSummaryExpenseWritten, "expenses/e1", undefined)).rejects.toThrow();
    await expect(fire(summaries.onSummaryCashInflowWritten, "cashInflows/i1", undefined)).rejects.toThrow();
    expect(fake.state.docs.get("expenses/e1")).toEqual(expense);
    expect(fake.state.docs.get("cashInflows/i1")).toEqual(inflow);
    expect(fake.state.docs.has("schoolSummaries/s__y")).toBe(false);
    await fire(summaries.onSummaryExpenseWritten, "expenses/e1", undefined);
    await fire(summaries.onSummaryCashInflowWritten, "cashInflows/i1", undefined);
    const counters = fake.state.docs.get("schoolSummaries/s__y")?.c as Record<string, number>;
    expect(counters[key("ex", "USD")]).toBe(705);
    expect(counters[key("ci", "USD")]).toBe(310);
  });
});
