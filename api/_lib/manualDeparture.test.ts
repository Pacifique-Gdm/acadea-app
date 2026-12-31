// Départ anticipé noté à la main et lu par le serveur (Pacifique, 26/12/2026) : un essai par détail. Données inventées.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { hashTerminalKey, readBiometricOverview, receiveTerminalPassages } from "./biometricSync.js";
import { cancelManualDeparture, readDepartures, readManualDepartures, recordManualDeparture, staffDepartures, studentDepartures } from "./manualDeparture.js";
import { loadPresenceContext } from "./presenceDay.js";
import { readStudentPresence } from "./studentPresence.js";

type Row = Record<string, unknown>;
const DAY = "2026-12-15"; // mardi, Kinshasa (UTC+1)
const at = (time: string) => Date.parse(`${DAY}T${time}:00+01:00`);
function fakeDb(seed: Record<string, Row>) {
  const rows = new Map(Object.entries(seed));
  const snap = (path: string) => ({ exists: rows.has(path), id: path.split("/").pop(), ref: { path }, data: () => rows.get(path) });
  const write = (ref: { path: string }, data: Row) => { rows.set(ref.path, data); };
  const doc = (path: string) => ({ path, id: path.split("/").pop(), get: async () => snap(path), set: async (data: Row) => { rows.set(path, data); }, update: async (data: Row) => { rows.set(path, { ...rows.get(path), ...data }); } });
  const query = (name: string, filters: [string, unknown][]) => ({
    where: (field: string, _op: string, value: unknown) => query(name, [...filters, [field, value]]),
    limit: () => query(name, filters),
    get: async () => ({ docs: [...rows.keys()].filter((key) => key.startsWith(`${name}/`) && filters.every(([field, value]) => rows.get(key)?.[field] === value)).map(snap) }),
    doc: () => doc(`${name}/auto-${rows.size}`),
  });
  return { rows, db: { batch: () => ({ set: write, commit: async () => undefined }), doc, collection: (name: string) => query(name, []), runTransaction: (run: (t: unknown) => unknown) => run({ get: async (ref: { path: string }) => snap(ref.path), set: write, create: write }) } };
}
const year = { schoolId: "a", schoolYearId: "y" };
const student = (id: string, className: string) => ({ [`students/${id}`]: { ...year, nom: "FICTIF", prenom: id, className, status: "ACTIVE", sexe: "F" } });
const passage = (id: string, personType: string, personId: string, localTime: string, extra: Row = {}) => ({ [`biometricPassages/${id}`]: { ...year, terminalId: "t", personType, personId, localDate: DAY, localTime, occurredAt: `${DAY}T${localTime}`, receivedAt: `${DAY}T18:00:00Z`, outcome: "present", flags: [], ...extra } });
const period = (startTime: string, endTime: string, vacation: string) => ({ ...year, startTime, endTime, type: "course", active: true, vacation, dayScope: "weekdays" });
const record = (id: string, status: string, source: string) => ({ [`attendance/${id}`]: { ...year, studentId: id, attendanceDate: DAY, status, source, recordedAt: `${DAY}T09:05:00Z` } });
const seed = (extra: Record<string, Row> = {}): Record<string, Row> => ({
  "schools/a": { status: "active", timeZone: "Africa/Kinshasa", activeSchoolYearId: "y", educationLevels: ["Primaire", "Secondaire"] },
  "users/dd": { role: "discipline_director", schoolId: "a", sectionIds: ["Primaire"], name: "Directeur Fictif" }, "users/admin": { role: "school_admin", schoolId: "a", name: "Admin Fictif" }, "users/sec": { role: "secretary", schoolId: "a", name: "Secrétaire Fictive" },
  "users/prof": { role: "teacher", schoolId: "a", name: "Prof Fictif" }, "users/caisse": { role: "cashier", schoolId: "a", name: "Caissier Fictif" },
  "teachers/tp": { ...year, userId: "prof" }, "pedagogicalAssignments/1": { ...year, teacherId: "tp", classId: "p", active: true },
  "timetables/h": { ...year, status: "PUBLISHED", activePublished: true }, "timetableEntries/1": { ...year, scheduleId: "h", teacherId: "tp", classId: "p", periodId: "m1", dayOfWeek: "tuesday", active: true },
  "classes/p": { ...year, name: "1ère année primaire", section: "Primaire", vacation: "morning" }, "classes/s": { ...year, name: "1ère Humanité", section: "Secondaire", vacation: "afternoon" },
  "schedulePeriods/m1": period("07:30", "09:00", "morning"), "schedulePeriods/m2": period("11:40", "12:30", "morning"), "schedulePeriods/a1": period("13:00", "17:00", "afternoon"),
  ...student("mireille", "1ère année primaire"), ...student("jonathan", "1ère année primaire"), ...student("soir", "1ère Humanité"),
  "biometricTerminals/t": { schoolId: "a", status: "connected", lastSyncAt: "2026-12-15T17:00:00Z", firstSync: { schoolId: "a", at: "2026-12-10T06:00:00Z", sure: true } }, "biometricTerminalKeys/k": { schoolId: "a", terminalId: "t", status: "active" },
  ...passage("1", "student", "mireille", "07:20"), ...record("mireille", "present", "biometric"), ...passage("3", "teacher", "prof", "07:10"), ...passage("4", "staff", "caisse", "07:15"),
  ...extra,
});
const who = (uid: string, role: string) => ({ uid, role, schoolId: "a", name: uid });
const dd = who("dd", "discipline_director"), admin = who("admin", "school_admin");
const save = (db: unknown, caller: unknown, patch: Row = {}, nowMs = at("17:30")) => recordManualDeparture({ db, caller, body: { schoolId: "a", date: DAY, personIds: ["mireille"], time: "10:40", reason: "Renvoyé pour frais", ...patch }, nowMs } as never) as Promise<Row>;
const departures = async (db: unknown, rows: Map<string, Row>) => {
  const list = (name: string, match: (row: Row) => boolean = () => true) => [...rows].filter(([key, row]) => key.startsWith(`${name}/`) && match(row)).map(([key, row]) => ({ ...row, id: key.split("/")[1] }));
  const context = await loadPresenceContext({ db, schoolId: "a", school: rows.get("schools/a"), staff: true, nowMs: at("17:30") } as never), passages = list("biometricPassages"), manual = await readManualDepartures(db as never, "a", DAY);
  const people = [["prof", "teacher", "teacher"], ["caisse", "staff", "cashier"]].map(([personId, personType, role]) => ({ personId, personType, role, jobTitle: null }));
  return new Map([...studentDepartures(context, { date: DAY, students: list("students"), passages, records: list("attendance"), manual } as never), ...staffDepartures(context, { date: DAY, people, passages, attendance: list("staffAttendance", (row) => row.date === DAY), manual } as never)]) as Map<string, Row[]>;
};

