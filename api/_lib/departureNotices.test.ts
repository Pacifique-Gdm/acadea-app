// Messages du départ anticipé (Pacifique, 26/12/2026) : un essai par détail, avec son numéro. Données inventées.
import { describe, expect, it } from "vitest";
import { hashTerminalKey, receiveTerminalPassages } from "./biometricSync.js";
import { staffDepartureMessage } from "./earlyDeparture.js";
import { cancelManualDeparture, recordManualDeparture } from "./manualDeparture.js";

type Row = Record<string, unknown>;
const DAY = "2026-12-15", NEXT = "2026-12-16"; // mardi et mercredi, Kinshasa (UTC+1)
const at = (time: string, day = DAY) => Date.parse(`${day}T${time}:00+01:00`);
function fakeDb(seed: Record<string, Row>) {
  const rows = new Map(Object.entries(seed));
  const snap = (path: string) => ({ exists: rows.has(path), id: path.split("/").pop(), ref: { path }, data: () => structuredClone(rows.get(path)) });
  const write = (ref: { path: string }, data: Row) => { rows.set(ref.path, structuredClone(data)); };
  const doc = (path: string) => ({ path, id: path.split("/").pop(), get: async () => snap(path), set: async (data: Row) => write({ path }, data), update: async (data: Row) => { rows.set(path, { ...rows.get(path), ...data }); } });
  const query = (name: string, filters: [string, unknown][]) => ({
    where: (field: string, _op: string, value: unknown) => query(name, [...filters, [field, value]]),
    limit: () => query(name, filters),
    get: async () => ({ docs: [...rows.keys()].filter((key) => key.startsWith(`${name}/`) && filters.every(([field, value]) => rows.get(key)?.[field] === value)).map(snap) }),
    doc: () => doc(`${name}/auto-${rows.size}`),
  });
  return { rows, db: { doc, collection: (name: string) => query(name, []), batch: () => ({ set: write, commit: async () => undefined }), runTransaction: (run: (t: unknown) => unknown) => run({ get: async (ref: { path: string }) => snap(ref.path), set: write, create: write }) } };
}
const year = { schoolId: "a", schoolYearId: "y" };
const pupil = (id: string, prenom: string, sexe: string, parentId: string, number: string, className = "1ère année primaire") => ({ [`students/${id}`]: { ...year, nom: "FICTIF", prenom, className, status: "ACTIVE", sexe, parentId },
  [`biometricPersonNumbers/a__${number}`]: { schoolId: "a", number, personType: "student", personId: id } });
