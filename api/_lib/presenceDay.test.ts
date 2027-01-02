// Présences d'une journée, de bout en bout : horaire publié, envois du terminal, pauses, congés, présence manuelle.
import { describe, expect, it } from "vitest";
import { readBiometricOverview } from "./biometricSync.js";
import { classPresence, loadPresenceContext, studentClass } from "./presenceDay.js";
import { buildStaffDaySheet, outcomeLabel } from "../../src/modules/biometrics/presenceDesk";

type Row = Record<string, unknown>;
const DAY = "2026-12-15"; // mardi, Kinshasa (UTC+1)
const AFTER = Date.parse("2026-12-15T17:30:00Z"), MORNING = Date.parse("2026-12-15T07:00:00Z");

function fakeDb(seed: Record<string, Row>) {
  const rows = new Map(Object.entries(seed));
  const snap = (path: string) => ({ exists: rows.has(path), id: path.split("/").pop(), ref: { path }, data: () => rows.get(path) });
  const doc = (path: string) => ({ path, get: async () => snap(path) });
  const query = (name: string, filters: [string, unknown][]) => ({
    where: (field: string, _op: string, value: unknown) => query(name, [...filters, [field, value]]),
    limit: () => query(name, filters),
    get: async () => ({ docs: [...rows.keys()].filter((key) => key.startsWith(`${name}/`) && filters.every(([field, value]) => rows.get(key)?.[field] === value)).map(snap) }),
    doc: () => doc(`${name}/auto-${rows.size}`),
  });
  const write = (ref: { path: string }, data: Row) => { rows.set(ref.path, data); };
  return { rows, db: { doc, collection: (name: string) => query(name, []), runTransaction: (run: (t: unknown) => unknown) => run({ get: async (ref: { path: string }) => snap(ref.path), set: write, create: write }) } };
}

const year = { schoolId: "a", schoolYearId: "y" };
const period = (startTime: string, endTime: string, vacation: string) => ({ ...year, startTime, endTime, type: "course", active: true, vacation, dayScope: "weekdays" });
const passage = (personId: string, localTime: string, extra: Row = {}) => ({ ...year, terminalId: "t", personType: "teacher", personId, localDate: DAY, localTime, occurredAt: `${DAY}T${localTime}`, outcome: "late", flags: [], ...extra });
const covered = (to = "2026-12-15T17:00:00.000Z", unreachable: Row[] = []) => ({ terminalId: "t", schoolId: "a", covered: [{ from: "2026-12-10T06:00:00.000Z", to }], unreachable, state: "ok" });
const seed = (extra: Record<string, Row> = {}): Record<string, Row> => ({
  "schools/a": { status: "active", timeZone: "Africa/Kinshasa", activeSchoolYearId: "y", educationLevels: ["Primaire", "Secondaire"] },
  "users/admin": { role: "school_admin", schoolId: "a", name: "Admin Fictif" }, "users/mixte": { role: "teacher", schoolId: "a", name: "Prof Mixte" },
  "users/libre": { role: "teacher", schoolId: "a", name: "Prof Sans Horaire" }, "users/caisse": { role: "cashier", schoolId: "a", name: "Caissier Fictif" },
  "personnelProfiles/garde": { personnelId: "garde", schoolId: "a", name: "Gardien Fictif", jobTitle: "Gardien" },
  "teachers/tm": { ...year, userId: "mixte" }, "teachers/tl": { ...year, userId: "libre" },
  "classes/p": { ...year, name: "1ère Primaire", section: "Primaire", vacation: "morning" }, "classes/s": { ...year, name: "1ère Humanité", section: "Secondaire", vacation: "afternoon" },
  "schedulePeriods/m1": period("07:30", "12:30", "morning"), "schedulePeriods/a1": period("13:00", "17:00", "afternoon"),
  "pedagogicalAssignments/1": { ...year, teacherId: "tm", classId: "p", active: true }, "pedagogicalAssignments/2": { ...year, teacherId: "tm", classId: "s", active: true }, "pedagogicalAssignments/3": { ...year, teacherId: "tl", classId: "p", active: true },
  "timetables/h": { ...year, status: "PUBLISHED", activePublished: true },
  "timetableEntries/1": { ...year, scheduleId: "h", teacherId: "tm", classId: "p", periodId: "m1", dayOfWeek: "tuesday", active: true }, "timetableEntries/2": { ...year, scheduleId: "h", teacherId: "tm", classId: "s", periodId: "a1", dayOfWeek: "tuesday", active: true },
  "biometricTerminals/t": { schoolId: "a", status: "connected", lastSyncAt: "2026-12-15T17:00:00Z", firstSync: { schoolId: "a", at: "2026-12-10T06:00:00Z" } }, "biometricTerminalKeys/k": { schoolId: "a", terminalId: "t", status: "active" },
  "biometricTerminalCoverage/t": covered(), "biometricPassages/autre": passage("inconnu", "07:00", { personId: null, personType: null }),
  ...extra,
});
const pause = (section: string | null) => ({ "schoolPauses/n": { schoolId: "a", name: "Vacances", ranges: [{ section, from: DAY, to: DAY }] } });
type Presence = { states: Array<Row & { personId: string; state: string }>; terminal: Row };
const overview = async (extra: Record<string, Row> = {}, nowMs = AFTER) => ((await readBiometricOverview({ db: fakeDb(seed(extra)).db, caller: { uid: "admin", role: "school_admin", schoolId: "a" }, body: { schoolId: "a", date: DAY, withStates: true }, nowMs } as never)) as unknown as { presence: Presence }).presence;
const states = async (extra: Record<string, Row> = {}, nowMs = AFTER) => Object.fromEntries((await overview(extra, nowMs)).states.map((item) => [item.personId, item.state]));

