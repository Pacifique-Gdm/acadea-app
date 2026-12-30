// « Réunions » à une date et une heure (F2, décisions de Pacifique du 15, 26 et 28/12/2026) : qui convoque, qui voit, messages, rappels.
import { describe, expect, it } from "vitest";
import { dayText, hoursText, meetingMark, previousTexts } from "./meetingRules.js";
import { runMeetingReminders } from "./meetingReminders.js";
import { SCHOOL_OWNED_COLLECTIONS } from "./schoolDeletion.js";
import { cancelStaffMeeting, readMeetingCourses, readStaffMeetings, saveStaffMeeting } from "./staffMeetings.js";

type Row = Record<string, unknown>;
type Ref = { path: string; get?: () => Promise<unknown> };
/** Lundi 14/12/2026, 10 h à Kinshasa. */
const at = (time: string, day = "2026-12-14") => Date.parse(`${day}T${time}:00+01:00`);
const NOW = at("10:00");

function fakeDb(seed: Record<string, Row>) {
  const rows = new Map(Object.entries(seed));
  const snap = (path: string) => ({ exists: rows.has(path), id: path.split("/").pop(), ref: { path }, data: () => rows.get(path) });
  const doc = (path: string) => ({ path, get: async () => snap(path) });
  const matches = (row: Row | undefined, [field, op, value]: [string, string, unknown]) => op === "array-contains" ? (row?.[field] as unknown[] | undefined)?.includes(value) : op === "in" ? (value as unknown[]).includes(row?.[field]) : row?.[field] === value;
  const query = (name: string, filters: [string, string, unknown][]) => ({
    where: (field: string, op: string, value: unknown) => query(name, [...filters, [field, op, value]]),
    get: async () => ({ docs: [...rows.keys()].filter((key) => key.startsWith(`${name}/`) && filters.every((filter) => matches(rows.get(key), filter))).map(snap) }),
    doc: () => doc(`${name}/auto-${rows.size}`),
  });
  const write = (ref: Ref, data: Row) => { rows.set(ref.path, data); };
  const transaction = { get: async (ref: Ref) => snap(ref.path), set: write, create: write, update: (ref: Ref, data: Row) => write(ref, { ...rows.get(ref.path), ...data }) };
  return { rows, db: { doc, collection: (name: string) => query(name, []), runTransaction: (run: (t: unknown) => unknown) => run(transaction) } };
}

const year = { schoolId: "a", schoolYearId: "y" };
const teacher = (id: string, name: string, sectionIds: string[], extra: Row = {}): Record<string, Row> => ({ [`users/${id}`]: { role: "teacher", schoolId: "a", name, sectionIds, ...extra }, [`teachers/t-${id}`]: { ...year, userId: id } });
const seed = (): Record<string, Row> => ({
  "schools/a": { status: "active", timeZone: "Africa/Kinshasa", activeSchoolYearId: "y", schoolType: "Mixte", educationLevels: ["Primaire", "Secondaire"] },
  "schools/b": { status: "active", activeSchoolYearId: "yb", educationLevels: ["Primaire"] },
  "users/dir": { role: "study_director", schoolId: "a", name: "Directeur Fictif", sectionIds: ["Primaire", "Secondaire"] },
  "users/prefet": { role: "study_director", schoolId: "a", name: "Préfet Fictif", sectionIds: ["Primaire", "Secondaire"], studyFunction: "prefect_of_studies" },
  "users/primaire": { role: "study_director", schoolId: "a", name: "Primaire Fictif", sectionIds: ["Primaire"], studyFunction: "primary_director" },
  "users/vide": { role: "study_director", schoolId: "a", name: "Sans Section" },
  "users/dirb": { role: "study_director", schoolId: "b", name: "Autre École", sectionIds: ["Primaire"] },
  ...Object.fromEntries(["school_admin", "secretary", "cashier", "discipline_director", "pedagogical_advisor", "orientation_advisor", "parent"].map((role) => [`users/${role}`, { role, schoolId: "a", name: role, sectionIds: ["Primaire", "Secondaire"] }])),
  ...teacher("daniel", "Daniel Fictif", ["Primaire"]), ...teacher("ruth", "Ruth Fictive", ["Primaire"]), ...teacher("joseph", "Joseph Fictif", ["Secondaire"]), ...teacher("deux", "Deux Sections", ["Primaire", "Secondaire"]), ...teacher("parti", "Compte Fermé", ["Primaire"], { status: "inactive" }),
  "classes/c3": { ...year, name: "3ème année primaire", section: "Primaire" }, "subjects/math": { ...year, name: "Mathématiques" },
  "schedulePeriods/p1": { ...year, startTime: "10:20", endTime: "11:10" }, "timetables/h": { ...year, status: "PUBLISHED", activePublished: true },
  "timetableEntries/1": { ...year, scheduleId: "h", teacherId: "t-daniel", classId: "c3", periodId: "p1", subjectId: "math", dayOfWeek: "thursday", active: true },
});
const who = (uid: string, role = "study_director", schoolId = "a") => ({ uid, role, schoolId });
const dir = who("dir"), prefet = who("prefet"), primaire = who("primaire");
type Result = { id: string; saved: boolean; teachers?: number; courses?: Row[]; meetings: Row[]; people?: Row[] };
const call = (run: (input: never) => Promise<unknown>, db: unknown, caller: unknown, body: Row = {}, nowMs = NOW) => run({ db, caller, body: { schoolId: "a", ...body }, nowMs } as never) as Promise<Result>;
/** Jeudi 17/12/2026, 13 h 00 – 14 h 30. */
const council = { title: "Conseil secret", place: "Salle bleue", date: "2026-12-17", startTime: "13:00", endTime: "14:30", audience: "chosen", teacherUserIds: ["daniel", "ruth"] };
const notes = (rows: Map<string, Row>) => [...rows.entries()].filter(([key]) => key.startsWith("notifications/")).map(([, value]) => value);
const list = async (db: unknown, caller: unknown, nowMs = NOW) => (await call(readStaffMeetings, db, caller, {}, nowMs)).meetings;

