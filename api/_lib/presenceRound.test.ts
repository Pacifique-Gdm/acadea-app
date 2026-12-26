// Tour des présences (décisions définitives de Pacifique, 26/12/2026) : un essai par détail, avec son numéro.
import { describe, expect, it } from "vitest";
import { reminderDue } from "./firstCourseReminder.js";
import { requestPresenceRound, runPresenceRound, runPresenceRounds } from "./presenceRound.js";
import { readStudentPresence } from "./studentPresence.js";

type Row = Record<string, unknown>;
const DAY = "2026-12-15"; // mardi, Kinshasa (UTC+1) : matin 07:30-12:30, après-midi 13:00-17:00
const at = (time: string, day = DAY) => Date.parse(`${day}T${time}:00+01:00`);
function fakeDb(seed: Record<string, Row>) {
  const rows = new Map(Object.entries(seed));
  const snap = (path: string) => ({ exists: rows.has(path), id: path.split("/").pop(), data: () => structuredClone(rows.get(path)) });
  const set = (ref: { path: string }, data: Row) => { rows.set(ref.path, structuredClone(data)); };
  const doc = (path: string) => ({ path, get: async () => snap(path), set: async (data: Row) => set({ path }, data) });
  const query = (name: string, filters: [string, unknown][]) => ({
    where: (field: string, _op: string, value: unknown) => query(name, [...filters, [field, value]]),
    limit: () => query(name, filters),
    get: async () => ({ docs: [...rows.keys()].filter((key) => key.startsWith(`${name}/`) && filters.every(([field, value]) => rows.get(key)?.[field] === value)).map(snap) }),
  });
  const db = { doc, collection: (name: string) => query(name, []), batch: () => ({ set, commit: async () => undefined }), runTransaction: async (run: (transaction: unknown) => unknown) => run({ get: (ref: { path: string }) => snap(ref.path), set }) };
  return { rows, db };
}
const year = { schoolId: "a", schoolYearId: "y" };
const pupil = (id: string, prenom: string, sexe: string, className: string, parentId = `par-${id}`) => ({ [`students/${id}`]: { ...year, nom: "FICTIF", prenom, className, status: "ACTIVE", parentId, sexe } });
const parent = (id: string, studentIds: string[], userId = `compte-${id}`) => ({ [`parents/${id}`]: { schoolId: "a", studentIds }, [`users/${userId}`]: { role: "parent", schoolId: "a", parentId: id, status: "active" } });
const passage = (personId: string, localTime: string, extra: Row = {}) => ({ ...year, terminalId: "t", personType: "student", personId, localDate: DAY, localTime, receivedAt: `${DAY}T08:00:00Z`, outcome: "present", flags: [], ...extra });
const record = (id: string, status: string, source = "manual", day = DAY) => ({ [`attendance/attendance__a__y__${id}__${day}`]: { ...year, studentId: id, attendanceDate: day, status, source } });
const PRIMARY = "1ère année primaire", SECONDARY = "1ère Humanité";
const seed = (extra: Record<string, Row> = {}): Record<string, Row> => ({
  "schools/a": { status: "active", name: "C.S Fictif", timeZone: "Africa/Kinshasa", activeSchoolYearId: "y", educationLevels: ["Primaire", "Secondaire"] },
  "users/dd": { role: "discipline_director", schoolId: "a", sectionIds: ["Primaire", "Secondaire"] }, "users/dp": { role: "discipline_director", schoolId: "a", sectionIds: ["Primaire"] },
  "users/ds": { role: "discipline_director", schoolId: "a", sectionIds: ["Secondaire"] }, "users/sans-section": { role: "discipline_director", schoolId: "a" },
  "users/admin": { role: "school_admin", schoolId: "a" }, "users/sec": { role: "secretary", schoolId: "a" }, "users/de": { role: "study_director", schoolId: "a", sectionIds: ["Primaire", "Secondaire"] },
  "users/caisse": { role: "cashier", schoolId: "a" }, "users/autre-ecole": { role: "secretary", schoolId: "b" },
  "classes/p": { ...year, name: PRIMARY, vacation: "morning" }, "classes/s": { ...year, name: SECONDARY, vacation: "afternoon" },
  "schedulePeriods/m": { ...year, startTime: "07:30", endTime: "12:30", type: "course", active: true, vacation: "morning", dayScope: "weekdays" },
  "schedulePeriods/s": { ...year, startTime: "13:00", endTime: "17:00", type: "course", active: true, vacation: "afternoon", dayScope: "weekdays" },
  "schedulePeriods/r": { ...year, startTime: "09:40", endTime: "10:00", type: "recess", active: true, vacation: "morning", dayScope: "weekdays" },
  "attendanceSettings/attendance-settings__a__y": { ...year, defaultLateAfter: "07:30" },
  ...pupil("mireille", "Mireille", "F", PRIMARY), ...parent("par-mireille", ["mireille"]), ...pupil("jonathan", "Jonathan", "M", PRIMARY), ...parent("par-jonathan", ["jonathan"]),
  "biometricTerminals/t": { schoolId: "a", status: "connected", lastSyncAt: "2026-12-15T07:00:00Z", firstSync: { schoolId: "a", at: "2026-12-10T06:00:00Z" } }, "biometricTerminalKeys/k": { schoolId: "a", terminalId: "t", status: "active" },
  "biometricPassages/1": passage("mireille", "07:22"), ...record("mireille", "present", "biometric"),
  "biometricTerminalCoverage/presence-round__a": { schoolId: "a", since: "2026-12-10", days: {} },
  ...extra,
});
/** Une école : round(heure) lance un tour ; le terminal a tout envoyé jusque-là, sauf autre état donné. */
function school(extra: Record<string, Row> = {}) {
  const { rows, db } = fakeDb(seed(extra));
  const terminal = (time: string, state = "ok", until = time, day = DAY) => rows.set("biometricTerminalCoverage/t", { terminalId: "t", schoolId: "a", covered: [{ from: "2026-12-10T06:00:00.000Z", to: new Date(at(until, day)).toISOString() }], unreachable: [], state, stateAt: new Date(at(time, day)).toISOString() });
  const notes = (event: string) => [...rows.entries()].filter(([key, row]) => key.startsWith("notifications/") && row.event === event).map(([, row]) => row);
  const texts = (event: string) => Object.fromEntries(notes(event).map((row) => [row.recipientUserId, row.body]));
  const round = async (time: string, { state = "ok", until = time, day = DAY, force = false } = {}) => { terminal(time, state, until, day); return runPresenceRound({ db, schoolId: "a", nowMs: at(time, day), force } as never); };
  const down = (time: string) => round(time, { state: "unreachable", until: "07:00" });
  const verdicts = () => texts("attendance_verdict");
  return { rows, db, round, down, notes, texts, verdicts, set: (more: Record<string, Row>) => Object.entries(more).forEach(([key, row]) => rows.set(key, row)) };
}
const MIREILLE = "Mireille est présente aujourd'hui (arrivée à 7 h 22).", JONATHAN = "Jonathan est absent aujourd'hui.";
const NO_HOURS = Object.fromEntries(["m", "s", "r"].map((id) => [`schedulePeriods/${id}`, { ...year, active: false }]));

