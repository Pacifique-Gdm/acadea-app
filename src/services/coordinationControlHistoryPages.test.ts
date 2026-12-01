import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CashInflow, Expense, Payment } from "../types";

// Fausse base en mémoire : applique vraiment les filtres, le tri, limit et startAfter.
type Doc = { id: string; collection: string; data: Record<string, unknown> };
type Constraint = { type: "where"; field: string; op: string; value: unknown } | { type: "orderBy"; field: string; direction: "asc" | "desc" } | { type: "limit"; value: number } | { type: "startAfter"; snapshot: { id: string; data: () => Record<string, unknown> } };
const state = vi.hoisted(() => ({ docs: [] as Doc[], queries: [] as { collection: string; constraints: Constraint[] }[], reads: 0 }));
const DOCUMENT_ID = "__name__";
vi.mock("../firebase", () => ({ db: {} }));
vi.mock("@firebase/firestore", () => ({
  collection: (_db: unknown, name: string) => name,
  documentId: () => DOCUMENT_ID,
  where: (field: string, op: string, value: unknown) => ({ type: "where", field, op, value }),
  orderBy: (field: string, direction: "asc" | "desc" = "asc") => ({ type: "orderBy", field, direction }),
  limit: (value: number) => ({ type: "limit", value }),
  startAfter: (snapshot: unknown) => ({ type: "startAfter", snapshot }),
  query: (name: string, ...constraints: Constraint[]) => ({ name, constraints }),
  getDocs: async ({ name, constraints }: { name: string; constraints: Constraint[] }) => {
    state.queries.push({ collection: name, constraints });
    const value = (doc: Doc, field: string) => field === DOCUMENT_ID ? doc.id : doc.data[field];
    let rows = state.docs.filter((doc) => doc.collection === name).filter((doc) => constraints.every((constraint) => {
      if (constraint.type !== "where") return true;
      const current = value(doc, constraint.field);
      if (constraint.op === "in") return (constraint.value as unknown[]).includes(current);
      if (constraint.op === "==") return current === constraint.value;
      if (typeof current !== "string") return false;
      if (constraint.op === ">=") return current >= String(constraint.value);
      if (constraint.op === "<=") return current <= String(constraint.value);
      throw new Error(`opérateur inconnu ${constraint.op}`);
    }));
    const order = constraints.find((constraint) => constraint.type === "orderBy") as Extract<Constraint, { type: "orderBy" }> | undefined;
    const key = (doc: Doc) => [String(order ? doc.data[order.field] : ""), doc.id] as const;
    const compare = (a: Doc, b: Doc) => { const [x, y] = [key(a), key(b)]; const sign = order?.direction === "desc" ? -1 : 1; return x[0] !== y[0] ? (x[0] < y[0] ? -sign : sign) : x[1] === y[1] ? 0 : x[1] < y[1] ? -sign : sign; };
    if (order) rows = rows.filter((doc) => doc.data[order.field] !== undefined).sort(compare);
    const after = constraints.find((constraint) => constraint.type === "startAfter") as Extract<Constraint, { type: "startAfter" }> | undefined;
    if (after) { const index = rows.findIndex((doc) => doc.id === after.snapshot.id); rows = rows.slice(index + 1); }
    const max = constraints.find((constraint) => constraint.type === "limit") as Extract<Constraint, { type: "limit" }> | undefined;
    if (max) rows = rows.slice(0, max.value);
    state.reads += Math.max(1, rows.length);
    return { docs: rows.map((doc) => ({ id: doc.id, data: () => doc.data, ref: { path: `${name}/${doc.id}` } })) };
  },
}));

import { collectControlHistoryForExport, loadCoordinationControlHistory, loadCoordinationControlHistoryPage, type ControlHistoryCursor, type ControlHistoryKind, type ControlHistoryOperation, type ControlHistoryRequest } from "./coordinationControlPagination";
import { controlHistoryCurrency, matchesControlHistory, sortControlHistory } from "../utils/coordinationControlHistory";
import { activityTimestamp } from "../utils/activityHistory";

