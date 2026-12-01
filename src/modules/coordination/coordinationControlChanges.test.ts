import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Firestore } from "@firebase/firestore";
import type { FeeType, School, Student } from "../../types";

// Lot lectures 3, étape 3 : un paiement dans l'école B ne relit plus toute la grille du Contrôle.
type Filter = { field: string; op: string; value: unknown };
const mocks = vi.hoisted(() => ({
  listeners: [] as Array<{ q: unknown[]; next: (s: unknown) => void }>,
  reads: [] as Array<{ name: string; filters: Filter[] }>,
  rows: new Map<string, Array<Record<string, unknown>>>(),
  loadPage: vi.fn(),
}));
vi.mock("../../firebase", () => ({ db: {} }));
vi.mock("@firebase/firestore", () => ({
  collection: (_db: unknown, name: string) => ({ name }),
  documentId: () => "__name__",
  where: (field: string, op: string, value: unknown) => ({ field, op, value }),
  orderBy: () => ({}), limit: () => ({}), startAfter: () => ({}),
  query: (...args: unknown[]) => args,
  onSnapshot: (q: unknown[], _options: unknown, next: (s: unknown) => void) => { mocks.listeners.push({ q, next }); return vi.fn(); },
  getDocs: async (q: unknown[]) => {
    const name = (q[0] as { name: string }).name;
    const filters = q.slice(1).filter((part): part is Filter => typeof part === "object" && part !== null && "field" in part);
    mocks.reads.push({ name, filters });
    const docs = (mocks.rows.get(name) ?? []).filter((row) => filters.every((filter) => filter.op === "in" ? (filter.value as unknown[]).includes(row[filter.field]) : row[filter.field] === filter.value));
    return { docs: docs.map((row) => ({ id: String(row.id), data: () => row })) };
  },
}));
vi.mock("../../services/coordinationStudentPagination", () => ({ COORDINATION_STUDENT_PAGE_SIZE: 50, loadCoordinationStudentPage: mocks.loadPage }));
vi.mock("../../services/coordinationService", () => ({ loadCoordinationStudentArrearsBatch: vi.fn().mockResolvedValue({}) }));

import { appendControlChange, CONTROL_CHANGE_LOG_SIZE, planControlChanges, type ControlChange } from "./coordinationControlChanges";
import { subscribeCoordinationDashboardUpdates, type CoordinationDashboardReload } from "../../services/coordinationDashboardUpdates";
import { loadCoordinationControlPage, refreshControlRowsForSchools } from "../../services/coordinationControlPagination";
import { emptyArrearsFilter } from "../../utils/arrearsFilter";
import type { CoordinationStudentFilters } from "../../services/coordinationStudentPagination";

const log = (...changes: Omit<ControlChange, "seq">[]) => changes.reduce<ControlChange[]>((items, change) => appendControlChange(items, change), []);

describe("décision : relecture légère ou complète", () => {
  it("un paiement dans une école connue : seulement les paiements de cette école", () => {
    expect(planControlChanges(log({ schoolIds: ["b"], collections: ["payments"] }), 0, false)).toEqual({ kind: "payments", schoolIds: ["b"] });
  });
  it("au moindre doute, tout est relu comme avant", () => {
    expect(planControlChanges(log({ schoolIds: ["b"], collections: ["students"] }), 0, false)).toEqual({ kind: "full" });
    expect(planControlChanges(log({ schoolIds: ["b"], collections: ["feeTypes", "payments"] }), 0, false)).toEqual({ kind: "full" });
    expect(planControlChanges(log({}), 0, false)).toEqual({ kind: "full" });
    expect(planControlChanges(log({ schoolIds: ["b"] }), 0, false)).toEqual({ kind: "full" });
    // Filtre de montant ou d'arriérés actif : la ligne pourrait sortir du filtre.
    expect(planControlChanges(log({ schoolIds: ["b"], collections: ["payments"] }), 0, true)).toEqual({ kind: "full" });
    // Changements perdus (journal tronqué) : tout relire.
    const long = Array.from({ length: CONTROL_CHANGE_LOG_SIZE + 5 }, () => ({ schoolIds: ["b"], collections: ["payments"] }));
    expect(planControlChanges(log(...long), 0, false)).toEqual({ kind: "full" });
  });
  it("dépenses et autres entrées ne touchent pas la grille ; rien de nouveau : rien", () => {
    expect(planControlChanges(log({ schoolIds: ["b"], collections: ["expenses", "cashInflows"] }), 0, false)).toEqual({ kind: "none" });
    expect(planControlChanges(log({ schoolIds: ["b"], collections: ["payments"] }), 1, false)).toEqual({ kind: "none" });
    expect(planControlChanges(log(
      { schoolIds: ["a"], collections: ["payments"] }, { schoolIds: ["c"], collections: ["expenses"] }, { schoolIds: ["b"], collections: ["payments"] },
    ), 0, false)).toEqual({ kind: "payments", schoolIds: ["a", "b"] });
  });
  it("le journal garde les 50 derniers changements, numérotés", () => {
    const items = log(...Array.from({ length: 60 }, () => ({})));
    expect(items).toHaveLength(CONTROL_CHANGE_LOG_SIZE);
    expect(items[0].seq).toBe(11);
    expect(items.at(-1)!.seq).toBe(60);
  });
});

