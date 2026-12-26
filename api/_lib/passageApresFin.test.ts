// P5 (décision de Pacifique, 26/12/2026) : un passage après la fin des cours est gardé dans l'historique, mais il ne change ni le
// verdict, ni aucun statut, et n'envoie aucune notification. Un passage du matin REÇU après la fin compte à son heure réelle.
import { describe, expect, it } from "vitest";
import { outcomeLabel } from "../../src/modules/biometrics/presenceDesk.js";
import { acceptPassageTime, countPastPassages, hashTerminalKey, receiveTerminalPassages } from "./biometricSync.js";
import { runPresenceRound } from "./presenceRound.js";
import { CHOICES, afterClasses, classEnd, cutsForVerdict } from "./presenceVerdict.js";
import { readStudentPresence } from "./studentPresence.js";

type Row = Record<string, unknown>;
const DAY = "2026-12-14", KEY = "acs_cle-fictive-apres-fin"; // lundi, Kinshasa (UTC+1), limite 07:30
const at = (time: string, day = DAY) => Date.parse(`${day}T${time}:00+01:00`);
function fakeDb(seed: Record<string, Row>) {
  const rows = new Map(Object.entries(seed));
  let auto = 0;
  const snap = (path: string) => ({ exists: rows.has(path), id: path.split("/").pop(), ref: ref(path), data: () => structuredClone(rows.get(path)) });
  const patch = (path: string, data: Row) => { const next = { ...rows.get(path) } as Row; for (const [key, value] of Object.entries(data)) if (!key.includes(".")) next[key] = value; rows.set(path, next); };
  const ref = (path: string): Row => ({ path, id: path.split("/").pop(), get: async () => snap(path), set: async (data: Row) => { rows.set(path, structuredClone(data)); }, update: async (data: Row) => patch(path, data) });
  const query = (name: string, filters: [string, unknown][]): Row => ({
    where: (field: string, _op: string, value: unknown) => query(name, [...filters, [field, value]]), limit: () => query(name, filters),
    get: async () => ({ docs: [...rows.keys()].filter((key) => key.startsWith(`${name}/`) && filters.every(([field, value]) => rows.get(key)?.[field] === value)).map(snap) }),
    doc: (id?: string) => ref(`${name}/${id ?? `auto-${++auto}`}`),
  });
  const write = { set: (target: { path: string }, data: Row) => { rows.set(target.path, structuredClone(data)); }, create: (target: { path: string }, data: Row) => { rows.set(target.path, structuredClone(data)); }, update: (target: { path: string }, data: Row) => patch(target.path, data) };
  return { rows, db: { doc: ref, collection: (name: string) => query(name, []), batch: () => ({ ...write, commit: async () => undefined }), runTransaction: async (run: (transaction: unknown) => unknown) => run({ ...write, get: async (target: { path: string }) => snap(target.path) }) } };
}
const year = { schoolId: "a", schoolYearId: "y" }, CLASS = "1ère année primaire";
const HOURS = { "classes/p": { ...year, name: CLASS, vacation: "morning" }, "schedulePeriods/m": { ...year, startTime: "07:30", endTime: "13:00", type: "course", active: true, vacation: "morning", dayScope: "weekdays" } };
const seed = (extra: Record<string, Row> = {}): Record<string, Row> => ({
  "schools/a": { status: "active", timeZone: "Africa/Kinshasa", activeSchoolYearId: "y", educationLevels: ["Primaire"] },
  "users/dd": { role: "discipline_director", schoolId: "a", sectionIds: ["Primaire"], status: "active" },
  "attendanceSettings/attendance-settings__a__y": { ...year, defaultLateAfter: "07:30" },
  "students/e": { ...year, nom: "FICTIF", prenom: "Mireille", sexe: "F", className: CLASS, status: "ACTIVE", parentId: "par" }, "parents/par": { schoolId: "a", studentIds: ["e"] }, "users/compte": { role: "parent", schoolId: "a", parentId: "par", status: "active" },
  "biometricPersonNumbers/a__12": { schoolId: "a", number: "12", personType: "student", personId: "e" },
  "biometricTerminals/t": { terminalId: "t", schoolId: "a", serialNumber: "SN-A-001", status: "connected", firstSync: { schoolId: "a", at: "2026-12-01T06:00:00Z" } }, "biometricTerminalKeys/t": { terminalId: "t", schoolId: "a", status: "active", keyHash: hashTerminalKey(KEY) },
  "biometricPassages/vrai": { ...year, terminalId: "t", personType: "student", personId: "autre", localDate: DAY, localTime: "07:10", receivedAt: "2026-12-01T06:00:00Z", outcome: "present", flags: [] },
  "biometricTerminalCoverage/presence-round__a": { schoolId: "a", since: "2026-12-10", days: {} },
  ...extra,
});
function school(extra: Record<string, Row> = {}) {
  const { rows, db } = fakeDb(seed(extra));
  const pass = (time: string, receivedAt = at(time), more: Row = {}) => {
    const eventTime = `${DAY}T${time}:00+01:00`;
    return receiveTerminalPassages({ db, key: KEY, nowMs: receivedAt, rateLimit: async () => undefined, body: { terminalSerial: "SN-A-001", passages: [{ idempotencyKey: `hikvision:SN-A-001:${time}`, terminalSerial: "SN-A-001", employeeNo: "12", eventTime, eventTimeUtc: new Date(eventTime).toISOString(), schoolTimeZone: "Africa/Kinshasa",
      terminalTime: eventTime, terminalOffset: "+01:00", eventNo: Number(time.replace(":", "")), verification: "fingerprint", terminalVerifyMode: "cardOrFp", clockDriftSeconds: 3, flags: [], readAtUtc: new Date(eventTime).toISOString(), ...more }] } } as never) as Promise<Row>;
  };
  const list = (name: string, more: (row: Row) => boolean = () => true) => [...rows].filter(([key, row]) => key.startsWith(`${name}/`) && more(row)).map(([, row]) => row);
  const verdict = async (time: string) => {
    rows.set("biometricTerminalCoverage/t", { terminalId: "t", schoolId: "a", covered: [{ from: "2026-12-10T06:00:00.000Z", to: new Date(at(time)).toISOString() }], unreachable: [], state: "ok", stateAt: new Date(at(time)).toISOString() });
    await runPresenceRound({ db, schoolId: "a", nowMs: at(time) } as never);
    return list("notifications", (row) => row.event === "attendance_verdict").map((row) => row.body);
  };
  const shown = async (time: string) => { const week = await readStudentPresence({ db, caller: { uid: "dd", role: "discipline_director", schoolId: "a" }, body: { schoolId: "a", schoolYearId: "y", dates: [DAY] }, nowMs: at(time) } as never) as { groups: { days: Record<string, string> }[] }; return week.groups[0]!.days[DAY]; };
  return { rows, db, pass, list, verdict, shown };
}

