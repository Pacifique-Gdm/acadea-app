// Présence manuelle du personnel (Pacifique, 25/12/2026) : école connectée, jour, statut, motif ; ni heure ni retard.
import { describe, expect, it } from "vitest";
import { readBiometricOverview } from "./biometricSync.js";
import { recordStaffManualAttendance, staffAttendanceId } from "./staffManualAttendance.js";

type Row = Record<string, unknown>;
const NOW = Date.parse("2026-12-15T15:30:00Z"); // 16 h 30 à Kinshasa : fin des cours

function fakeDb(seed: Record<string, Row>) {
  const rows = new Map(Object.entries(seed));
  const snap = (path: string) => ({ exists: rows.has(path), id: path.split("/").pop(), ref: { path }, data: () => rows.get(path) });
  const doc = (path: string) => ({ path, get: async () => snap(path) });
  const query = (name: string, filters: [string, unknown][]) => ({
    where: (field: string, _op: string, value: unknown) => query(name, [...filters, [field, value]]),
    limit: () => query(name, filters),
    get: async () => ({ docs: [...rows.keys()].filter((key) => key.startsWith(`${name}/`) && filters.every(([field, value]) => rows.get(key)?.[field] === value)).map(snap) }),
    doc: () => doc(`${name}/auto-${rows.size}`),
  });
  const write = (ref: { path: string }, data: Row) => { rows.set(ref.path, data); };
  return { rows, db: { doc, collection: (name: string) => query(name, []), runTransaction: (run: (t: unknown) => unknown) => run({ get: async (ref: { path: string }) => snap(ref.path), set: write, create: write }) } };
}

const seed = (extra: Record<string, Row> = {}): Record<string, Row> => ({
  "schools/a": { status: "active", timeZone: "Africa/Kinshasa", activeSchoolYearId: "y" },
  "schools/b": { status: "active", timeZone: "Africa/Kinshasa" },
  "users/admin": { role: "school_admin", schoolId: "a", name: "Admin Fictif" }, "users/sec": { role: "secretary", schoolId: "a", name: "Secrétaire Fictif" },
  "users/dd": { role: "discipline_director", schoolId: "a", name: "Directeur Fictif" }, "users/caisse": { role: "cashier", schoolId: "a", name: "Caissier Fictif" },
  "users/prof1": { role: "teacher", schoolId: "a", name: "Prof Un" }, "users/prof2": { role: "teacher", schoolId: "a", name: "Prof Deux" },
  "users/profb": { role: "teacher", schoolId: "b", name: "Prof Autre École" },
  "biometricPassages/vrai": { schoolId: "a", terminalId: "t", localDate: "2026-12-10", receivedAt: "2026-12-10T06:00:00Z" }, // un vrai passage (T1)
  "biometricTerminals/t": { schoolId: "a", status: "active", lastSyncAt: "2026-12-14T06:00:00Z", firstSync: { schoolId: "a", at: "2026-12-10T06:00:00Z" } },
  "biometricTerminalKeys/k": { schoolId: "a", terminalId: "t", status: "active" },
  ...extra,
});
const caller = (uid: string, role: string, schoolId = "a") => ({ uid, role, schoolId, name: uid });
const admin = caller("admin", "school_admin");
const body = (patch: Row = {}) => ({ schoolId: "a", date: "2026-12-15", status: "present", reason: "terminal en panne", personIds: ["prof1"], ...patch });
const save = (db: unknown, who = admin, patch: Row = {}) => recordStaffManualAttendance({ db, caller: who, body: body(patch), nowMs: NOW } as never);

