// 24/12/2026 (Pacifique) : « pas de terminal connecté = aucune absence », et rien avant le jour du premier envoi.
import { describe, expect, it } from "vitest";
import { absenceCountedOn, firstSyncOf, readAttendanceConnection, shownAttendanceRecord } from "./attendanceConnection.js";
import { computePrefectDashboard } from "./prefectDashboard.js";
import { syncOfflineAttendance } from "./offlineAttendance.js";

type Row = Record<string, unknown>;
function memoryDb(seed: Record<string, Row>) {
  const rows = new Map(Object.entries(seed));
  const snap = (path: string) => ({ exists: rows.has(path), id: path.split("/")[1], data: () => rows.get(path) });
  const query = (name: string, filters: Array<[string, unknown]>): unknown => ({
    where: (field: string, _op: string, value: unknown) => query(name, [...filters, [field, value]]),
    limit: () => query(name, filters),
    get: async () => ({ docs: [...rows].filter(([path, row]) => path.startsWith(`${name}/`) && filters.every(([field, value]) => row[field] === value)).map(([path]) => snap(path)) }),
  });
  return { doc: (path: string) => ({ path, get: async () => snap(path) }), collection: (name: string) => query(name, []),
    runTransaction: async () => { throw new Error("écriture tentée"); } } as never;
}
const terminal = { schoolId: "s", status: "connected", lastSyncAt: "2026-12-20T08:00:00.000Z", firstSync: { schoolId: "s", at: "2026-12-14T23:30:00.000Z" } };
const key = { schoolId: "s", terminalId: "t", status: "active" };
const read = (seed: Record<string, Row>) => readAttendanceConnection({ db: memoryDb(seed), schoolId: "s", timeZone: "Africa/Kinshasa" });
const passage = { terminalId: "t", schoolId: "s", receivedAt: "2026-12-14T23:30:00.000Z" };
const none = { connected: false, since: null };

describe("école connectée à un terminal", () => {
  it("connectée : terminal actif, clé active, au moins un envoi ; jour du premier envoi à l'heure de l'école", async () => {
    expect(await read({ "biometricTerminals/t": terminal, "biometricTerminalKeys/t": key, "biometricPassages/p": passage })).toEqual({ connected: true, since: "2026-12-15" });
  });
  it("T1 : premier envoi déjà noté par un message d'état, sans aucun VRAI passage de cette école : pas connectée", async () => {
    const noted = { "biometricTerminals/t": terminal, "biometricTerminalKeys/t": key };
    expect(await read(noted)).toEqual(none);
    expect(await read({ ...noted, "biometricPassages/p": { ...passage, schoolId: "autre" } })).toEqual(none);
    expect(await read({ ...noted, "biometricPassages/p": { ...passage, terminalId: "autre" } })).toEqual(none);
  });
  it("non connectée : aucun terminal, aucune clé, clé révoquée, terminal désactivé ou remplacé, aucun envoi, autre école", async () => {
    expect(await read({})).toEqual(none);
    expect(await read({ "biometricPassages/p": passage, "biometricTerminals/t": terminal })).toEqual(none);
    expect(await read({ "biometricPassages/p": passage, "biometricTerminals/t": terminal, "biometricTerminalKeys/t": { ...key, status: "revoked" } })).toEqual(none);
    expect(await read({ "biometricPassages/p": passage, "biometricTerminals/t": { ...terminal, status: "disabled" }, "biometricTerminalKeys/t": key })).toEqual(none);
    expect(await read({ "biometricPassages/p": passage, "biometricTerminals/t": { ...terminal, replacedByTerminalId: "x" }, "biometricTerminalKeys/t": key })).toEqual(none);
    expect(await read({ "biometricPassages/p": passage, "biometricTerminals/t": { schoolId: "s", status: "unconfigured" }, "biometricTerminalKeys/t": key })).toEqual(none);
    expect(await read({ "biometricPassages/p": passage, "biometricTerminals/t": { ...terminal, schoolId: "autre" }, "biometricTerminalKeys/t": { ...key, schoolId: "autre" } })).toEqual(none);
  });
  it("terminal venu d'une autre école : ses anciens envois ne comptent pas", async () => {
    expect(await read({ "biometricTerminals/t": { ...terminal, firstSync: { schoolId: "autre", at: "2026-12-01T08:00:00.000Z" } }, "biometricTerminalKeys/t": key,
      "biometricPassages/p": { terminalId: "t", schoolId: "autre", receivedAt: "2026-12-01T08:00:00.000Z" } })).toEqual(none);
  });
  it("26/12/2026 : seul un passage à l'heure sûre active l'école, à partir du jour de ce passage", async () => {
    const old = { schoolId: "s", status: "connected", lastSyncAt: "2026-12-20T08:00:00.000Z" }, later = { ...passage, receivedAt: "2026-12-18T08:00:00.000Z", flags: [] };
    // Sans note, ou note ancienne écrite par le passage douteux : même réponse.
    for (const item of [old, terminal]) for (const flag of ["clock_unreliable", "clock_drift", "future_time"]) {
      const doubtful = { "biometricTerminals/t": item, "biometricTerminalKeys/t": key, "biometricPassages/p": { ...passage, flags: [flag] } };
      expect(await read(doubtful), flag).toEqual(none);
      expect(await read({ ...doubtful, "biometricPassages/q": later }), flag).toEqual({ connected: true, since: "2026-12-18" });
    }
    // Déjà active par un vrai passage : un passage douteux du même envoi, ou plus tard, ne change rien.
    expect(await read({ "biometricTerminals/t": terminal, "biometricTerminalKeys/t": key, "biometricPassages/p": passage, "biometricPassages/q": { ...passage, flags: ["clock_unreliable"] }, "biometricPassages/r": { ...later, flags: ["future_time"] } })).toEqual({ connected: true, since: "2026-12-15" });
  });
  it("note vérifiée : aucune lecture de passages, active ou non", async () => {
    for (const at of [null, "2026-12-14T23:30:00.000Z"]) {
      const db = { collection: () => { throw new Error("lecture inutile"); } };
      expect(await firstSyncOf(db, { id: "t", schoolId: "s", lastSyncAt: "2026-12-20T08:00:00.000Z", firstSync: { schoolId: "s", at, sure: true } })).toBe(at);
    }
  });
  it("ancien terminal sans note du premier envoi : lu sur ses passages ; un terminal remplacé garde l'historique", async () => {
    const old = { schoolId: "s", status: "connected", lastSyncAt: "2026-12-20T08:00:00.000Z" };
    expect(await read({ "biometricTerminals/t": old, "biometricTerminalKeys/t": key,
      "biometricPassages/b": { terminalId: "t", schoolId: "s", receivedAt: "2026-12-18T08:00:00.000Z" }, "biometricPassages/a": { terminalId: "t", schoolId: "s", receivedAt: "2026-12-17T08:00:00.000Z" } })).toEqual({ connected: true, since: "2026-12-17" });
    expect(await read({ "biometricTerminals/t": terminal, "biometricTerminalKeys/t": key, "biometricPassages/p": passage, "biometricPassages/ancien": { ...passage, terminalId: "ancien", receivedAt: "2026-12-02T08:00:00.000Z" },
      "biometricTerminals/ancien": { ...terminal, replacedByTerminalId: "t", firstSync: { schoolId: "s", at: "2026-12-02T08:00:00.000Z" } } })).toEqual({ connected: true, since: "2026-12-02" });
  });
});

