// Règle de Pacifique (02/01/2027) : aucune heure d'arrivée pour une classe (ni classe, ni section, ni vacation, ni règle générale) =
// AUCUNE notification pour elle : ni retard, ni départ anticipé, ni verdict, ni message aux parents. Seul le rappel au Directeur de
// discipline part. Un essai par notification : la même école AVEC une heure prouve que le message partirait.
import { describe, expect, it } from "vitest";
import { enrollmentId, hashTerminalKey, receiveTerminalPassages } from "./biometricSync.js";
import { recordManualDeparture } from "./manualDeparture.js";
import { runPresenceRound } from "./presenceRound.js";

type Row = Record<string, unknown>;
const DAY = "2026-12-15", at = (time: string) => Date.parse(`${DAY}T${time}:00+01:00`); // mardi, Kinshasa (UTC+1)
function fakeDb(rows: Map<string, Row>) {
  const snap = (path: string) => ({ exists: rows.has(path), id: path.split("/").pop(), ref: { path }, data: () => structuredClone(rows.get(path)) });
  const write = (path: string, data: Row, merge?: boolean) => { rows.set(path, structuredClone(merge ? { ...rows.get(path), ...data } : data)); };
  const doc = (path: string) => ({ path, id: path.split("/").pop(), get: async () => snap(path), set: async (data: Row, options?: { merge?: boolean }) => write(path, data, options?.merge), update: async (data: Row) => write(path, data, true),
    create: async (data: Row) => { if (rows.has(path)) throw Object.assign(new Error("exists"), { code: 6 }); write(path, data); } });
  type Filter = [string, string, unknown];
  const query = (name: string, filters: Filter[] = []): Row => ({ where: (...filter: Filter) => query(name, [...filters, filter]), limit: () => query(name, filters), orderBy: () => query(name, filters), select: () => query(name, filters),
    doc: (id: string) => doc(`${name}/${id}`),
    get: async () => { const docs = [...rows].filter(([key, row]) => key.startsWith(`${name}/`) && filters.every(([field, sign, value]) => sign === "==" ? row[field] === value : sign === "in" ? (value as unknown[]).includes(row[field]) : sign === "array-contains" ? (row[field] as unknown[] | undefined)?.includes(value) : sign === ">=" ? String(row[field]) >= String(value) : sign === "<=" ? String(row[field]) <= String(value) : false)).map(([key]) => snap(key)); return { docs, empty: !docs.length, size: docs.length }; } });
  const writer = { set: (ref: { path: string }, data: Row, options?: { merge?: boolean }) => write(ref.path, data, options?.merge), update: (ref: { path: string }, data: Row) => write(ref.path, data, true), create: (ref: { path: string }, data: Row) => write(ref.path, data), delete: (ref: { path: string }) => { rows.delete(ref.path); } };
  return { doc, collection: (name: string) => query(name), batch: () => ({ ...writer, commit: async () => undefined }), getAll: async (...refs: { path: string }[]) => refs.map((ref) => snap(ref.path)),
    runTransaction: async (work: (transaction: unknown) => unknown) => work({ ...writer, get: async (ref: { path?: string; get: () => Promise<unknown> }) => ref.get() }) };
}
const year = { schoolId: "a", schoolYearId: "y" }, SETTINGS = "attendanceSettings/attendance-settings__a__y";
const WITHOUT = "1ère Primaire", WITH = "2ème Primaire";
const NUMBERS: Record<string, string> = { mireille: "11", david: "12" };
/** Deux classes, mêmes heures de cours CONNUES ; Mireille en 1ère, David en 2ème. */
function school(settings: Row, extra: Record<string, Row> = {}) {
  const pupil = (id: string, prenom: string, className: string) => ({
    [`students/${id}`]: { ...year, nom: "FICTIF", prenom, sexe: "F", className, section: "Primaire", status: "ACTIVE", parentId: `p-${id}` }, [`parents/p-${id}`]: { schoolId: "a", studentIds: [id] },
    [`users/parent-${id}`]: { role: "parent", schoolId: "a", parentId: `p-${id}`, status: "active" }, [`biometricPersonNumbers/a__${NUMBERS[id]}`]: { schoolId: "a", number: NUMBERS[id], personType: "student", personId: id },
    [`biometricPersonNumbers/${enrollmentId("a", "student", id)}`]: { schoolId: "a", number: NUMBERS[id], personType: "student", personId: id, firstCardAt: "2026-12-01T06:00:00.000Z" } });
  const period = (startTime: string, endTime: string, type = "course") => ({ ...year, startTime, endTime, type, active: true, vacation: "morning", dayScope: "weekdays" });
  const rows = new Map<string, Row>(Object.entries({
    "schools/a": { status: "active", name: "C.S Fictif", timeZone: "Africa/Kinshasa", activeSchoolYearId: "y", educationLevels: ["Primaire"] },
    "users/dd": { role: "discipline_director", schoolId: "a", sectionIds: ["Primaire"], name: "Directeur" }, "users/dd2": { role: "discipline_director", schoolId: "a", sectionIds: ["Primaire"], name: "Second" },
    "classes/1": { ...year, name: WITHOUT, section: "Primaire", vacation: "morning" }, "classes/2": { ...year, name: WITH, section: "Primaire", vacation: "morning" },
    "schedulePeriods/m": period("07:30", "12:30"), "schedulePeriods/r": period("09:40", "10:00", "recess"), [SETTINGS]: { ...year, ...settings },
    ...pupil("mireille", "Mireille", WITHOUT), ...pupil("david", "David", WITH),
    "biometricTerminals/t": { schoolId: "a", serialNumber: "SN-A-001", status: "connected", lastSyncAt: "2026-12-15T06:00:00Z", firstSync: { schoolId: "a", at: "2026-12-10T06:00:00Z", sure: true } },
    "biometricTerminalKeys/t": { schoolId: "a", terminalId: "t", status: "active", keyHash: hashTerminalKey("cle-d-essai") },
    "biometricPassages/ancien": { schoolId: "a", terminalId: "t", receivedAt: "2026-12-10T06:00:00Z" },
    "biometricTerminalCoverage/presence-round__a": { schoolId: "a", since: "2026-12-10", days: {} }, ...extra } as Record<string, Row>));
  const db = fakeDb(rows);
  const round = (time: string, { state = "ok", until = time, force = null as string | null } = {}) => {
    rows.set("biometricTerminalCoverage/t", { terminalId: "t", schoolId: "a", covered: [{ from: "2026-12-10T06:00:00.000Z", to: new Date(at(until)).toISOString() }], unreachable: [], state, stateAt: new Date(at(time)).toISOString(), ...(state === "unreachable" ? { downSince: new Date(at(time) - 50 * 60_000).toISOString() } : {}) });
    return runPresenceRound({ db, schoolId: "a", nowMs: at(time), force } as never);
  };
  const send = (list: [string, string][], now: string) => receiveTerminalPassages({ db, key: "cle-d-essai", nowMs: at(now), rateLimit: async () => undefined, body: { terminalSerial: "SN-A-001", passages: list.map(([id, time]) => { const moment = `${DAY}T${time}:00+01:00`;
    return { idempotencyKey: `essai:${id}${DAY}${time.replace(":", "")}`, terminalSerial: "SN-A-001", employeeNo: NUMBERS[id], eventTime: moment, eventTimeUtc: new Date(moment).toISOString(), terminalTime: moment, verification: "fingerprint", clockDriftSeconds: 0 }; }) } } as never);
  const leave = (personIds: string[]) => recordManualDeparture({ db, caller: { uid: "dd", role: "discipline_director", schoolId: "a", name: "dd" }, body: { schoolId: "a", date: DAY, personIds, time: "10:40", reason: "Malade" }, nowMs: at("10:45") } as never);
  const noted = (id: string, status: string) => { rows.set(`attendance/attendance__a__y__${id}__${DAY}`, { ...year, studentId: id, attendanceDate: DAY, status, source: "manual", recordedAt: new Date(at("08:00")).toISOString() }); };
  /** Messages d'un sujet qui parlent de Mireille ou de sa classe (1ère), de David ou de la sienne (2ème), pour n'importe quelle personne. */
  const notes = (event: string) => [...rows].filter(([key, row]) => key.startsWith("notifications/") && row.event === event).map(([, row]) => row);
  const about = (event: string) => { const text = JSON.stringify(notes(event)); return { mireille: /mireille|1ère Primaire/i.test(text), david: /david|2ème Primaire/i.test(text) }; };
  return { rows, round, send, leave, noted, notes, about };
}
/** Seule la 2ème a une heure ; puis les quatre niveaux qui suffisent à la 1ère. */
const ONLY_SECOND = { classLateAfter: { [WITH]: "07:30" } }, GENERAL = { defaultLateAfter: "07:30" };
const ARRIVED: [string, string][] = [["mireille", "07:20"], ["david", "07:20"]];
const SILENT = { mireille: false, david: true }, BOTH = { mireille: true, david: true };
const both = async (play: (settings: Row) => Promise<unknown>) => ({ without: await play(ONLY_SECOND), general: await play(GENERAL) });

