// Lot lectures 3, étape 4 : ouverture Administrateur / Caissier, une seule lecture au lieu de deux.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, FeeType, Payment, Student } from "../types";

const reads = vi.hoisted(() => ({ getDocs: vi.fn(async (...args: unknown[]) => { void args; return { docs: [], metadata: { fromCache: false } }; }) }));
vi.mock("../firebase", () => ({ db: {}, firebaseReady: true }));
vi.mock("firebase/firestore", async (importOriginal) => ({
  ...await importOriginal<typeof import("firebase/firestore")>(),
  collection: vi.fn((_db: unknown, path: string) => path),
  query: vi.fn((path: unknown) => path),
  getDocs: reads.getDocs,
}));
import { startSchoolRefresh } from "./firestoreData";
import { createRealtimeOpeningWait, OPENING_REALTIME_SOURCES } from "./realtimeOpeningWait";
import { reconcileFinancialSnapshot } from "../hooks/useRealtimeFinancialTransactions";
import { reconcileRealtimeFeeTypes } from "../hooks/useRealtimeFeeTypes";
import { buildDashboardFinancialAggregates } from "../utils/dashboardStats";
import { getStudentFeeSummaries } from "../utils/studentFeeSummary";

const user = (role: AppUser["role"]) => ({ id: "user-a", name: "Essai", role, schoolId: "school-a", status: "active" } as AppUser);
const readPaths = () => reads.getDocs.mock.calls.map(([path]) => String(path));
const realtimeCovered = ["students", "parents", "feeTypes", "payments", "expenses", "cashInflows", "valves"];

describe("ouverture : chaque requête financière est lue une seule fois (par l'écoute)", () => {
  beforeEach(() => { vi.clearAllMocks(); reads.getDocs.mockReset().mockResolvedValue({ docs: [], metadata: { fromCache: false } }); });

  it.each(["school_admin", "cashier"] as const)("%s : plus de lecture directe de ce que les écoutes lisent ; messages et journaux gardés", async (role) => {
    const report = vi.fn();
    const task = startSchoolRefresh(user(role), "year-a", report, { realtimeCovered: true });
    await task.done;
    expect(readPaths().filter((path) => realtimeCovered.includes(path))).toEqual([]);
    expect(readPaths()).toEqual(expect.arrayContaining(["messages", "auditLogs"]));
    if (role === "school_admin") expect(readPaths()).toEqual(expect.arrayContaining(["attendance", "attendanceSettings"]));
    expect(report.mock.calls.some(([result]) => result.section === "financial" || result.section === "valves")).toBe(false);
    task.stop();
  });

  it("sans l'option (flèche de l'en-tête), la relecture complète reste celle d'avant", async () => {
    const task = startSchoolRefresh(user("school_admin"), "year-a", vi.fn());
    await task.done;
    expect(readPaths()).toEqual(expect.arrayContaining(realtimeCovered));
    task.stop();
  });
});

describe("chiffres confirmés seulement après la réponse serveur des 6 écoutes", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("attend chaque source, pour la bonne année seulement", () => {
    const onConfirmed = vi.fn(), onTimeout = vi.fn();
    const wait = createRealtimeOpeningWait({ schoolYearId: "year-a", onConfirmed, onTimeout });
    for (const source of OPENING_REALTIME_SOURCES.slice(0, -1)) wait.note(source, "year-a");
    wait.note("cashInflows", "year-b"); // réponse d'une autre année : ignorée
    wait.note("valves", "year-a"); // source non financière : ignorée
    expect(onConfirmed).not.toHaveBeenCalled();
    expect(wait.missing()).toEqual(["cashInflows"]);
    wait.note("cashInflows", "year-a");
    expect(onConfirmed).toHaveBeenCalledWith(false);
    vi.advanceTimersByTime(20000);
    expect(onTimeout).not.toHaveBeenCalled();
  });

  it("après 15 s sans réponse : erreur avec les sources manquantes, puis confirmation tardive", () => {
    const onConfirmed = vi.fn(), onTimeout = vi.fn();
    const wait = createRealtimeOpeningWait({ schoolYearId: "year-a", onConfirmed, onTimeout });
    for (const source of ["students", "parents", "payments", "expenses", "cashInflows"]) wait.note(source, "year-a");
    vi.advanceTimersByTime(14999);
    expect(onTimeout).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onTimeout).toHaveBeenCalledWith(["feeTypes"], expect.any(Number));
    expect(onConfirmed).not.toHaveBeenCalled();
    wait.note("feeTypes", "year-a");
    expect(onConfirmed).toHaveBeenCalledWith(true);
  });

  it("une attente arrêtée (année changée, déconnexion) ne confirme plus rien", () => {
    const onConfirmed = vi.fn(), onTimeout = vi.fn();
    const wait = createRealtimeOpeningWait({ schoolYearId: "year-a", onConfirmed, onTimeout });
    wait.stop();
    for (const source of OPENING_REALTIME_SOURCES) wait.note(source, "year-a");
    vi.advanceTimersByTime(20000);
    expect(onConfirmed).not.toHaveBeenCalled();
    expect(onTimeout).not.toHaveBeenCalled();
  });
});

