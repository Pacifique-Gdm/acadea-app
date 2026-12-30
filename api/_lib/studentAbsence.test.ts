// « Absence justifiée » des élèves (décisions de Pacifique, 28 et 29/12/2026) : un essai par droit et par limite. Noms fictifs.
import { describe, expect, it } from "vitest";
import { computePrefectDashboard } from "./prefectDashboard.js";
import { studentVerdict } from "./presenceVerdict.js";
import { justifiedStudents, readStudentAbsences, saveStudentAbsence } from "./studentAbsence.js";
import { absenceDatesProblem, justifiedState } from "./studentAbsenceRules.js";
import { readStudentPresence } from "./studentPresence.js";
import { runPresenceRound } from "./presenceRound.js";
import { enrollmentId } from "./biometricSync.js";

type Row = Record<string, unknown>;
type Item = { id: string; studentId: string; status: string; reason: string; detail: string | null; refusal: string | null; decidedBy: { name: string; function: string } | null; toldAbsent?: string[]; presentDays?: string[] };
const DAY = "2026-12-15"; // mardi, Kinshasa (UTC+1)
const at = (time: string, day = DAY) => Date.parse(`${day}T${time}:00+01:00`);
const SECRET = "Consultation chez le cardiologue";
function fakeDb(seed: Record<string, Row>) {
  const rows = new Map(Object.entries(seed));
  const snap = (path: string) => ({ exists: rows.has(path), id: path.split("/").pop(), data: () => structuredClone(rows.get(path)) });
  const set = (ref: { path: string }, data: Row) => { rows.set(ref.path, structuredClone(data)); };
  const create = (ref: { path: string }, data: Row) => { if (rows.has(ref.path)) throw new Error("existe déjà"); set(ref, data); };
  const doc = (path: string) => ({ path, get: async () => snap(path), set: async (data: Row) => set({ path }, data) });
  const query = (name: string, filters: [string, unknown][]) => ({
    where: (field: string, op: string, value: unknown) => { if (op !== "==") throw new Error(`Comparaison à index : ${op}`); return query(name, [...filters, [field, value]]); },
    limit: () => query(name, filters),
    get: async () => ({ docs: [...rows.keys()].filter((key) => key.startsWith(`${name}/`) && filters.every(([field, value]) => rows.get(key)?.[field] === value)).map(snap) }),
  });
  // Comme la vraie base : deux transactions sur la même fiche passent l'une après l'autre.
  let count = 0;
  let turn: Promise<unknown> = Promise.resolve();
  const runTransaction = (run: (transaction: unknown) => Promise<unknown>) => { const next = turn.then(() => run({ get: (ref: { get: () => unknown }) => ref.get(), set, create })); turn = next.catch(() => undefined); return next; };
  return { rows, db: { doc, collection: (name: string) => ({ ...query(name, []), doc: () => { const id = `auto-${++count}`; return { id, ...doc(`${name}/${id}`) }; } }), batch: () => ({ set, commit: async () => undefined }), runTransaction } };
}
const year = { schoolId: "a", schoolYearId: "y" };
const PRIMARY = "1ère année primaire", SECONDARY = "1ère Humanité";
const pupil = (id: string, prenom: string, sexe: string, className: string, parentId: string, extra: Row = {}) => ({ [`students/${id}`]: { ...year, nom: "FICTIF", prenom, className, status: "ACTIVE", parentId, sexe, ...extra } });
const user = (id: string, role: string, extra: Row = {}) => ({ [`users/${id}`]: { role, schoolId: "a", name: `Compte ${id}`, status: "active", ...extra } });
const seed = (extra: Record<string, Row> = {}): Record<string, Row> => ({
  "schools/a": { status: "active", name: "C.S Fictif", timeZone: "Africa/Kinshasa", activeSchoolYearId: "y", educationLevels: ["Primaire", "Secondaire"] },
  "schools/b": { status: "active", name: "École B", activeSchoolYearId: "y" },
  ...user("parent", "parent", { parentId: "p1" }), ...user("voisin", "parent", { parentId: "p2" }), ...user("parent-b", "parent", { parentId: "p1", schoolId: "b" }),
  ...user("dp", "discipline_director", { sectionIds: ["Primaire"] }), ...user("ds", "discipline_director", { sectionIds: ["Secondaire"] }), ...user("sans", "discipline_director"),
  ...user("admin", "school_admin"), ...user("admin-b", "school_admin", { schoolId: "b" }), ...user("de", "study_director", { sectionIds: ["Primaire"] }), ...user("sec", "secretary"), ...user("caisse", "cashier"), ...user("prefet", "prefect"),
  ...user("prof", "teacher"), ...user("autre-prof", "teacher"), "users/super": { role: "super_admin", status: "active" },
  "parents/p1": { schoolId: "a", studentIds: ["mireille", "josue"] }, "parents/p2": { schoolId: "a", studentIds: ["paul", "mireille"] },
  ...pupil("mireille", "Mireille", "F", PRIMARY, "p1"), ...pupil("josue", "Josué", "M", SECONDARY, "p1"), ...pupil("paul", "Paul", "M", PRIMARY, "p2"),
  "classes/p": { ...year, name: PRIMARY, vacation: "morning" }, "classes/s": { ...year, name: SECONDARY, vacation: "morning" },
  "teachers/t1": { ...year, userId: "prof" }, "teachers/t2": { ...year, userId: "autre-prof" },
  "pedagogicalAssignments/1": { ...year, teacherId: "t1", classId: "p", active: true }, "pedagogicalAssignments/2": { ...year, teacherId: "t2", classId: "s", active: true },
  ...extra,
});
function school(extra: Record<string, Row> = {}) {
  const { rows, db } = fakeDb(seed(extra));
  let sends = 0;
  const caller = (uid: string) => { const row = rows.get(`users/${uid}`)!; return { uid, role: row.role, schoolId: row.schoolId, name: row.name }; };
  const save = (uid: string, body: Row, nowMs = at("10:00")) => saveStudentAbsence({ db, caller: caller(uid), body: { schoolId: "a", requestId: `envoi-${++sends}`, ...body }, nowMs } as never) as Promise<Row>;
  const ask = (body: Row = {}, uid = "parent") => save(uid, { operation: "request", studentIds: ["mireille"], from: DAY, to: DAY, reason: "other", detail: SECRET, ...body });
  const read = (uid: string, body: Row = {}, nowMs = at("10:00")) => readStudentAbsences({ db, caller: caller(uid), body: { schoolId: "a", ...body }, nowMs } as never) as unknown as Promise<{ items: Item[]; justified: Row[]; children: Row[]; pending: number; canDecide: boolean; sections: string[] }>;
  const slips = () => [...rows.entries()].filter(([key]) => key.startsWith("staffAttendance/")).map(([, row]) => row as unknown as Item);
  const notes = () => [...rows.entries()].filter(([key, row]) => key.startsWith("notifications/") && row.type === "student_absence").map(([, row]) => row);
  return { rows, db, save, ask, read, slips, notes, set: (more: Record<string, Row>) => Object.entries(more).forEach(([key, row]) => rows.set(key, row)) };
}
const refused = { code: "permission-denied", statusCode: 403 };