describe("Fiche de présence du personnel", () => {
  it("fin de journée, tout reçu, aucun passage : absents, sauf le gardien", async () => {
    expect(await states()).toEqual({ admin: "absent", caisse: "absent", libre: "absent", mixte: "absent", garde: "info_only" });
  });
  it("avant la fin de sa vacation : pas encore arrivé ; jamais « Absent » trop tôt", async () => {
    expect(await states({}, MORNING)).toMatchObject({ admin: "not_arrived", mixte: "not_arrived" });
    expect(await states({}, Date.parse("2026-12-15T12:00:00Z"))).toMatchObject({ libre: "absent", mixte: "not_arrived" });
  });
  it("données pas encore arrivées : en attente ; terminal injoignable ou aucun passage de la journée : à vérifier", async () => {
    expect(await states({ "biometricTerminalCoverage/t": covered("2026-12-15T10:00:00.000Z") })).toMatchObject({ caisse: "waiting" });
    expect(await states({ "biometricTerminalCoverage/t": covered(undefined, [{ from: "2026-12-15T06:30:00.000Z", to: "2026-12-15T07:00:00.000Z" }]) })).toMatchObject({ caisse: "to_verify", garde: "info_only" });
    expect(await states({ "biometricPassages/autre": passage("x", "07:00", { localDate: "2026-12-14" }) })).toMatchObject({ caisse: "to_verify" });
  });
  it("terminal neuf : aucun absent avant le premier VRAI passage, ni pour une journée déjà commencée à ce passage", async () => {
    const terminal = { schoolId: "a", status: "connected", lastSyncAt: "2026-12-15T17:00:00Z" };
    // Un message d'état sans passage : école pas encore active, aucune absence.
    const silent = await states({ "biometricTerminals/t": terminal, "biometricPassages/autre": {} });
    expect(new Set(Object.values(silent))).toEqual(new Set(["waiting", "info_only"]));
    // Même chose si un ancien message d'état avait déjà noté un « premier envoi » : il faut un VRAI passage.
    const noted = await states({ "biometricTerminals/t": { ...terminal, firstSync: { schoolId: "a", at: "2026-12-10T06:00:00Z" } }, "biometricPassages/autre": {} });
    expect(noted).toEqual(silent);
    // Premier passage reçu ce jour-là à 10 h 00 : le matin et la journée complète ne comptent pas, l'après-midi compte.
    const first = (time: string) => ({ "biometricTerminals/t": { ...terminal, firstSync: { schoolId: "a", at: "2026-12-15T09:01:00Z" } }, "biometricPassages/autre": passage("inconnu", time, { personId: null, personType: null }), "pedagogicalAssignments/3": { ...year, teacherId: "tl", classId: "s", active: true } });
    expect(await states(first("10:00"))).toMatchObject({ admin: "not_counted", caisse: "not_counted", mixte: "not_counted", libre: "absent" });
    // Premier passage avant le début de la journée : tout le monde compte normalement.
    expect(await states(first("07:10"))).toMatchObject({ caisse: "absent", mixte: "absent" });
    // Le lendemain n'est plus le premier jour.
    expect(await states({ ...first("10:00"), "biometricTerminals/t": { ...terminal, firstSync: { schoolId: "a", at: "2026-12-14T09:01:00Z" } } })).toMatchObject({ caisse: "absent" });
  });
  it("retard : la première heure publiée de l'enseignant ; sans horaire publié pour lui, jamais de retard", async () => {
    const seen = await overview({ "biometricPassages/1": passage("mixte", "07:31"), "biometricPassages/2": passage("libre", "11:00"), "biometricPassages/3": passage("caisse", "07:30", { personType: "staff" }) });
    const by = new Map(seen.states.map((item) => [item.personId, item]));
    expect(by.get("mixte")).toMatchObject({ state: "late", time: "07:31", lateAfter: "07:30" });
    expect(by.get("libre")).toMatchObject({ state: "present", time: "11:00", lateAfter: null });
    expect(by.get("caisse")).toMatchObject({ state: "present", time: "07:30" });
    expect(seen.terminal).toMatchObject({ lastSyncAt: "2026-12-15T17:00:00Z", completeUntil: "2026-12-15T17:00:00.000Z", problem: null });
  });
  it("H5 : « Passages du jour » et Fiche de présence donnent le même résultat, jamais avec l'heure limite des élèves", async () => {
    type Shown = { personId: string | null; outcome: string; lateAfter: string | null; flags: string[]; resolution: Row | null };
    const settings = { "attendanceSettings/attendance-settings__a__y": { schoolId: "a", defaultLateAfter: "07:30", schoolDays: ["monday", "tuesday", "wednesday", "thursday", "friday"] } };
    const read = async (extra: Record<string, Row>, date = DAY) => {
      const { db, rows } = fakeDb(seed({ ...settings, ...extra })), before = JSON.stringify([...rows]);
      const view = (await readBiometricOverview({ db, caller: { uid: "admin", role: "school_admin", schoolId: "a" }, body: { schoolId: "a", date, withStates: true }, nowMs: AFTER } as never)) as unknown as { passages: Shown[]; presence: Presence };
      // Calcul à la lecture : aucun passage n'est jamais réécrit.
      expect(JSON.stringify([...rows])).toBe(before);
      return { passage: view.passages.find((item) => item.personId), state: (id: string) => view.presence.states.find((item) => item.personId === id)?.state };
    };
    // L'exemple de Pacifique : premier cours à 09:00, arrivé à 08:50, noté « en retard » avec les 07:30 des élèves.
    const nine = { "schedulePeriods/m1": period("09:00", "12:30", "morning") };
    const early = await read({ ...nine, "biometricPassages/1": passage("mixte", "08:50", { lateAfter: "07:30" }) });
    expect(early.passage).toMatchObject({ outcome: "present", lateAfter: "09:00", flags: [] });
    expect(early.state("mixte")).toBe("present");
    const late = await read({ ...nine, "biometricPassages/1": passage("mixte", "09:01", { lateAfter: "07:30" }) });
    expect([late.passage?.outcome, late.state("mixte")]).toEqual(["late", "late"]);
    // Sans horaire publié pour lui : « Présent », avec la note « heure non réglée ».
    const free = await read({ "biometricPassages/1": passage("libre", "11:00", { lateAfter: "07:30" }) });
    expect([free.passage, free.state("libre")]).toMatchObject([{ outcome: "present", lateAfter: null, flags: ["late_rule_missing"] }, "present"]);
    // Caissier : l'horaire de sa fonction réglé par l'Administrateur ; gardien : jamais en retard.
    const own = { "staffSchedules/a": { schoolId: "a", functions: { caissier: [{ mode: "own_hours", start: "10:00", end: "16:00", from: "2026-12-01" }] }, people: {} } };
    const cashier = await read({ ...own, "biometricPassages/1": passage("caisse", "09:50", { personType: "staff" }) });
    expect([cashier.passage, cashier.state("caisse")]).toMatchObject([{ outcome: "present", lateAfter: "10:00" }, "present"]);
    expect((await read({ "biometricPassages/1": passage("garde", "18:05", { personType: "staff" }) })).passage).toMatchObject({ outcome: "present", lateAfter: null, flags: [] });
    // Heure corrigée acceptée : jugée elle aussi avec la journée de la personne.
    const accepted = await read({ ...nine, "biometricPassages/1": passage("mixte", "10:50", { outcome: "to_check", acceptedOutcome: "late", resolution: { action: "accepted", acceptedLocalTime: "08:50" } }) });
    expect([accepted.passage, accepted.state("mixte")]).toMatchObject([{ outcome: "to_check", resolution: { acceptedOutcome: "present" } }, "present"]);
  });
  it("cas mixte : Primaire en vacances, Secondaire ouvert : 11 h n'est pas un retard, 13 h 05 en est un", async () => {
    const at = async (time: string) => (await states({ ...pause("Primaire"), "biometricPassages/1": passage("mixte", time) })).mixte;
    expect([await at("11:00"), await at("13:05")]).toEqual(["present", "late"]);
    expect(await states(pause("Primaire"))).toMatchObject({ libre: "paused", mixte: "absent" });
  });
  it("école en vacances : personne n'est absent, même sans horaire publié", async () => {
    expect(new Set(Object.values(await states(pause(null))))).toEqual(new Set(["paused"]));
    expect(new Set(Object.values(await states({ ...pause(null), "timetables/h": {}, "classes/p": {}, "classes/s": {} })))).toEqual(new Set(["paused"]));
  });
  it("congé ajouté après coup : l'absence, même saisie à la main, devient « En congé », sans le motif", async () => {
    const leave = { "staffLeaves/c": { schoolId: "a", personId: "caisse", type: "sickness", reason: "secret", from: "2026-12-14", to: null }, "staffAttendance/m": { schoolId: "a", date: DAY, personId: "caisse", status: "absent", reason: "pas venu" } };
    const seen = await overview(leave);
    expect(seen.states.find((item) => item.personId === "caisse")).toEqual({ personId: "caisse", state: "on_leave", time: null, passageId: null, lateAfter: "07:30", hours: { start: "07:30", end: "17:00" }, leave: { from: "2026-12-14", to: null } });
    expect(JSON.stringify(seen)).not.toContain("secret");
  });
  it("indisponibilité validée : ni absence ni retard à ces heures, même validée après coup ; en attente ou refusée, tout reste normal", async () => {
    const ask = (extra: Row = {}) => ({ "teacherAvailabilityRequests/r": { ...year, teacherId: "tm", userId: "mixte", requestedDate: DAY, requestType: "FULL_DAY", recurrence: "SINGLE_DATE", status: "APPROVED", ...extra } });
    expect(await states(ask())).toMatchObject({ mixte: "unavailable", caisse: "absent" });
    for (const status of ["PENDING", "REJECTED"]) expect(await states(ask({ status }))).toMatchObject({ mixte: "absent" });
    expect(await states(ask({ requestedDate: "2026-12-14" }))).toMatchObject({ mixte: "absent" });
    // Le matin seulement : son cours de 13 h reste attendu, et 13 h 00 devient sa première heure.
    const morning = ask({ requestType: "TIME_RANGE", startTime: "07:30", endTime: "12:30" });
    expect(await states(morning)).toMatchObject({ mixte: "absent" });
    expect(await states({ ...morning, "biometricPassages/m": passage("mixte", "12:55") })).toMatchObject({ mixte: "present" });
    expect(await states({ "biometricPassages/m": passage("mixte", "12:55") })).toMatchObject({ mixte: "late" });
    // Congé le même jour : une seule fois, « En congé ».
    expect(await states({ ...ask(), "staffLeaves/c": { schoolId: "a", personId: "mixte", from: DAY, to: DAY } })).toMatchObject({ mixte: "on_leave" });
  });
  it("présence manuelle : dernier mot, sans heure ni retard, même avec un passage", async () => {
    const seen = await overview({ "biometricPassages/1": passage("mixte", "09:00"), "staffAttendance/m": { schoolId: "a", date: DAY, personId: "mixte", status: "present", reason: "doigt blessé", recordedByName: "Admin", recordedAt: "x" } });
    expect(seen.states.find((item) => item.personId === "mixte")).toMatchObject({ state: "manual_present", time: null, reason: "doigt blessé", recordedByName: "Admin" });
  });
  it("passage à l'heure douteuse : à vérifier, sans heure ni jour deviné", async () => {
    const seen = await overview({ "biometricPassages/1": passage("mixte", "01:12", { localDate: "1970-01-01", outcome: "to_check", flags: ["clock_unreliable"], receivedAt: "2026-12-15T16:00:00Z" }) });
    expect(seen.states.find((item) => item.personId === "mixte")).toMatchObject({ state: "to_verify", time: null });
  });
});