describe("écoute : le genre du changement est transmis, l'appel habituel est inchangé", () => {
  beforeEach(() => { vi.useFakeTimers(); mocks.listeners.length = 0; });
  afterEach(() => vi.useRealTimers());
  const activeYears = { "school-a": "year-a", "school-b": "year-b" };
  const snapshot = () => ({ metadata: { fromCache: false, hasPendingWrites: false }, docChanges: () => [{}] });
  const listenerOf = (name: string, school: string, field = "schoolYearId") => mocks.listeners.find(({ q }) => (q[0] as { name: string }).name === name
    && (q.slice(1) as Filter[]).some((filter) => filter.field === "schoolId" && filter.value === school) && (q.slice(1) as Filter[]).some((filter) => filter.field === field))!;

  it("paiement dans B : genre « payments » et école B, juste avant forSchools", async () => {
    const order: string[] = [];
    const changeDetail = vi.fn((detail) => { order.push(`detail:${JSON.stringify(detail)}`); });
    const forSchools = vi.fn(async (ids: string[]) => { order.push(`forSchools:${ids.join(",")}`); });
    const reload: CoordinationDashboardReload = Object.assign(vi.fn().mockResolvedValue(undefined), { forSchools, changeDetail });
    const stop = subscribeCoordinationDashboardUpdates({} as Firestore, Object.keys(activeYears), false, reload, vi.fn(), activeYears, vi.fn());
    mocks.listeners.forEach((listener) => listener.next(snapshot())); await vi.advanceTimersByTimeAsync(400);
    listenerOf("payments", "school-b").next(snapshot()); await vi.advanceTimersByTimeAsync(400);
    expect(order).toEqual([`detail:${JSON.stringify({ schoolIds: ["school-b"], collections: ["payments"] })}`, "forSchools:school-b"]);
    order.length = 0;
    listenerOf("payments", "school-a", "collectionSchoolYearId").next(snapshot());
    listenerOf("students", "school-a").next(snapshot()); await vi.advanceTimersByTimeAsync(400);
    expect(changeDetail).toHaveBeenLastCalledWith({ schoolIds: ["school-a"], collections: ["payments", "students"] });
    stop();
  });
});