describe("Terminal en panne pendant les heures de cours (2)", () => {
  it("2.1 à 2.5 — chacun est prévenu aussitôt, une seule fois, avec l'heure calculée ; personne d'autre", async () => {
    const { down, texts, notes } = school();
    await down("08:00"); await down("08:10");
    const other = "Le terminal ne fonctionne pas. Que le Directeur de discipline fasse la présence manuelle juste après la récréation (vers 10 h 00).";
    const own = "Le terminal ne fonctionne pas. Faites la présence manuelle juste après la récréation (vers 10 h 00).";
    expect(texts("terminal_down")).toEqual({ dd: own, dp: own, sec: other, admin: other, de: other });
    expect(notes("terminal_down")).toHaveLength(5);
  });
  it("2 — avant les cours, terminal qui répond, ou simple silence : personne n'est dérangé", async () => {
    const { down, round, texts } = school();
    await down("07:00"); await round("08:00"); await round("08:10", { until: "07:00" });
    expect(texts("terminal_down")).toEqual({});
  });
  it("2.5 — panne après la récréation : faire la présence maintenant", async () => {
    const { down, texts } = school();
    await down("11:00");
    expect(texts("terminal_down").dp).toBe("Le terminal ne fonctionne pas. Faites la présence manuelle maintenant.");
  });
});

