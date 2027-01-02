// Tour des présences (décisions définitives de Pacifique, 26/12/2026) : un essai par détail, avec son numéro.
import { describe, expect, it } from "vitest";
import { enrollmentId } from "./biometricSync.js";
import { nextPassMs, reminderDue } from "./firstCourseReminder.js";
import { requestPresenceRound, runPresenceRound, runPresenceRounds } from "./presenceRound.js";
import { recordTerminalCoverage } from "./terminalCoverage.js";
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
/** Élève déjà enregistré au terminal (carte). */
const card = (id: string) => ({ [`biometricPersonNumbers/${enrollmentId("a", "student", id)}`]: { schoolId: "a", personType: "student", personId: id, firstCardAt: "2026-12-01T06:00:00.000Z" } });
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
  "attendanceSettings/attendance-settings__a__y": { ...year, defaultLateAfter: "07:30", classLateAfter: { [SECONDARY]: "13:00" } },
  ...card("mireille"), ...card("jonathan"),
  ...pupil("mireille", "Mireille", "F", PRIMARY), ...parent("par-mireille", ["mireille"]), ...pupil("jonathan", "Jonathan", "M", PRIMARY), ...parent("par-jonathan", ["jonathan"]),
  "biometricTerminals/t": { schoolId: "a", status: "connected", lastSyncAt: "2026-12-15T07:00:00Z", firstSync: { schoolId: "a", at: "2026-12-10T06:00:00Z" } }, "biometricTerminalKeys/k": { schoolId: "a", terminalId: "t", status: "active" },
  "biometricPassages/ancien": { schoolId: "a", terminalId: "t", receivedAt: "2026-12-10T06:00:00Z" }, // premier vrai passage
  "biometricPassages/1": passage("mireille", "07:22"), ...record("mireille", "present", "biometric"),
  "biometricTerminalCoverage/presence-round__a": { schoolId: "a", since: "2026-12-10", days: {} },
  ...extra,
});
/** Une école : round(heure) lance un tour ; le terminal a tout envoyé jusque-là, sauf autre état donné. */
function school(extra: Record<string, Row> = {}) {
  const { rows, db } = fakeDb(seed(extra));
  const terminal = (time: string, state = "ok", until = time, day = DAY) => rows.set("biometricTerminalCoverage/t", { terminalId: "t", schoolId: "a", covered: [{ from: "2026-12-10T06:00:00.000Z", to: new Date(at(until, day)).toISOString() }], unreachable: [], state, stateAt: new Date(at(time, day)).toISOString(), ...(state === "unreachable" ? { downSince: new Date(at(time, day) - 50 * 60_000).toISOString() } : {}) });
  const notes = (event: string) => [...rows.entries()].filter(([key, row]) => key.startsWith("notifications/") && row.event === event).map(([, row]) => row);
  const texts = (event: string) => Object.fromEntries(notes(event).map((row) => [row.recipientUserId, row.body]));
  const round = async (time: string, { state = "ok", until = time, day = DAY, force = null as string | null } = {}) => { terminal(time, state, until, day); return runPresenceRound({ db, schoolId: "a", nowMs: at(time, day), force } as never); };
  const down = (time: string) => round(time, { state: "unreachable", until: "07:00" });
  const verdicts = () => texts("attendance_verdict");
  return { rows, db, round, down, notes, texts, verdicts, set: (more: Record<string, Row>) => Object.entries(more).forEach(([key, row]) => rows.set(key, row)) };
}
/** Récréation de l'après-midi, de 14 h 50 à 15 h 10 : alerte de panne possible à partir de 15 h 40. */
const EVENING_RECESS = { "schedulePeriods/r2": { ...year, startTime: "14:50", endTime: "15:10", type: "recess", active: true, vacation: "afternoon", dayScope: "weekdays" } };
const MIREILLE = "Mireille est présente aujourd'hui (arrivée à 7 h 22).", JONATHAN = "Jonathan est absent aujourd'hui.";
const NO_HOURS = Object.fromEntries(["m", "s", "r"].map((id) => [`schedulePeriods/${id}`, { ...year, active: false }]));