describe("textes", () => {
  it("heures « 13 h 00 – 14 h 30 », jamais « 13:00 », avec des espaces qui ne se coupent pas", () => {
    expect(hoursText({ startTime: "13:00", endTime: "14:30" })).toBe("13\u00a0h\u00a000\u00a0–\u00a014\u00a0h\u00a030");
    expect(dayText("2026-12-17")).toBe("Jeudi\u00a017/12/2026");
  });
});

describe("qui convoque, qui voit", () => {
  it("ni l'enseignant ni les autres rôles ne créent, ne modifient ou n'annulent", async () => {
    const { db, rows } = fakeDb(seed());
    const { id } = await call(saveStaffMeeting, db, dir, council);
    for (const role of ["cashier", "discipline_director", "pedagogical_advisor", "orientation_advisor", "parent"]) {
      await expect(call(readStaffMeetings, db, who(role, role)), role).rejects.toMatchObject({ status: 403 });
      await expect(call(saveStaffMeeting, db, who(role, role), council), role).rejects.toMatchObject({ status: 403 });
    }
    await expect(call(saveStaffMeeting, db, who("daniel", "teacher"), council)).rejects.toMatchObject({ status: 403 });
    await expect(call(cancelStaffMeeting, db, who("daniel", "teacher"), { id, version: 1 })).rejects.toMatchObject({ status: 403 });
    expect(rows.get(`staffMeetings/${id}`)).toMatchObject({ version: 1, status: "planned" });
  });
  it.each([["school_admin", "Administrateur"], ["secretary", "Secrétaire"]])("%s : voit, crée, modifie et annule pour toute l'école, même avec une seule section sur son compte (Pacifique, 29/12/2026)", async (role, label) => {
    const { db, rows } = fakeDb({ ...seed(), [`users/${role}`]: { role, schoolId: "a", name: "Personne Fictive", sectionIds: ["Primaire"] } }), me = who(role, role);
    const other = await call(saveStaffMeeting, db, dir, { ...council, audience: "section", section: "Secondaire" });
    expect((await list(db, me))[0]).toMatchObject({ canEdit: true, sections: ["Secondaire"] });
    await call(saveStaffMeeting, db, me, { ...council, title: "Changée", teacherUserIds: ["joseph"], id: other.id, version: 1 });
    await call(cancelStaffMeeting, db, me, { id: other.id, version: 2 });
    expect(rows.get(`staffMeetings/${other.id}`)).toMatchObject({ title: "Changée", status: "cancelled", updatedBy: { function: label }, cancelledBy: { function: label } });
    const { id } = await call(saveStaffMeeting, db, me, { ...council, audience: "all" });
    expect(rows.get(`staffMeetings/${id}`)).toMatchObject({ sections: ["Primaire", "Secondaire"], teacherUserIds: ["daniel", "deux", "joseph", "ruth"], createdBy: { name: "Personne Fictive", function: label } });
    const history = [...rows.entries()].filter(([key]) => key.startsWith("auditLogs/")).map(([, value]) => value);
    expect(history.at(-1)).toMatchObject({ actorRole: role, actorName: label });
    expect(JSON.stringify(history)).not.toContain("Fictive");
    // Seuls les enseignants invités sont prévenus, jamais dans une autre école.
    expect(notes(rows).every((note) => ["daniel", "deux", "joseph", "ruth"].includes(String(note.recipientUserId)))).toBe(true);
    await expect(call(readStaffMeetings, db, me, { schoolId: "b" })).rejects.toMatchObject({ status: 403 });
    await expect(call(saveStaffMeeting, db, who(role, role, "b"), { ...council, schoolId: "b" })).rejects.toMatchObject({ status: 403 });
  });
  it("une autre école ne voit rien et ne change rien, même avec le numéro de la réunion", async () => {
    const { db } = fakeDb(seed());
    const { id } = await call(saveStaffMeeting, db, dir, council);
    const other = who("dirb", "study_director", "b");
    await expect(call(readStaffMeetings, db, other)).rejects.toMatchObject({ status: 403 });
    expect((await call(readStaffMeetings, db, other, { schoolId: "b" })).meetings).toEqual([]);
    await expect(call(cancelStaffMeeting, db, other, { schoolId: "b", id, version: 1 })).rejects.toMatchObject({ status: 404 });
    // Un compte qui annonce le rôle d'un autre est refusé.
    await expect(call(readStaffMeetings, db, who("daniel", "study_director"))).rejects.toMatchObject({ status: 403 });
  });
  it("l'enseignant voit seulement ses réunions, sans les autres convoqués ni « qui, quand »", async () => {
    const { db } = fakeDb(seed());
    await call(saveStaffMeeting, db, dir, council);
    const [mine] = await list(db, who("daniel", "teacher"));
    expect(Object.keys(mine!).sort()).toEqual(["date", "endTime", "id", "place", "previous", "startTime", "status", "title"]);
    expect(await list(db, who("joseph", "teacher"))).toEqual([]);
    expect(await list(db, who("daniel", "teacher"), at("08:00", "2026-12-18"))).toEqual([]);
  });
});