describe("aucune absence sans terminal connecté", () => {
  const on = { connected: true, since: "2026-12-15" };
  it("un jour ne compte qu'à partir du premier envoi ; connexion inconnue = jamais", () => {
    expect([absenceCountedOn(on, "2026-12-14"), absenceCountedOn(on, "2026-12-15"), absenceCountedOn(none, "2026-12-15"), absenceCountedOn(undefined, "2026-12-15")]).toEqual([false, true, false, false]);
  });
  it("présence enregistrée : « absent » et « excusé » cachés un jour non compté ; présent et en retard gardés", () => {
    const record = (status: string) => ({ status, attendanceDate: "2026-12-14" });
    for (const status of ["absent", "excused"]) for (const connection of [none, on, undefined]) expect(shownAttendanceRecord(record(status), connection)).toBeUndefined();
    for (const status of ["present", "late"]) expect(shownAttendanceRecord(record(status), none)).toEqual(record(status));
    expect(shownAttendanceRecord({ status: "absent", attendanceDate: "2026-12-16" }, on)?.status).toBe("absent");
  });
  it("Accueil du Préfet : aucune absence ni taux sans terminal connecté", () => {
    const input = { sections: ["Primaire"], today: "2026-12-16", students: [{ id: "e", section: "Primaire" }], attendance: [{ studentId: "e", attendanceDate: "2026-12-16", status: "absent" }], classes: [], subjects: [], assignments: [], configs: [], entries: [], teachers: [], requests: [] };
    expect(computePrefectDashboard(input as never).presence).toEqual({ recorded: 1, present: 0, absent: 0, rate: null });
    expect(computePrefectDashboard({ ...input, connection: on } as never).presence).toEqual({ recorded: 1, present: 0, absent: 1, rate: 0 });
  });
  it("brouillon hors connexion « absent » : refusé par le serveur, rien d'écrit, aucun parent prévenu", async () => {
    const body = { operationId: "7e791e6d-cf08-43b9-8dc4-3ca61f3e54ff", schoolId: "s", schoolYearId: "y", studentId: "e", attendanceDate: "2026-12-14", status: "absent", manualReason: "Essai", expectedAttendanceVersion: null };
    const caller = { uid: "d", role: "discipline_director", schoolId: "s" };
    await expect(syncOfflineAttendance({ db: memoryDb({}), caller, body } as never)).rejects.toMatchObject({ status: 409, code: "attendance-not-connected" });
    await expect(syncOfflineAttendance({ db: memoryDb({ "biometricTerminals/t": terminal, "biometricTerminalKeys/t": key }), caller, body } as never)).rejects.toMatchObject({ code: "attendance-not-connected" });
    await expect(syncOfflineAttendance({ db: memoryDb({}), caller, body: { ...body, status: "present" } } as never)).rejects.toThrow("écriture tentée");
  });
});