describe("Liste après la récréation (4)", () => {
  it("4.1 — même quand le terminal marche : les élèves sans passage, à chaque Directeur de discipline pour ses sections", async () => {
    const { round, texts, notes } = school();
    await round("09:50");
    expect(texts("roll_call_list")).toEqual({});
    await round("10:00"); await round("10:10");
    const text = "1 élève sans passage au terminal, à vérifier en classe. 1ère année primaire : FICTIF Jonathan.";
    expect(texts("roll_call_list")).toEqual({ dd: text, dp: text });
    expect(notes("roll_call_list")).toHaveLength(2);
    expect(JSON.stringify(notes("roll_call_list").map((row) => row.pushBody))).not.toContain("Jonathan");
  });
  it("4.1 — tout le monde est passé ou déjà noté : aucune liste", async () => {
    const { round, texts } = school(record("jonathan", "present"));
    await round("10:00");
    expect(texts("roll_call_list")).toEqual({});
  });
});

describe("Verdict et message aux parents (5 et 6)", () => {
  it("5.1, 5.4, 5.5, 6.1, 6.3 et 6.4 — à 11 h 50, présence comme absence, un seul message", async () => {
    const { round, verdicts, notes } = school();
    await round("11:40");
    expect(verdicts()).toEqual({});
    await round("11:50"); await round("12:00"); await round("13:30"); await round("17:30");
    expect(verdicts()).toEqual({ "compte-par-mireille": MIREILLE, "compte-par-jonathan": JONATHAN });
    expect(notes("attendance_verdict")).toHaveLength(2);
    expect(notes("attendance_verdict")[0]).toMatchObject({ type: "attendance", read: false, sendBefore: "2026-12-15T23:00:00.000Z", destination: "/dashboard" });
  });
  it("5.2 et 3.2 — école sans horaire défini : liste à 10 h 00, verdict à 11 h 50", async () => {
    const { round, verdicts, texts } = school(NO_HOURS);
    await round("09:55"); expect(texts("roll_call_list")).toEqual({});
    await round("10:00"); expect(Object.keys(texts("roll_call_list"))).toEqual(["dd", "dp"]);
    await round("11:45"); expect(verdicts()).toEqual({});
    await round("11:50"); expect(verdicts()).toEqual({ "compte-par-mireille": MIREILLE, "compte-par-jonathan": JONATHAN });
  });
  it("5.2 — école sans horaire NI classe enregistrée : même heure, jamais un jour sans cours", async () => {
    const bare = { ...NO_HOURS, "classes/p": { ...year, active: false, name: PRIMARY }, "classes/s": { ...year, active: false, name: SECONDARY } };
    const { round, verdicts } = school(bare);
    await round("11:50");
    expect(verdicts()).toEqual({ "compte-par-mireille": MIREILLE, "compte-par-jonathan": JONATHAN });
  });
  it("5.3 et V1 — présence manuelle après le verdict : l'écran est corrigé, aucun second message", async () => {
    const { round, verdicts, notes, set } = school();
    await round("11:50");
    set(record("jonathan", "present"));
    await round("12:00", { force: true }); await round("13:30");
    expect(verdicts()["compte-par-jonathan"]).toBe(JONATHAN);
    expect(notes("attendance_verdict")).toHaveLength(2);
  });
  it("5.4 et 6.2 — présence notée à la main avant le verdict : présent, sans heure", async () => {
    const { round, verdicts } = school(record("jonathan", "present"));
    await round("11:50");
    expect(verdicts()["compte-par-jonathan"]).toBe("Jonathan est présent aujourd'hui.");
  });
  it("5.6 — « Absent » noté à la main l'emporte sur un passage au terminal", async () => {
    const { round, verdicts } = school(record("mireille", "absent"));
    await round("11:50");
    expect(verdicts()["compte-par-mireille"]).toBe("Mireille est absente aujourd'hui.");
  });
  it("5.7 et 5.8 — panne SANS présence manuelle : ni « Absent » ni message, « À vérifier », et une relance", async () => {
    const { down, verdicts, texts, notes, db } = school();
    await down("08:00"); await down("11:50"); await down("12:00"); await down("12:40");
    expect(verdicts()).toEqual({ "compte-par-mireille": MIREILLE });
    const text = "1 élève « À vérifier » : faites la présence manuelle maintenant. 1ère année primaire : FICTIF Jonathan.";
    expect(texts("roll_call_reminder")).toEqual({ dd: text, dp: text });
    expect(notes("roll_call_reminder")).toHaveLength(2);
    const week = await readStudentPresence({ db, caller: { uid: "dd", role: "discipline_director", schoolId: "a" }, body: { schoolId: "a", schoolYearId: "y", dates: [DAY] }, nowMs: at("12:40") } as never) as { groups: { students: string[]; days: Record<string, string> }[] };
    expect(week.groups.find((group) => group.students.includes("jonathan"))?.days[DAY]).toBe("to_verify");
  });
  it("5.7 et 6.2 — panne AVEC présence manuelle : verdict normal à 11 h 50, aucune relance", async () => {
    const { down, verdicts, texts } = school(record("jonathan", "absent"));
    await down("08:00"); await down("11:50");
    expect(verdicts()).toEqual({ "compte-par-mireille": MIREILLE, "compte-par-jonathan": JONATHAN });
    expect(texts("roll_call_reminder")).toEqual({});
  });
  it("5.7 et 6.2 — présence manuelle faite après la relance : le parent est prévenu aussitôt", async () => {
    const { down, verdicts, set, db } = school();
    await down("11:50");
    set(record("jonathan", "present"));
    const ask = (uid: string, role = "discipline_director") => requestPresenceRound({ db, caller: { uid, role, schoolId: "a" }, body: { schoolId: "a", schoolYearId: "y", date: DAY, studentIds: ["jonathan"] }, nowMs: at("11:55") } as never);
    await expect(ask("admin", "school_admin")).rejects.toMatchObject({ statusCode: 403 });
    await expect(ask("sans-section")).rejects.toMatchObject({ statusCode: 403 });
    await ask("dd");
    expect(verdicts()["compte-par-jonathan"]).toBe("Jonathan est présent aujourd'hui.");
  });
  it("données du terminal attendues : le message attend, puis part à la reprise, même le lendemain avec la bonne date", async () => {
    const { round, verdicts } = school();
    await round("11:50", { until: "11:00" });
    expect(verdicts()).toEqual({ "compte-par-mireille": MIREILLE });
    await round("08:00", { day: "2026-12-16" });
    expect(verdicts()["compte-par-jonathan"]).toBe("Jonathan était absent le 15/12/2026.");
  });
});