describe("Élèves : jour sans présence enregistrée", () => {
  const load = (extra: Record<string, Row> = {}, nowMs = AFTER) => loadPresenceContext({ db: fakeDb(seed(extra)).db, schoolId: "a", school: seed()["schools/a"], nowMs } as never);
  const passages = [passage("x", "07:00")];
  it("chaque classe selon sa vacation, sa section en pause, et la preuve du terminal", async () => {
    const empty = async (id: string, extra?: Record<string, Row>, nowMs?: number) => { const context = await load(extra, nowMs); return classPresence(context, { date: DAY, schoolClass: context.classes.find((item: Row) => item.id === id), passages } as never).state(); };
    expect([await empty("p"), await empty("s")]).toEqual(["absent", "absent"]);
    const noon = Date.parse("2026-12-15T12:00:00Z");
    expect([await empty("p", {}, noon), await empty("s", {}, noon)]).toEqual(["absent", "not_arrived"]);
    expect([await empty("p", pause("Primaire")), await empty("s", pause("Primaire"))]).toEqual(["paused", "absent"]);
  });
  it("classe introuvable : heures inconnues, jamais « Absent » ; sous-classe avant classe", async () => {
    const context = await load({ "classes/pb": { ...year, name: "1ère Primaire B", section: "Primaire", parentClassId: "p", subClassLabel: "B" } });
    expect(classPresence(context, { date: DAY, schoolClass: null, section: "Primaire", passages } as never).state()).toBe("unknown_hours");
    expect(studentClass(context, { className: "1ère Primaire", subClassId: "pb", status: "ACTIVE" })?.id).toBe("pb");
    expect(studentClass(context, { className: "1ère Primaire", status: "ACTIVE" })?.id).toBe("p");
  });
});