describe("Présence manuelle du personnel", () => {
  it("enregistre en fin de journée : statut choisi, motif, qui et quand ; ni heure d'arrivée ni retard", async () => {
    const { db, rows } = fakeDb(seed());
    await expect(save(db, admin, { personIds: ["prof1", "caisse"] })).resolves.toEqual({ created: 2, existing: 0 });
    const row = rows.get(`staffAttendance/${staffAttendanceId("a", "2026-12-15", "prof1")}`)!;
    expect(row).toEqual({ id: "a__2026-12-15__prof1", schoolId: "a", date: "2026-12-15", personType: "teacher", personId: "prof1", status: "present", reason: "terminal en panne",
      source: "manual", recordedAt: "2026-12-15T15:30:00.000Z", recordedBy: "admin", recordedByRole: "school_admin", recordedByName: "admin" });
    expect([...rows.values()].filter((item) => item.eventType === "staff_attendance.manual")).toHaveLength(1);
  });
  it("Administrateur et Secrétaire seulement, dans leur école seulement", async () => {
    const { db, rows } = fakeDb(seed());
    await expect(save(db, caller("sec", "secretary"))).resolves.toMatchObject({ created: 1 });
    for (const who of [caller("dd", "discipline_director"), caller("caisse", "cashier"), caller("prof2", "teacher"), caller("x", "super_admin"), caller("admin", "school_admin", "b")]) await expect(save(db, who)).rejects.toMatchObject({ statusCode: 403 });
    await expect(save(db, admin, { personIds: ["profb"] })).rejects.toMatchObject({ statusCode: 404 });
    expect([...rows.keys()].filter((key) => key.startsWith("staffAttendance/"))).toHaveLength(1);
  });
  it("école sans terminal connecté, ou jour d'avant le premier envoi : refusé", async () => {
    const without = Object.fromEntries(Object.entries(seed()).filter(([path]) => path !== "biometricTerminalKeys/k"));
    await expect(save(fakeDb(without).db)).rejects.toMatchObject({ statusCode: 409 });
    await expect(save(fakeDb(seed()).db, admin, { date: "2026-12-09" })).rejects.toMatchObject({ statusCode: 409 });
    await expect(save(fakeDb(seed()).db, admin, { date: "2026-12-10" })).resolves.toMatchObject({ created: 1 });
  });
  it("refuse un retard, un motif vide, un jour futur ou inventé, et une liste vide", async () => {
    const { db, rows } = fakeDb(seed());
    for (const patch of [{ status: "late" }, { status: "excused" }, { reason: "   " }, { reason: undefined }, { reason: "x".repeat(121) }, { date: "2026-12-16" }, { date: "2026-02-31" }, { personIds: [] }, { personIds: ["../users"] }]) await expect(save(db, admin, patch), JSON.stringify(patch)).rejects.toMatchObject({ statusCode: 400 });
    expect([...rows.keys()].some((key) => key.startsWith("staffAttendance/"))).toBe(false);
  });
  it("a le dernier mot : possible malgré un passage du terminal (jamais effacé), et jamais changée ensuite", async () => {
    const passage = (personId: string, extra: Row) => ({ schoolId: "a", localDate: "2026-12-15", personType: "teacher", personId, ...extra });
    const { db, rows } = fakeDb(seed({ "biometricPassages/p1": passage("prof1", { outcome: "late" }), "biometricPassages/p2": passage("prof2", { outcome: "to_check" }) }));
    await expect(save(db, admin, { personIds: ["prof1", "prof2"] })).resolves.toEqual({ created: 2, existing: 0 });
    expect(rows.get("biometricPassages/p1")).toMatchObject({ outcome: "late" });
    await expect(save(db, admin, { personIds: ["prof2"], status: "absent", reason: "malade" })).resolves.toEqual({ created: 0, existing: 1 });
    expect(rows.get("staffAttendance/a__2026-12-15__prof2")).toMatchObject({ status: "present", reason: "terminal en panne" });
  });
  it("la Fiche de présence la reçoit ; le Directeur de discipline jamais", async () => {
    const { db } = fakeDb(seed());
    await save(db);
    const read = (who: unknown) => readBiometricOverview({ db, caller: who, body: { schoolId: "a", date: "2026-12-15" } } as never) as Promise<{ manual: Row[] }>;
    expect((await read(admin)).manual).toEqual([{ personType: "teacher", personId: "prof1", status: "present", reason: "terminal en panne", recordedAt: "2026-12-15T15:30:00.000Z", recordedByName: "admin" }]);
    expect((await read(caller("dd", "discipline_director"))).manual).toEqual([]);
  });
});