describe("montants : la ligne mise à jour est identique, au centime, à un rechargement complet", () => {
  const school = (id: string) => ({ id, name: id, currency: "USD" } as School);
  const filters: CoordinationStudentFilters = { schools: [school("a"), school("b")], years: [], selectedSchoolId: "", selectedYearId: "", filterSchoolId: "", search: "", status: "all", className: "", option: "", allowedSections: [] };
  const students: Student[] = ["a", "b"].flatMap((schoolId) => [1, 2, 3].map((n) => ({ id: `${schoolId}-s${n}`, schoolId, schoolYearId: `y-${schoolId}`, className: "1ère", nom: `N${n}`, prenom: "P" } as unknown as Student)));
  const fees: FeeType[] = ["a", "b"].flatMap((schoolId) => [
    { id: `${schoolId}-min`, schoolId, schoolYearId: `y-${schoolId}`, name: "Minerval", amount: 123.45 },
    { id: `${schoolId}-lab`, schoolId, schoolYearId: `y-${schoolId}`, name: "Laboratoire", amount: 10.1 },
  ] as FeeType[]);
  const pay = (id: string, studentId: string, feeTypeId: string, amount: number) => ({ id, studentId, feeTypeId, amount, schoolId: studentId[0], schoolYearId: `y-${studentId[0]}`, currency: "USD", paidAt: "2026-10-01" });
  beforeEach(() => {
    mocks.reads.length = 0;
    mocks.loadPage.mockResolvedValue({ students, nextCursor: undefined, fetchedDocuments: students.length });
    mocks.rows.set("payments", [pay("p1", "a-s1", "a-min", 50.05), pay("p2", "b-s1", "b-min", 0.1), pay("p3", "b-s2", "b-lab", 10.1)]);
  });

  it("paiement dans B : seules les lignes de B changent, égales au centime au rechargement complet ; A n'est pas relue", async () => {
    const before = await loadCoordinationControlPage(filters, fees, { comparator: "", threshold: "" }, undefined, emptyArrearsFilter);
    mocks.rows.set("payments", [...mocks.rows.get("payments")!, pay("p4", "b-s1", "b-min", 73.3), pay("p5", "b-s3", "b-lab", 0.05)]);
    mocks.reads.length = 0;
    const updated = await refreshControlRowsForSchools(before.rows, fees, new Set(["b"]));
    expect(mocks.reads).toHaveLength(1);
    expect(mocks.reads[0]).toMatchObject({ name: "payments" });
    expect(mocks.reads[0].filters).toContainEqual({ field: "schoolId", op: "==", value: "b" });
    const full = await loadCoordinationControlPage(filters, fees, { comparator: "", threshold: "" }, undefined, emptyArrearsFilter);
    expect(updated).toEqual(full.rows);
    expect(updated.filter((row) => row.student.schoolId === "a")).toEqual(before.rows.filter((row) => row.student.schoolId === "a"));
    expect(updated.find((row) => row.student.id === "b-s1")!.balance).toEqual({ expected: 133.55, paid: 73.4, remaining: 60.15 });
  });

  it("aucune ligne de l'école changée sur la page : aucune lecture", async () => {
    const before = await loadCoordinationControlPage(filters, fees, { comparator: "", threshold: "" }, undefined, emptyArrearsFilter);
    mocks.reads.length = 0;
    const rows = before.rows.filter((row) => row.student.schoolId === "a");
    expect(await refreshControlRowsForSchools(rows, fees, new Set(["b"]))).toEqual(rows);
    expect(mocks.reads).toHaveLength(0);
  });
});

describe("branchement : grille, portail et flèche de l'en-tête", () => {
  const portal = readFileSync(new URL("./CoordinationPortal.tsx", import.meta.url), "utf8");
  const control = readFileSync(new URL("./CoordinationControl.tsx", import.meta.url), "utf8");
  const hook = readFileSync(new URL("./useCoordinationControlPage.ts", import.meta.url), "utf8");
  it("le portail transmet le journal des changements et un jeton sans dataVersion (la flèche relit tout)", () => {
    expect(portal).toContain('const controlManualToken = useFrozenWhileHidden(tab === "control", refreshToken);');
    expect(portal).toContain('const controlChangesShown = useFrozenWhileHidden(tab === "control", controlChanges);');
    expect(portal).toContain("manualRefreshToken={controlManualToken} controlChanges={controlChangesShown}");
    expect(portal).toContain("changeDetail: (detail: { schoolIds: string[]; collections: string[] }) => { lastDetail = detail; }");
    expect(control).toContain("controlChanges ? manualRefreshToken ?? refreshToken : refreshToken");
  });
  it("un paiement ne relit ni années, ni frais, ni classes, et ne revient pas à la page 1", () => {
    // Années, frais et classes ne dépendent que de contextKey, qui ne bouge plus à chaque paiement.
    expect(hook).toContain("const contextKey = `${schoolKey}:${activeYearKey}:${refreshToken}:${changeReload}`;");
    const light = hook.slice(hook.indexOf("refreshControlRowsForSchools([...shown.rows"), hook.indexOf("}, [changes, amountComparator"));
    expect(light).toContain("setPage({ ...shown, rows: rows.slice(0, shown.rows.length)");
    expect(light).not.toMatch(/setPageIndex|setCursors|loadCoordinationStudentYears|loadCoordinationControlFees|loadCoordinationClassFilterChoices/);
  });
});