const parent = (id: string, studentIds: string[]) => ({ [`parents/${id}`]: { schoolId: "a", studentIds }, [`users/compte-${id}`]: { role: "parent", schoolId: "a", parentId: id, status: "active" } });
const worker = (id: string, role: string, name: string, number: string) => ({ [`users/${id}`]: { role, schoolId: "a", name }, [`biometricPersonNumbers/a__${number}`]: { schoolId: "a", number, personType: role === "teacher" ? "teacher" : "staff", personId: id } });
const period = (startTime: string, endTime: string, vacation: string) => ({ ...year, startTime, endTime, type: "course", active: true, vacation, dayScope: "weekdays" });
const seed = (extra: Record<string, Row> = {}): Record<string, Row> => ({
  "schools/a": { status: "active", name: "C.S Fictif", timeZone: "Africa/Kinshasa", activeSchoolYearId: "y", educationLevels: ["Primaire", "Secondaire"] },
  "users/dd": { role: "discipline_director", schoolId: "a", sectionIds: ["Primaire"], name: "Directeur Primaire" }, "users/ds": { role: "discipline_director", schoolId: "a", sectionIds: ["Secondaire"], name: "Directeur Secondaire" },
  "users/admin": { role: "school_admin", schoolId: "a", name: "Admin Fictif" }, "users/admin2": { role: "school_admin", schoolId: "a", name: "Admin Second" }, "users/sec": { role: "secretary", schoolId: "a", name: "Secrétaire Fictive" },
  ...worker("prof", "teacher", "Prof Fictif", "31"), ...worker("caisse", "cashier", "Caissier Fictif", "32"), "personnelProfiles/caisse": { schoolId: "a", personnelId: "caisse", status: "active" },
  "teachers/tp": { ...year, userId: "prof" }, "pedagogicalAssignments/1": { ...year, teacherId: "tp", classId: "p", active: true },
  "timetables/h": { ...year, status: "PUBLISHED", activePublished: true }, "timetableEntries/1": { ...year, scheduleId: "h", teacherId: "tp", classId: "p", periodId: "m1", dayOfWeek: "tuesday", active: true },
  "classes/p": { ...year, name: "1ère année primaire", section: "Primaire", vacation: "morning" }, "classes/s": { ...year, name: "1ère Humanité", section: "Secondaire", vacation: "afternoon" },
  "schedulePeriods/m1": period("07:30", "09:00", "morning"), "schedulePeriods/m2": period("11:40", "12:30", "morning"), "schedulePeriods/a1": period("13:00", "17:00", "afternoon"),
  "attendanceSettings/attendance-settings__a__y": { ...year, defaultLateAfter: "07:30", classLateAfter: { "1ère Humanité": "13:00" } },
  ...pupil("mireille", "Mireille", "F", "p1", "11"), ...pupil("jonathan", "Jonathan", "M", "p1", "12"), ...parent("p1", ["mireille", "jonathan"]),
  ...pupil("grace", "Grâce", "F", "p2", "13"), ...parent("p2", ["grace"]), ...pupil("soir", "Ruth", "F", "p3", "14", "1ère Humanité"), ...parent("p3", ["soir"]),
  "biometricTerminals/t": { schoolId: "a", serialNumber: "SN-A-001", status: "connected", lastSyncAt: "2026-12-14T17:00:00Z", firstSync: { schoolId: "a", at: "2026-12-10T06:00:00Z", sure: true } },
  "biometricTerminalKeys/t": { schoolId: "a", terminalId: "t", status: "active", keyHash: hashTerminalKey("cle-d-essai") },
  ...extra,
});
const NUMBERS: Record<string, string> = { mireille: "11", jonathan: "12", grace: "13", soir: "14", prof: "31", caisse: "32" };
function school(extra: Record<string, Row> = {}) {
  const { rows, db } = fakeDb(seed(extra));
  /** Un envoi du terminal : [personne, heure]. now : heure de réception. */
  const send = (list: [string, string][], now = "17:30", day = DAY, nowDay = day) => receiveTerminalPassages({ db, key: "cle-d-essai", nowMs: at(now, nowDay), rateLimit: async () => undefined, body: { terminalSerial: "SN-A-001", passages: list.map(([id, time]) => { const moment = `${day}T${time}:00+01:00`;
    return { idempotencyKey: `essai:${id}${day}${time.replace(":", "")}`, terminalSerial: "SN-A-001", employeeNo: NUMBERS[id], eventTime: moment, eventTimeUtc: new Date(moment).toISOString(), terminalTime: moment, verification: "fingerprint", clockDriftSeconds: 0 }; }) } } as never);
  const who = (uid: string) => ({ uid, role: rows.get(`users/${uid}`)?.role, schoolId: "a", name: uid });
  const save = (uid: string, personIds: string[], patch: Row = {}, now = "10:45") => recordManualDeparture({ db, caller: who(uid), body: { schoolId: "a", date: DAY, personIds, time: "10:40", reason: "Renvoyé pour frais", ...patch }, nowMs: at(now) } as never);
  const cancel = (uid: string, personId: string) => cancelManualDeparture({ db, caller: who(uid), body: { schoolId: "a", date: DAY, personId }, nowMs: at("10:50") } as never);
  const notes = () => [...rows].filter(([key, row]) => key.startsWith("notifications/") && String(row.event).endsWith("early_departure")).map(([, row]) => row);
  const to = (userId: string) => notes().filter((row) => row.recipientUserId === userId);
  return { rows, db, send, save, cancel, notes, to, bodies: (userId: string) => to(userId).map((row) => String(row.body).replace(/\u00a0/g, " ")) };
}
const morning = (...ids: string[]) => ids.map((id): [string, string] => [id, "07:20"]);

