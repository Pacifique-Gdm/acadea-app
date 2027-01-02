// Présence des élèves et message du verdict aux parents (règles définitives, Pacifique, 25 et 26/12/2026) : un essai par cas.
import { describe, expect, it } from "vitest";
import { enrollmentId } from "./biometricSync.js";
import { computePrefectDashboard } from "./prefectDashboard.js";
import { requestPresenceRound, runPresenceRound } from "./presenceRound.js";
import { readStudentPresence } from "./studentPresence.js";

type Row = Record<string, unknown>;
const DAY = "2026-12-15"; // mardi, Kinshasa (UTC+1) : matin 07:30-12:30, après-midi 13:00-17:00
const at = (time: string, day = DAY) => Date.parse(`${day}T${time}:00+01:00`);
function fakeDb(seed: Record<string, Row>) {
  const rows = new Map(Object.entries(seed));
  const snap = (path: string) => ({ exists: rows.has(path), id: path.split("/").pop(), data: () => rows.get(path) });
  const set = (path: string, data: Row) => { rows.set(path, data); };
  const doc = (path: string) => ({ path, get: async () => snap(path), set: async (data: Row) => set(path, data) });
  const query = (name: string, filters: [string, unknown][]) => ({
    where: (field: string, _op: string, value: unknown) => query(name, [...filters, [field, value]]),
    limit: () => query(name, filters),
    get: async () => ({ docs: [...rows.keys()].filter((key) => key.startsWith(`${name}/`) && filters.every(([field, value]) => rows.get(key)?.[field] === value)).map(snap) }),
  });
  return { rows, db: { doc, collection: (name: string) => query(name, []), batch: () => ({ set: (ref: { path: string }, data: Row) => set(ref.path, data), commit: async () => undefined }),
    runTransaction: async (run: (transaction: unknown) => unknown) => run({ get: async (ref: { path: string }) => snap(ref.path), set: (ref: { path: string }, data: Row) => set(ref.path, data) }) } };
}
const year = { schoolId: "a", schoolYearId: "y" };
const student = (id: string, className: string, extra: Row = {}) => ({ [`students/${id}`]: { ...year, nom: id.toUpperCase(), prenom: "Fictif", className, status: "ACTIVE", parentId: `par-${id}`, sexe: "F", ...extra },
  [`parents/par-${id}`]: { schoolId: "a", studentIds: [id] }, [`biometricPersonNumbers/${enrollmentId("a", "student", id)}`]: { schoolId: "a", personType: "student", personId: id, last: { localDate: "2026-12-14" } } });
const passage = (personId: string | null, localTime: string, extra: Row = {}) => ({ ...year, terminalId: "t", personType: personId ? "student" : null, personId, localDate: DAY, localTime, occurredAt: `${DAY}T${localTime}`, receivedAt: `${DAY}T18:00:00Z`, outcome: "present", flags: [], ...extra });
const covered = (to: number, unreachable: Row[] = []) => ({ terminalId: "t", schoolId: "a", covered: [{ from: "2026-12-10T06:00:00.000Z", to: new Date(to).toISOString() }], unreachable, state: "ok" });
const record = (id: string, status: string, source = "manual", day = DAY) => ({ [`attendance/attendance__a__y__${id}__${day}`]: { ...year, studentId: id, attendanceDate: day, status, source } });
const seed = (extra: Record<string, Row> = {}, until = at("18:00")): Record<string, Row> => ({
  "schools/a": { status: "active", timeZone: "Africa/Kinshasa", activeSchoolYearId: "y", educationLevels: ["Primaire", "Secondaire"] },
  "users/dd": { role: "discipline_director", schoolId: "a", sectionIds: ["Primaire", "Secondaire"] }, "users/dp": { role: "discipline_director", schoolId: "a", sectionIds: ["Primaire"] }, "users/admin": { role: "school_admin", schoolId: "a" },
  "classes/p": { ...year, name: "1ère année primaire", vacation: "morning" }, "classes/s": { ...year, name: "1ère Humanité", vacation: "afternoon" },
  "schedulePeriods/m": { ...year, startTime: "07:30", endTime: "12:30", type: "course", active: true, vacation: "morning", dayScope: "weekdays" },
  "schedulePeriods/s": { ...year, startTime: "13:00", endTime: "17:00", type: "course", active: true, vacation: "afternoon", dayScope: "weekdays" },
  "attendanceSettings/attendance-settings__a__y": { ...year, defaultLateAfter: "07:30", classLateAfter: { "1ère Humanité": "13:00" } },
  ...student("mat", "1ère année primaire"), ...student("vu", "1ère année primaire"), ...student("soir", "1ère Humanité"),
  "biometricTerminals/t": { schoolId: "a", status: "connected", lastSyncAt: "2026-12-15T17:00:00Z", firstSync: { schoolId: "a", at: "2026-12-10T06:00:00Z" } }, "biometricTerminalKeys/k": { schoolId: "a", terminalId: "t", status: "active" },
  "biometricPassages/ancien": { schoolId: "a", terminalId: "t", receivedAt: "2026-12-10T06:00:00Z" }, // premier vrai passage
  "biometricTerminalCoverage/t": covered(until), "biometricPassages/1": passage("vu", "07:10"), ...record("vu", "present", "biometric"),
  ...extra,
});
const pause = { "schoolPauses/n": { schoolId: "a", name: "Vacances", ranges: [{ section: "Primaire", from: DAY, to: DAY }] } };
const week = async (extra: Record<string, Row>, nowMs: number, until = nowMs, uid = "dd", role = "discipline_director", day = DAY) => {
  const result = await readStudentPresence({ db: fakeDb(seed(extra, until)).db, caller: { uid, role, schoolId: "a" }, body: { schoolId: "a", schoolYearId: "y", dates: [day] }, nowMs } as never) as { groups: { students: string[]; days: Record<string, string> }[] };
  return Object.fromEntries(result.groups.flatMap((group) => group.students.map((id) => [id, group.days[day]])));
};