describe("P5 : passage après la fin des cours", () => {
  it("horaire défini : gardé dans l'historique, sans présence, sans retard, sans message ; le verdict et l'écran restent « absent »", async () => {
    const { pass, list, verdict, shown } = school(HOURS);
    expect(await verdict("12:20")).toEqual(["Mireille est absente aujourd'hui."]);
    expect(await pass("13:05")).toMatchObject({ ok: true, saved: 1, attendanceWritten: 0, results: [{ outcome: "after_classes" }] });
    expect(list("biometricPassages", (row) => row.personId === "e")).toMatchObject([{ localTime: "13:05", outcome: "after_classes", attendanceWritten: false }]);
    expect(list("attendance")).toEqual([]);
    expect(await verdict("13:10")).toEqual(["Mireille est absente aujourd'hui."]);
    expect(list("notifications", (row) => row.event === "student_late")).toEqual([]);
    expect(await shown("13:10")).toBe("absent");
  });
  it("horaire non défini : la fin est l'heure d'arrivée + 5 h", async () => {
    for (const [time, outcome, written] of [["12:30", "late", 1], ["12:31", "after_classes", 0]] as const) {
      const { pass, list } = school();
      expect(await pass(time)).toMatchObject({ attendanceWritten: written, results: [{ outcome }] });
      expect(list("notifications", (row) => row.event === "student_late")).toHaveLength(written);
    }
  });
  it("passage du matin REÇU après la fin : compte à son heure réelle, avec son avis de retard", async () => {
    for (const extra of [HOURS, {}]) {
      const onTime = school(extra), late = school(extra);
      expect(await onTime.pass("07:22", at("15:00"))).toMatchObject({ attendanceWritten: 1, results: [{ outcome: "present" }] });
      expect(await onTime.verdict("15:10")).toEqual(["Mireille est présente aujourd'hui (arrivée à 7 h 22)."]);
      await late.pass("07:52", at("15:00"));
      expect(late.list("attendance")).toMatchObject([{ status: "late" }]);
      expect(late.list("notifications", (row) => row.event === "student_late")).toHaveLength(1);
    }
  });
  it("arrivée le matin puis passage après la fin : l'arrivée du matin reste", async () => {
    const { pass, list } = school(HOURS);
    await pass("07:22"); await pass("13:30");
    expect(list("attendance")).toMatchObject([{ status: "present", recordedAt: "2026-12-14T06:22:00.000Z" }]);
  });
  it("heure corrigée acceptée, ou numéro attribué plus tard : même règle", async () => {
    const stored = { ...year, id: "bp__x", terminalId: "t", personNumber: "12", personType: "student", personId: "e", localDate: DAY, localTime: "13:05", occurredAt: "2026-12-14T12:05:00.000Z", verification: "fingerprint", verificationRule: "card_or_fingerprint", flags: [], attendanceWritten: false };
    const caller = { uid: "dd", role: "discipline_director", schoolId: "a" };
    const corrected = school({ ...HOURS, "biometricPassages/bp__x": { ...stored, outcome: "to_check", correctedLocalDate: DAY, correctedLocalTime: "13:05" } });
    await expect(acceptPassageTime({ db: corrected.db, caller, body: { schoolId: "a", passageId: "bp__x" }, nowMs: at("14:00") } as never)).resolves.toMatchObject({ outcome: "after_classes", attendanceWritten: false });
    const later = school({ ...HOURS, "biometricPassages/bp__x": { ...stored, personType: null, personId: null, outcome: "unknown_person" } });
    await expect(countPastPassages({ db: later.db, caller, body: { schoolId: "a", number: "12" }, nowMs: at("14:00") } as never)).resolves.toMatchObject({ counted: 1, attendanceWritten: 0 });
    for (const one of [corrected, later]) expect(one.list("attendance")).toEqual([]);
  });
  it("classe introuvable dans une école qui a des classes : le passage compte comme avant", async () => {
    const { pass } = school({ ...HOURS, "students/e": { ...seed()["students/e"], className: "Classe inconnue" } });
    expect(await pass("13:05")).toMatchObject({ results: [{ outcome: "late" }] });
  });
  it("mot affiché en français, jamais un code", () => { expect(outcomeLabel("after_classes")).toBe("Après les cours"); });
  it("fin des cours : à la minute près ; inconnue sans horaire ni heure d'arrivée", () => {
    expect([classEnd({ end: "12:30" }, null), classEnd(null, "07:30"), classEnd(null, null)]).toEqual(["12:30", "12:30", null]);
    expect([afterClasses("12:30", "12:30"), afterClasses("12:31:00", "12:30"), afterClasses("20:00", null)]).toEqual([false, true, false]);
  });
});
describe("Choix isolés, en attente du oui", () => {
  it("V7 — une coupure courte met encore « À vérifier » ; V8 — une seule alerte pour toute la panne", () => {
    const cuts = [{ from: 0, to: 5 * 60_000 }, { from: 0, to: 15 * 60_000 }];
    expect([CHOICES.shortCutToVerify, CHOICES.alertEveryDay]).toEqual([true, false]);
    expect(cutsForVerdict(cuts)).toEqual(cuts);
    try { CHOICES.shortCutToVerify = false; expect(cutsForVerdict(cuts)).toEqual([cuts[1]]); } finally { CHOICES.shortCutToVerify = true; }
  });
});