describe("sections", () => {
  it("un compte limité ne convoque que ses enseignants ; « Tous » veut dire tous ceux de ses sections", async () => {
    const { db, rows } = fakeDb(seed());
    const { people } = await call(readStaffMeetings, db, primaire, { withPeople: true });
    expect(people!.map((person) => person.userId)).toEqual(["daniel", "deux", "ruth"]);
    await expect(call(saveStaffMeeting, db, primaire, { ...council, teacherUserIds: ["joseph"] })).rejects.toMatchObject({ status: 400 });
    await expect(call(saveStaffMeeting, db, primaire, { ...council, audience: "section", section: "Secondaire" })).rejects.toMatchObject({ status: 403 });
    const { id } = await call(saveStaffMeeting, db, primaire, { ...council, audience: "all" });
    expect(rows.get(`staffMeetings/${id}`)).toMatchObject({ sections: ["Primaire"], teacherUserIds: ["daniel", "deux", "ruth"], createdBy: { function: "Directeur primaire" } });
  });
  it("plusieurs sections : visible, mais seul un compte qui a TOUTES ces sections la modifie ou l'annule", async () => {
    const { db, rows } = fakeDb(seed());
    const { id } = await call(saveStaffMeeting, db, dir, { ...council, audience: "all" });
    const [seen] = await list(db, primaire);
    expect(seen).toMatchObject({ canEdit: false, sections: ["Primaire", "Secondaire"], teacherCount: 4 });
    expect(seen).not.toHaveProperty("teacherUserIds");
    await expect(call(saveStaffMeeting, db, primaire, { ...council, id, version: 1 })).rejects.toMatchObject({ status: 403 });
    await expect(call(cancelStaffMeeting, db, primaire, { id, version: 1 })).rejects.toMatchObject({ status: 403 });
    await call(cancelStaffMeeting, db, prefet, { id, version: 1 });
    expect(rows.get(`staffMeetings/${id}`)).toMatchObject({ status: "cancelled", cancelledBy: { name: "Préfet Fictif", function: "Préfet d'études" } });
  });
  it("une réunion d'une autre section est invisible ; un compte sans section ne voit et ne convoque personne", async () => {
    const { db } = fakeDb(seed());
    await call(saveStaffMeeting, db, dir, { ...council, audience: "section", section: "Secondaire" });
    expect(await list(db, primaire)).toEqual([]);
    expect(await list(db, who("vide"))).toEqual([]);
    await expect(call(saveStaffMeeting, db, who("vide"), council)).rejects.toMatchObject({ status: 403 });
  });
  it("un compte plus large change l'heure sans retirer la réunion à celui qui l'a créée", async () => {
    const { db } = fakeDb(seed());
    const { id } = await call(saveStaffMeeting, db, primaire, { ...council, teacherUserIds: ["deux"] });
    await call(saveStaffMeeting, db, dir, { ...council, teacherUserIds: ["deux"], startTime: "13:30", id, version: 1 });
    expect((await list(db, primaire))[0]).toMatchObject({ canEdit: true, startTime: "13:30" });
  });
});

it("« Tous » du Directeur primaire, changée par le Directeur des études, ne convoque pas les autres sections", async () => {
  const { db, rows } = fakeDb(seed());
  const { id } = await call(saveStaffMeeting, db, primaire, { ...council, audience: "all" });
  await call(saveStaffMeeting, db, dir, { ...council, audience: "all", startTime: "13:30", id, version: 1 });
  expect(rows.get(`staffMeetings/${id}`)).toMatchObject({ startTime: "13:30", sections: ["Primaire"], teacherUserIds: ["daniel", "deux", "ruth"] });
});