describe("Présence des élèves", () => {
  it("« Absent » seulement à la fin de SA vacation, le matin puis l'après-midi", async () => {
    expect(await week({}, at("10:00"))).toEqual({ mat: "not_arrived", vu: "present", soir: "not_arrived" });
    expect(await week({}, at("12:40"))).toEqual({ mat: "absent", vu: "present", soir: "not_arrived" });
    expect(await week({}, at("17:10"))).toEqual({ mat: "absent", vu: "present", soir: "absent" });
  });
  it("données pas encore toutes arrivées : en attente ; terminal injoignable ou passage à traiter : à vérifier", async () => {
    expect(await week({}, at("17:10"), at("11:00"))).toMatchObject({ mat: "waiting", soir: "waiting" });
    expect(await week({ "biometricTerminalCoverage/t": covered(at("17:10"), [{ from: new Date(at("07:00")).toISOString(), to: new Date(at("08:00")).toISOString() }]) }, at("17:10"))).toMatchObject({ mat: "to_verify", soir: "absent" });
    expect(await week({ "biometricPassages/2": passage("mat", "07:20", { outcome: "to_check" }) }, at("17:10"))).toMatchObject({ mat: "to_verify" });
  });
  it("vacances de la section : ni absent ni en attente ; les autres sections continuent", async () => {
    expect(await week(pause, at("17:10"))).toEqual({ mat: "paused", vu: "present", soir: "absent" });
  });
  it("heures de cours pas réglées, ou école sans terminal : jamais « Absent »", async () => {
    expect(await week({ "schedulePeriods/m": { ...year, active: false }, "attendanceSettings/attendance-settings__a__y": year }, at("17:10"))).toMatchObject({ mat: "to_verify", soir: "absent" });
    expect(await week({ "biometricTerminalKeys/k": { schoolId: "a", terminalId: "t", status: "revoked" } }, at("17:10"))).toMatchObject({ mat: "waiting" });
  });
  it("samedi : cours seulement pour les sections où il est réglé ; ailleurs, jamais « Absent »", async () => {
    const saturday = "2026-12-19", end = Date.parse(`${saturday}T17:10:00+01:00`), five = ["monday", "tuesday", "wednesday", "thursday", "friday"];
    const periods = { "schedulePeriods/m6": { ...year, startTime: "07:30", endTime: "12:30", type: "course", active: true, vacation: "morning", dayScope: "saturday" }, "schedulePeriods/s6": { ...year, startTime: "13:00", endTime: "17:00", type: "course", active: true, vacation: "afternoon", dayScope: "saturday" } };
    const on = async (settings: Row) => await week({ ...periods, "biometricPassages/1": passage("vu", "07:10", { localDate: saturday, occurredAt: `${saturday}T07:10` }), "attendanceSettings/attendance-settings__a__y": { ...year, ...settings } }, end, end, "dd", "discipline_director", saturday);
    expect(await on({ schoolDays: five })).toEqual({ mat: "no_class", vu: "present", soir: "no_class" });
    expect(await on({ schoolDays: [...five, "saturday"] })).toEqual({ mat: "absent", vu: "present", soir: "absent" });
    expect(await on({ schoolDays: five, sectionSchoolDays: { Primaire: [...five, "saturday"] } })).toEqual({ mat: "absent", vu: "present", soir: "no_class" });
  });
  it("terminal neuf : aucune absence d'élève avant le premier VRAI passage, ni pour une vacation déjà commencée à ce passage", async () => {
    const terminal = { schoolId: "a", status: "connected", lastSyncAt: "2026-12-15T17:00:00Z" }, noted = { ...terminal, firstSync: { schoolId: "a", at: "2026-12-10T06:00:00Z" } };
    for (const item of [terminal, noted]) expect(Object.values(await week({ "biometricTerminals/t": item, "biometricPassages/1": {}, "biometricPassages/ancien": {} }, at("17:10")))).not.toContain("absent");
    const first = { "biometricTerminals/t": { ...terminal, firstSync: { schoolId: "a", at: "2026-12-15T09:01:00Z" } }, "biometricPassages/1": passage("vu", "10:00"), "biometricPassages/ancien": {} };
    expect(await week(first, at("17:10"))).toEqual({ mat: "not_counted", vu: "present", soir: "absent" });
  });
  it("seul passage du jour à l'heure douteuse (an 2000, heure future, écart d'un jour) : « À vérifier », jamais « Absent » ni message", async () => {
    const doubtful = (extra: Row) => ({ "biometricPassages/2": passage("mat", "01:12", { outcome: "to_check", ...extra }) });
    for (const extra of [{ localDate: "2000-01-01", flags: ["clock_unreliable"] }, { localDate: "2031-05-02", flags: ["future_time"] }, { localDate: "2026-12-14", correctedLocalDate: DAY, flags: ["clock_drift"] }]) {
      expect(await week(doubtful(extra), at("17:10")), extra.flags[0]).toEqual({ mat: "to_verify", vu: "present", soir: "absent" });
    }
    // Un écart d'un autre jour ne dit rien d'aujourd'hui.
    expect(await week(doubtful({ localDate: "2026-12-11", correctedLocalDate: "2026-12-14", flags: ["clock_drift"] }), at("17:10"))).toMatchObject({ mat: "absent" });
    // Terminal neuf à l'an 2000, seul : école pas active, aucune absence.
    expect(Object.values(await week({ ...doubtful({ localDate: "2000-01-01", flags: ["clock_unreliable"] }), "biometricPassages/1": {}, "biometricPassages/ancien": {} }, at("17:10")))).not.toContain("absent");
  });
  it("ses sections seulement ; refusé aux autres rôles et aux demandes mal formées", async () => {
    expect(Object.keys(await week({}, at("17:10"), at("17:10"), "dp"))).toEqual(["mat", "vu"]);
    await expect(week({}, at("17:10"), at("17:10"), "admin", "school_admin")).rejects.toMatchObject({ statusCode: 403 });
    await expect(week({}, at("17:10"), at("17:10"), "dd", "parent")).rejects.toMatchObject({ statusCode: 403 });
  });
  it("Accueil : mêmes absences que l'écran ; une pause les efface ; « pas encore arrivé » ne compte pas", () => {
    const students = ["a", "b", "c", "d"].map((id) => ({ id, ...year, className: "1ère année primaire", section: "Primaire" }));
    const board = (states: [string, string][], attendance: Row[]) => (computePrefectDashboard({ connection: { connected: true, since: "2026-12-10" }, states: new Map(states.map(([id, state]) => [id, { state }])), sections: ["Primaire"], wholeSchool: true, today: DAY,
      students, attendance, classes: [], subjects: [], assignments: [], configs: [], entries: [], teachers: [], requests: [] } as never) as { presence: Row }).presence;
    const present = { studentId: "a", attendanceDate: DAY, status: "present" };
    expect(board([["b", "absent"], ["c", "not_arrived"], ["d", "to_verify"]], [present])).toEqual({ recorded: 2, present: 1, absent: 1, rate: 50 });
    expect(board([["b", "paused"]], [present, { studentId: "b", attendanceDate: DAY, status: "absent" }])).toEqual({ recorded: 1, present: 1, absent: 0, rate: 100 });
  });
});

