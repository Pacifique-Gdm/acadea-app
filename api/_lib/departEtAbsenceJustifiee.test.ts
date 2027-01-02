// Cas croisés « Départ anticipé » (26/12/2026) et « Absence justifiée » (29/12/2026) : un élève arrivé puis parti tôt, un jour couvert par une
// absence validée, est présent avec un départ anticipé, jamais « justifié ». Données inventées.
import { describe, expect, it } from "vitest";
import { enrollmentId, hashTerminalKey, receiveTerminalPassages } from "./biometricSync.js";
import { cancelManualDeparture, readDepartures, recordManualDeparture } from "./manualDeparture.js";
import { runPresenceRound } from "./presenceRound.js";
import { readStudentAbsences, saveStudentAbsence } from "./studentAbsence.js";
import { readStudentPresence } from "./studentPresence.js";

type Row = Record<string, unknown>;
const DAY = "2026-12-15"; // mardi, Kinshasa (UTC+1)
const at = (time: string) => Date.parse(`${DAY}T${time}:00+01:00`);
const SECRETS = /cardiologue|Malade|Autre/;
function fakeDb(seed: Record<string, Row>) {
  const rows = new Map(Object.entries(structuredClone(seed)));
  let count = 0;
  const set = (ref: { path: string }, data: Row) => { rows.set(ref.path, structuredClone(data)); };
  const update = (ref: { path: string }, data: Row) => set(ref, { ...rows.get(ref.path), ...data });
  const create = (ref: { path: string }, data: Row) => { if (rows.has(ref.path)) throw Object.assign(new Error("existe déjà"), { code: 6 }); set(ref, data); };
  const doc = (path: string) => ({ path, id: path.split("/").pop(), get: async () => snap(path), set: async (data: Row) => set({ path }, data), update: async (data: Row) => update({ path }, data), create: async (data: Row) => create({ path }, data) });
  const snap = (path: string) => ({ exists: rows.has(path), id: path.split("/").pop(), ref: { path }, data: () => structuredClone(rows.get(path)) });
  const query = (name: string, filters: [string, unknown][]): Row => ({
    where: (field: string, op: string, value: unknown) => { if (op !== "==") throw new Error(`Comparaison à index : ${op}`); return query(name, [...filters, [field, value]]); },
    limit: () => query(name, filters), doc: (id = `auto-${++count}`) => doc(`${name}/${id}`),
    get: async () => { const docs = [...rows.keys()].filter((key) => key.startsWith(`${name}/`) && filters.every(([field, value]) => rows.get(key)?.[field] === value)).map(snap); return { docs, empty: !docs.length, size: docs.length }; },
  });
  const write = { set, create, update };
  return { rows, db: { doc, collection: (name: string) => query(name, []), batch: () => ({ ...write, commit: async () => undefined }), runTransaction: (run: (transaction: unknown) => unknown) => run({ get: (ref: { get: () => unknown }) => ref.get(), ...write }) } };
}
const year = { schoolId: "a", schoolYearId: "y" }, CLASSE = "1ère année primaire";
const eleve = (id: string, parentId: string) => ({ [`students/${id}`]: { ...year, nom: "FICTIF", prenom: id, className: CLASSE, status: "ACTIVE", sexe: "F", parentId }, [`biometricPersonNumbers/${enrollmentId("a", "student", id)}`]: { schoolId: "a", personType: "student", personId: id, firstCardAt: "2026-12-01T06:00:00.000Z" } });
const passage = (id: string, personId: string, localTime: string) => ({ [`biometricPassages/${id}`]: { ...year, terminalId: "t", personType: "student", personId, localDate: DAY, localTime, occurredAt: `${DAY}T${localTime}`, receivedAt: `${DAY}T06:30:00Z`, outcome: "present", flags: [] } });
const fiche = (id: string, status: string, source: string) => ({ [`attendance/attendance__a__y__${id}__${DAY}`]: { ...year, studentId: id, attendanceDate: DAY, status, source, recordedAt: `${DAY}T06:30:00Z` } });
const validee = (id: string) => ({ [`staffAttendance/absence-${id}`]: { ...year, kind: "student_absence", studentId: id, studentName: id, className: CLASSE, from: DAY, to: DAY, fromMonth: DAY.slice(0, 7), status: "validated", reason: "other", detail: "Consultation chez le cardiologue", source: "parent", requestedAt: `${DAY}T05:00:00Z`, decidedAt: `${DAY}T05:30:00Z` } });
const base = (extra: Record<string, Row> = {}): Record<string, Row> => ({
  "schools/a": { status: "active", name: "C.S Fictif", timeZone: "Africa/Kinshasa", activeSchoolYearId: "y", educationLevels: ["Primaire"] },
  "users/dd": { role: "discipline_director", schoolId: "a", sectionIds: ["Primaire"], name: "Directeur Fictif", status: "active" }, "users/admin": { role: "school_admin", schoolId: "a", name: "Admin Fictif", status: "active" },
  "users/super": { role: "super_admin", status: "active" }, "users/u1": { role: "parent", schoolId: "a", parentId: "p1", status: "active" }, "parents/p1": { schoolId: "a", studentIds: ["mireille", "aline"] },
  "classes/p": { ...year, name: CLASSE, section: "Primaire", vacation: "morning" },
  "schedulePeriods/m": { ...year, startTime: "07:30", endTime: "12:30", type: "course", active: true, vacation: "morning", dayScope: "weekdays" },
  "attendanceSettings/attendance-settings__a__y": { ...year, defaultLateAfter: "07:30" },
  "biometricTerminals/t": { schoolId: "a", serialNumber: "SN-A-001", status: "connected", lastSyncAt: `${DAY}T11:00:00Z`, firstSync: { schoolId: "a", at: "2026-12-10T06:00:00Z", sure: true } },
  "biometricPersonNumbers/a__7": { schoolId: "a", number: "7", personType: "student", personId: "mireille" },
  "biometricTerminalKeys/t": { schoolId: "a", terminalId: "t", status: "active", keyHash: hashTerminalKey("cle-fictive") },
  "biometricTerminalCoverage/presence-round__a": { schoolId: "a", since: "2026-12-10", days: {} },
  "biometricTerminalCoverage/t": { terminalId: "t", schoolId: "a", covered: [{ from: "2026-12-10T06:00:00.000Z", to: new Date(at("12:00")).toISOString() }], unreachable: [], state: "ok", stateAt: new Date(at("12:00")).toISOString() },
  ...eleve("mireille", "p1"), ...eleve("aline", "p1"),
  // Mireille est venue malgré son absence validée ; Aline n'est pas là, avec la même absence validée.
  ...passage("1", "mireille", "07:20:00"), ...fiche("mireille", "present", "biometric"), ...validee("mireille"), ...validee("aline"), ...extra,
});
const who = (uid: string, role: string) => ({ uid, role, schoolId: "a", name: uid }), dd = who("dd", "discipline_director");
const body = { schoolId: "a", schoolYearId: "y", dates: [DAY] };
function ecole(extra: Record<string, Row> = {}) {
  const { rows, db } = fakeDb(base(extra));
  const semaine = async (nowMs = at("12:10")) => {
    const lue = await readStudentPresence({ db, caller: dd, body, nowMs } as never) as unknown as { groups: { students: string[]; days: Row }[] };
    return Object.fromEntries(lue.groups.flatMap((group) => group.students.map((id) => [id, group.days[DAY]])));
  };
  const departs = async (nowMs = at("12:10")) => ((await readDepartures({ db, caller: dd, body, nowMs } as never)) as { departures: Record<string, Record<string, Row[]>> }).departures[DAY] ?? {};
  const noter = (personIds: string[]) => recordManualDeparture({ db, caller: dd, body: { schoolId: "a", date: DAY, personIds, time: "10:40", reason: "Malade" }, nowMs: at("12:05") } as never) as Promise<Row>;
  const textes = () => [...rows].filter(([key]) => /^(notifications|auditLogs)\//.test(key)).map(([, row]) => JSON.stringify(row)).join("\n");
  /** Les fiches de départ de l'essai n'ont pas bougé d'une lettre. */
  const intactes = () => { for (const [key, row] of Object.entries(base(extra))) if (/^(attendance|staffAttendance|biometricPassages)\//.test(key)) expect(rows.get(key), key).toEqual(row); };
  return { rows, db, semaine, departs, noter, textes, intactes };
}

describe("arrivé puis parti tôt, un jour couvert par une absence justifiée", () => {
  it("départ lu au terminal : présente, avec le départ, jamais « justifiée » ; l'élève pas venue reste « justifiée », sans départ", async () => {
    const { semaine, departs, intactes } = ecole(passage("2", "mireille", "10:40:00"));
    expect(await semaine()).toEqual({ mireille: "present", aline: "justified" });
    expect(await departs()).toEqual({ mireille: [{ time: "10:40", source: "terminal", reason: null }] });
    intactes();
  });
  it("passage reçu du terminal : le parent est prévenu du départ, sans aucun motif ; rien d'existant n'est réécrit", async () => {
    const { rows, db, semaine, departs, textes, intactes } = ecole(), moment = `${DAY}T10:40:00+01:00`;
    await receiveTerminalPassages({ db, key: "cle-fictive", nowMs: at("10:41"), rateLimit: async () => undefined, body: { terminalSerial: "SN-A-001", passages: [{ idempotencyKey: "essai:mireille-1040", terminalSerial: "SN-A-001", employeeNo: "7", eventTime: moment, eventTimeUtc: new Date(moment).toISOString(), terminalTime: moment, verification: "fingerprint", clockDriftSeconds: 0 }] } } as never);
    expect([...rows.values()].filter((row) => row.event === "student_early_departure" && row.recipientUserId === "u1")).toHaveLength(1);
    expect(await semaine()).toEqual({ mireille: "present", aline: "justified" }); expect(Object.keys(await departs())).toEqual(["mireille"]);
    expect(textes()).not.toMatch(SECRETS); intactes();
  });
  it("départ noté à la main : présente, avec le départ ; annulé : toujours présente", async () => {
    const { db, semaine, departs, noter, textes, intactes, rows } = ecole();
    await expect(noter(["mireille"])).resolves.toMatchObject({ created: 1 });
    expect(await semaine()).toEqual({ mireille: "present", aline: "justified" });
    expect((await departs()).mireille).toMatchObject([{ time: "10:40", source: "manual" }]);
    expect([...rows.values()].some((row) => row.event === "student_early_departure")).toBe(true);
    await cancelManualDeparture({ db, caller: dd, body: { schoolId: "a", date: DAY, personId: "mireille" }, nowMs: at("12:07") } as never);
    expect(await departs()).toEqual({}); expect(await semaine()).toEqual({ mireille: "present", aline: "justified" });
    expect(textes()).not.toMatch(SECRETS); intactes();
  });
  it("élève en absence justifiée, pas venue : aucun départ possible ; après une présence notée à la main, le départ est accepté", async () => {
    const seule = ecole();
    await expect(seule.noter(["aline"])).rejects.toMatchObject({ statusCode: 409 }); expect(await seule.departs()).toEqual({}); seule.intactes();
    const venue = ecole(fiche("aline", "present", "manual"));
    await expect(venue.noter(["aline"])).resolves.toMatchObject({ created: 1 }); expect(Object.keys(await venue.departs())).toEqual(["aline"]); venue.intactes();
  });
  it("absence validée après le départ : l'élève reste présente, son départ reste", async () => {
    const seed = base(passage("2", "mireille", "10:40:00")); delete seed["staffAttendance/absence-mireille"];
    const { db } = fakeDb(seed), lire = () => Promise.all([readStudentPresence({ db, caller: dd, body, nowMs: at("12:10") } as never), readDepartures({ db, caller: dd, body, nowMs: at("12:10") } as never)]);
    const avant = await lire();
    await saveStudentAbsence({ db, caller: who("admin", "school_admin"), body: { schoolId: "a", requestId: "r-1", operation: "record", studentId: "mireille", from: DAY, to: DAY, reason: "other", detail: "Consultation chez le cardiologue" }, nowMs: at("12:00") } as never);
    expect(await lire()).toEqual(avant);
    const { items } = await readStudentAbsences({ db, caller: dd, body: { schoolId: "a" }, nowMs: at("12:10") } as never) as unknown as { items: Row[] };
    expect(items.find((item) => item.studentId === "mireille")).toMatchObject({ status: "validated", presentDays: [DAY] });
  });
  it("tour des présences : aucun « absent » pour les deux élèves, aucun motif dans les messages", async () => {
    const { rows, db, textes, intactes } = ecole(passage("2", "mireille", "10:40:00"));
    await runPresenceRound({ db, schoolId: "a", nowMs: at("12:00"), force: null } as never);
    const verdicts = Object.assign({}, ...[...rows.values()].filter((row) => row.event === "attendance_verdict").map((row) => row.verdicts)) as Row;
    expect(Object.values(verdicts)).not.toContain("absent"); expect(verdicts).not.toHaveProperty("aline");
    expect(textes()).not.toMatch(SECRETS); intactes();
  });
  it("Super admin : ni présences, ni départs, ni absences, ni saisie", async () => {
    const { db } = ecole(), caller = who("super", "super_admin"), nowMs = at("12:10");
    for (const lecture of [readStudentPresence, readDepartures, readStudentAbsences]) await expect((lecture as (input: unknown) => Promise<unknown>)({ db, caller, body, nowMs })).rejects.toMatchObject({ statusCode: 403 });
    await expect(recordManualDeparture({ db, caller, body: { schoolId: "a", date: DAY, personIds: ["mireille"], time: "10:40", reason: "Malade" }, nowMs } as never)).rejects.toMatchObject({ statusCode: 403 });
    await expect(saveStudentAbsence({ db, caller, body: { schoolId: "a", requestId: "r-2", operation: "validate", id: "absence-aline" }, nowMs } as never)).rejects.toMatchObject({ statusCode: 403 });
  });
});
