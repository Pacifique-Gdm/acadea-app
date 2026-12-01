import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Firestore } from "@firebase/firestore";

// Solution 1 (lot « lectures du Dashboard ») : un changement dans une école ne relit que cette école,
// avec un garde-fou : au moindre doute, tout est relu comme avant.
type Filter = { field: string; op: string; value: unknown };
const mocks = vi.hoisted(() => ({
  listeners: [] as Array<{ q: unknown[]; next: (s: unknown) => void; error: () => void }>,
  reads: [] as Array<{ name: string; filters: Filter[] }>,
  rows: new Map<string, Array<Record<string, unknown>>>(),
}));
vi.mock("../firebase", () => ({ db: {} }));
vi.mock("@firebase/firestore", () => ({
  collection: (_db: unknown, name: string) => ({ name }),
  where: (field: string, op: string, value: unknown) => ({ field, op, value }),
  limit: (count: number) => ({ limit: count }),
  startAfter: (cursor: unknown) => ({ startAfter: cursor }),
  query: (...args: unknown[]) => args,
  onSnapshot: (q: unknown[], _options: unknown, next: (s: unknown) => void, error: () => void) => { mocks.listeners.push({ q, next, error }); return vi.fn(); },
  getDocs: async (q: unknown[]) => {
    const name = (q[0] as { name: string }).name;
    const filters = q.slice(1).filter((part): part is Filter => typeof part === "object" && part !== null && "field" in part);
    mocks.reads.push({ name, filters });
    const docs = (mocks.rows.get(name) ?? []).filter((row) => filters.every((filter) => filter.op === "in" ? (filter.value as unknown[]).includes(row[filter.field]) : row[filter.field] === filter.value));
    return { docs: docs.map((row) => ({ id: String(row.id), data: () => row })) };
  },
}));

import { subscribeCoordinationDashboardUpdates } from "./coordinationDashboardUpdates";
import { loadCoordinationChangedSchoolRows, loadCoordinationDashboardReadModel, mergeCoordinationChangedSchoolRows } from "./coordinationReadModel";

const snapshot = () => ({ metadata: { fromCache: false, hasPendingWrites: false }, docChanges: () => [{}] });
const nameOf = (q: unknown[]) => (q[0] as { name: string }).name;
const schoolOf = (q: unknown[]) => (q.slice(1) as Filter[]).find((filter) => filter.field === "schoolId")?.value;
const activeYears = { "school-a": "year-a", "school-b": "year-b", "school-c": "year-c" };
const schools = Object.keys(activeYears);

/** Rechargement qui sait relire seulement des écoles (comme le portail). */
function targetedReload() {
  const forSchools = vi.fn().mockResolvedValue(undefined);
  return Object.assign(vi.fn().mockResolvedValue(undefined), { forSchools });
}

/** Premières réponses de toutes les écoutes (données déjà présentes : pas un changement). */
function answerFirst() { mocks.listeners.forEach((listener) => listener.next(snapshot())); }
const listenerOf = (name: string, school: string) => mocks.listeners.find(({ q }) => nameOf(q) === name && schoolOf(q) === school)!;

describe("écoute : quelle école a changé", () => {
  beforeEach(() => { vi.useFakeTimers(); mocks.listeners.length = 0; });
  afterEach(() => vi.useRealTimers());

  it("un paiement dans une école ne signale que cette école ; deux écoles dans la même ½ seconde : un seul appel", async () => {
    const reload = targetedReload();
    const stop = subscribeCoordinationDashboardUpdates({} as Firestore, schools, false, reload, vi.fn(), activeYears, vi.fn());
    answerFirst(); await vi.advanceTimersByTimeAsync(400);
    expect(reload.mock.calls.every((call) => call[0] === false)).toBe(true);
    expect(reload.forSchools).not.toHaveBeenCalled();
    reload.mockClear();
    listenerOf("payments", "school-b").next(snapshot());
    await vi.advanceTimersByTimeAsync(400);
    expect(reload).not.toHaveBeenCalled();
    expect(reload.forSchools.mock.calls).toEqual([[["school-b"]]]);
    listenerOf("students", "school-a").next(snapshot()); listenerOf("payments", "school-c").next(snapshot());
    await vi.advanceTimersByTimeAsync(400);
    expect(reload.forSchools).toHaveBeenCalledTimes(2);
    expect([...reload.forSchools.mock.calls[1][0]].sort()).toEqual(["school-a", "school-c"]);
    expect(reload).not.toHaveBeenCalled();
    stop();
  });

  it("garde-fou : une année scolaire changée relit TOUT", async () => {
    const reload = targetedReload();
    const stop = subscribeCoordinationDashboardUpdates({} as Firestore, schools, false, reload, vi.fn(), activeYears, vi.fn());
    answerFirst(); await vi.advanceTimersByTimeAsync(400); reload.mockClear();
    listenerOf("payments", "school-b").next(snapshot()); listenerOf("schoolYears", "school-a").next(snapshot());
    await vi.advanceTimersByTimeAsync(400);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(reload.mock.calls[0]).toEqual([true]);
    expect(reload.forSchools).not.toHaveBeenCalled();
    stop();
  });

  it("garde-fou : une première réponse arrivée après les 15 s d'attente relit TOUT", async () => {
    const reload = targetedReload();
    const stop = subscribeCoordinationDashboardUpdates({} as Firestore, ["school-a"], false, reload, vi.fn(), { "school-a": "year-a" }, vi.fn());
    await vi.advanceTimersByTimeAsync(15_100);
    listenerOf("payments", "school-a").next(snapshot());
    await vi.advanceTimersByTimeAsync(400);
    expect(reload.mock.calls).toEqual([[true]]);
    stop();
  });

  it("garde-fou : les écoutes par paquets d'écoles (sans années actives) relisent TOUT, comme avant", async () => {
    const reload = targetedReload();
    const stop = subscribeCoordinationDashboardUpdates({} as Firestore, schools, false, reload, vi.fn());
    answerFirst(); await vi.advanceTimersByTimeAsync(400); reload.mockClear();
    mocks.listeners[0].next(snapshot());
    await vi.advanceTimersByTimeAsync(400);
    expect(reload.mock.calls).toEqual([[true]]);
    expect(reload.forSchools).not.toHaveBeenCalled();
    stop();
  });

  it("garde-fou : un appelant sans « forSchools » reçoit toujours le rechargement complet, comme avant", async () => {
    const reload = vi.fn().mockResolvedValue(undefined);
    const stop = subscribeCoordinationDashboardUpdates({} as Firestore, schools, false, reload, vi.fn(), activeYears, vi.fn());
    answerFirst(); await vi.advanceTimersByTimeAsync(400); reload.mockClear();
    listenerOf("payments", "school-b").next(snapshot());
    await vi.advanceTimersByTimeAsync(400);
    expect(reload.mock.calls).toEqual([[true]]);
    stop();
  });
});