// Décision du 26/12/2026 : le verdict, 40 minutes avant la fin des cours, remplace le message d'absence de fin de vacation. Les mêmes
// protections sont vérifiées ici sur la nouvelle règle ; le détail de chaque point est dans presenceRound.test.ts.
describe("Message du verdict aux parents", () => {
  const YESTERDAY = "2026-12-14";
  const accounts = Object.fromEntries(["mat", "vu", "soir"].map((id) => [`users/compte-${id}`, { role: "parent", schoolId: "a", parentId: `par-${id}`, status: "active" }]));
  // since : l'école était déjà suivie la veille ; null = tout premier tour.
  const store = (extra: Record<string, Row> = {}, since: string | null = YESTERDAY) => {
    const { rows, db } = fakeDb(seed({ ...accounts, ...(since ? { "biometricTerminalCoverage/presence-round__a": { schoolId: "a", since, days: { [YESTERDAY]: { lists: [], verdicts: ["11:50", "16:20"], reminded: [], open: false, triedAt: null } } } } : {}), ...extra }));
    const verdicts = () => Object.fromEntries([...rows].filter(([key, value]) => key.startsWith("notifications/") && value.event === "attendance_verdict").flatMap(([, value]) => Object.entries(value.verdicts as Record<string, string>)));
    const count = () => [...rows].filter(([key, value]) => key.startsWith("notifications/") && value.event === "attendance_verdict").length;
    const send = async (nowMs: number, until = nowMs) => { rows.set("biometricTerminalCoverage/t", covered(until)); await runPresenceRound({ db, schoolId: "a", nowMs } as never); return verdicts(); };
    return { rows, db, send, verdicts, count };
  };
  it("rien avant l'heure du verdict ; puis un seul message par élève, à chaque verdict", async () => {
    const { rows, send, count } = store();
    expect(await send(at("10:00"))).toEqual({});
    expect(await send(at("11:49"))).toEqual({});
    expect(await send(at("11:50"))).toEqual({ mat: "absent", vu: "present" });
    expect(await send(at("12:45"))).toEqual({ mat: "absent", vu: "present" });
    expect(await send(at("17:05"))).toEqual({ mat: "absent", vu: "present", soir: "absent" });
    expect(count()).toBe(3);
    const notice = [...rows.values()].find((row) => row.event === "attendance_verdict" && row.recipientUserId === "compte-mat");
    expect(notice).toMatchObject({ type: "attendance", studentId: "mat", body: "Fictif est absente aujourd'hui." });
    expect([...rows.keys()].filter((key) => key.startsWith("attendance/"))).toHaveLength(1);
  });
  it("données en retard : le message attend, puis part à la reprise, même le lendemain ; jamais de vieux messages au départ", async () => {
    const { send } = store();
    expect(await send(at("12:40"), at("11:00"))).toEqual({ vu: "present" });
    expect(await send(at("08:00", "2026-12-16"))).toEqual({ mat: "absent", vu: "present", soir: "absent" });
    expect(await store({}, null).send(at("08:00", "2026-12-16"))).toEqual({});
  });
  it("à vérifier, vacances, parent d'un autre élève, autre école : aucun message ; jamais vu par le terminal : V3", async () => {
    expect(await store({ "biometricPassages/2": passage("mat", "07:20", { outcome: "to_check" }) }).send(at("12:40"))).toEqual({ vu: "present" });
    expect(await store({ "biometricPassages/2": passage("mat", "01:12", { localDate: "2000-01-01", outcome: "to_check", flags: ["clock_unreliable"] }) }).send(at("12:40"))).toEqual({ vu: "present" });
    expect(await store(pause).send(at("12:40"))).toEqual({});
    expect(await store({ [`biometricPersonNumbers/${enrollmentId("a", "student", "mat")}`]: { schoolId: "a", personType: "student", personId: "mat", number: "12" } }).send(at("12:40"))).toEqual({ vu: "present" });
    expect(await store({ "parents/par-mat": { schoolId: "a", studentIds: ["autre"] } }).send(at("12:40"))).toEqual({ vu: "present" });
    expect(await store({ "parents/par-mat": { schoolId: "b", studentIds: ["mat"] } }).send(at("12:40"))).toEqual({ vu: "present" });
    expect(await store({ "users/compte-mat": { role: "parent", schoolId: "b", parentId: "par-mat", status: "active" } }).send(at("12:40"))).toEqual({ vu: "present" });
  });
  it("retard au terminal : le verdict dit « présente », jamais « absente », ni le jour même ni le lendemain", async () => {
    const { send } = store({ ...record("mat", "late", "biometric"), "biometricPassages/2": passage("mat", "08:10", { outcome: "late" }) });
    expect(await send(at("12:40"))).toEqual({ mat: "present", vu: "present" });
    expect(await send(at("06:20", "2026-12-16"))).toEqual({ mat: "present", vu: "present", soir: "absent" });
  });
  it("1.4 — le retard est à part : il n'empêche pas d'annoncer une absence notée ensuite à la main", async () => {
    const late = { [`notifications/notif-late-attendance__a__y__mat__${DAY}`]: { schoolId: "a", studentId: "mat", type: "attendance", event: "student_late" } };
    const { rows, send } = store({ ...late, ...record("mat", "absent") });
    expect(await send(at("12:40"))).toEqual({ mat: "absent", vu: "present" });
    expect(rows.has(`notifications/notif-late-attendance__a__y__mat__${DAY}`)).toBe(true);
  });
  it("école sans terminal activé, ou terminal sans vrai passage : aucun message", async () => {
    expect(await store({ "biometricTerminalKeys/k": { schoolId: "a", terminalId: "t", status: "revoked" } }).send(at("17:10"))).toEqual({});
    expect(await store({ "biometricPassages/1": {}, "biometricPassages/ancien": {} }).send(at("17:10"))).toEqual({});
  });
  it("présence manuelle : rien à la saisie ; « Présent » comme « Absent » partent au verdict, une seule fois", async () => {
    expect(await store(record("mat", "present")).send(at("12:40"))).toEqual({ mat: "present", vu: "present" });
    const { send, db, count } = store(record("mat", "absent"));
    const ask = (nowMs: number) => requestPresenceRound({ db, caller: { uid: "dd", role: "discipline_director", schoolId: "a" }, body: { schoolId: "a", schoolYearId: "y", date: DAY, studentIds: ["mat", "vu"] }, nowMs } as never);
    expect(await ask(at("09:00"))).toEqual({ sent: 0 });
    expect(await send(at("09:05"))).toEqual({});
    // La fiche notée à la main est le dernier mot : elle n'attend pas les données du terminal.
    expect(await send(at("12:35"), at("09:00"))).toEqual({ mat: "absent", vu: "present" });
    expect(await ask(at("12:50"))).toEqual({ sent: 0 });
    expect(count()).toBe(2);
  });
  it("absence notée après le verdict, terminal muet : message tout de suite ; vacances : rien ; autre rôle, Directeur sans section ou hors de ses sections : refusés", async () => {
    const ask = async (extra: Record<string, Row>, uid = "dd", role = "discipline_director") => {
      const one = store({ "users/sans": { role: "discipline_director", schoolId: "a" }, ...extra });
      await one.send(at("12:00"), at("09:00"));
      expect(one.verdicts().mat).toBeUndefined();
      one.rows.set(`attendance/attendance__a__y__mat__${DAY}`, Object.values(record("mat", "absent"))[0]!);
      return requestPresenceRound({ db: one.db, caller: { uid, role, schoolId: "a" }, body: { schoolId: "a", schoolYearId: "y", date: DAY, studentIds: ["mat"] }, nowMs: at("12:02") } as never);
    };
    expect(await ask({})).toEqual({ sent: 1 });
    expect(await ask(pause)).toEqual({ sent: 0 });
    await expect(ask({ "users/ds": { role: "discipline_director", schoolId: "a", sectionIds: ["Secondaire"] } }, "ds")).rejects.toMatchObject({ statusCode: 403 });
    await expect(ask({}, "sans")).rejects.toMatchObject({ statusCode: 403 });
    await expect(ask({}, "admin", "school_admin")).rejects.toMatchObject({ statusCode: 403 });
  });
});