describe("départ noté à la main", () => {
  it("D4.1, D4.3, D4.4 — élève, par le Directeur de discipline : heure et motif « Renvoyé pour frais »", async () => {
    const { db, rows } = fakeDb(seed());
    await expect(save(db, dd)).resolves.toEqual({ created: 1, existing: 0, createdIds: ["mireille"] });
    expect((await departures(db, rows)).get("mireille")).toEqual([{ time: "10:40", source: "manual", reason: "Renvoyé pour frais", passageId: null }]);
    // Une présence manuelle le matin suffit : jamais de passage nécessaire.
    const noted = fakeDb(seed(record("jonathan", "present", "manual")));
    await expect(save(noted.db, dd, { personIds: ["jonathan"], reason: "Malade" })).resolves.toMatchObject({ created: 1 });
  });
  it("D4.2 — personnel, par l'Administrateur et le Secrétaire", async () => {
    const { db, rows } = fakeDb(seed());
    await expect(save(db, admin, { personIds: ["caisse"], reason: "Autorisation" })).resolves.toMatchObject({ created: 1 });
    await expect(save(db, who("sec", "secretary"), { personIds: ["prof"], time: "08:10", reason: "Autre", other: "Deuil familial" })).resolves.toMatchObject({ created: 1 });
    const found = await departures(db, rows);
    expect(found.get("caisse")).toMatchObject([{ time: "10:40", reason: "Autorisation" }]);
    expect(found.get("prof")).toMatchObject([{ time: "08:10", reason: "Deuil familial" }]);
  });
  it("droits : chacun les siens, jamais une autre section ni un autre rôle", async () => {
    const { db, rows } = fakeDb(seed({ ...record("soir", "present", "manual") }));
    for (const [caller, patch, statusCode] of [[admin, {}, 404], [dd, { personIds: ["caisse"] }, 404], [dd, { personIds: ["soir"], time: "15:00" }, 404], [who("caisse", "cashier"), {}, 403], [who("prof", "teacher"), {}, 403], [who("x", "super_admin"), {}, 403]] as const)
      await expect(save(db, caller, patch)).rejects.toMatchObject({ statusCode });
    expect([...rows.keys()].some((key) => key.startsWith("staffAttendance/"))).toBe(false);
  });
  it("refusé : sans présence, élève noté absent, avant l'arrivée, après la fin, dans le futur, motif manquant", async () => {
    const { db } = fakeDb(seed(record("jonathan", "absent", "manual")));
    for (const [patch, statusCode] of [[{ personIds: ["jonathan"] }, 409], [{ time: "07:10" }, 400], [{ time: "12:30" }, 400], [{ reason: "" }, 400], [{ reason: "Autre" }, 400], [{ date: "2026-12-16" }, 400], [{ date: "2026-12-09" }, 409]] as const)
      await expect(save(db, dd, patch), JSON.stringify(patch)).rejects.toMatchObject({ statusCode });
    await expect(save(db, dd, {}, at("10:00"))).rejects.toMatchObject({ statusCode: 400 });
    await expect(save(fakeDb(Object.fromEntries(Object.entries(seed()).filter(([path]) => path !== "attendance/mireille"))).db, dd)).rejects.toMatchObject({ statusCode: 409 });
  });
  it("écran ancien : élève présent à l'ouverture, devenu absent avant l'enregistrement : refusé, rien n'est écrit", async () => {
    const { db, rows } = fakeDb(seed(record("jonathan", "present", "biometric")));
    const path = [...rows.keys()].find((key) => key.startsWith("attendance/") && (rows.get(key) as { studentId?: string }).studentId === "jonathan")!;
    rows.set(path, { ...rows.get(path)!, status: "absent" });
    await expect(save(db, dd, { personIds: ["jonathan"] })).rejects.toMatchObject({ statusCode: 409 });
    expect([...rows.keys()].some((key) => key.startsWith("staffAttendance/") || key.startsWith("notifications/"))).toBe(false);
    expect(rows.get(path)).toMatchObject({ status: "absent" });
  });
  it("D7 — pause, congé, jour sans cours : refusé, et aucun départ lu", async () => {
    const pause = { "schoolPauses/n": { schoolId: "a", name: "Vacances", ranges: [{ section: null, from: DAY, to: DAY }] } }, closed = { "attendanceSettings/attendance-settings__a__y": { ...year, schoolDays: ["monday"] } };
    const leave = { "staffLeaves/c": { schoolId: "a", personId: "caisse", type: "sickness", from: "2026-12-14", to: null } };
    const out = { ...passage("8", "student", "mireille", "10:40"), ...passage("9", "staff", "caisse", "10:40") };
    for (const day of [pause, closed]) {
      const { db, rows } = fakeDb(seed({ ...day, ...out }));
      await expect(save(db, dd)).rejects.toMatchObject({ statusCode: 409 });
      await expect(save(db, admin, { personIds: ["caisse"] })).rejects.toMatchObject({ statusCode: 409 });
      expect((await departures(db, rows)).size).toBe(0);
    }
    const { db, rows } = fakeDb(seed({ ...leave, ...out }));
    await expect(save(db, admin, { personIds: ["caisse"] })).rejects.toMatchObject({ statusCode: 409 });
    expect([...(await departures(db, rows)).keys()]).toEqual(["mireille"]);
  });
  it("déjà noté : gardé tel quel, jamais remplacé en silence", async () => {
    const { db, rows } = fakeDb(seed());
    await save(db, dd);
    await expect(save(db, dd, { time: "11:00", reason: "Malade" })).resolves.toEqual({ created: 0, existing: 1, createdIds: [] });
    expect((await departures(db, rows)).get("mireille")).toMatchObject([{ time: "10:40", reason: "Renvoyé pour frais" }]);
  });
});