describe("modifier et annuler", () => {
  it("le Préfet modifie la réunion du Directeur : « Créée par… / Modifiée par… », « Modifiée » et l'heure d'avant", async () => {
    const { db } = fakeDb(seed());
    const { id } = await call(saveStaffMeeting, db, dir, council);
    await call(saveStaffMeeting, db, prefet, { ...council, startTime: "14:00", endTime: "15:30", id, version: 1 }, at("16:40"));
    const [meeting] = await list(db, dir);
    expect(meeting).toMatchObject({ createdBy: { name: "Directeur Fictif", function: "Directeur des études" }, updatedBy: { name: "Préfet Fictif", function: "Préfet d'études" }, updatedAt: new Date(at("16:40")).toISOString(), version: 2 });
    expect([meetingMark(meeting as never), previousTexts(meeting as never)]).toEqual(["changed", { hours: "13\u00a0h\u00a000\u00a0–\u00a014\u00a0h\u00a030" }]);
  });
  it("tout se modifie : « Avant : … » pour la date, l'heure et le lieu ; seulement « Modifiée » pour le titre ; rien une fois annulée", async () => {
    const { db } = fakeDb(seed());
    const { id } = await call(saveStaffMeeting, db, dir, council);
    const seen = async () => { const [meeting] = await list(db, who("daniel", "teacher")); return [meetingMark(meeting as never), previousTexts(meeting as never)]; };
    expect(await seen()).toEqual(["", {}]);
    await call(saveStaffMeeting, db, dir, { ...council, title: "Autre titre", id, version: 1 });
    expect(await seen()).toEqual(["changed", {}]);
    const moved = { ...council, title: "Autre titre", date: "2026-12-18", startTime: "08:00", endTime: "09:00", place: "Bibliothèque", audience: "section", section: "Primaire" };
    await call(saveStaffMeeting, db, dir, { ...moved, id, version: 2 });
    const before = { date: "Jeudi\u00a017/12/2026", hours: "13\u00a0h\u00a000\u00a0–\u00a014\u00a0h\u00a030", place: "Salle bleue" };
    expect(await seen()).toEqual(["changed", before]);
    // Un autre changement ensuite ne fait pas oublier les premiers.
    await call(saveStaffMeeting, db, prefet, { ...moved, title: "Encore", id, version: 3 });
    expect(await seen()).toEqual(["changed", before]);
    expect((await list(db, dir))[0]).toMatchObject({ audience: "section", sections: ["Primaire"], teacherCount: 3 });
    await call(cancelStaffMeeting, db, dir, { id, version: 4 });
    expect(await seen()).toEqual(["cancelled", {}]);
  });
  it.each<[string, Row, Row]>([
    ["le titre", { title: "Autre titre" }, { title: "Autre titre" }],
    ["la date", { date: "2026-12-18" }, { date: "2026-12-18" }],
    ["l'heure", { startTime: "15:00", endTime: "16:00" }, { startTime: "15:00", endTime: "16:00" }],
    ["le lieu", { place: "Bibliothèque" }, { place: "Bibliothèque" }],
    ["les enseignants", { audience: "chosen", teacherUserIds: ["daniel"] }, { audience: "chosen", teacherUserIds: ["daniel"] }],
    ["la section", { section: "Secondaire" }, { audience: "section", sections: ["Secondaire"], teacherUserIds: ["deux", "joseph"] }],
  ])("chaque élément se modifie seul et reste enregistré : %s (Pacifique, 29/12/2026)", async (_name, change, saved) => {
    const { db, rows } = fakeDb(seed()), first = { ...council, audience: "section", section: "Primaire", teacherUserIds: undefined };
    const { id } = await call(saveStaffMeeting, db, dir, first);
    await call(saveStaffMeeting, db, dir, { ...first, ...change, id, version: 1 });
    expect(rows.get(`staffMeetings/${id}`)).toMatchObject({ ...saved, version: 2, updatedBy: { name: "Directeur Fictif" } });
    expect(meetingMark((await list(db, dir))[0] as never)).toBe("changed");
  });
  it("seule la section change, avec exactement les mêmes enseignants : enregistrée, sans aucun message de plus", async () => {
    // Petite école : un seul enseignant actif, dans les deux sections.
    const small = seed();
    for (const uid of ["daniel", "ruth", "joseph"]) small[`users/${uid}`] = { ...small[`users/${uid}`], status: "inactive" };
    const { db, rows } = fakeDb(small), first = { ...council, audience: "section", section: "Primaire", teacherUserIds: undefined };
    const { id } = await call(saveStaffMeeting, db, dir, first), sent = notes(rows).length;
    await call(saveStaffMeeting, db, dir, { ...first, section: "Secondaire", id, version: 1 });
    expect(rows.get(`staffMeetings/${id}`)).toMatchObject({ sections: ["Secondaire"], teacherUserIds: ["deux"], version: 2 });
    expect(notes(rows)).toHaveLength(sent);
    // Renvoyer la même chose, ou les mêmes sections dans un autre ordre, ne compte pas comme un changement.
    await call(saveStaffMeeting, db, dir, { ...first, section: "Secondaire", id, version: 2 });
    expect(rows.get(`staffMeetings/${id}`)).toMatchObject({ version: 2 });
    const all = await call(saveStaffMeeting, db, dir, { ...first, audience: "all" });
    rows.set(`staffMeetings/${all.id}`, { ...rows.get(`staffMeetings/${all.id}`), sections: ["Secondaire", "Primaire"] });
    await call(saveStaffMeeting, db, dir, { ...first, audience: "all", id: all.id, version: 1 });
    expect(rows.get(`staffMeetings/${all.id}`)).toMatchObject({ version: 1 });
  });
  it("deux personnes en même temps : la seconde est prévenue, rien n'est effacé en silence", async () => {
    const { db, rows } = fakeDb(seed());
    const { id } = await call(saveStaffMeeting, db, dir, council);
    await call(saveStaffMeeting, db, prefet, { ...council, title: "Version du Préfet", id, version: 1 });
    await expect(call(saveStaffMeeting, db, dir, { ...council, title: "En retard", id, version: 1 })).rejects.toMatchObject({ code: "stale-card", message: expect.stringContaining("Préfet Fictif (Préfet d'études) vient de changer") });
    await expect(call(cancelStaffMeeting, db, dir, { id, version: 1 })).rejects.toMatchObject({ code: "stale-card" });
    expect(rows.get(`staffMeetings/${id}`)).toMatchObject({ title: "Version du Préfet", status: "planned" });
  });
  it("annulée : gardée et visible par tous les convoqués, plus jamais modifiable", async () => {
    const { db } = fakeDb(seed());
    const { id } = await call(saveStaffMeeting, db, dir, council);
    await call(cancelStaffMeeting, db, dir, { id, version: 1 });
    expect((await list(db, who("ruth", "teacher")))[0]).toMatchObject({ status: "cancelled" });
    await expect(call(saveStaffMeeting, db, dir, { ...council, id, version: 2 })).rejects.toMatchObject({ status: 409 });
  });
  it("une date passée, une heure à l'envers ou un formulaire incomplet sont refusés en français", async () => {
    const { db, rows } = fakeDb(seed());
    for (const [change, text] of [[{ date: "2026-12-13" }, "déjà passée"], [{ date: "2026-12-14", startTime: "09:00", endTime: "11:00" }, "déjà passée"], [{ endTime: "12:00" }, "après l'heure de début"], [{ title: " " }, "titre"], [{ startTime: "" }, "heure de début"], [{ date: "2028-12-17" }, "trop lointaine"], [{ audience: "chosen", teacherUserIds: [] }, "au moins un enseignant"], [{ teacherUserIds: ["parti"] }, "plus actif"]] as [Row, string][]) {
      await expect(call(saveStaffMeeting, db, dir, { ...council, ...change }), text).rejects.toMatchObject({ status: 400, message: expect.stringContaining(text) });
    }
    expect([...rows.keys()].filter((key) => key.startsWith("staffMeetings/"))).toEqual([]);
  });
});

