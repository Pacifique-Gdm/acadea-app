// Présence des élèves et messages d'absence aux parents (règles définitives, Pacifique, 25/12/2026) : un essai par cas.
import { describe, expect, it } from "vitest";
import { computePrefectDashboard } from "./prefectDashboard.js";
import { readStudentPresence, requestManualAbsenceNotices, sendAbsenceNotices } from "./studentPresence.js";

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
  return { rows, db: { doc, collection: (name: string) => query(name, []), batch: () => ({ set: (ref: { path: string }, data: Row) => set(ref.path, data), commit: async () => undefined }) } };
}
const year = { schoolId: "a", schoolYearId: "y" };
const student = (id: string, className: string, extra: Row = {}) => ({ [`students/${id}`]: { ...year, nom: id.toUpperCase(), prenom: "Fictif", className, status: "ACTIVE", parentId: `par-${id}`, sexe: "F", ...extra },
  [`parents/par-${id}`]: { schoolId: "a", studentIds: [id] }, [`biometricPersonNumbers/${id}`]: { schoolId: "a", personType: "student", personId: id, last: { localDate: "2026-12-14" } } });
const passage = (personId: string | null, localTime: string, extra: Row = {}) => ({ ...year, terminalId: "t", personType: personId ? "student" : null, personId, localDate: DAY, localTime, occurredAt: `${DAY}T${localTime}`, receivedAt: `${DAY}T18:00:00Z`, outcome: "present", flags: [], ...extra });
const covered = (to: number, unreachable: Row[] = []) => ({ terminalId: "t", schoolId: "a", covered: [{ from: "2026-12-10T06:00:00.000Z", to: new Date(to).toISOString() }], unreachable, state: "ok" });
const record = (id: string, status: string, source = "manual", day = DAY) => ({ [`attendance/attendance__a__y__${id}__${day}`]: { ...year, studentId: id, attendanceDate: day, status, source } });
const seed = (extra: Record<string, Row> = {}, until = at("18:00")): Record<string, Row> => ({
  "schools/a": { status: "active", timeZone: "Africa/Kinshasa", activeSchoolYearId: "y", educationLevels: ["Primaire", "Secondaire"] },
  "users/dd": { role: "discipline_director", schoolId: "a", sectionIds: ["Primaire", "Secondaire"] }, "users/dp": { role: "discipline_director", schoolId: "a", sectionIds: ["Primaire"] }, "users/admin": { role: "school_admin", schoolId: "a" },
  "classes/p": { ...year, name: "1ère année primaire", vacation: "morning" }, "classes/s": { ...year, name: "1ère Humanité", vacation: "afternoon" },
  "schedulePeriods/m": { ...year, startTime: "07:30", endTime: "12:30", type: "course", active: true, vacation: "morning", dayScope: "weekdays" },
  "schedulePeriods/s": { ...year, startTime: "13:00", endTime: "17:00", type: "course", active: true, vacation: "afternoon", dayScope: "weekdays" },
  ...student("mat", "1ère année primaire"), ...student("vu", "1ère année primaire"), ...student("soir", "1ère Humanité"),
  "biometricTerminals/t": { schoolId: "a", status: "connected", lastSyncAt: "2026-12-15T17:00:00Z", firstSync: { schoolId: "a", at: "2026-12-10T06:00:00Z" } }, "biometricTerminalKeys/k": { schoolId: "a", terminalId: "t", status: "active" },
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
    expect(await week({ "schedulePeriods/m": { ...year, active: false } }, at("17:10"))).toMatchObject({ mat: "unknown_hours", soir: "absent" });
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
    for (const item of [terminal, noted]) expect(Object.values(await week({ "biometricTerminals/t": item, "biometricPassages/1": {} }, at("17:10")))).not.toContain("absent");
    const first = { "biometricTerminals/t": { ...terminal, firstSync: { schoolId: "a", at: "2026-12-15T09:01:00Z" } }, "biometricPassages/1": passage("vu", "10:00") };
    expect(await week(first, at("17:10"))).toEqual({ mat: "not_counted", vu: "present", soir: "absent" });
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

describe("Messages d'absence aux parents", () => {
  const store = (extra: Record<string, Row> = {}) => {
    const { rows, db } = fakeDb(seed(extra));
    const send = async (nowMs: number, until = nowMs) => {
      rows.set("biometricTerminalCoverage/t", covered(until));
      const list = (name: string) => [...rows].filter(([key]) => key.startsWith(`${name}/`)).map(([key, value]) => ({ ...value, id: key.split("/")[1] }));
      await sendAbsenceNotices({ db, schoolId: "a", school: rows.get("schools/a"), schoolYearId: "y", classes: list("classes"), periods: list("schedulePeriods"), settings: undefined, pauses: list("schoolPauses"), nowMs } as never);
      return notices();
    };
    const notices = () => [...rows].filter(([key]) => key.startsWith("notifications/")).map(([, value]) => value.studentId);
    return { rows, db, send, notices };
  };
  it("rien avant la fin de la vacation ; puis un seul message, à chaque fin de vacation", async () => {
    const { rows, send } = store();
    expect(await send(at("10:00"))).toEqual([]);
    expect(await send(at("12:40"))).toEqual(["mat"]);
    expect(await send(at("12:45"))).toEqual(["mat"]);
    expect(await send(at("17:05"))).toEqual(["mat", "soir"]);
    const notice = rows.get(`notifications/notif-absence-attendance__a__y__mat__${DAY}`);
    expect(notice).toMatchObject({ recipientRole: "parent", parentId: "par-mat", type: "attendance", body: "Votre enfant MAT Fictif n'est pas arrivée à l'école le 15/12/2026 (cours terminés à 12 h 30)." });
    // Alerte du téléphone : « terminal » dit à la fonction d'envoi qu'aucune fiche de présence n'existe.
    expect(notice).toMatchObject({ module: "attendance", event: "student_absent", source: "terminal", attendanceId: `attendance__a__y__mat__${DAY}`, attendanceDate: DAY });
    expect([...rows.keys()].filter((key) => key.startsWith("attendance/"))).toHaveLength(1);
  });
  it("données en retard : le message attend, puis part à la reprise, même le lendemain ; jamais de vieux messages au départ", async () => {
    const { send } = store();
    expect(await send(at("12:40"), at("11:00"))).toEqual([]);
    expect(await send(at("08:00", "2026-12-16"))).toEqual(["mat", "soir"]);
    expect(await store().send(at("08:00", "2026-12-16"))).toEqual([]);
  });
  it("à vérifier, vacances, jamais vu par le terminal, parent d'un autre élève : aucun message", async () => {
    expect(await store({ "biometricPassages/2": passage("mat", "07:20", { outcome: "to_check" }) }).send(at("12:40"))).toEqual([]);
    expect(await store(pause).send(at("12:40"))).toEqual([]);
    expect(await store({ "biometricPersonNumbers/mat": { schoolId: "a", personType: "student", personId: "mat", number: "12" } }).send(at("12:40"))).toEqual([]);
    expect(await store({ "parents/par-mat": { schoolId: "a", studentIds: ["autre"] } }).send(at("12:40"))).toEqual([]);
  });
  describe("retard au terminal", () => {
    const late = { ...record("mat", "late", "biometric"), "biometricPassages/2": passage("mat", "08:10", { outcome: "late" }) };
    it("rien à l'arrivée ; un seul message à la fin de SA vacation, avec sa fiche pour l'alerte du téléphone", async () => {
      const { rows, send } = store(late);
      expect(await send(at("08:15"))).toEqual([]);
      expect(await send(at("12:20"))).toEqual([]);
      expect(await send(at("12:40"))).toEqual(["mat"]);
      expect(await send(at("12:55"))).toEqual(["mat"]);
      expect(await send(at("00:20", "2026-12-16"))).toEqual(["mat", "soir"]);
      expect(rows.get(`notifications/notif-late-attendance__a__y__mat__${DAY}`)).toMatchObject({ recipientRole: "parent", parentId: "par-mat", type: "attendance", module: "attendance", event: "student_late",
        attendanceId: `attendance__a__y__mat__${DAY}`, title: "Retard", body: "Votre enfant MAT Fictif est arrivée en retard à l'école le 15/12/2026." });
    });
    it("données pas encore toutes arrivées : le message attend ; corrigé « présent » entre-temps : aucun message", async () => {
      const { rows, send } = store(late);
      expect(await send(at("12:40"), at("11:00"))).toEqual([]);
      expect(await send(at("13:10"))).toEqual(["mat"]);
      const other = store(late);
      expect(await other.send(at("12:40"), at("11:00"))).toEqual([]);
      other.rows.set(`attendance/attendance__a__y__mat__${DAY}`, { ...rows.get(`attendance/attendance__a__y__mat__${DAY}`), status: "present" });
      expect(await other.send(at("13:10"))).toEqual([]);
    });
    it("pause ajoutée après coup, école sans terminal activé, terminal sans vrai passage, parent d'un autre élève : aucun message", async () => {
      expect(await store({ ...late, ...pause }).send(at("12:40"))).toEqual([]);
      expect(await store({ ...late, "biometricTerminalKeys/k": { schoolId: "a", terminalId: "t", status: "revoked" } }).send(at("12:40"))).toEqual([]);
      expect(await store({ ...late, "biometricPassages/1": {}, "biometricPassages/2": {} }).send(at("12:40"))).toEqual([]);
      expect(await store({ ...late, "parents/par-mat": { schoolId: "a", studentIds: ["autre"] } }).send(at("12:40"))).toEqual([]);
    });
    it("heures de cours pas réglées : le message part après minuit, une seule fois", async () => {
      const { send } = store({ ...late, "schedulePeriods/m": { ...year, active: false } });
      expect(await send(at("17:10"))).toEqual(["soir"]);
      expect(await send(at("00:20", "2026-12-16"))).toEqual(["soir", "mat"]);
      expect(await send(at("00:40", "2026-12-16"))).toEqual(["soir", "mat"]);
    });
  });
  it("absence : école sans terminal activé, ou terminal sans vrai passage : aucun message", async () => {
    expect(await store({ "biometricTerminalKeys/k": { schoolId: "a", terminalId: "t", status: "revoked" } }).send(at("17:10"))).toEqual([]);
    expect(await store({ "biometricPassages/1": {} }).send(at("17:10"))).toEqual([]);
  });
  it("présence manuelle : « Présent » n'envoie rien ; « Absent » attend la fin de la vacation, avec sa fiche", async () => {
    expect(await store(record("mat", "present")).send(at("12:40"))).toEqual([]);
    const { rows, send, db } = store(record("mat", "absent"));
    const ask = (nowMs: number, uid = "dd") => requestManualAbsenceNotices({ db, caller: { uid, role: "discipline_director", schoolId: "a" }, body: { schoolId: "a", schoolYearId: "y", date: DAY, studentIds: ["mat", "vu"] }, nowMs } as never);
    expect(await ask(at("09:00"))).toEqual({ sent: 0 });
    expect(await send(at("09:05"))).toEqual([]);
    // La fiche notée à la main est le dernier mot : elle n'attend pas les données du terminal.
    expect(await send(at("12:35"), at("09:00"))).toEqual(["mat"]);
    expect(rows.get(`notifications/notif-attendance__a__y__mat__${DAY}`)).toMatchObject({ module: "attendance", event: "student_absent", attendanceId: `attendance__a__y__mat__${DAY}` });
    expect(await ask(at("12:50"))).toEqual({ sent: 0 });
  });
  it("absence notée après la fin de la vacation : message tout de suite ; hors de ses sections ou vacances : rien", async () => {
    const ask = (extra: Record<string, Row>, uid: string, id: string) => requestManualAbsenceNotices({ db: store({ ...record(id, "absent"), ...extra }).db, caller: { uid, role: "discipline_director", schoolId: "a" }, body: { schoolId: "a", schoolYearId: "y", date: DAY, studentIds: [id] }, nowMs: at("18:00") } as never);
    expect(await ask({}, "dd", "mat")).toEqual({ sent: 1 });
    expect(await ask({}, "dp", "soir")).toEqual({ sent: 0 });
    expect(await ask(pause, "dd", "mat")).toEqual({ sent: 0 });
  });
});