describe("P8 — annuler un départ noté par erreur", () => {
  const cancel = (db: unknown, caller: unknown, personId: string) => cancelManualDeparture({ db, caller, body: { schoolId: "a", date: DAY, personId }, nowMs: at("17:40") } as never);
  it("le départ disparaît, la trace reste, la présence ne change pas ; il peut être noté de nouveau", async () => {
    const { db, rows } = fakeDb(seed()), before = JSON.stringify(rows.get("attendance/mireille"));
    await save(db, dd);
    await expect(cancel(db, dd, "mireille")).resolves.toEqual({ cancelled: true });
    expect((await departures(db, rows)).size).toBe(0);
    expect(rows.get(`staffAttendance/departure__a__${DAY}__student__mireille`)).toMatchObject({ time: "10:40", cancelledBy: "dd", cancelledByName: "dd", cancelledAt: `${DAY}T16:40:00.000Z` });
    expect([...rows.keys()].some((key) => key.startsWith("notifications/"))).toBe(false);
    expect(JSON.stringify(rows.get("attendance/mireille"))).toBe(before);
    await expect(cancel(db, dd, "mireille")).rejects.toMatchObject({ statusCode: 404 });
    await expect(save(db, dd, { time: "11:00", reason: "Malade" })).resolves.toMatchObject({ created: 1, existing: 0 });
    expect((await departures(db, rows)).get("mireille")).toMatchObject([{ time: "11:00", reason: "Malade" }]);
  });
  it("droits : chacun les siens ; un départ du terminal ne s'annule pas", async () => {
    const { db } = fakeDb(seed({ ...passage("5", "student", "mireille", "10:40") }));
    await expect(cancel(db, dd, "mireille")).rejects.toMatchObject({ statusCode: 404 });
    await save(db, dd);
    await save(db, admin, { personIds: ["caisse"] });
    await expect(cancel(db, admin, "mireille")).rejects.toMatchObject({ statusCode: 404 });
    await expect(cancel(db, dd, "caisse")).rejects.toMatchObject({ statusCode: 404 });
    await expect(cancel(db, who("prof", "teacher"), "mireille")).rejects.toMatchObject({ statusCode: 403 });
    await expect(cancel(db, admin, "caisse")).resolves.toEqual({ cancelled: true });
  });
});