describe("Terminal qui ne répond pas : message à l'Administrateur (règle 6)", () => {
  type Alerts = { alerts: { kind: string; name: string }[] };
  const kinds = async (state: string, nowMs: number, lastSyncAt = "2026-12-15T17:00:00Z", extra: Record<string, Row> = {}) => ((await overview({ "biometricTerminalCoverage/t": { ...covered(), state },
    "biometricTerminals/t": { schoolId: "a", name: "Entrée", status: "connected", lastSyncAt, firstSync: { schoolId: "a", at: "2026-12-10T06:00:00Z" } }, ...extra }, nowMs)).terminal as unknown as Alerts).alerts.map((item) => item.kind);
  const saturdayNight = Date.parse("2026-12-19T22:00:00Z");
  it("injoignable : dit pendant les heures de cours, jamais la nuit ni pendant les vacances", async () => {
    expect(await kinds("unreachable", MORNING, "2026-12-15T06:00:00Z")).toEqual(["unreachable"]);
    expect(await kinds("unreachable", Date.parse("2026-12-15T22:00:00Z"))).toEqual([]);
    expect(await kinds("unreachable", MORNING, "2026-12-15T06:00:00Z", { "schoolPauses/n": { schoolId: "a", name: "Vacances", ranges: [{ section: null, from: DAY, to: DAY }] } })).toEqual([]);
  });
  it("rien reçu depuis plus de 24 heures ; un dimanche ne compte pas ; mot de passe et horloge toujours dits", async () => {
    expect(await kinds("ok", AFTER)).toEqual([]);
    expect(await kinds("ok", Date.parse("2026-12-16T18:00:00Z"))).toEqual(["silent"]);
    expect(await kinds("ok", Date.parse("2026-12-21T05:00:00Z"), new Date(saturdayNight).toISOString())).toEqual([]);
    expect(await kinds("password-refused", saturdayNight, "2026-12-19T21:00:00Z")).toEqual(["password-refused"]);
    expect(await kinds("clock-wrong", saturdayNight, "2026-12-19T21:00:00Z")).toEqual(["clock-wrong"]);
  });
});