describe("Une seule notification par parent (6.5)", () => {
  const family = { ...pupil("mireille", "Mireille", "F", PRIMARY, "par"), ...pupil("jonathan", "Jonathan", "M", PRIMARY, "par"), ...parent("par", ["mireille", "jonathan"]) };
  it("6.5 et 6.6 — parent avec deux enfants : une seule notification", async () => {
    const { round, verdicts, notes } = school(family);
    await round("11:50"); await round("12:00");
    expect(verdicts()).toEqual({ "compte-par": "Mireille : présente · Jonathan : absent" });
    expect(notes("attendance_verdict")).toHaveLength(1);
  });
  it("V2 (attend le oui) — enfants aux heures de fin différentes : un seul message, au dernier verdict", async () => {
    const { round, verdicts, notes } = school({ ...family, ...pupil("jonathan", "Jonathan", "M", SECONDARY, "par") });
    await round("11:50"); expect(verdicts()).toEqual({});
    await round("16:20"); await round("17:00");
    expect(verdicts()).toEqual({ "compte-par": "Mireille : présente · Jonathan : absent" });
    expect(notes("attendance_verdict")).toHaveLength(1);
  });
  it("6.5 et 5.7 — un enfant « À vérifier » : jamais « absent » ; l'autre est annoncé à la fin des cours, une seule fois", async () => {
    const { down, verdicts, notes } = school(family);
    await down("11:50"); await down("12:10"); expect(verdicts()).toEqual({});
    await down("12:30"); await down("14:00");
    expect(verdicts()).toEqual({ "compte-par": MIREILLE });
    expect(notes("attendance_verdict")).toHaveLength(1);
  });
  it("6.5 — famille avec deux comptes : un message chacun, aucun compte ne voit celui de l'autre", async () => {
    const { round, notes } = school({ ...family, "users/second": { role: "parent", schoolId: "a", parentId: "par", status: "active" } });
    await round("11:50");
    expect(notes("attendance_verdict").map((row) => row.recipientUserId).sort()).toEqual(["compte-par", "second"]);
    expect(notes("attendance_verdict").some((row) => "parentId" in row)).toBe(false);
  });
  it("6 — jamais au parent d'un autre élève, à un compte arrêté, ni à une autre école", async () => {
    const { round, verdicts } = school({ "parents/par-jonathan": { schoolId: "a", studentIds: ["autre"] }, "users/compte-par-mireille": { role: "parent", schoolId: "a", parentId: "par-mireille", status: "inactive" }, "users/voleur": { role: "parent", schoolId: "b", parentId: "par-mireille" } });
    await round("11:50");
    expect(verdicts()).toEqual({});
  });
});

