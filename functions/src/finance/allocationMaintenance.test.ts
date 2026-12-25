// Rappel du premier cours dans le programme de 10 minutes : il ne gêne jamais la répartition des frais, et l'inverse non plus.
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ rows: {} as Record<string, boolean>, calls: [] as string[], fails: "" }));
vi.mock("firebase-functions", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("firebase-functions/v2/scheduler", () => ({ onSchedule: (_options: unknown, run: unknown) => run }));
vi.mock("firebase-admin/firestore", () => ({ getFirestore: () => ({ collection: (name: string) => {
  const query = { where: () => query, limit: () => query, get: async () => ({ empty: !state.rows[name] }) };
  return query;
} }) }));
vi.mock("google-auth-library", () => ({ GoogleAuth: class { async getIdTokenClient() { return { request: async ({ data }: { data: { action: string } }) => {
  state.calls.push(data.action);
  if (state.fails === data.action) throw new Error("panne");
  return { data: {} };
} }; } } }));
import { allocationMaintenanceEvery10Minutes } from "./allocationMaintenance.js";

const run = allocationMaintenanceEvery10Minutes as unknown as () => Promise<void>;
const MONEY = "fee-allocation-maintenance", REMINDER = "first-course-reminders";

describe("programme de 10 minutes", () => {
  beforeEach(() => { state.rows = { feeAllocationPending: true, timetables: true }; state.calls = []; state.fails = ""; process.env.GCLOUD_PROJECT = "acadea-staging"; });
  it("lance la répartition et le rappel, une fois chacun", async () => {
    await run();
    expect([...state.calls].sort()).toEqual([MONEY, REMINDER]);
  });
  it("aucun paiement en attente : le rappel part quand même ; aucun horaire publié : la répartition seule", async () => {
    state.rows = { timetables: true };
    await run();
    expect(state.calls).toEqual([REMINDER]);
    state.rows = { feeAllocationPending: true }; state.calls = [];
    await run();
    expect(state.calls).toEqual([MONEY]);
  });
  it("rappel en panne : la répartition se termine sans erreur", async () => {
    state.fails = REMINDER;
    await expect(run()).resolves.toBeUndefined();
    expect(state.calls).toContain(MONEY);
  });
  it("répartition en panne : le rappel part, et l'erreur reste signalée pour le nouvel essai, comme avant", async () => {
    state.fails = MONEY;
    await expect(run()).rejects.toThrow("panne");
    expect(state.calls).toContain(REMINDER);
  });
});