describe("Parent", () => {
  it("demande pour deux enfants : deux demandes séparées, lues seulement par lui", async () => {
    const { ask, read, slips } = school();
    await expect(ask({ studentIds: ["mireille", "josue"] })).resolves.toEqual({ created: 2 });
    expect(slips().map(({ studentId, status }) => [studentId, status])).toEqual([["mireille", "pending"], ["josue", "pending"]]);
    const mine = await read("parent");
    expect(mine.items).toHaveLength(2);
    expect(mine.items[0]).toMatchObject({ reason: "Autre", detail: SECRET });
    const other = await read("voisin");
    expect(other.children.map(({ id }) => id)).toEqual(["paul"]); expect(other.items).toEqual([]);
  });
  it("jamais pour l'enfant d'un autre, même si une seule des deux fiches désigne le lien, ni pour une autre école", async () => {
    const { ask, slips } = school();
    await expect(ask({ studentIds: ["paul"] })).rejects.toMatchObject(refused);
    await expect(ask({ studentIds: ["mireille"] }, "voisin")).rejects.toMatchObject(refused);
    await expect(ask({ studentIds: ["mireille", "paul"] })).rejects.toMatchObject(refused);
    await expect(ask({}, "parent-b")).rejects.toMatchObject(refused);
    await expect(ask({ schoolId: "b" }, "parent-b")).rejects.toMatchObject(refused);
    expect(slips()).toEqual([]);
  });
  it("le même envoi répété ne crée rien de plus ; deux envois du même jour en même temps : un seul passe", async () => {
    const { ask, slips } = school();
    await Promise.all([ask({ requestId: "x" }), ask({ requestId: "x" })]);
    expect(slips()).toHaveLength(1);
    const next = { from: "2026-12-17", to: "2026-12-18" };
    const both = await Promise.allSettled([ask(next), ask(next)]);
    expect(both.map(({ status }) => status)).toEqual(["fulfilled", "rejected"]); expect(slips()).toHaveLength(2);
  });
  it("chevauchement refusé, avec le jour commun ; possible après une annulation ou un refus ; rien n'est créé à moitié", async () => {
    const { ask, save, slips } = school();
    await ask({ from: "2026-12-15", to: "2026-12-17" });
    await expect(ask({ studentIds: ["josue", "mireille"], from: "2026-12-17", to: "2026-12-19" })).rejects.toMatchObject({ code: "absence-overlap", message: "Une demande existe déjà pour FICTIF Mireille le 17/12/2026. Choisissez d'autres dates." });
    expect(slips()).toHaveLength(1);
    await save("parent", { operation: "cancel", id: slips()[0].id });
    await ask({ from: "2026-12-17", to: "2026-12-19" }); expect(slips().map(({ status }) => status)).toEqual(["cancelled", "pending"]);
  });
  it("annule sa demande en attente seulement, jamais celle d'un autre", async () => {
    const { ask, save, slips } = school(); await ask(); const { id } = slips()[0];
    await expect(save("voisin", { operation: "cancel", id })).rejects.toMatchObject(refused);
    await save("dp", { operation: "validate", id });
    await expect(save("parent", { operation: "cancel", id })).resolves.toMatchObject({ already: true, status: "validated", by: { name: "Compte dp", function: "Directeur de discipline" } });
    expect(slips()[0].status).toBe("validated");
  });
  it("dates : 7 jours avant et 14 jours au plus, tout juste compris ; motif obligatoire", async () => {
    const { ask } = school();
    const problem = (from: string, to: string) => absenceDatesProblem({ from, to }, DAY);
    expect(problem("2026-12-08", "2026-12-08")).toBe(""); expect(problem("2026-12-07", "2026-12-15")).toContain("7 jours avant");
    expect(problem("2026-12-15", "2026-12-28")).toBe(""); expect(problem("2026-12-15", "2026-12-29")).toContain("14 jours au plus");
    expect(problem("2026-12-16", "2026-12-15")).toContain("après"); expect(problem("2026-02-30", "2026-12-15")).toContain("début"); expect(problem("2028-01-10", "2028-01-10")).toContain("année");
    await expect(ask({ from: "2026-12-07" })).rejects.toMatchObject({ statusCode: 400 });
    await expect(ask({ reason: "constructor" })).rejects.toMatchObject({ message: "Choisissez le motif." });
    await expect(ask({ detail: " " })).rejects.toMatchObject({ message: "Pour « Autre », précisez le motif." });
  });
});