describe("départ vu par le terminal", () => {
  it("D3.2, D3.4, D3.5 — élève, enseignant et administratif, chacun avec sa propre fin", async () => {
    const { db, rows } = fakeDb(seed({ ...passage("5", "student", "mireille", "10:40"), ...passage("6", "teacher", "prof", "08:15"), ...passage("7", "staff", "caisse", "14:00") }));
    const found = await departures(db, rows);
    expect(Object.fromEntries([...found].map(([id, list]) => [id, list.map((item) => item.time)]))).toEqual({ mireille: ["10:40"], prof: ["08:15"], caisse: ["14:00"] });
  });
  it("D3.2 — fin du DERNIER COURS (12 h 30), jamais l'heure du verdict, 40 minutes plus tôt", async () => {
    const late = fakeDb(seed({ ...passage("5", "student", "mireille", "12:10") })), end = fakeDb(seed({ ...passage("5", "student", "mireille", "12:30") }));
    expect((await departures(late.db, late.rows)).get("mireille")).toMatchObject([{ time: "12:10" }]);
    expect((await departures(end.db, end.rows)).size).toBe(0);
  });
  it("D3.3 — école sans horaire : limite réglée 7 h 30 + 5 h", async () => {
    const without = (time: string) => { const rows = seed({ ...passage("5", "student", "mireille", time), "attendanceSettings/attendance-settings__a__y": { ...year, defaultLateAfter: "07:30" } }); for (const key of Object.keys(rows)) if (key.startsWith("schedulePeriods/")) delete rows[key]; return fakeDb(rows); };
    const early = without("12:29"), end = without("12:30");
    expect((await departures(early.db, early.rows)).get("mireille")).toMatchObject([{ time: "12:29" }]);
    expect((await departures(end.db, end.rows)).size).toBe(0);
  });
});

