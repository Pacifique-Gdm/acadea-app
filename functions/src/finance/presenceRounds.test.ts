// Tour des présences dans le programme de 10 minutes (26/12/2026) : il ne gêne ni la répartition des frais, ni le rappel des enseignants.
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
describe("tour des présences, toutes les 10 minutes", () => {
  beforeEach(() => { state.rows = { feeAllocationPending: true, timetables: true, biometricTerminals: true }; state.calls = []; state.fails = ""; process.env.GCLOUD_PROJECT = "acadea-staging"; });
  it("part une fois, même sans horaire publié ; aucun terminal : il ne part pas", async () => {
    state.rows = { biometricTerminals: true };
    await run();
    expect(state.calls).toEqual(["presence-rounds"]);
    state.rows = {}; state.calls = [];
    await run();
    expect(state.calls).toEqual([]);
  });
  it("en panne : la répartition et le rappel se terminent sans erreur", async () => {
    state.fails = "presence-rounds";
    await expect(run()).resolves.toBeUndefined();
    expect([...state.calls].sort()).toEqual(["fee-allocation-maintenance", "first-course-reminders", "presence-rounds"]);
  });
});