describe("cours à la même heure", () => {
  const during = { ...council, startTime: "10:20", endTime: "11:10" };
  it("avertit pendant la saisie, sans rien écrire ; l'enregistrement passe dès le premier envoi ; l'horaire ne change pas", async () => {
    const { db, rows } = fakeDb(seed());
    const timetable = () => JSON.stringify([...rows.entries()].filter(([key]) => /^timetable|^schedulePeriods/.test(key))), before = timetable(), size = rows.size;
    expect(await call(readMeetingCourses, db, dir, { ...during, title: "" })).toEqual({ teachers: 1, courses: [{ id: "1", teacherName: "Daniel Fictif", subject: "Mathématiques", className: "3ème année primaire", startTime: "10:20", endTime: "11:10" }] });
    expect(rows.size).toBe(size);
    expect(await call(saveStaffMeeting, db, dir, during)).toMatchObject({ saved: true });
    expect(notes(rows)).toHaveLength(2);
    expect(timetable()).toBe(before);
  });
  it("horaire modifié à partir d'une date (F1) : l'avertissement suit l'horaire en place le jour de la réunion, et n'empêche rien", async () => {
    const change = (effectiveFrom: string, extra: Row = {}) => ({ ...seed(),
      "timetables/h2": { ...year, status: "VALID", activePublished: false, changeState: "scheduled", effectiveFrom, replaces: ["h"], ...extra },
      "timetableEntries/2": { ...year, scheduleId: "h2", teacherId: "t-ruth", classId: "c3", periodId: "p1", subjectId: "math", dayOfWeek: "thursday", active: true } });
    const names = async (rows: Record<string, Row>, body: Row = during) => ((await call(readMeetingCourses, fakeDb(rows).db, dir, body)) as unknown as { courses: { teacherName: string }[] }).courses.map((course) => course.teacherName);
    // Réunion le 17/12 : le changement commence ce jour-là, puis seulement le lendemain, puis est annulé.
    expect(await names(change("2026-12-17"))).toEqual(["Ruth Fictive"]);
    expect(await names(change("2026-12-18"))).toEqual(["Daniel Fictif"]);
    expect(await names(change("2026-12-17", { status: "DRAFT", changeState: "cancelled" }))).toEqual(["Daniel Fictif"]);
    // Les nouvelles heures du changement comptent aussi.
    const moved = change("2026-12-17", { plannedHours: { p1: { startTime: "14:00", endTime: "14:50" } } });
    expect(await names(moved)).toEqual([]);
    expect(await names(moved, { ...during, startTime: "14:00", endTime: "15:00" })).toEqual(["Ruth Fictive"]);
    expect(await call(saveStaffMeeting, fakeDb(change("2026-12-17")).db, dir, during)).toMatchObject({ saved: true });
  });
  it("les cours d'un enseignant ne sont donnés qu'à qui peut le convoquer", async () => {
    const { db } = fakeDb(seed());
    for (const role of ["teacher", "cashier", "discipline_director", "parent"]) await expect(call(readMeetingCourses, db, who(role === "teacher" ? "daniel" : role, role), during), role).rejects.toMatchObject({ status: 403 });
    await expect(call(readMeetingCourses, db, who("dirb", "study_director", "b"), { ...during, schoolId: "b" })).rejects.toMatchObject({ status: 400 });
    await expect(call(readMeetingCourses, db, primaire, { ...during, teacherUserIds: ["joseph"] })).rejects.toMatchObject({ status: 400 });
  });
  it("aucun avertissement un autre jour, à une heure qui se touche seulement, ou pendant les vacances de la section", async () => {
    for (const [change, extra] of [[{ date: "2026-12-18" }, {}], [{ startTime: "11:10", endTime: "12:00" }, {}], [{}, { "schoolPauses/n": { schoolId: "a", name: "Pause", ranges: [{ section: "Primaire", from: "2026-12-17", to: "2026-12-17" }] } }]] as [Row, Record<string, Row>][]) {
      const { db } = fakeDb({ ...seed(), ...extra });
      expect(await call(readMeetingCourses, db, dir, { ...during, ...change })).toEqual({ teachers: 0, courses: [] });
    }
  });
});

