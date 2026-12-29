// F2 : rappels des réunions dans le programme de 10 minutes. Ils ne gênent ni la répartition des frais, ni les autres rappels.
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ rows: {} as Record<string, boolean>, calls: [] as string[], limits: [] as string[], fails: "" }));
vi.mock("firebase-functions", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("firebase-functions/v2/scheduler", () => ({ onSchedule: (_options: unknown, run: unknown) => run }));
vi.mock("firebase-admin/firestore", () => ({ getFirestore: () => ({ collection: (name: string) => {
  let asked = "";
  const query = { where: (field: string) => { asked = field; return query; }, limit: (count: number) => { state.limits.push(`${name} ${count}`); return query; }, get: async () => ({ empty: !(state.rows[name] || state.rows[`${name}.${asked}`]) }) };
  return query;
} }) }));
vi.mock("google-auth-library", () => ({ GoogleAuth: class { async getIdTokenClient() { return { request: async ({ data }: { data: { action: string } }) => {
  state.calls.push(data.action);
  if (state.fails === data.action) throw new Error("panne");
  return { data: {} };
} }; } } }));
import { allocationMaintenanceEvery10Minutes } from "./allocationMaintenance.js";

const run = allocationMaintenanceEvery10Minutes as unknown as () => Promise<void>;
const MEETINGS = "staff-meeting-reminders";
describe("rappels des réunions, toutes les 10 minutes", () => {
  beforeEach(() => { state.rows = {}; state.calls = []; state.limits = []; state.fails = ""; process.env.GCLOUD_PROJECT = "acadea-staging"; });
  it("partent si une réunion est proche ou si un message de la nuit attend, même sans horaire publié ; sinon rien", async () => {
    await run();
    expect(state.calls).toEqual([]);
    for (const field of ["date", "hasWaiting"]) { state.rows = { [`staffMeetings.${field}`]: true }; state.calls = []; await run(); expect(state.calls).toEqual([MEETINGS]); }
  });
  it("aucune réunion : deux petites lectures d'une ligne pour toutes les écoles, et aucun appel du serveur", async () => {
    await run();
    expect(state.limits.filter((read) => read.startsWith("staffMeetings"))).toEqual(["staffMeetings 1", "staffMeetings 1"]);
    expect(state.calls).toEqual([]);
  });
  it("en panne : le reste se termine sans erreur", async () => {
    state.rows = { feeAllocationPending: true, timetables: true, biometricTerminals: true, staffMeetings: true }; state.fails = MEETINGS;
    await expect(run()).resolves.toBeUndefined();
    expect([...state.calls].sort()).toEqual(["fee-allocation-maintenance", "first-course-reminders", "presence-rounds", MEETINGS]);
  });
  it("les minutes ajoutées (4 et 9) ne les lancent pas", async () => {
    state.rows = { staffMeetings: true };
    await (run as unknown as (event: { scheduleTime: string }) => Promise<void>)({ scheduleTime: "2026-12-16T17:04:00Z" });
    expect(state.calls).toEqual([]);
  });
});