describe("lecture pour les écrans", () => {
  const read = (db: unknown, caller: unknown, patch: Row = {}) => readDepartures({ db, caller, body: { schoolId: "a", schoolYearId: "y", dates: [DAY, "2026-12-16"], ...patch }, nowMs: at("17:30") } as never) as Promise<{ departures: Record<string, Row> }>;
  const out = () => seed({ ...passage("5", "student", "mireille", "10:40"), ...passage("7", "staff", "caisse", "14:00"), ...passage("s1", "student", "soir", "13:05"), ...passage("s2", "student", "soir", "15:00") });
  it("D5.5 — le Directeur de discipline lit les départs des élèves de ses sections, rien du personnel ni des autres sections", async () => {
    await expect(read(fakeDb(out()).db, dd)).resolves.toEqual({ departures: { [DAY]: { mireille: [{ time: "10:40", source: "terminal", reason: null }] } } });
  });
  it("D5.6 — l'Administrateur et le Secrétaire lisent les départs du personnel, avec le motif, jamais ceux des élèves", async () => {
    const { db } = fakeDb(out());
    await save(db, admin, { personIds: ["prof"], time: "08:10", reason: "Malade" });
    for (const caller of [admin, who("sec", "secretary")]) await expect(read(db, caller)).resolves.toEqual({ departures: { [DAY]: { caisse: [{ time: "14:00", source: "terminal", reason: null }], prof: [{ time: "08:10", source: "manual", reason: "Malade" }] } } });
  });
  it("P1 — présence manuelle le matin, un seul passage en sortant : départ lu ; sans présence manuelle : rien", async () => {
    const alone = passage("j1", "student", "jonathan", "11:20");
    await expect(read(fakeDb(seed(alone)).db, dd)).resolves.toEqual({ departures: {} });
    await expect(read(fakeDb(seed({ ...alone, ...record("jonathan", "present", "manual") })).db, dd)).resolves.toEqual({ departures: { [DAY]: { jonathan: [{ time: "11:20", source: "terminal", reason: null }] } } });
  });
  it("aucun autre rôle, aucune autre école ; jour sans départ : réponse vide ; demande trop longue refusée", async () => {
    const { db } = fakeDb(seed());
    for (const caller of [who("prof", "teacher"), who("caisse", "cashier"), who("x", "super_admin"), { ...dd, schoolId: "b" }]) await expect(read(db, caller)).rejects.toMatchObject({ statusCode: 403 });
    await expect(read(db, dd)).resolves.toEqual({ departures: {} });
    await expect(read(db, dd, { dates: Array.from({ length: 8 }, (_, index) => `2026-12-0${index + 1}`) })).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe("les trois conditions sur les données", () => {
  it("1 — l'espace est fermé à tous les comptes ; la fiche de présence de l'élève, lisible dans l'école, ne reçoit rien ; l'historique ne dit pas le motif", async () => {
    const rules = readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8");
    expect(rules).not.toContain("staffAttendance");
    const { db, rows } = fakeDb(seed()), before = JSON.stringify(rows.get("attendance/mireille"));
    await save(db, dd);
    expect(JSON.stringify(rows.get("attendance/mireille"))).toBe(before);
    const written = [...rows].filter(([, row]) => JSON.stringify(row).includes("Renvoyé pour frais")).map(([key]) => key);
    expect(written).toEqual([`staffAttendance/departure__a__${DAY}__student__mireille`]);
  });
  it("2 — un départ n'est jamais compté comme une présence : mêmes états, mêmes présences manuelles qu'avant", async () => {
    const read = async (db: unknown) => {
      const staff = await readBiometricOverview({ db, caller: admin, body: { schoolId: "a", date: DAY, withStates: true }, nowMs: at("17:30") } as never) as unknown as { manual: Row[]; presence: Row };
      const pupils = await readStudentPresence({ db, caller: dd, body: { schoolId: "a", schoolYearId: "y", dates: [DAY] }, nowMs: at("17:30") } as never);
      return JSON.stringify([staff.manual, staff.presence, pupils]);
    };
    const { db } = fakeDb(seed()), before = await read(db);
    await save(db, dd);
    await save(db, admin, { personIds: ["caisse", "prof"], time: "08:10", reason: "Malade" });
    expect(await read(db)).toBe(before);
  });
  it("3 — un passage plus tôt reçu après coup remplace l'arrivée, jamais le départ manuel", async () => {
    const { db, rows } = fakeDb(seed({ "biometricTerminals/t": { schoolId: "a", serialNumber: "SN-A-001", status: "connected", lastSyncAt: "2026-12-15T17:00:00Z", firstSync: { schoolId: "a", at: "2026-12-10T06:00:00Z", sure: true } },
      "biometricTerminalKeys/t": { schoolId: "a", terminalId: "t", status: "active", keyHash: hashTerminalKey("cle-d-essai") }, "biometricPersonNumbers/a__12": { schoolId: "a", number: "12", personType: "student", personId: "jonathan" } }));
    const receive = (time: string) => { const moment = `${DAY}T${time}:00+01:00`;
      return receiveTerminalPassages({ db, key: "cle-d-essai", nowMs: at("17:30"), rateLimit: async () => undefined, body: { terminalSerial: "SN-A-001", passages: [{ idempotencyKey: `essai:${time.replace(":", "")}`, terminalSerial: "SN-A-001", employeeNo: "12",
        eventTime: moment, eventTimeUtc: new Date(moment).toISOString(), terminalTime: moment, verification: "fingerprint", clockDriftSeconds: 0 }] } } as never); };
    const sheet = () => rows.get(`attendance/attendance__a__y__jonathan__${DAY}`);
    await receive("07:20");
    await save(db, dd, { personIds: ["jonathan"] });
    await receive("06:55");
    expect(sheet()).toMatchObject({ source: "biometric", recordedAt: `${DAY}T05:55:00.000Z` });
    expect((await departures(db, rows)).get("jonathan")).toMatchObject([{ time: "10:40", source: "manual", reason: "Renvoyé pour frais" }]);
  });
});