// 30/12/2026 (Pacifique) : une nouvelle heure de cours ne change jamais un jour passé. Hier 07:30-12:30, puis l'horaire publié
// aujourd'hui (DAY) met le matin de 10:00 à 16:00.
describe("Présence des élèves : jours passés après un changement d'heure", () => {
  const BEFORE = "2026-12-14", OLD = { startTime: "07:30", endTime: "12:30" };
  const morning = { ...year, type: "course", active: true, vacation: "morning", dayScope: "weekdays" };
  const timetable = (id: string, extra: Row) => ({ [`timetables/${id}`]: { ...year, status: "PUBLISHED", version: 1, ...extra } });
  const published = (stamp = `${DAY}T06:00:00.000Z`): Record<string, Row> => ({
    "schedulePeriods/m": { ...morning, startTime: "10:00", endTime: "16:00", publishedHours: { v1: OLD } },
    ...timetable("v1", { activePublished: false, updatedAt: stamp }), ...timetable("v2", { version: 2, activePublished: true, publishedAt: stamp, updatedAt: stamp }),
  });
  it("hier garde l'heure d'hier, aujourd'hui a la nouvelle, dans la même semaine", async () => {
    // 13 h 10 le 15 : hier est fini avec les deux horaires ; aujourd'hui, le matin n'est fini qu'avec l'ancien.
    const states = async (extra: Record<string, Row>, nowMs: number, day: string) => (await week(extra, nowMs, nowMs, "dd", "discipline_director", day)).mat;
    expect(await states({}, at("13:10"), DAY)).toBe("absent");
    expect(await states(published(), at("13:10"), DAY)).toBe("not_arrived");
    // Hier à 13 h 10, données reçues jusque-là : fini avec l'ancienne heure, pas avec la nouvelle.
    const until = at("13:10", BEFORE), now = at("09:00"), seen = { "biometricPassages/hier": passage("vu", "07:10", { localDate: BEFORE }) };
    expect((await week(seen, now, until, "dd", "discipline_director", BEFORE)).mat).toBe("absent");
    expect((await week({ ...published(), ...seen }, now, until, "dd", "discipline_director", BEFORE)).mat).toBe("absent");
  });
  it("le jour même est identique : même réponse avec ou sans l'ancienne heure gardée, à chaque heure", async () => {
    const kept = published(), without = { ...kept, "schedulePeriods/m": { ...morning, startTime: "10:00", endTime: "16:00" } };
    for (const time of ["07:00", "09:59", "12:40", "15:00", "16:10", "18:00"]) expect(await week(kept, at(time)), time).toEqual(await week(without, at(time)));
  });
  it("tour des messages : aucun nouveau verdict, aucun message pour hier, et la même chose qu'avant pour aujourd'hui", async () => {
    const run = async (extra: Record<string, Row>) => {
      const { rows, db } = fakeDb(seed({ ...extra, "users/pm": { role: "parent", schoolId: "a", parentId: "par-mat", status: "active" } }));
      const cover = (nowMs: number) => rows.set("biometricTerminalCoverage/t", covered(nowMs));
      rows.set("biometricTerminalCoverage/presence-round__a", { schoolId: "a", since: "2026-12-10", days: {} });
      const own = rows.get("schedulePeriods/m")!; rows.set("schedulePeriods/m", { ...morning, ...OLD });
      cover(at("13:00", BEFORE)); await runPresenceRound({ db, schoolId: "a", nowMs: at("13:00", BEFORE) } as never);
      const done = (day: string) => (rows.get("biometricTerminalCoverage/presence-round__a")!.days as Record<string, { verdicts: string[] }>)[day]?.verdicts;
      const notes = (day: string) => [...rows].filter(([key, row]) => key.startsWith("notifications/") && row.attendanceDate === day).map(([key]) => key).sort();
      const before = { verdicts: done(BEFORE), notes: notes(BEFORE) };
      rows.set("schedulePeriods/m", own);
      for (const time of ["09:00", "12:30", "15:30", "17:30"]) { cover(at(time)); await runPresenceRound({ db, schoolId: "a", nowMs: at(time) } as never); }
      return { before, after: { verdicts: done(BEFORE), notes: notes(BEFORE) }, today: { verdicts: done(DAY), notes: notes(DAY) } };
    };
    const kept = await run(published());
    expect(kept.before.notes.length).toBeGreaterThan(0);
    // L'après-midi d'hier finit après le premier tour : son verdict s'ajoute normalement, jamais une heure du nouveau matin.
    const usual = await run({});
    expect(kept.after).toEqual(usual.after);
    const without = await run({ ...published(), "schedulePeriods/m": { ...morning, startTime: "10:00", endTime: "16:00" } });
    expect(kept.today).toEqual(without.today);
    expect(without.after.verdicts).not.toEqual(usual.after.verdicts); // Sans l'ancienne heure gardée, le défaut revient : l'essai le voit bien.
  });
  it("sans changement d'heure, rien de plus n'est lu", async () => {
    const read: string[] = [], { db } = fakeDb(seed()), collection = db.collection;
    db.collection = ((name: string) => { read.push(name); return collection(name); }) as typeof collection;
    await readStudentPresence({ db, caller: { uid: "dd", role: "discipline_director", schoolId: "a" }, body: { schoolId: "a", schoolYearId: "y", dates: [BEFORE, DAY] }, nowMs: at("17:10") } as never);
    expect(read).not.toContain("timetables");
  });
});