describe("Directeurs et Administrateur", () => {
  it("chaque Directeur de discipline dans ses sections ; sans section : rien ; Administrateur : toute l'école", async () => {
    const { ask, read, save, slips } = school(); await ask({ studentIds: ["mireille", "josue"] });
    const seen = async (uid: string) => (await read(uid)).items.map(({ studentId }) => studentId);
    expect([await seen("dp"), await seen("ds"), await seen("sans"), await seen("de")]).toEqual([["mireille"], ["josue"], [], ["mireille"]]);
    expect((await seen("admin")).sort()).toEqual(["josue", "mireille"]);
    expect((await read("dp", { countOnly: true })).pending).toBe(1); expect((await read("sans", { countOnly: true })).pending).toBe(0);
    for (const operation of ["validate", "refuse", "revoke"]) for (const uid of ["ds", "sans"]) await expect(save(uid, { operation, id: slips()[0].id, refusal: "non" })).rejects.toMatchObject(refused);
    await expect(save("ds", { operation: "record", studentId: "paul", from: DAY, to: DAY, reason: "sickness" })).rejects.toMatchObject(refused);
  });
  it("Directeur des études : lecture seule ; tous les autres, Super admin compris : rien du tout", async () => {
    const { ask, read, save, slips } = school(); await ask(); const { id } = slips()[0];
    expect(await read("de")).toMatchObject({ canDecide: false, items: [{ detail: SECRET }] });
    for (const uid of ["de", "prof", "parent", "sec", "caisse", "prefet", "super"]) for (const operation of ["validate", "refuse", "revoke", "record"]) await expect(save(uid, { operation, id, studentId: "mireille", refusal: "non" })).rejects.toMatchObject(refused);
    for (const uid of ["sec", "caisse", "prefet", "super", "admin-b"]) await expect(read(uid)).rejects.toMatchObject(refused);
    expect((await read("admin-b", { schoolId: "b" })).items).toEqual([]);
    await expect(save("admin-b", { schoolId: "b", operation: "validate", id })).rejects.toMatchObject({ statusCode: 404 });
    expect(slips()[0].status).toBe("pending");
  });
  it("deux réponses en même temps : la première compte, l'autre apprend qui a répondu, un seul message part", async () => {
    const { ask, save, slips, notes } = school(); await ask(); const { id } = slips()[0];
    const [first, second] = await Promise.all([save("dp", { operation: "validate", id }), save("admin", { operation: "refuse", id, refusal: "non" })]);
    expect(first).toEqual({ saved: true, status: "validated" }); expect(second).toEqual({ already: true, status: "validated", by: { name: "Compte dp", function: "Directeur de discipline" } });
    expect(slips()[0]).toMatchObject({ status: "validated", decidedBy: { name: "Compte dp" } }); expect(slips()[0].refusal).toBeUndefined(); expect(notes()).toHaveLength(1);
  });
  it("refus : raison obligatoire, lue par le parent dans l'outil seulement", async () => {
    const { ask, save, read, slips, notes } = school(); await ask(); const { id } = slips()[0];
    await expect(save("dp", { operation: "refuse", id, refusal: "  " })).rejects.toMatchObject({ statusCode: 400 });
    await save("dp", { operation: "refuse", id, refusal: "Il manque un certificat" });
    expect((await read("parent")).items[0]).toMatchObject({ status: "refused", refusal: "Il manque un certificat" });
    expect(notes()).toMatchObject([{ recipientUserId: "parent", title: "Absence justifiée : demande refusée", body: "La demande d'absence de Mireille du 15/12/2026 est refusée. La raison est dans « Mes demandes »." }]);
  });
  it("en personne : validée tout de suite, nom gardé ; validation annulable, le parent est prévenu", async () => {
    const { save, slips, notes, db } = school();
    await save("dp", { operation: "record", studentId: "mireille", from: DAY, to: "2026-12-16", reason: "sickness" });
    expect(slips()[0]).toMatchObject({ status: "validated", source: "in_person", decidedBy: { name: "Compte dp" } });
    const justified = async () => [...(await justifiedStudents({ db, schoolId: "a", dates: [DAY] } as never)).get(DAY)!];
    expect(await justified()).toEqual(["mireille"]);
    await save("dp", { operation: "revoke", id: slips()[0].id });
    expect(await justified()).toEqual([]); expect(slips()[0].status).toBe("revoked");
    expect(notes().map(({ title }) => title)).toEqual(["Absence justifiée : enregistrée", "Correction : absence non justifiée"]);
  });
  it("message « absent » déjà parti : le directeur le sait, et le parent reçoit une correction accordée", async () => {
    const { ask, save, read, slips, notes, set } = school(); await ask();
    set({ "notifications/v": { schoolId: "a", recipientUserId: "parent", event: "attendance_verdict", attendanceDate: DAY, verdicts: { mireille: "absent" }, createdAt: "1" } });
    expect((await read("dp")).items[0].toldAbsent).toEqual([DAY]);
    await save("dp", { operation: "validate", id: slips()[0].id });
    expect(notes()).toMatchObject([{ title: "Correction : absence justifiée", body: "Mireille était absente le 15/12/2026 : cette absence est maintenant justifiée." }]);
  });
  it("le motif et la raison du refus ne sont jamais dans un message ni dans le journal", async () => {
    const { ask, save, slips, rows } = school();
    await ask({ from: "2026-12-15" }); await save("dp", { operation: "validate", id: slips()[0].id }); await save("dp", { operation: "revoke", id: slips()[0].id });
    await ask({ from: "2026-12-15" }); await save("admin", { operation: "refuse", id: slips()[1].id, refusal: "Raison privée" });
    await save("dp", { operation: "record", studentId: "paul", from: DAY, to: DAY, reason: "other", detail: SECRET });
    const written = JSON.stringify([...rows.entries()].filter(([key]) => !/^(staffAttendance|users|students|parents|schools)\//.test(key)));
    expect(written).toContain("Absence justifiée"); expect(written).not.toMatch(/cardiologue|privée|Autre"/);
  });
});

describe("Enseignant", () => {
  it("ses élèves seulement, validée et du jour, sans motif ; rien si l'élève a pointé", async () => {
    const { ask, save, read, slips, set } = school(); await ask({ to: "2026-12-16" });
    expect((await read("prof")).justified).toEqual([]);
    await save("dp", { operation: "validate", id: slips()[0].id });
    const reply = await read("prof");
    expect(reply.justified).toEqual([{ studentId: "mireille", to: "2026-12-16" }]); expect(JSON.stringify(reply)).not.toMatch(/cardiologue|Autre|reason/);
    expect((await read("autre-prof")).justified).toEqual([]); expect((await read("prof", {}, at("10:00", "2026-12-17"))).justified).toEqual([]);
    set({ [`attendance/attendance__a__y__mireille__${DAY}`]: { ...year, studentId: "mireille", attendanceDate: DAY, status: "late" } });
    expect((await read("prof")).justified).toEqual([]);
    expect((await read("dp")).items[0].presentDays).toEqual([DAY]);
  });
});

describe("Présence, verdict et taux", () => {
  it("l'absence validée remplace seulement « pas là »", () => {
    expect(["absent", "to_verify", "waiting", "not_arrived", "unknown_hours"].map(justifiedState)).toEqual(Array(5).fill("justified"));
    for (const state of ["present", "late", "to_check", "paused", "no_class", "not_counted"]) expect(justifiedState(state)).toBe(state);
  });
  it("aucun message « absent » pour une absence justifiée, même notée à la main ; le reste ne change pas", () => {
    const verdict = (state: string, status?: string) => studentVerdict({ record: status ? { status } : null, value: { state, verdictAt: "10:15" }, state, phase: "ended", now: "11:00", verdictAt: "10:15", date: DAY, today: DAY } as never);
    expect(verdict("justified", "absent")).toBeNull();
  });
  it("tableau du Préfet : à part, hors du taux", () => {
    const students = ["1", "2", "3", "4"].map((id) => ({ id, ...year, className: PRIMARY, status: "ACTIVE" }));
    const attendance = [["1", "present"], ["2", "absent"], ["3", "excused"]].map(([studentId, status]) => ({ ...year, studentId, status, attendanceDate: DAY }));
    const base = { students, attendance, today: DAY, classes: [{ id: "p", name: PRIMARY }], wholeSchool: true, sections: ["Primaire"], subjects: [], assignments: [], configs: [], entries: [], teachers: [], requests: [], connection: { connected: true, since: "2026-12-01" }, states: new Map([["4", { state: "justified" }]]) };
    expect((computePrefectDashboard(base as never) as { presence: Row }).presence).toMatchObject({ recorded: 2, present: 1, absent: 1, rate: 50, justified: 2 });
  });
});

describe("Tour des présences", () => {
  const live = (): Record<string, Row> => ({
    "schedulePeriods/m": { ...year, startTime: "07:30", endTime: "12:30", type: "course", active: true, vacation: "morning", dayScope: "weekdays" },
    "schedulePeriods/r": { ...year, startTime: "09:40", endTime: "10:00", type: "recess", active: true, vacation: "morning", dayScope: "weekdays" },
    "attendanceSettings/attendance-settings__a__y": { ...year, defaultLateAfter: "07:30" },
    ...Object.fromEntries(["mireille", "josue", "paul"].map((id) => [`biometricPersonNumbers/${enrollmentId("a", "student", id)}`, { schoolId: "a", personType: "student", personId: id, firstCardAt: "2026-12-01T06:00:00.000Z" }])),
    "biometricTerminals/t": { schoolId: "a", status: "connected", lastSyncAt: "2026-12-15T07:00:00Z", firstSync: { schoolId: "a", at: "2026-12-10T06:00:00Z" } }, "biometricTerminalKeys/k": { schoolId: "a", terminalId: "t", status: "active" },
    ...pupil("temoin", "Témoin", "M", PRIMARY, "p9"), // il a pointé : le terminal marche ce jour-là
    "biometricPassages/1": { ...year, terminalId: "t", personType: "student", personId: "temoin", localDate: DAY, localTime: "07:20", receivedAt: `${DAY}T08:00:00Z`, outcome: "present", flags: [] },
    "biometricPassages/ancien": { schoolId: "a", terminalId: "t", receivedAt: "2026-12-10T06:00:00Z" },
    "biometricTerminalCoverage/presence-round__a": { schoolId: "a", since: "2026-12-10", days: {} },
    "biometricTerminalCoverage/t": { terminalId: "t", schoolId: "a", covered: [{ from: "2026-12-10T06:00:00.000Z", to: new Date(at("12:00")).toISOString() }], unreachable: [], state: "ok", stateAt: new Date(at("12:00")).toISOString() },
  });
  const verdicts = (rows: Map<string, Row>) => Object.assign({}, ...[...rows.values()].filter((row) => row.event === "attendance_verdict").map((row) => row.verdicts)) as Row;
  it("encore en attente au verdict : « absent » part ; validée avant : aucun message ; validée après : la fiche est corrigée", async () => {
    const { ask, save, slips, rows, db, notes } = school(live());
    await ask({ studentIds: ["mireille", "josue"] }); await save("admin", { operation: "validate", id: slips()[1].id });
    await runPresenceRound({ db, schoolId: "a", nowMs: at("12:00"), force: null } as never);
    expect(verdicts(rows)).toEqual({ mireille: "absent", paul: "absent" });
    const state = async () => { const week = await readStudentPresence({ db, caller: { uid: "dp", role: "discipline_director", schoolId: "a" }, body: { schoolId: "a", schoolYearId: "y", dates: [DAY] }, nowMs: at("12:10") } as never); return JSON.stringify(week); };
    const before = await state(); expect(before).not.toContain("justified");
    await save("admin", { operation: "validate", id: slips()[0].id });
    expect(await state()).toContain("justified"); expect(await state()).not.toMatch(/cardiologue|Autre/);
    expect(notes().at(-1)).toMatchObject({ title: "Correction : absence justifiée" });
    const count = rows.size; await runPresenceRound({ db, schoolId: "a", nowMs: at("12:20"), force: null } as never);
    expect(Object.keys(verdicts(rows)).sort()).toEqual(["mireille", "paul"]); expect(rows.size).toBe(count);
  });
});