describe("l'avertissement « ont cours à cette heure » informe seulement (Pacifique, 29/12/2026)", () => {
  /** Jeudi 17/12/2026, pendant le cours de Daniel (10:20 – 11:10). */
  const during = { ...council, startTime: "10:20", endTime: "11:10" };
  const directions = ["dir", "prefet", "primaire", "maternelle", "school_admin", "secretary"], as = (uid: string) => who(uid, ["school_admin", "secretary"].includes(uid) ? uid : "study_director");
  const school = () => ({ ...seed(), "users/maternelle": { role: "study_director", schoolId: "a", name: "Maternelle Fictive", sectionIds: ["Primaire"], studyFunction: "nursery_director" } });
  const lessons = (rows: Map<string, Row>) => JSON.stringify([...rows.entries()].filter(([key]) => /^timetable|^schedulePeriods|^pedagogicalAssignments/.test(key)));
  // Ce que la personne change, à partir d'une réunion sans aucun cours à la même heure.
  const changes: [string, Row, Row][] = [
    ["l'heure", council, during],
    ["la date", { ...during, date: "2026-12-18" }, during],
    ["les enseignants", { ...during, teacherUserIds: ["ruth"] }, during],
    ["tout à la fois", { ...council, date: "2026-12-18", teacherUserIds: ["ruth"] }, { ...during, title: "Autre titre", place: "Autre salle" }],
  ];
  it("création : jamais un refus, pour aucune fonction ; l'horaire des cours ne change pas", async () => {
    for (const uid of directions) {
      const { db, rows } = fakeDb(school()), before = lessons(rows);
      expect(await call(readMeetingCourses, db, as(uid), during), uid).toMatchObject({ teachers: 1 });
      expect(await call(saveStaffMeeting, db, as(uid), during), uid).toMatchObject({ saved: true });
      expect((await list(db, as(uid)))[0], uid).toMatchObject({ startTime: "10:20", endTime: "11:10", status: "planned" });
      expect(lessons(rows), uid).toBe(before);
    }
  });
  it.each(changes)("modification de %s : le même avertissement, jamais un refus, pour aucune fonction", async (_what, first, next) => {
    for (const uid of directions) {
      const { db, rows } = fakeDb(school()), before = lessons(rows);
      const { id } = await call(saveStaffMeeting, db, as(uid), first);
      expect(await call(readMeetingCourses, db, as(uid), { ...next, id, version: 1 }), uid).toMatchObject({ teachers: 1, courses: [{ teacherName: "Daniel Fictif", subject: "Mathématiques" }] });
      expect(await call(saveStaffMeeting, db, as(uid), { ...next, id, version: 1 }), uid).toEqual({ id, saved: true });
      const { title, date, startTime, teacherUserIds } = next;
      expect(rows.get(`staffMeetings/${id}`), uid).toMatchObject({ title, date, startTime, teacherUserIds, version: 2 });
      expect(lessons(rows), uid).toBe(before);
    }
  });
  it("modification du lieu ou du titre d'une réunion déjà placée pendant un cours : enregistrée, sans répéter l'avertissement", async () => {
    const { db, rows } = fakeDb(school()), before = lessons(rows);
    const { id } = await call(saveStaffMeeting, db, dir, during);
    expect(await call(readMeetingCourses, db, dir, { ...during, place: "Bibliothèque", id, version: 1 })).toEqual({ teachers: 0, courses: [] });
    expect(await call(saveStaffMeeting, db, dir, { ...during, place: "Bibliothèque", id, version: 1 })).toEqual({ id, saved: true });
    expect(await call(saveStaffMeeting, db, prefet, { ...during, place: "Bibliothèque", title: "Nouveau titre", id, version: 2 })).toEqual({ id, saved: true });
    expect(rows.get(`staffMeetings/${id}`)).toMatchObject({ place: "Bibliothèque", title: "Nouveau titre", version: 3 });
    expect(lessons(rows)).toBe(before);
  });
});