describe("P5, personnel : un seul passage après la fin de sa journée (Pacifique, 26/12/2026)", () => {
  type Shown = { id: string; personId: string | null; outcome: string; localTime: string; resolution: Row | null };
  const read = async (extra: Record<string, Row>, nowMs = AFTER) => {
    const { db, rows } = fakeDb(seed(extra)), before = JSON.stringify([...rows]);
    const view = (await readBiometricOverview({ db, caller: { uid: "admin", role: "school_admin", schoolId: "a" }, body: { schoolId: "a", date: DAY, withStates: true }, nowMs } as never)) as unknown as { passages: Shown[]; presence: Presence };
    expect(JSON.stringify([...rows])).toBe(before);
    return { state: (id: string) => view.presence.states.find((item) => item.personId === id), shown: (id: string) => view.passages.filter((item) => item.personId === id).map((item) => [item.localTime, item.outcome]) };
  };
  const staff = { personType: "staff" };

  it("administratif : 17 h 05 pour une journée finie à 17 h 00 : ni présent ni en retard, l'état d'avant, et le passage gardé", async () => {
    const without = await read({}), seen = await read({ "biometricPassages/1": passage("caisse", "17:05", staff) });
    expect(seen.state("caisse")).toMatchObject({ state: "absent", time: null, passageId: null, passedAfter: "17:05" });
    expect(seen.state("caisse")?.state).toBe(without.state("caisse")?.state);
    expect(seen.shown("caisse")).toEqual([["17:05", "after_day"]]);
  });
  it("à la minute de la fin : le passage compte encore ; une minute après, non", async () => {
    expect((await read({ "biometricPassages/1": passage("caisse", "17:00", staff) })).state("caisse")?.state).toBe("late");
    expect((await read({ "biometricPassages/1": passage("caisse", "17:01", staff) })).state("caisse")?.state).toBe("absent");
  });
  it("données pas encore toutes reçues : « En attente », comme sans ce passage", async () => {
    const partial = { "biometricTerminalCoverage/t": covered("2026-12-15T10:00:00.000Z") };
    expect((await read({ ...partial, "biometricPassages/1": passage("caisse", "17:05", staff) })).state("caisse")?.state).toBe("waiting");
  });
  it("plusieurs vacations : la fin est celle de SA dernière vacation, jamais celle du matin", async () => {
    // Cours de 7 h 30 à 12 h 30 puis de 13 h 00 à 17 h 00 : 12 h 45 compte, 17 h 05 ne compte pas.
    expect((await read({ "biometricPassages/1": passage("mixte", "12:45") })).state("mixte")).toMatchObject({ state: "late", time: "12:45" });
    expect((await read({ "biometricPassages/1": passage("mixte", "17:05") })).state("mixte")).toMatchObject({ state: "absent", passedAfter: "17:05" });
    // Classes du matin seulement : 12 h 45 est déjà après sa journée.
    expect((await read({ "biometricPassages/1": passage("libre", "12:45") })).state("libre")).toMatchObject({ state: "absent", passedAfter: "12:45" });
  });
  it("heures propres d'une fonction : la fin réglée par l'Administrateur", async () => {
    const own = { "staffSchedules/a": { schoolId: "a", functions: { caissier: [{ mode: "own_hours", start: "08:00", end: "14:00", from: "2026-12-01" }] }, people: {} } };
    expect((await read({ ...own, "biometricPassages/1": passage("caisse", "13:55", staff) })).state("caisse")?.state).toBe("late");
    expect((await read({ ...own, "biometricPassages/1": passage("caisse", "14:10", staff) })).state("caisse")?.state).toBe("absent");
  });
  it("horaire non réglé, ou gardien : rien ne change", async () => {
    const unset = { "schedulePeriods/m1": {}, "schedulePeriods/a1": {} }, seen = await read({ ...unset, "biometricPassages/1": passage("caisse", "19:00", staff), "biometricPassages/2": passage("garde", "18:05", staff) });
    expect(seen.state("caisse")).toMatchObject({ state: "present", time: "19:00" });
    expect(seen.shown("caisse")).toEqual([["19:00", "present"]]);
    expect(seen.state("garde")).toMatchObject({ state: "info_only", time: "18:05" });
    expect(seen.shown("garde")).toEqual([["18:05", "present"]]);
  });
  it("présence manuelle : elle garde le dernier mot, « Présent » ou « Absent »", async () => {
    for (const status of ["present", "absent"]) {
      const manual = { "staffAttendance/m": { schoolId: "a", date: DAY, personId: "caisse", status, reason: "doigt blessé" } };
      expect((await read({ ...manual, "biometricPassages/1": passage("caisse", "17:05", staff) })).state("caisse")?.state).toBe(`manual_${status}`);
    }
  });
  it("arrivé le matin, repassé le soir : rien ne change, le passage du soir reste un passage en plus", async () => {
    const seen = await read({ "biometricPassages/1": passage("caisse", "07:20", staff), "biometricPassages/2": passage("caisse", "17:05", staff) });
    expect(seen.state("caisse")).toMatchObject({ state: "present", time: "07:20" });
    expect(seen.state("caisse")).not.toHaveProperty("passedAfter");
    expect(seen.shown("caisse")).toEqual([["07:20", "present"], ["17:05", "late"]]);
  });
  it("en congé ou en vacances : rien ne change", async () => {
    const late = { "biometricPassages/1": passage("caisse", "17:05", staff) };
    expect((await read({ ...late, "staffLeaves/c": { schoolId: "a", personId: "caisse", from: DAY, to: DAY } })).state("caisse")?.state).toBe("on_leave");
    expect((await read({ ...late, ...pause(null) })).state("caisse")?.state).toBe("present");
  });
  it("heure corrigée acceptée après sa journée : même règle", async () => {
    const accepted = passage("caisse", "19:30", { ...staff, outcome: "to_check", acceptedOutcome: "late", resolution: { action: "accepted", acceptedLocalTime: "17:20" } });
    expect((await read({ "biometricPassages/1": accepted })).state("caisse")).toMatchObject({ state: "absent", passedAfter: "17:20" });
  });
  it("mots affichés en français : « Après sa journée », et l'heure sur la fiche", () => {
    expect(outcomeLabel("after_day")).toBe("Après sa journée");
    const person = { personType: "staff", personId: "caisse", name: "Caissier Fictif", role: "cashier", gender: "M" };
    const sheet = buildStaffDaySheet([person] as never, [], { states: [{ personId: "caisse", state: "absent", time: null, passageId: null, lateAfter: "07:30", hours: { start: "07:30", end: "17:00" }, passedAfter: "17:05" }], terminal: null } as never);
    expect(sheet.rows[0]).toMatchObject({ state: "absent", time: null });
    expect(sheet.rows[0].origin.replace(/\u00a0/g, " ")).toBe("Passage à 17 h 05, après sa journée");
  });
});
