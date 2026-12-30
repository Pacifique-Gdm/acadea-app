// « 31 et 16, rattrapage » (26/12/2026) : les minutes ajoutées ne lancent QUE le rappel des enseignants ; le reste passe comme avant.
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ schedule: "", reads: [] as string[], calls: [] as { action: string; extra?: boolean }[], fails: false }));
vi.mock("firebase-functions", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("firebase-functions/v2/scheduler", () => ({ onSchedule: (options: { schedule: string }, run: unknown) => { if (options.schedule.endsWith("* * * *")) state.schedule = options.schedule; return run; } }));
vi.mock("firebase-admin/firestore", () => ({ getFirestore: () => ({ collection: (name: string) => {
  const query = { where: () => query, limit: () => query, get: async () => { state.reads.push(name); return { empty: false }; } };
  return query;
} }) }));
vi.mock("google-auth-library", () => ({ GoogleAuth: class { async getIdTokenClient() { return { request: async ({ data }: { data: { action: string } }) => { state.calls.push(data); if (state.fails) throw new Error("panne"); return { data: {} }; } }; } } }));
import { allocationMaintenanceEvery10Minutes } from "./allocationMaintenance.js";

const run = allocationMaintenanceEvery10Minutes as unknown as (event?: { scheduleTime?: string }) => Promise<void>;
const at = (hour: number, minute: number) => ({ scheduleTime: new Date(Date.UTC(2026, 11, 15, hour, minute)).toISOString() });
const minutes = () => state.schedule.split(" ")[0]!.split(",").map(Number);
const count = (action: string) => state.calls.filter((call) => call.action === action).length;

describe("programme de 10 minutes, avec les minutes ajoutées", () => {
  beforeEach(() => { state.reads = []; state.calls = []; state.fails = false; process.env.GCLOUD_PROJECT = "acadea-staging"; });
  it("passe toutes les 10 minutes, plus les minutes en 4 et 9, à toute heure", () => {
    expect(state.schedule).toMatch(/^[\d,]+ \* \* \* \*$/);
    expect(minutes()).toEqual(Array.from({ length: 60 }, (_, minute) => minute).filter((minute) => [0, 4, 9].includes(minute % 10)));
  });
  it("une journée : la répartition et les présences 144 fois, comme avant ; le rappel 432 fois", async () => {
    for (let hour = 0; hour < 24; hour += 1) for (const minute of minutes()) await run(at(hour, minute));
    expect([count("fee-allocation-maintenance"), count("presence-rounds"), count("first-course-reminders")]).toEqual([144, 144, 432]);
    expect([true, false].map((extra) => state.calls.filter((call) => call.extra === extra).length)).toEqual([288, 144]);
  });
  it("minute ajoutée : une seule lecture, un seul appel ; en panne, le reste n'est pas lancé", async () => {
    state.fails = true;
    await expect(run(at(6, 59))).resolves.toBeUndefined();
    expect([state.reads, state.calls]).toEqual([["timetables"], [{ action: "first-course-reminders", extra: true }]]);
  });
  it("sans heure de passage connue : le travail complet, comme avant", async () => {
    await run();
    expect(state.calls.map((call) => call.action).sort()).toEqual(["fee-allocation-maintenance", "first-course-reminders", "presence-rounds", "staff-meeting-reminders"]);
    expect(state.calls.some((call) => "extra" in call)).toBe(false);
  });
});