describe("notifications et historique : la date et l'heure seulement", () => {
  it("ajout, changement, retrait et annulation : un seul message par enseignant et par événement, jamais le titre, le lieu ni un nom", async () => {
    const { db, rows } = fakeDb(seed());
    const { id } = await call(saveStaffMeeting, db, dir, council);
    await call(saveStaffMeeting, db, prefet, { ...council, startTime: "14:00", endTime: "15:30", teacherUserIds: ["daniel", "joseph"], id, version: 1 });
    await call(cancelStaffMeeting, db, dir, { id, version: 2 });
    const sent = notes(rows);
    expect(sent.map((note) => [note.recipientUserId, note.title])).toEqual([["daniel", "Nouvelle réunion"], ["ruth", "Nouvelle réunion"], ["daniel", "Réunion modifiée"], ["joseph", "Nouvelle réunion"], ["ruth", "Réunion annulée pour vous"], ["daniel", "Réunion annulée"], ["joseph", "Réunion annulée"]]);
    expect(String(sent[0]!.body)).toContain("17/12/2026, 13\u00a0h\u00a000\u00a0–\u00a014\u00a0h\u00a030");
    // Ruth, retirée, ne connaît que l'ancienne heure.
    expect(String(sent[4]!.body)).toContain("13\u00a0h\u00a000");
    expect(sent.every((note) => note.type === "staff_meeting" && Date.parse(String(note.sendBefore)) <= at("15:30", "2026-12-17"))).toBe(true);
    const history = [...rows.entries()].filter(([key]) => key.startsWith("auditLogs/")).map(([, value]) => value);
    expect(history).toHaveLength(3);
    for (const secret of ["Conseil", "secret", "Salle", "bleue", "Fictif", "Fictive"]) { expect(JSON.stringify(sent)).not.toContain(secret); expect(JSON.stringify(history)).not.toContain(secret); }
    expect(history[0]).not.toHaveProperty("actorId");
  });
  it("enregistrer sans rien changer n'envoie rien", async () => {
    const { db, rows } = fakeDb(seed());
    const { id } = await call(saveStaffMeeting, db, dir, council);
    await call(saveStaffMeeting, db, prefet, { ...council, id, version: 1 });
    expect(notes(rows)).toHaveLength(2);
    expect(rows.get(`staffMeetings/${id}`)).toMatchObject({ version: 1 });
  });
});

describe("rappels : la veille à 18 h et le matin à 6 h 30", () => {
  const passes = async (moments: number[], extra: Record<string, Row> = {}, created = NOW, before?: (db: unknown, id: string) => Promise<unknown>) => {
    const { db, rows } = fakeDb({ ...seed(), ...extra });
    const { id } = await call(saveStaffMeeting, db, dir, council, created);
    await before?.(db, id);
    const count = notes(rows).length;
    for (const nowMs of moments) await runMeetingReminders({ db, nowMs } as never);
    return notes(rows).slice(count).map((note) => [note.recipientUserId, note.title]);
  };
  const eve = [["daniel", "Réunion demain"], ["ruth", "Réunion demain"]], morning = [["daniel", "Réunion aujourd'hui"], ["ruth", "Réunion aujourd'hui"]];
  const all = ["16:00", "17:50", "18:00", "18:10", "21:50", "22:00", "23:50"].map((time) => at(time, "2026-12-16")).concat(["00:10", "06:20", "06:30", "06:40", "12:50", "13:00", "18:00"].map((time) => at(time, "2026-12-17")));
  it("deux rappels par enseignant, pas plus, même si le programme passe toutes les 10 minutes", async () => {
    expect(await passes(all)).toEqual([...eve, ...morning]);
  });
  it("rien avant 18 h ni avant 6 h 30 ; un passage manqué est rattrapé, jamais la nuit ni après le début", async () => {
    expect(await passes([at("17:50", "2026-12-16"), at("06:20", "2026-12-17")])).toEqual([]);
    expect(await passes([at("20:00", "2026-12-16")])).toEqual(eve);
    expect(await passes([at("22:00", "2026-12-16"), at("13:00", "2026-12-17")])).toEqual([]);
  });
  it("réunion ajoutée après 18 h la veille : pas de rappel ce soir-là, seulement le matin", async () => {
    expect(await passes(all, {}, at("18:05", "2026-12-16"))).toEqual(morning);
  });
  it("annulée : aucun rappel ; enseignant en congé ou compte fermé : pas rappelé", async () => {
    expect(await passes(all, {}, NOW, (db, id) => call(cancelStaffMeeting, db, dir, { id, version: 1 }))).toEqual([]);
    expect(await passes(all, { "staffLeaves/r": { schoolId: "a", personId: "ruth", from: "2026-12-10", to: null } })).toEqual([eve[0], morning[0]]);
  });
  it("les rappels ne changent ni la version ni la trace : la Direction peut toujours modifier", async () => {
    const { db, rows } = fakeDb(seed());
    const { id } = await call(saveStaffMeeting, db, dir, council);
    await runMeetingReminders({ db, nowMs: at("18:00", "2026-12-16") } as never);
    expect(rows.get(`staffMeetings/${id}`)).toMatchObject({ version: 1, reminded: ["eve|2026-12-17"] });
    expect(rows.get(`staffMeetings/${id}`)).not.toHaveProperty("updatedBy");
  });
});