describe("Aucun verdict, aucune alerte, aucune notification (7)", () => {
  const silent = async (extra: Record<string, Row>, day = DAY) => {
    const one = school(extra);
    for (const [time, state] of [["08:00", "unreachable"], ["10:00", "ok"], ["11:50", "ok"], ["16:30", "unreachable"]]) await one.round(time!, { state: state!, day });
    return [...one.rows.keys()].filter((key) => key.startsWith("notifications/"));
  };
  it("7.1 — pendant une pause de l'école", async () => { expect(await silent({ "schoolPauses/n": { schoolId: "a", name: "Vacances", ranges: [{ section: null, from: DAY, to: DAY }] } })).toEqual([]); });
  it("7.1 — pause d'une section : les autres sections continuent", async () => {
    const { down, texts } = school({ "schoolPauses/n": { schoolId: "a", name: "Pause", ranges: [{ section: "Primaire", from: DAY, to: DAY }] } });
    await down("08:00"); expect(texts("terminal_down")).toEqual({});
    await down("14:00"); expect(Object.keys(texts("terminal_down")).sort()).toEqual(["admin", "dd", "de", "ds", "sec"]);
  });
  it("7.2 — un jour sans cours", async () => {
    expect(await silent({ "attendanceSettings/attendance-settings__a__y": { ...year, defaultLateAfter: "07:30", schoolDays: ["monday"] } })).toEqual([]);
    expect(await silent({ ...NO_HOURS, "attendanceSettings/attendance-settings__a__y": { ...year, defaultLateAfter: "07:30", schoolDays: ["monday"] } })).toEqual([]);
  });
  it("7.3 — école fermée (dimanche), ou école arrêtée", async () => {
    expect(await silent({}, "2026-12-13")).toEqual([]);
    expect(await silent({ "schools/a": { status: "suspended", timeZone: "Africa/Kinshasa", activeSchoolYearId: "y" } })).toEqual([]);
  });
  it("terminal pas encore activé par un vrai passage : rien", async () => {
    expect(await silent({ "biometricPassages/1": {} })).toEqual([]);
    expect(await silent({ "biometricTerminalKeys/k": { schoolId: "a", terminalId: "t", status: "revoked" } })).toEqual([]);
  });
});

describe("Sûreté du tour", () => {
  it("premier tour de l'école dans l'après-midi : aucun vieux message ; les heures à venir partent", async () => {
    const { rows, round, verdicts } = school();
    rows.delete("biometricTerminalCoverage/presence-round__a");
    await round("15:00"); await round("15:10");
    expect(verdicts()).toEqual({});
  });
  it("deux tours en même temps : aucun message en double ; un tour coupé est repris", async () => {
    const { rows, db, round, notes } = school();
    rows.set("biometricTerminalCoverage/presence-round__a", { schoolId: "a", since: "2026-12-10", days: {}, lockUntil: new Date(at("11:51")).toISOString() });
    expect(await round("11:50")).toEqual({ sent: 0 });
    expect(await round("11:52")).toEqual({ sent: 2 });
    expect(await runPresenceRounds({ db, nowMs: at("11:53") } as never)).toEqual({ schools: 1, sent: 0, failed: 0 });
    expect(notes("attendance_verdict")).toHaveLength(2);
  });
});

describe("Enseignants : avant le premier cours (8)", () => {
  const course = at("07:30"), due = (minutes: number) => (reminderDue(course, course - minutes * 60_000) as { minutes: number } | undefined)?.minutes;
  it("8.1 — à 30 minutes, jamais moins", () => { expect([40, 35, 31, 30, 29].map(due)).toEqual([30, 30, 30, undefined, undefined]); });
  it("8.2 — à 15 minutes, jamais moins", () => { expect([25, 20, 16, 15, 14].map(due)).toEqual([15, 15, 15, undefined, undefined]); });
});