describe("Terminal en panne pendant les heures de cours (2)", () => {
  // 29/12/2026 (Pacifique) : 40 minutes de panne au moins, jamais avant la fin de la récréation (10 h 00) + 30 minutes, une seule alerte par panne, texte prudent, le même pour tous.
  it("chacun est prévenu une seule fois, avec le début de la panne ; personne d'autre", async () => {
    const { down, texts, notes } = school();
    await down("08:20"); await down("10:20"); expect(texts("terminal_down")).toEqual({});
    await down("10:30"); await down("10:40");
    const body = "Le terminal ne répond plus depuis 9 h 40 : à vérifier (coupure de courant ou de connexion possible).";
    expect(texts("terminal_down")).toEqual({ dd: body, dp: body, sec: body, admin: body, de: body });
    expect(notes("terminal_down").every((row) => row.title === "Terminal à vérifier")).toBe(true);
    expect(notes("terminal_down")).toHaveLength(5);
  });
  it("2 — avant les cours, terminal qui répond, ou simple silence : personne n'est dérangé", async () => {
    const { down, round, texts } = school();
    await down("07:00"); await round("08:00"); await round("10:40", { until: "07:00" });
    expect(texts("terminal_down")).toEqual({});
  });
  it("panne commencée avant les cours, ou tôt le matin : jamais avant la récréation + 30 minutes", async () => {
    const { rows, db, texts } = school(), tour = (time: string) => runPresenceRound({ db, schoolId: "a", nowMs: at(time) } as never);
    rows.set("biometricTerminalCoverage/t", { terminalId: "t", schoolId: "a", covered: [], unreachable: [], state: "unreachable", stateAt: new Date(at("05:30")).toISOString(), downSince: new Date(at("05:30")).toISOString() });
    for (const time of ["06:10", "08:10", "10:29"]) await tour(time);
    expect(texts("terminal_down")).toEqual({});
    await tour("10:30"); expect(texts("terminal_down").dd).toContain("depuis 5 h 30 :");
  });
  it("récréation inconnue ou aucun horaire : début des cours + 3 h 30, puis + 30 minutes", async () => {
    for (const extra of [{ "schedulePeriods/r": { ...year, active: false } }, NO_HOURS] as Record<string, Row>[]) {
      const { down, texts } = school(extra);
      await down("10:40"); await down("11:29"); expect(texts("terminal_down")).toEqual({});
      await down("11:30"); expect(Object.keys(texts("terminal_down")).sort()).toEqual(["admin", "dd", "de", "dp", "sec"]);
    }
  });
  it("journée trop courte, ou début des cours inconnu : aucune alerte", async () => {
    const evening = school(); await evening.down("16:50"); expect(evening.texts("terminal_down")).toEqual({});
    const unknown = school({ ...NO_HOURS, "attendanceSettings/attendance-settings__a__y": { ...year } });
    for (const time of ["10:40", "12:00", "15:50"]) await unknown.down(time);
    expect(unknown.texts("terminal_down")).toEqual({});
  });
  it("panne commencée 10 minutes avant le verdict : aucun « absent », même sans alerte", async () => {
    const { rows, db, texts, verdicts } = school(), tour = (time: string) => runPresenceRound({ db, schoolId: "a", nowMs: at(time) } as never);
    rows.set("biometricTerminalCoverage/t", { terminalId: "t", schoolId: "a", covered: [{ from: "2026-12-10T06:00:00.000Z", to: new Date(at("11:38")).toISOString() }], unreachable: [], state: "unreachable", stateAt: new Date(at("11:40")).toISOString(), downSince: new Date(at("11:40")).toISOString() });
    for (const time of ["11:50", "12:00", "12:10"]) await tour(time);
    expect(verdicts()).toEqual({ "compte-par-mireille": MIREILLE }); expect(texts("terminal_down")).toEqual({});
  });
});