describe("classe sans heure d'arrivée, heures de cours connues : aucune notification", () => {
  it("verdict et message aux parents : rien pour la 1ère, la 2ème est prévenue", async () => {
    expect(await both(async (settings) => { const { send, round, about } = school(settings); await send(ARRIVED, "07:25"); await round("11:50"); return about("attendance_verdict"); })).toEqual({ without: SILENT, general: BOTH });
  });
  it("présence notée à la main, avant puis après l'heure du verdict : aucun message ni correction au parent de la 1ère", async () => {
    expect(await both(async (settings) => {
      const { round, noted, notes } = school(settings);
      noted("mireille", "present"); await round("11:50"); noted("mireille", "absent"); await round("12:00", { force: DAY });
      return notes("attendance_verdict").filter((row) => row.recipientUserId === "parent-mireille").length;
    })).toEqual({ without: 0, general: 2 });
  });
  it("liste après la récréation : la 1ère n'y est pas", async () => {
    expect(await both(async (settings) => { const { round, about } = school(settings); await round("10:00"); return about("roll_call_list"); })).toEqual({ without: SILENT, general: BOTH });
  });
  it("relance « Présence manuelle à faire » après une panne : la 1ère n'y est pas", async () => {
    expect(await both(async (settings) => { const { round, about } = school(settings); await round("11:50", { state: "unreachable", until: "07:00" }); return about("roll_call_reminder"); })).toEqual({ without: SILENT, general: BOTH });
  });
  it("retard : un passage à 9 h n'est jamais « en retard », aucun message", async () => {
    expect(await both(async (settings) => { const { send, about } = school(settings); await send([["mireille", "09:00"], ["david", "09:00"]], "09:01"); return about("student_late"); })).toEqual({ without: SILENT, general: BOTH });
  });
  it("départ anticipé vu par le terminal : ni parent, ni Directeur de discipline", async () => {
    expect(await both(async (settings) => { const { send, about } = school(settings); await send([["mireille", "07:20"], ["david", "07:20"]], "07:25"); await send([["mireille", "10:40"], ["david", "10:40"]], "10:41"); return about("student_early_departure"); })).toEqual({ without: SILENT, general: BOTH });
  });
  it("départ anticipé noté à la main : gardé, mais aucun message", async () => {
    expect(await both(async (settings) => {
      const { send, leave, about, rows } = school(settings); await send([["mireille", "07:20"], ["david", "07:20"]], "07:25"); await leave(["mireille", "david"]);
      expect([...rows.values()].filter((row) => row.kind === "departure")).toHaveLength(2);
      return about("student_early_departure");
    })).toEqual({ without: SILENT, general: BOTH });
  });
  it("seul le rappel « Heure d'arrivée à régler » part : une fois par jour, au Directeur de discipline, pour la 1ère seulement", async () => {
    const { round, notes } = school(ONLY_SECOND);
    await round("08:00"); await round("08:10");
    expect(notes("arrival_time_missing").map((row) => [row.recipientUserId, row.body]).sort()).toEqual(["dd", "dd2"].map((id) => [id, `Aucune heure d'arrivée pour ${WITHOUT}. Réglez l'heure d'arrivée (ou la règle générale) dans Paramètres présence.`]));
  });
  it("aucune heure nulle part : toute la journée, aucun autre message que ce rappel", async () => {
    const { round, send, rows } = school({});
    await send([["mireille", "07:20"]], "07:25"); await round("08:00"); await round("10:00"); await send([["mireille", "10:40"]], "10:41"); await round("11:50"); await round("12:40");
    expect([...new Set([...rows].filter(([key]) => key.startsWith("notifications/")).map(([, row]) => row.event))]).toEqual(["arrival_time_missing"]);
  });
  it("la classe, la section, la vacation ou la règle générale suffit : le verdict part, aucun rappel", async () => {
    const week = Object.fromEntries(["monday", "tuesday", "wednesday", "thursday", "friday"].map((day) => [day, { lateAfter: "07:30" }]));
    for (const settings of [{ classSchedule: { [WITHOUT]: week, [WITH]: week } }, { sectionSchedule: { Primaire: week } }, { vacationSchedule: { morning: week } }, { defaultSchedule: week }]) {
      const { send, round, about, notes } = school(settings); await send(ARRIVED, "07:25"); await round("08:00"); await round("11:50");
      expect(about("attendance_verdict"), JSON.stringify(Object.keys(settings))).toEqual(BOTH); expect(notes("arrival_time_missing")).toEqual([]);
    }
  });
});