describe("départ vu par le terminal : messages", () => {
  it("D5.1 — le parent est prévenu dès la réception, une seule fois même si l'envoi est refait", async () => {
    const { send, bodies, to } = school();
    await send(morning("mireille"), "07:25");
    expect(to("compte-p1")).toEqual([]);
    await send([["mireille", "10:40"]], "10:41");
    expect(bodies("compte-p1")).toEqual(["Mireille a quitté l'école à 10 h 40, avant la fin des cours."]);
    expect(to("compte-p1")[0]).toMatchObject({ type: "attendance", event: "student_early_departure", title: "Départ anticipé", studentId: "mireille", sendBefore: `${DAY}T23:00:00.000Z`, read: false });
    expect(to("compte-p1")[0]).not.toHaveProperty("parentId");
    await send([["mireille", "10:40"]], "10:43");
    await send([["mireille", "11:30"]], "11:31");
    expect(to("compte-p1")).toHaveLength(1);
  });
  it("D5.1 — envoi coupé juste avant le message : il part au renvoi", async () => {
    const { rows, send, to } = school();
    await send([...morning("mireille"), ["mireille", "10:40"]], "10:41");
    for (const key of [...rows.keys()]) if (key.startsWith("notifications/")) rows.delete(key);
    await send([["mireille", "10:40"]], "10:45");
    expect(to("compte-p1")).toHaveLength(1);
  });
  it("D5.4, V2 — parent avec deux enfants : même envoi, un seul message ; envois séparés, un message tout de suite pour chacun", async () => {
    const together = school();
    await together.send(morning("mireille", "jonathan"), "07:25");
    await together.send([["mireille", "10:40"], ["jonathan", "10:41"]], "10:42");
    expect(together.bodies("compte-p1")).toEqual(["Mireille a quitté l'école à 10 h 40, avant la fin des cours. Jonathan a quitté l'école à 10 h 41, avant la fin des cours."]);
    const apart = school();
    await apart.send(morning("mireille", "jonathan"), "07:25");
    await apart.send([["mireille", "10:40"]], "10:41");
    expect(apart.bodies("compte-p1")).toHaveLength(1);
    await apart.send([["jonathan", "11:00"]], "11:01");
    expect(apart.bodies("compte-p1")).toEqual(["Mireille a quitté l'école à 10 h 40, avant la fin des cours.", "Jonathan a quitté l'école à 11 h 00, avant la fin des cours."]);
  });
  it("D5.5 — Directeur de discipline : ses sections seulement, un message par envoi ; l'Administrateur n'a rien pour un élève", async () => {
    const { send, bodies, notes } = school();
    await send([...morning("mireille", "grace"), ["mireille", "10:40"], ["grace", "10:45"], ["soir", "13:00"], ["soir", "15:00"]], "15:05");
    expect(bodies("dd")).toEqual(["FICTIF Mireille (10 h 40) et FICTIF Grâce (10 h 45) ont quitté l'école, avant la fin des cours."]);
    expect(bodies("ds")).toEqual(["FICTIF Ruth (15 h 00) a quitté l'école, avant la fin des cours."]);
    expect(new Set(notes().map((row) => row.recipientUserId))).toEqual(new Set(["compte-p1", "compte-p2", "compte-p3", "dd", "ds"]));
  });
  it("D5.6 — Administrateur : enseignant et administratif, un message par envoi ; aucun parent, aucun Directeur", async () => {
    const { send, bodies, notes } = school();
    await send([...morning("prof", "caisse"), ["prof", "08:10"], ["caisse", "10:40"]], "10:41");
    const text = "Prof Fictif (8 h 10) et Caissier Fictif (10 h 40) ont quitté l'école, avant la fin de leur journée.";
    expect([bodies("admin"), bodies("admin2")]).toEqual([[text], [text]]);
    expect(new Set(notes().map((row) => row.event))).toEqual(new Set(["staff_early_departure"]));
    expect(notes()).toHaveLength(2);
  });
  it("D5.5, D5.6 — trois noms au plus, sinon le nombre ; l'alerte du téléphone ne dit que le nombre", () => {
    const people = ["Ana", "Bea", "Cyr", "Dan"].map((name) => ({ name, time: "10:40" }));
    expect(staffDepartureMessage(people.slice(0, 3), "student").body.replace(/\u00a0/g, " ")).toBe("Ana (10 h 40), Bea (10 h 40) et Cyr (10 h 40) ont quitté l'école, avant la fin des cours.");
    expect(staffDepartureMessage(people, "staff").body).toBe("4 membres du personnel ont quitté l'école, avant la fin de leur journée.");
    expect(staffDepartureMessage(people.slice(0, 1), "student").pushBody).toBe("1 élève a quitté l'école, avant la fin des cours.");
  });
  it("D5.1 — école coupée : le message part à la reprise avec la date, trois jours au plus", async () => {
    const { send, bodies, to } = school();
    await send([...morning("mireille"), ["mireille", "10:40"]], "08:00", DAY, NEXT);
    expect(bodies("compte-p1")).toEqual(["Mireille a quitté l'école le 15/12/2026 à 10 h 40, avant la fin des cours."]);
    expect(to("compte-p1")[0]).not.toHaveProperty("sendBefore");
    const old = school();
    await old.send([...morning("mireille"), ["mireille", "10:40"]], "08:00", DAY, "2026-12-19");
    expect(old.notes()).toEqual([]);
  });
  it("P5, D3.7 — passage après la fin, seul ou après l'arrivée : gardé dans l'historique, aucune présence, aucun retard, aucun message", async () => {
    const { rows, send } = school();
    await send([["mireille", "12:45"]], "12:46");
    await send([...morning("grace"), ["grace", "12:45"]], "12:46");
    expect([...rows.values()].filter((row) => row.localTime === "12:45")).toHaveLength(2);
    expect(rows.has(`attendance/attendance__a__y__mireille__${DAY}`)).toBe(false);
    expect(rows.get(`attendance/attendance__a__y__grace__${DAY}`)).toMatchObject({ status: "present" });
    expect([...rows.keys()].filter((key) => key.startsWith("notifications/"))).toEqual([]);
  });
  it("D7 — pause, école fermée : aucun message", async () => {
    for (const closed of [{ "schoolPauses/n": { schoolId: "a", name: "Vacances", ranges: [{ section: null, from: DAY, to: DAY }] } }, { "attendanceSettings/attendance-settings__a__y": { ...year, schoolDays: ["monday"] } }] as Record<string, Row>[]) {
      const { send, notes } = school(closed);
      await send([...morning("mireille", "caisse"), ["mireille", "10:40"], ["caisse", "10:40"]], "10:41");
      expect(notes()).toEqual([]);
    }
  });
  it("D6 — la présence et le retard ne changent pas ; un message en échec ne gêne pas le terminal", async () => {
    const { rows, db, send } = school();
    await send([["mireille", "07:20"]], "07:25");
    const before = JSON.stringify(rows.get(`attendance/attendance__a__y__mireille__${DAY}`));
    const batch = db.batch;
    db.batch = () => { throw new Error("panne d'essai"); };
    await expect(send([["mireille", "10:40"]], "10:41")).resolves.toMatchObject({ ok: true, saved: 1 });
    db.batch = batch;
    expect(JSON.stringify(rows.get(`attendance/attendance__a__y__mireille__${DAY}`))).toBe(before);
  });
});