const schools = Array.from({ length: 20 }, (_, index) => `school-${String(index + 1).padStart(2, "0")}`);
const currencies = ["USD", "CDF", undefined] as const;
function seed() {
  state.docs = [];
  let n = 0;
  for (let day = 1; day <= 12; day++) for (const schoolId of schools) for (let k = 0; k < (schoolId.endsWith("3") ? 3 : 1); k++) {
    n++;
    const date = `2026-10-${String(day).padStart(2, "0")}`;
    const hour = String((n * 7) % 24).padStart(2, "0");
    const currency = currencies[n % 3];
    const amount = Math.round((n * 1234.567) % 99999) / 100;
    const base = { schoolId, schoolYearId: "year", amount, ...(currency ? { currency } : {}), createdAt: `${date}T${hour}:${String(n % 60).padStart(2, "0")}:00.000Z` };
    state.docs.push({ id: `p${String(n).padStart(4, "0")}`, collection: "payments", data: { ...base, studentId: `st${n % 40}`, feeTypeId: "fee", paidAt: n % 5 === 0 ? `${date}T23:59:59Z` : date } });
    state.docs.push({ id: `e${String(n).padStart(4, "0")}`, collection: "expenses", data: { ...base, category: "Autres", description: "Achat", spentAt: date } });
    state.docs.push({ id: `c${String(n).padStart(4, "0")}`, collection: "cashInflows", data: { ...base, category: "Autres", source: "Don", description: "Entrée", entryDate: date } });
  }
  for (let s = 0; s < 40; s++) for (const schoolId of schools) state.docs.push({ id: `st${s}`, collection: "students", data: { schoolId, nom: `Nom${s}`, prenom: "P" } });
  // Une opération ancienne (autre année) et une date hors période.
  state.docs.push({ id: "p-old", collection: "payments", data: { schoolId: "school-01", schoolYearId: "old", amount: 77.7, paidAt: "2025-03-02", studentId: "st1", feeTypeId: "fee" } });
}
const dateOf = (kind: ControlHistoryKind) => (operation: ControlHistoryOperation) => String((operation as unknown as Record<string, string>)[kind === "payments" ? "paidAt" : kind === "expenses" ? "spentAt" : "entryDate"]);
const request = (kind: ControlHistoryKind, startDate: string, endDate: string, schoolIds = schools): ControlHistoryRequest => ({ kind, schoolIds, isDelegate: false, startDate, endDate });

async function loadAllPages(req: ControlHistoryRequest) {
  const operations: ControlHistoryOperation[] = [];
  let cursor: ControlHistoryCursor | undefined; let pages = 0;
  do { const page = await loadCoordinationControlHistoryPage(req, cursor); operations.push(...page.operations); cursor = page.nextCursor; pages++; } while (cursor && pages < 100);
  return { operations, pages };
}
// Ancien calcul : tout lire, puis filtrer et trier dans le téléphone.
async function oldDisplayed(kind: ControlHistoryKind, startDate: string, endDate: string) {
  const all = await loadCoordinationControlHistory(schools, false, kind);
  const list = (all[kind] as ControlHistoryOperation[]).filter((operation) => matchesControlHistory(operation as Payment, { schoolId: "", startDate, endDate }));
  return list.sort((first, second) => activityTimestamp(second.createdAt ?? dateOf(kind)(second)) - activityTimestamp(first.createdAt ?? dateOf(kind)(first)));
}
const line = (operation: ControlHistoryOperation) => `${operation.id}|${operation.schoolId}|${operation.amount}|${controlHistoryCurrency(operation as Payment) ?? "inconnue"}`;