describe("jamais de message la nuit, jamais à une autre école ni à une autre section", () => {
  const night = at("23:00"), dawn = at("05:00", "2026-12-15");
  const titles = (rows: Map<string, Row>) => notes(rows).map((note) => [note.recipientUserId, note.title]);
  const pass = (db: unknown, nowMs: number) => runMeetingReminders({ db, nowMs } as never);
  it("ajoutée à 23 h : le message part au premier passage du matin, une seule fois", async () => {
    const { db, rows } = fakeDb(seed());
    const { id } = await call(saveStaffMeeting, db, dir, council, night);
    for (const nowMs of [at("23:50"), at("04:50", "2026-12-15")]) await pass(db, nowMs);
    expect(notes(rows)).toEqual([]);
    for (const nowMs of [dawn, dawn + 600_000]) await pass(db, nowMs);
    expect(titles(rows)).toEqual([["daniel", "Nouvelle réunion"], ["ruth", "Nouvelle réunion"]]);
    expect(rows.get(`staffMeetings/${id}`)).toMatchObject({ version: 1, waiting: [], hasWaiting: false });
    for (const secret of ["Conseil", "Salle", "Fictif", "known"]) expect(JSON.stringify(notes(rows))).not.toContain(secret);
  });
  it("ajoutée puis changée la nuit : un seul message, la dernière heure ; ajoutée puis annulée : aucun", async () => {
    const { db, rows } = fakeDb(seed());
    const { id } = await call(saveStaffMeeting, db, dir, council, night);
    await call(saveStaffMeeting, db, prefet, { ...council, startTime: "15:00", endTime: "16:00", teacherUserIds: ["daniel"], id, version: 1 }, night);
    await pass(db, dawn);
    expect(titles(rows)).toEqual([["daniel", "Nouvelle réunion"]]);
    expect(String(notes(rows)[0]!.body)).toContain("15\u00a0h\u00a000");
    const other = fakeDb(seed()), added = await call(saveStaffMeeting, other.db, dir, council, night);
    await call(cancelStaffMeeting, other.db, dir, { id: added.id, version: 1 }, night);
    await pass(other.db, dawn);
    expect(notes(other.rows)).toEqual([]);
  });
  it("connue, puis déplacée et annulée la nuit : une seule annulation, avec l'heure que l'enseignant connaît", async () => {
    const { db, rows } = fakeDb(seed());
    const { id } = await call(saveStaffMeeting, db, dir, council);
    await call(saveStaffMeeting, db, dir, { ...council, startTime: "15:00", endTime: "16:00", id, version: 1 }, night);
    await call(cancelStaffMeeting, db, dir, { id, version: 2 }, night);
    await pass(db, dawn);
    expect(titles(rows).slice(2)).toEqual([["daniel", "Réunion annulée"], ["ruth", "Réunion annulée"]]);
    expect(String(notes(rows)[2]!.body)).toContain("13\u00a0h\u00a000");
  });
  it("changée le matin avant le passage : le message part tout de suite, sans doublon ensuite", async () => {
    const { db, rows } = fakeDb(seed());
    const { id } = await call(saveStaffMeeting, db, dir, council, night);
    await call(saveStaffMeeting, db, dir, { ...council, title: "Autre", id, version: 1 }, dawn + 60_000);
    await pass(db, dawn + 300_000);
    expect(titles(rows)).toEqual([["daniel", "Nouvelle réunion"], ["ruth", "Nouvelle réunion"]]);
  });
  it("compte fermé ou passé dans une autre école avant l'envoi : rien, ni message gardé ni rappel", async () => {
    const { db, rows } = fakeDb(seed());
    await call(saveStaffMeeting, db, dir, council, night);
    rows.set("users/daniel", { ...rows.get("users/daniel"), schoolId: "b" }); rows.set("users/ruth", { ...rows.get("users/ruth"), status: "inactive" });
    for (const nowMs of [dawn, at("18:00", "2026-12-16"), at("06:30", "2026-12-17")]) await pass(db, nowMs);
    expect(notes(rows)).toEqual([]);
  });
  it("« Tous » du Directeur primaire : messages et rappels aux seuls enseignants du primaire de cette école", async () => {
    const { db, rows } = fakeDb({ ...seed(), "users/ailleurs": { role: "teacher", schoolId: "b", name: "Ailleurs", sectionIds: ["Primaire"] }, "teachers/t-ailleurs": { schoolId: "b", schoolYearId: "yb", userId: "ailleurs" } });
    await call(saveStaffMeeting, db, primaire, { ...council, audience: "all", teacherUserIds: undefined });
    for (const nowMs of [at("18:00", "2026-12-16"), at("06:30", "2026-12-17")]) await pass(db, nowMs);
    expect([...new Set(notes(rows).map((note) => note.recipientUserId))].sort()).toEqual(["daniel", "deux", "ruth"]);
    expect(notes(rows)).toHaveLength(9);
    expect(notes(rows).every((note) => note.schoolId === "a" && !JSON.stringify(note).includes("Conseil"))).toBe(true);
  });
});

it("les réunions partent avec l'école quand elle est supprimée", () => {
  expect(SCHOOL_OWNED_COLLECTIONS).toContain("staffMeetings");
});