describe("Panne d'au moins 40 minutes, puis retour (2.6 à 2.9)", () => {
  /** Vraies fiches d'état : says(heure, état, coupures) = un envoi de Sync ; tour(heure) = le programme de 10 minutes. */
  const live = (extra: Record<string, Row> = {}) => {
    const one = school(extra), span = (from: string, to: string) => ({ from: at(from), to: at(to) });
    const tour = (time: string, day = DAY) => runPresenceRound({ db: one.db, schoolId: "a", nowMs: at(time, day) } as never);
    const says = async (time: string, state: string, unreachable: { from: number; to: number }[] = [], terminalId = "t", day = DAY) => {
      await recordTerminalCoverage({ db: one.db, terminalId, schoolId: "a", nowIso: new Date(at(time, day)).toISOString(), report: { state, covered: { from: at("07:00", "2026-12-10"), to: at("07:25") }, unreachable } } as never);
      await tour(time, day);
    };
    return { ...one, span, tour, says };
  };
  const WARNED = ["admin", "dd", "de", "dp", "sec"], names = (value: object) => Object.keys(value).sort();
  it("2.6 et 2.7 — panne de 5 minutes : aucune alerte, aucun message de retour", async () => {
    const { says, tour, span, texts } = live();
    await says("10:32", "unreachable"); await says("10:37", "ok", [span("10:27", "10:37")]);
    await tour("10:40"); await tour("10:50"); await says("11:07", "ok"); await tour("11:20");
    expect([texts("terminal_down"), texts("terminal_back")]).toEqual([{}, {}]);
  });
  it("coupure de 39 minutes : aucun message, ni alerte ni retour", async () => {
    const { says, tour, span, texts } = live();
    await says("10:32", "unreachable"); await tour("10:50"); await tour("11:11"); await says("11:11", "ok", [span("10:27", "11:11")]); await tour("11:20"); await tour("11:40");
    expect([texts("terminal_down"), texts("terminal_back")]).toEqual([{}, {}]);
  });
  it("2.6 — alerte à partir de 40 minutes, une seule fois, même si Sync répète l'état", async () => {
    const { says, tour, texts, notes } = live();
    await says("10:32", "unreachable"); await tour("10:40"); await says("10:52", "unreachable"); await tour("11:11");
    expect(texts("terminal_down")).toEqual({});
    await says("11:12", "unreachable"); await tour("11:20"); await tour("12:10");
    expect(names(texts("terminal_down"))).toEqual(WARNED);
    expect(notes("terminal_down")).toHaveLength(5);
  });
  it("2.6 — les 40 minutes partent du premier « unreachable » reçu, pas du début de la coupure", async () => {
    const { says, tour, span, texts } = live();
    await says("10:32", "unreachable", [span("10:20", "10:32")]); await tour("10:50"); await tour("11:11");
    expect(texts("terminal_down")).toEqual({});
    await tour("11:12"); expect(names(texts("terminal_down"))).toEqual(WARNED);
  });
  it("2.8 — retour : une seule fois, aux mêmes personnes, à l'heure de la première lecture réussie ; nouvelle panne, nouvelle alerte", async () => {
    const { says, tour, span, texts, notes } = live();
    await says("09:42", "unreachable"); await tour("10:29"); await tour("10:32"); await says("10:44", "ok", [span("09:37", "10:42")]); await tour("10:50");
    expect(texts("terminal_back")).toEqual(Object.fromEntries(WARNED.map((id) => [id, "Le terminal fonctionne de nouveau depuis 10 h 42."])));
    expect(notes("terminal_back")).toHaveLength(5);
    await says("11:02", "unreachable"); await tour("11:41"); expect(notes("terminal_down")).toHaveLength(5);
    await tour("11:42"); expect(notes("terminal_down")).toHaveLength(10);
  });
  it("matin et après-midi : chacun est prévenu à l'heure de sa section, une seule fois, puis un retour à tous", async () => {
    const { says, tour, span, texts, notes } = live(EVENING_RECESS);
    await says("09:42", "unreachable"); await tour("10:30"); await says("15:30", "unreachable"); expect(notes("terminal_down")).toHaveLength(5);
    await tour("15:40"); await tour("15:50"); expect(notes("terminal_down")).toHaveLength(6); expect(names(texts("terminal_down"))).toEqual([...WARNED, "ds"].sort());
    await says("16:02", "ok", [span("09:37", "16:01")]); await tour("16:10"); expect(notes("terminal_back")).toHaveLength(6);
  });
  it("2.8 — PC en veille, ou coupure non jointe : jamais une heure fausse", async () => {
    for (const cut of [[["09:37", "10:00"]], []] as [string, string][][]) {
      const { says, tour, span, texts } = live();
      await says("09:42", "unreachable"); await tour("10:32"); await says("11:00", "ok", cut.map(([from, to]) => span(from, to)));
      expect(texts("terminal_back").dd).toBe("Le terminal fonctionne de nouveau.");
    }
  });
  it("2.9 — panne avant la fin des cours, retour le soir ou le lendemain : aucun message de retour", async () => {
    const evening = live(EVENING_RECESS);
    await evening.says("16:10", "unreachable"); await evening.tour("16:50"); await evening.says("18:00", "ok", [evening.span("16:15", "18:00")]); await evening.tour("08:00", "2026-12-16");
    expect(names(evening.texts("terminal_down"))).toEqual(["admin", "dd", "de", "ds", "sec"]);
    expect(evening.texts("terminal_back")).toEqual({});
    const late = live(EVENING_RECESS);
    await late.says("16:55", "unreachable"); await late.tour("17:10"); await late.tour("17:30");
    expect(late.texts("terminal_down")).toEqual({});
  });
  it("2.7 — panne déjà finie, annoncée après coup : aucune alerte, mais « À vérifier » au verdict", async () => {
    const { says, tour, span, texts, verdicts } = live();
    await says("09:40", "ok", [span("08:00", "09:35")]); await tour("09:50"); await says("11:20", "ok"); await tour("11:50");
    expect([texts("terminal_down"), texts("terminal_back")]).toEqual([{}, {}]);
    expect(verdicts()).toEqual({ "compte-par-mireille": MIREILLE });
    expect(names(texts("roll_call_reminder"))).toEqual(["dd", "dp"]);
  });
  it("deux terminaux : une alerte au premier en panne, un retour quand TOUS fonctionnent", async () => {
    const { says, tour, span, texts, notes } = live({ "biometricTerminals/t2": { schoolId: "a", status: "connected", firstSync: { schoolId: "a", at: "2026-12-10T06:00:00Z" } }, "biometricTerminalKeys/k2": { schoolId: "a", terminalId: "t2", status: "active" } });
    await says("09:40", "unreachable"); await says("09:50", "unreachable", [], "t2"); await tour("10:20"); expect(notes("terminal_down")).toHaveLength(0); await tour("10:30"); await tour("10:31");
    expect(notes("terminal_down")).toHaveLength(5);
    await says("10:42", "ok", [span("09:35", "10:42")]); expect(texts("terminal_back")).toEqual({});
    await says("10:52", "ok", [span("09:45", "10:51")], "t2");
    expect(texts("terminal_back").dd).toBe("Le terminal fonctionne de nouveau depuis 10 h 51.");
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
  it("6.5 et 5.7 — un enfant « À vérifier » : jamais « absent » ; l'autre est annoncé tout de suite, une seule fois", async () => {
    const { down, verdicts, notes } = school(family);
    await down("11:50"); await down("12:10"); await down("14:00");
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

describe("Réponses définitives de Pacifique (V1 à V8)", () => {
  const bodies = (rows: Row[]) => rows.map((row) => row.body);
  const family = { ...pupil("mireille", "Mireille", "F", PRIMARY, "par"), ...pupil("jonathan", "Jonathan", "M", PRIMARY, "par"), ...parent("par", ["mireille", "jonathan"]) };
  it("V1 — correction manuelle après le verdict : dans les deux sens, un message par changement ; correction identique : rien", async () => {
    const { db, round, notes, set } = school();
    await round("11:50");
    const note = async (id: string, status: string, time: string) => { set(record(id, status)); await requestPresenceRound({ db, caller: { uid: "dd", role: "discipline_director", schoolId: "a" }, body: { schoolId: "a", schoolYearId: "y", date: DAY, studentIds: [id] }, nowMs: at(time) } as never); };
    await note("jonathan", "absent", "11:52"); await note("mireille", "present", "11:53");
    expect(notes("attendance_verdict")).toHaveLength(2);
    await note("jonathan", "present", "11:55"); await round("12:05"); await note("jonathan", "present", "12:06");
    await note("mireille", "absent", "12:08"); await note("jonathan", "absent", "12:10"); await note("jonathan", "present", "12:12");
    expect(bodies(notes("attendance_verdict").slice(2))).toEqual(["Correction — Jonathan est présent aujourd'hui.", "Correction — Mireille est absente aujourd'hui.", "Correction — Jonathan est absent aujourd'hui.", "Correction — Jonathan est présent aujourd'hui."]);
  });
  it("V1 — demande perdue ou présence faite hors connexion : la correction part au tour suivant, jamais en double", async () => {
    const lost = school(); await lost.round("11:50"); lost.set(record("jonathan", "present"));
    await lost.round("12:00"); expect(lost.notes("attendance_verdict")).toHaveLength(2);
    await lost.round("12:50"); await lost.round("13:20"); expect(bodies(lost.notes("attendance_verdict").slice(2))).toEqual(["Correction — Jonathan est présent aujourd'hui."]);
    const offline = school(); await offline.round("11:50"); await offline.round("15:00");
    offline.set({ ...record("jonathan", "present"), "biometricTerminalCoverage/presence-recheck__a": { schoolId: "a", dates: { [DAY]: new Date(at("18:03")).toISOString() } } });
    await offline.round("18:10"); await offline.round("18:20"); expect(bodies(offline.notes("attendance_verdict").slice(2))).toEqual(["Correction — Jonathan est présent aujourd'hui."]);
  });
  it("V1 — premier jour de l'école : une correction ne fait pas partir les verdicts d'avant le démarrage", async () => {
    const { rows, round, set, verdicts } = school();
    rows.delete("biometricTerminalCoverage/presence-round__a");
    await round("15:00"); set(record("jonathan", "present")); await round("15:05", { force: DAY }); await round("16:10");
    expect(verdicts()).toEqual({});
  });
  it("V2 — verdicts à des heures différentes : un message à chaque verdict, le matin n'attend pas l'après-midi", async () => {
    const { round, notes } = school({ ...family, ...pupil("jonathan", "Jonathan", "M", SECONDARY, "par") });
    await round("11:50"); expect(bodies(notes("attendance_verdict"))).toEqual([MIREILLE]);
    await round("16:20"); await round("17:00"); expect(bodies(notes("attendance_verdict"))).toEqual([MIREILLE, JONATHAN]);
  });
  it("V2 — même heure de verdict, données d'un enfant reçues au tour suivant : un seul message ; 20 minutes d'attente au plus", async () => {
    const soon = school(family);
    await soon.round("11:50", { until: "11:45" }); expect(soon.notes("attendance_verdict")).toEqual([]);
    await soon.round("12:00"); expect(bodies(soon.notes("attendance_verdict"))).toEqual(["Mireille : présente · Jonathan : absent"]);
    const long = school(family);
    for (const time of ["11:50", "12:00", "12:10", "12:20"]) await long.round(time, { until: "11:45" });
    expect(bodies(long.notes("attendance_verdict"))).toEqual([MIREILLE]);
  });
  it("V2 et V5 — un enfant « Excusé » ou « À vérifier » ne retarde ni ne cache la nouvelle de l'autre", async () => {
    const excused = school({ ...family, ...record("jonathan", "excused") }); await excused.round("11:50");
    expect(bodies(excused.notes("attendance_verdict"))).toEqual([MIREILLE]);
    const verify = school({ ...family, "biometricPassages/2": passage("jonathan", "07:20", { outcome: "to_check" }) }); await verify.round("11:50");
    expect(bodies(verify.notes("attendance_verdict"))).toEqual([MIREILLE]);
  });
  it("V3 — élève pas encore enregistré : liste à part au Directeur de discipline, « À vérifier », aucun message sans présence manuelle", async () => {
    const { rows, db, round, notes, texts, verdicts, set } = school({ ...pupil("nouveau", "Alex", "M", PRIMARY), ...parent("par-nouveau", ["nouveau"]) });
    await round("10:00"); await round("10:10");
    const body = "1 élève sans passage au terminal, à vérifier en classe. 1ère année primaire : FICTIF Jonathan.\n1 élève pas encore enregistré au terminal (empreinte ou carte) : à enregistrer vite. 1ère année primaire : FICTIF Alex.";
    expect(texts("roll_call_list")).toEqual({ dd: body, dp: body }); expect(notes("roll_call_list")[0]).toMatchObject({ unregistered: 1 });
    await round("11:50"); expect(Object.keys(verdicts()).sort()).toEqual(["compte-par-jonathan", "compte-par-mireille"]);
    expect(texts("roll_call_reminder").dd).toContain("FICTIF Alex");
    const week = await readStudentPresence({ db, caller: { uid: "dd", role: "discipline_director", schoolId: "a" }, body: { schoolId: "a", schoolYearId: "y", dates: [DAY] }, nowMs: at("11:55") } as never) as { groups: { students: string[]; days: Record<string, string> }[] };
    expect(week.groups.find((group) => group.students.includes("nouveau"))?.days[DAY]).toBe("to_verify");
    set(record("nouveau", "absent")); await round("12:00", { force: DAY }); expect(verdicts()["compte-par-nouveau"]).toBe("Alex est absent aujourd'hui.");
    // Le lendemain, il en reste : la liste revient ; une fois enregistré, il n'y est plus.
    await round("10:00", { day: "2026-12-16" }); expect(notes("roll_call_list").at(-1)?.unregistered).toBe(1);
    for (const [key, row] of Object.entries(card("nouveau"))) rows.set(key, row);
    await round("10:00", { day: "2026-12-17" }); expect(notes("roll_call_list").at(-1)?.unregistered).toBeUndefined();
  });
  /** Vraies fiches : ok(heure) = Sync donne l'état ; tour(heure) = le programme de 10 minutes. */
  const live = (extra: Record<string, Row> = {}) => {
    const one = school(extra), tour = (time: string, day = DAY) => runPresenceRound({ db: one.db, schoolId: "a", nowMs: at(time, day) } as never);
    const says = async (time: string, state = "ok", day = DAY) => { await recordTerminalCoverage({ db: one.db, terminalId: "t", schoolId: "a", nowIso: new Date(at(time, day)).toISOString(), report: { state, covered: { from: at("07:00", "2026-12-10"), to: at(time, day) }, unreachable: [] } } as never); await tour(time, day); };
    return { ...one, tour, says };
  };
  const WARNED = ["admin", "dd", "de", "dp", "sec"];
  it("V4 — silence complet : alerte après 40 minutes et la récréation aux 4 rôles, « À vérifier » au verdict, puis un seul retour", async () => {
    const { says, tour, texts, notes, verdicts } = live();
    await says("08:20"); await tour("09:10"); await tour("10:20"); expect(texts("terminal_down")).toEqual({});
    await tour("10:30"); await tour("10:40");
    expect(Object.keys(texts("terminal_down")).sort()).toEqual(WARNED); expect(notes("terminal_down")).toHaveLength(5);
    expect(texts("terminal_down").dd).toBe("Le terminal ne répond plus depuis 8 h 20 : à vérifier (coupure de courant ou de connexion possible).");
    await tour("11:50"); expect(verdicts()).toEqual({ "compte-par-mireille": MIREILLE }); expect(texts("roll_call_reminder").dd).toContain("Jonathan");
    await says("12:12"); await tour("12:20");
    expect(texts("terminal_back").dd).toBe("Le terminal fonctionne de nouveau depuis 12 h 12."); expect(notes("terminal_back")).toHaveLength(5);
    expect(verdicts()["compte-par-jonathan"]).toBe(JONATHAN);
  });
  it("V4 — la nuit ne compte pas ; version d'Acadéa Sync sans état régulier : aucune alerte", async () => {
    const quiet = { "biometricTerminals/t": { schoolId: "a", status: "connected", lastSyncAt: "2026-12-14T16:30:00Z", firstSync: { schoolId: "a", at: "2026-12-10T06:00:00Z" } } };
    const night = live(quiet); await night.says("17:30", "ok", "2026-12-14");
    await night.tour("07:40"); await night.tour("08:20"); await night.tour("10:20"); expect(night.texts("terminal_down")).toEqual({});
    await night.tour("10:30"); expect(Object.keys(night.texts("terminal_down")).sort()).toEqual(WARNED);
    expect(night.texts("terminal_down").dd).toContain("depuis le 14/12/2026 à 17 h 30 :");
    const old = live(); for (const time of ["08:00", "09:00", "11:00", "12:20"]) await old.tour(time); expect(old.texts("terminal_down")).toEqual({});
  });
  // Règle de Pacifique, 29/12/2026 : l'alerte suit la LECTURE du terminal par Acadéa Sync, jamais les passages.
  const received = (rows: Map<string, Row>, time: string) => { rows.set(`biometricPassages/recu-${time}`, { ...passage("mireille", time), receivedAt: new Date(at(time)).toISOString() }); };
  it("terminal lu normalement et aucun passage de toute la matinée : il ne se passe rien", async () => {
    const { rows, says, tour, texts } = live(NO_HOURS);
    rows.delete("biometricPassages/1");
    for (const time of ["07:40", "08:10", "08:40", "09:10", "09:40", "10:10", "10:40", "11:10", "11:40"]) await says(time);
    for (const time of ["11:50", "12:10"]) await tour(time);
    expect([texts("terminal_down"), texts("terminal_back")]).toEqual([{}, {}]);
    const planned = live(); planned.rows.delete("biometricPassages/1");
    for (const time of ["07:40", "08:10", "08:40", "09:10", "09:40", "10:10", "10:40", "11:10", "11:40", "12:10"]) await planned.says(time);
    expect([planned.texts("terminal_down"), planned.texts("terminal_back")]).toEqual([{}, {}]);
  });
  it("terminal qui ne répond plus : une seule alerte à la même heure, avec ou sans passages reçus pendant la panne", async () => {
    for (const withPassages of [true, false]) {
      const { rows, says, tour, texts, notes } = live();
      await says("09:42", "unreachable");
      if (withPassages) for (const time of ["09:50", "10:05", "10:25"]) received(rows, time);
      await tour("10:20"); expect(texts("terminal_down")).toEqual({});
      await tour("10:30"); await tour("10:40"); await tour("11:10");
      expect(notes("terminal_down")).toHaveLength(5);
      expect(texts("terminal_down").dd).toBe("Le terminal ne répond plus depuis 9 h 42 : à vérifier (coupure de courant ou de connexion possible).");
    }
  });
  it("V4 — des passages arrivent encore : ce n'est pas un silence", async () => {
    const { rows, says, tour, texts } = live(); await says("08:00");
    rows.set("biometricTerminals/t", { ...rows.get("biometricTerminals/t"), lastSyncAt: new Date(at("10:10")).toISOString() });
    await tour("10:30"); await tour("10:49"); expect(texts("terminal_down")).toEqual({});
  });
  it("V6 — ni horaire ni heure d'arrivée : « À vérifier », aucun verdict, un rappel par jour de cours au Directeur de discipline", async () => {
    const { db, round, texts, notes, verdicts } = school({ ...NO_HOURS, "attendanceSettings/attendance-settings__a__y": year });
    await round("08:00"); await round("08:10"); await round("11:50"); await round("15:00");
    expect(Object.keys(texts("arrival_time_missing")).sort()).toEqual(["dd", "dp", "ds"]); expect(notes("arrival_time_missing")).toHaveLength(3);
    expect(texts("arrival_time_missing").dp).toBe("Aucune heure d'arrivée pour 1ère année primaire. Réglez l'heure d'arrivée (ou la règle générale) dans Paramètres présence.");
    expect(verdicts()).toEqual({});
    const week = await readStudentPresence({ db, caller: { uid: "dd", role: "discipline_director", schoolId: "a" }, body: { schoolId: "a", schoolYearId: "y", dates: [DAY] }, nowMs: at("12:00") } as never) as { groups: { students: string[]; days: Record<string, string> }[] };
    expect(week.groups.find((group) => group.students.includes("jonathan"))?.days[DAY]).toBe("to_verify");
    await round("08:00", { day: "2026-12-16" }); expect(notes("arrival_time_missing")).toHaveLength(6);
  });
  it("rappel d'heure d'arrivée (02/01/2027) : seulement quand AUCUN niveau ne donne d'heure, règle générale comprise", async () => {
    const week = (time: string) => Object.fromEntries(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"].map((day) => [day, { lateAfter: time }]));
    const primary = "1ère année primaire";
    const told = async (settings: Record<string, unknown>) => {
      const { round, texts } = school({ ...NO_HOURS, "attendanceSettings/attendance-settings__a__y": { ...year, ...settings } });
      await round("08:00"); return texts("arrival_time_missing").dp;
    };
    expect(await told({ classSchedule: { [primary]: week("07:30") } }), "classe réglée").toBeUndefined();
    expect(await told({ sectionSchedule: { Primaire: week("07:30") } }), "seulement la section").toBeUndefined();
    expect(await told({ vacationSchedule: { morning: week("07:30") } }), "seulement la vacation").toBeUndefined();
    expect(await told({ defaultSchedule: week("07:30") }), "seulement la règle générale").toBeUndefined();
    expect(await told({ classLateAfter: { [primary]: "07:30" } }), "ancien format").toBeUndefined();
    expect(await told({}), "rien du tout").toBe("Aucune heure d'arrivée pour 1ère année primaire. Réglez l'heure d'arrivée (ou la règle générale) dans Paramètres présence.");
  });
  it("V7 — coupure de moins de 15 minutes : verdict normal si TOUTES les données sont reçues ; sinon, ou si elle est longue, « À vérifier »", async () => {
    const after = async (minutes: number, until: string) => {
      const one = school(); one.rows.set("biometricTerminalCoverage/t", { terminalId: "t", schoolId: "a", covered: [{ from: "2026-12-10T06:00:00.000Z", to: new Date(at(until)).toISOString() }], unreachable: [{ from: new Date(at("09:00")).toISOString(), to: new Date(at("09:00") + minutes * 60_000).toISOString() }], state: "ok", stateAt: new Date(at("11:45")).toISOString() });
      await runPresenceRound({ db: one.db, schoolId: "a", nowMs: at("11:50") } as never); return one;
    };
    expect((await after(10, "11:50")).verdicts()["compte-par-jonathan"]).toBe(JONATHAN);
    for (const [minutes, until] of [[10, "11:30"], [20, "11:50"]] as [number, string][]) { const one = await after(minutes, until); expect(one.verdicts()["compte-par-jonathan"]).toBeUndefined(); expect(one.texts("roll_call_reminder").dd).toContain("Jonathan"); }
  });
  // 29/12/2026 (Pacifique) : « UNE SEULE alerte par panne », à la place d'une par jour de cours.
  it("V8 — panne de plusieurs jours : une seule alerte pour toute la panne", async () => {
    const { down, notes } = school(); await down("10:30"); await down("11:00");
    const silent = live(); await silent.says("07:35");
    for (const day of ["2026-12-15", "2026-12-16", "2026-12-20", "2026-12-21"]) for (const time of ["08:00", "09:00", "10:30"]) await silent.tour(time, day);
    expect(notes("terminal_down")).toHaveLength(5);
    expect(silent.notes("terminal_down").filter((row) => row.recipientUserId === "dd").map((row) => row.attendanceDate)).toEqual(["2026-12-15"]);
    expect(silent.texts("terminal_back")).toEqual({});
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
    const { down, texts } = school({ "schoolPauses/n": { schoolId: "a", name: "Pause", ranges: [{ section: "Primaire", from: DAY, to: DAY }] }, ...EVENING_RECESS });
    await down("10:40"); expect(texts("terminal_down")).toEqual({});
    await down("15:50"); expect(Object.keys(texts("terminal_down")).sort()).toEqual(["admin", "dd", "de", "ds", "sec"]);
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
    expect(await silent({ "biometricPassages/1": {}, "biometricPassages/ancien": {} })).toEqual([]);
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
  const course = at("07:30"), due = (minutes: number) => (reminderDue(course, course - minutes * 60_000, nextPassMs(course - minutes * 60_000, "Africa/Kinshasa", true)) as { minutes: number } | undefined)?.minutes;
  it("8.1 — à 31 minutes ; passage manqué : 26 au plus tard (choix « 31 et 16, rattrapage »)", () => { expect([40, 36, 31, 30, 26, 24, 21].map(due)).toEqual([undefined, undefined, 30, 30, 30, undefined, undefined]); });
  it("8.2 — à 16 minutes ; passage manqué : 11 au plus tard", () => { expect([20, 16, 15, 11, 10, 9, 6, 0].map(due)).toEqual([undefined, 15, 15, 15, 15, undefined, undefined, undefined]); });
});