describe("départ noté à la main : messages", () => {
  it("D5.2, D5.3, D5.4, P9 — renvoyés pour frais : un seul message au parent, le motif n'y est jamais", async () => {
    const { send, save, bodies, to } = school();
    await send(morning("mireille", "jonathan"), "07:25");
    await save("dd", ["mireille", "jonathan"]);
    expect(bodies("compte-p1")).toEqual(["Mireille a quitté l'école à 10 h 40, avant la fin des cours. Jonathan a quitté l'école à 10 h 40, avant la fin des cours."]);
    expect(JSON.stringify(to("compte-p1"))).not.toMatch(/Motif|frais/);
    expect(to("compte-p1")[0]!.departuresWithReason).toEqual([{ studentId: "mireille", time: "10:40" }, { studentId: "jonathan", time: "10:40" }]);
  });
  it("D5.5, D5.6 — celui qui vient de le noter n'est pas prévenu ; l'autre Administrateur l'est, sans le motif", async () => {
    const { send, save, notes, bodies, to } = school();
    await send(morning("mireille", "caisse"), "07:25");
    await save("dd", ["mireille"]);
    expect(to("dd")).toEqual([]);
    await save("admin", ["caisse"], { reason: "Malade" });
    expect(to("admin")).toEqual([]);
    expect(bodies("admin2")).toEqual(["Caissier Fictif (10 h 40) a quitté l'école, avant la fin de sa journée."]);
    expect(notes().filter((row) => /Malade|frais/.test(JSON.stringify(row))).map((row) => row.recipientUserId)).toEqual([]);
  });
  it("P7 — vu par le terminal puis noté à la main (ou l'inverse) : jamais un second message", async () => {
    const { send, save, to } = school();
    await send([...morning("mireille"), ["mireille", "10:40"]], "10:41");
    await save("dd", ["mireille"], { time: "10:42" });
    expect(to("compte-p1")).toHaveLength(1);
    const reverse = school();
    await reverse.send(morning("mireille"), "07:25");
    await reverse.save("dd", ["mireille"]);
    await reverse.send([["mireille", "10:44"]], "10:46");
    expect(reverse.to("compte-p1")).toHaveLength(1);
    expect(reverse.to("dd")).toEqual([]);
  });
  it("P8 — départ annulé : aucun message ; noté de nouveau à la même heure : rien ; à une autre heure : le parent reçoit la bonne", async () => {
    const { send, save, cancel, bodies, notes } = school();
    await send(morning("mireille"), "07:25");
    await save("dd", ["mireille"]);
    const before = notes().length;
    await cancel("dd", "mireille");
    expect(notes()).toHaveLength(before);
    await save("dd", ["mireille"], {}, "10:52");
    expect(notes()).toHaveLength(before);
    await cancel("dd", "mireille");
    await save("dd", ["mireille"], { time: "11:00", reason: "Malade" }, "11:05");
    expect(bodies("compte-p1").at(-1)).toBe("Mireille a quitté l'école à 11 h 00, avant la fin des cours.");
    expect(notes()).toHaveLength(before + 1);
  });
});