describe("Lot lectures 3 — Historique du Contrôle paginé", () => {
  beforeEach(() => { seed(); state.queries = []; state.reads = 0; });

  it("chaque requête porte la période, le tri par date, limit(50) ; la page suivante utilise startAfter", async () => {
    const first = await loadCoordinationControlHistoryPage(request("payments", "2026-10-02", "2026-10-09"));
    expect(first.operations).toHaveLength(50);
    expect(state.queries.filter((item) => item.collection === "payments")).toHaveLength(4);
    for (const item of state.queries.filter((entry) => entry.collection === "payments")) {
      expect(item.constraints).toContainEqual({ type: "where", field: "paidAt", op: ">=", value: "2026-10-02" });
      expect(item.constraints).toContainEqual({ type: "where", field: "paidAt", op: "<=", value: "2026-10-09" });
      expect(item.constraints).toContainEqual({ type: "orderBy", field: "paidAt", direction: "desc" });
      expect(item.constraints).toContainEqual({ type: "limit", value: 50 });
      expect(item.constraints.some((constraint) => constraint.type === "startAfter")).toBe(false);
    }
    state.queries = [];
    let cursor = first.nextCursor;
    for (let i = 0; i < 3 && cursor; i++) cursor = (await loadCoordinationControlHistoryPage(request("payments", "2026-10-02", "2026-10-09"), cursor)).nextCursor;
    const next = state.queries.filter((entry) => entry.collection === "payments");
    expect(next.length).toBeGreaterThan(0);
    for (const item of next) expect(item.constraints.some((constraint) => constraint.type === "startAfter")).toBe(true);
  });

  it("garde la date de fin incluse, même avec une heure, et exclut le lendemain", async () => {
    const { operations } = await loadAllPages(request("payments", "2026-10-05", "2026-10-05"));
    expect(operations.length).toBeGreaterThan(0);
    expect(operations.every((operation) => dateOf("payments")(operation).slice(0, 10) === "2026-10-05")).toBe(true);
    expect(operations.some((operation) => dateOf("payments")(operation) === "2026-10-05T23:59:59Z")).toBe(true);
  });

  it.each(["payments", "expenses", "cashInflows"] as const)("%s : mêmes lignes (montant, devise, ordre) que l'ancien calcul en mémoire", async (kind) => {
    for (const [start, end] of [["2026-10-01", "2026-10-12"], ["2026-10-03", "2026-10-07"], ["2026-10-12", "2026-10-12"], ["", ""]]) {
      const expected = (await oldDisplayed(kind, start, end)).map(line);
      const { operations, pages } = await loadAllPages(request(kind, start, end));
      expect(sortControlHistory(operations, dateOf(kind)).map(line)).toEqual(expected);
      expect(pages).toBe(Math.max(1, Math.ceil(expected.length / 50)));
    }
  });

  it("additionne au centime les mêmes montants par devise que l'ancien calcul", async () => {
    const total = (operations: ControlHistoryOperation[]) => operations.reduce<Record<string, number>>((sums, operation) => {
      const currency = controlHistoryCurrency(operation as Payment) ?? "inconnue";
      sums[currency] = (sums[currency] ?? 0) + Math.round(operation.amount * 100);
      return sums;
    }, {});
    const { operations } = await loadAllPages(request("payments", "2026-10-01", "2026-10-12"));
    expect(total(operations)).toEqual(total(await oldDisplayed("payments", "2026-10-01", "2026-10-12")));
  });

  it("lit bien moins à l'ouverture : une page au lieu de tout l'historique", async () => {
    await loadCoordinationControlHistory(schools, false, "payments");
    const oldReads = state.reads;
    state.reads = 0;
    await loadCoordinationControlHistoryPage(request("payments", "2026-10-01", "2026-10-12"));
    expect(oldReads).toBeGreaterThan(300);
    expect(state.reads).toBeLessThanOrEqual(4 * 50 + 50);
  });

  it("charge les élèves des paiements de la page seulement, sans relire ceux déjà connus", async () => {
    const page = await loadCoordinationControlHistoryPage(request("payments", "2026-10-12", "2026-10-12"));
    const studentIds = new Set((page.operations as Payment[]).map((payment) => `${payment.schoolId}:${payment.studentId}`));
    expect(page.students.length).toBe(studentIds.size);
    state.queries = [];
    await loadCoordinationControlHistoryPage(request("payments", "2026-10-12", "2026-10-12"), undefined, new Set(page.students.map((student) => student.id)));
    expect(state.queries.filter((entry) => entry.collection === "students")).toHaveLength(0);
    state.queries = [];
    await loadCoordinationControlHistoryPage(request("expenses", "2026-10-12", "2026-10-12"));
    expect(state.queries.filter((entry) => entry.collection === "students")).toHaveLength(0);
  });

  it("ne lit rien si la date de début est après la date de fin, ou sans école", async () => {
    expect((await loadCoordinationControlHistoryPage(request("payments", "2026-10-09", "2026-10-02"))).operations).toEqual([]);
    expect((await loadCoordinationControlHistoryPage(request("payments", "2026-10-01", "2026-10-02", []))).operations).toEqual([]);
    expect(state.queries).toHaveLength(0);
  });

  it("l'export parcourt toutes les pages jusqu'à 500 opérations, puis refuse avec un message clair", async () => {
    const exported = await collectControlHistoryForExport(request("expenses", "2026-10-01", "2026-10-12"));
    expect(exported.operations.map(line).sort()).toEqual((await oldDisplayed("expenses", "2026-10-01", "2026-10-12")).map(line).sort());
    const fake = (count: number, more: boolean) => vi.fn(async (_request: ControlHistoryRequest, cursor?: ControlHistoryCursor) => cursor ? { operations: [], students: [] }
      : { operations: Array.from({ length: count }, (_, i) => ({ id: `x${i}`, schoolId: "s", amount: 1 }) as Expense), students: [], nextCursor: more ? { batches: [] } : undefined });
    await expect(collectControlHistoryForExport(request("expenses", "", ""), fake(500, false))).resolves.toMatchObject({ operations: expect.any(Array) });
    await expect(collectControlHistoryForExport(request("expenses", "", ""), fake(500, true))).rejects.toThrow("L'export dépasse 500 opérations");
    await expect(collectControlHistoryForExport(request("expenses", "", ""), fake(501, false))).rejects.toThrow("L'export dépasse 500 opérations");
  });

  it("un paiement (dataVersion) ne relit plus l'historique : seul le jeton sans dataVersion le relit", () => {
    const portal = readFileSync(new URL("../modules/coordination/CoordinationPortal.tsx", import.meta.url), "utf8");
    const control = readFileSync(new URL("../modules/coordination/CoordinationControl.tsx", import.meta.url), "utf8");
    expect(portal).toContain('const controlHistoryToken = useFrozenWhileHidden(tab === "control", refreshToken);');
    expect(portal).toContain("historyRefreshToken={controlHistoryToken}");
    expect(control).toContain("const historyToken = historyRefreshToken ?? refreshToken;");
    const effect = control.slice(control.indexOf("loadCoordinationControlHistoryPage(historyRequest(historyKind))"));
    const deps = effect.slice(effect.indexOf("}, ["), effect.indexOf("]);"));
    expect(deps).toContain("historyToken");
    expect(deps).not.toMatch(/\brefreshToken\b/);
    expect(control).not.toContain("loadCoordinationControlHistory(");
  });

  it("déclare les 3 index validés par Pacifique (école, puis date décroissante)", () => {
    const indexes = (JSON.parse(readFileSync(new URL("../../firestore.indexes.json", import.meta.url), "utf8")) as { indexes: { collectionGroup: string; queryScope: string; fields: { fieldPath: string; order?: string }[] }[] }).indexes;
    for (const [group, field] of [["payments", "paidAt"], ["expenses", "spentAt"], ["cashInflows", "entryDate"]]) {
      expect(indexes.filter((index) => index.collectionGroup === group && index.queryScope === "COLLECTION"
        && JSON.stringify(index.fields) === JSON.stringify([{ fieldPath: "schoolId", order: "ASCENDING" }, { fieldPath: field, order: "DESCENDING" }]))).toHaveLength(1);
    }
  });

  it("garde les autres entrées et les dépenses sans élève, typées comme avant", async () => {
    const page = await loadCoordinationControlHistoryPage(request("cashInflows", "2026-10-12", "2026-10-12"));
    expect((page.operations as CashInflow[]).every((inflow) => inflow.entryDate === "2026-10-12" && inflow.source === "Don")).toBe(true);
  });
});