describe("relecture d'une seule école : même modèle qu'une relecture complète", () => {
  beforeEach(() => { mocks.reads.length = 0; mocks.rows.clear(); });

  function seed(extra = false) {
    const students = schools.flatMap((school) => [1, 2].map((n) => ({ id: `${school}-s${n}`, schoolId: school, schoolYearId: activeYears[school as keyof typeof activeYears], nom: `E${n}` })));
    const payments = schools.flatMap((school) => [
      { id: `${school}-p1`, schoolId: school, schoolYearId: activeYears[school as keyof typeof activeYears], amount: 10, currency: "CDF" },
      { id: `${school}-arr`, schoolId: school, schoolYearId: "old", collectionSchoolYearId: activeYears[school as keyof typeof activeYears], amount: 5, currency: "USD" },
      { id: `${school}-old`, schoolId: school, schoolYearId: "old", amount: 99 },
    ]);
    const expenses = schools.map((school) => ({ id: `${school}-d1`, schoolId: school, schoolYearId: activeYears[school as keyof typeof activeYears], amount: 3 }));
    if (extra) {
      payments.push({ id: "school-b-p2", schoolId: "school-b", schoolYearId: "year-b", amount: 25, currency: "CDF" });
      payments.push({ id: "school-b-arr2", schoolId: "school-b", schoolYearId: "old", collectionSchoolYearId: "year-b", amount: 7, currency: "USD" });
      students.find((row) => row.id === "school-b-s1")!.nom = "Modifié";
      expenses.splice(expenses.findIndex((row) => row.schoolId === "school-b"), 1);
    }
    mocks.rows.set("students", students); mocks.rows.set("payments", payments); mocks.rows.set("expenses", expenses);
    mocks.rows.set("feeTypes", schools.map((school) => ({ id: `${school}-f`, schoolId: school, schoolYearId: activeYears[school as keyof typeof activeYears] })));
    mocks.rows.set("users", [{ id: "admin", schoolId: "school-a", role: "school_admin" }]);
    mocks.rows.set("schoolYears", schools.map((school) => ({ id: activeYears[school as keyof typeof activeYears], schoolId: school })));
  }

  it("ajout, modification et suppression dans l'école B : résultat identique, ordre compris, et seule l'école B est lue", async () => {
    seed();
    const before = await loadCoordinationDashboardReadModel(schools, false, activeYears);
    seed(true);
    const full = await loadCoordinationDashboardReadModel(schools, false, activeYears);
    mocks.reads.length = 0;
    const fresh = await loadCoordinationChangedSchoolRows(["school-b"], activeYears);
    expect(mocks.reads.length).toBeGreaterThan(0);
    expect(mocks.reads.every((read) => read.filters.find((filter) => filter.field === "schoolId")?.value === "school-b")).toBe(true);
    expect(mocks.reads.some((read) => read.name === "users" || read.name === "schoolYears")).toBe(false);
    expect(mergeCoordinationChangedSchoolRows(before, fresh, schools, activeYears)).toEqual(full);
  });

  it("garde-fou : école sans année active connue → erreur (le portail relit alors tout)", async () => {
    seed();
    await expect(loadCoordinationChangedSchoolRows(["school-x"], activeYears)).rejects.toThrow();
    await expect(loadCoordinationChangedSchoolRows([], activeYears)).rejects.toThrow();
  });
});

describe("portail : relecture d'une école et garde-fou", () => {
  const portal = readFileSync(new URL("../modules/coordination/CoordinationPortal.tsx", import.meta.url), "utf8");
  it("relit l'école signalée, et TOUT si le modèle affiché n'est pas le bon ou si la lecture échoue", () => {
    expect(portal).toContain("const reload = Object.assign(onChange, { forSchools: async (changedSchoolIds: string[]) => {");
    expect(portal).toContain("if (tabRef.current === \"dashboard\") await reloadChangedSchoolsRef.current(changedSchoolIds);");
    expect(portal).toContain('user.role === "sub_coordination_admin", reload,');
    expect(portal).toContain("if (loadedSupervisionKeyRef.current !== key || !schoolIds.every((schoolId) => scope.includes(schoolId))) { await loadSupervision(); return; }");
    expect(portal).toContain("if (requestId === supervisionRequestRef.current) await loadSupervision();");
    // La flèche de l'en-tête relit toujours tout.
    expect(portal).toContain('if (tab === "dashboard") await loadSupervision();');
  });
});