describe("montants : identiques au centime avant et après", () => {
  const students = [1, 2, 3].map((n) => ({ id: `s${n}`, schoolId: "school-a", schoolYearId: "year-a", className: "1ère Primaire", status: "active" }) as unknown as Student);
  const fees = [
    { id: "f1", schoolId: "school-a", schoolYearId: "year-a", name: "Minerval", amount: 150.35 },
    { id: "f2", schoolId: "school-a", schoolYearId: "year-a", name: "Transport", amount: 20.1 },
  ] as FeeType[];
  const pay = (id: string, studentId: string, feeTypeId: string, amount: number, extra: Partial<Payment> = {}) => ({ id, schoolId: "school-a", schoolYearId: "year-a", studentId, feeTypeId, amount, currency: "USD", paidAt: "2026-10-01", ...extra }) as Payment;
  const directRead = [pay("p1", "s1", "f1", 100.1), pay("p2", "s2", "f2", 20.1)];
  // Réponse de l'écoute (plus récente : un paiement de plus, un arriéré encaissé cette année).
  const listener = [...directRead, pay("p3", "s1", "f1", 50.25), pay("arr", "s3", "old-fee", 12.34, { schoolYearId: "year-old", collectionSchoolYearId: "year-a" })];
  const otherYear = [pay("x", "s9", "f9", 999.99, { schoolYearId: "year-old" })];
  const scope = { schoolId: "school-a", schoolYearId: "year-a" };

  it("Dashboard école et grille du Contrôle : mêmes chiffres qu'avec la lecture directe puis l'écoute", () => {
    // AVANT : lecture directe appliquée, puis l'écoute réconcilie.
    const beforePayments = reconcileFinancialSnapshot([...otherYear, ...directRead], listener, scope);
    const beforeFees = reconcileRealtimeFeeTypes(fees, fees, "school-a", "year-a");
    // APRÈS : l'écoute seule.
    const afterPayments = reconcileFinancialSnapshot(otherYear, listener, scope);
    const afterFees = reconcileRealtimeFeeTypes([], fees, "school-a", "year-a");
    const sort = (payments: Payment[]) => [...payments].sort((a, b) => a.id.localeCompare(b.id));
    expect(sort(afterPayments)).toEqual(sort(beforePayments));
    const yearPayments = (payments: Payment[]) => payments.filter((payment) => payment.schoolYearId === "year-a");
    expect(buildDashboardFinancialAggregates(students, afterFees, yearPayments(afterPayments))).toEqual(buildDashboardFinancialAggregates(students, beforeFees, yearPayments(beforePayments)));
    for (const student of students) expect(getStudentFeeSummaries(student, afterFees, afterPayments)).toEqual(getStudentFeeSummaries(student, beforeFees, beforePayments));
    expect(buildDashboardFinancialAggregates(students, afterFees, yearPayments(afterPayments)).financialStats.paid).toBe(170.45);
  });
});

describe("branchement dans l'application", () => {
  const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
  it("ouverture et changement d'année passent par les écoutes ; la flèche de l'en-tête relit tout", () => {
    expect(app).toContain("if (nextYearId) await startScopedSchoolRefresh(bootstrapUser, nextYearId, true);");
    expect(app).toContain("void startScopedSchoolRefresh(user, yearId, true);");
    expect(app).toContain("await startScopedSchoolRefresh(user, selectedYearId);");
    expect(app).toContain("}, { realtimeCovered: fromListeners });");
  });
  it("chaque écoute financière signale sa réponse confirmée, pour l'année affichée", () => {
    for (const source of ["feeTypes", "payments", "expenses", "cashInflows"]) expect(app).toContain(`openingWaitRef.current?.note("${source}", selectedYearId);`);
    expect(app).toContain("if (selectedYearId) openingWaitRef.current?.note(key, selectedYearId);");
  });
  it("un délai dépassé affiche le même message qu'avant ; la confirmation l'efface", () => {
    expect(app).toContain("setRefreshError(`Données scolaires et financières non confirmées. ${refreshErrorMessage(error)}`);");
    const confirmed = app.slice(app.indexOf("onConfirmed: () => {"), app.indexOf("onTimeout: (missing, durationMs) => {"));
    expect(confirmed).toContain("setFinancialRefreshing(false);");
    expect(confirmed).toContain('setRefreshError("");');
  });
});
