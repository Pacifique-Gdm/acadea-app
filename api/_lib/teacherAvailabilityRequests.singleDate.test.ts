// Demande « Une seule date » : création et décision (points 11.9.7 et 11.9.8, 25/12/2026).
import { describe, expect, it } from "vitest";
import { createAvailabilityRequest, listAvailabilityRequests, reviewAvailabilityRequest } from "./teacherAvailabilityRequests.js";

type Row = Record<string, unknown>;
function fakeDb(seed: Record<string, Row>) {
  const rows = new Map(Object.entries(seed));
  const snap = (path: string) => ({ exists: rows.has(path), id: path.split("/")[1], data: () => rows.get(path) });
  const query = (name: string, filters: [string, unknown][]): Row => ({
    where: (field: string, _op: string, value: unknown) => query(name, [...filters, [field, value]]),
    get: async () => ({ docs: [...rows.keys()].filter((key) => key.startsWith(`${name}/`) && filters.every(([field, value]) => rows.get(key)?.[field] === value)).map(snap) }),
    doc: (id: string) => ({ path: `${name}/${id}`, get: async () => snap(`${name}/${id}`) }),
  });
  const set = (ref: { path: string }, data: Row) => { rows.set(ref.path, data); };
  const transaction = { get: (target: { get: () => unknown }) => target.get(), set, create: set, update: (ref: { path: string }, data: Row) => set(ref, { ...rows.get(ref.path), ...data }) };
  return { rows, collection: (name: string) => query(name, []), runTransaction: (run: (t: unknown) => unknown) => run(transaction) };
}
const year = { schoolId: "s", schoolYearId: "y" };
const seed = (extra: Record<string, Row> = {}): Record<string, Row> => ({
  "schools/s": { timeZone: "Africa/Lubumbashi", educationLevels: ["Primaire"] }, "schoolYears/y": { id: "y", schoolId: "s", status: "active" },
  "teachers/t": { ...year, userId: "u", status: "active" }, "users/u": { schoolId: "s", role: "teacher", name: "Kabeya" },
  "users/d": { schoolId: "s", role: "study_director", name: "Mme Mbuyi", sectionIds: ["Primaire"] },
  "classes/c": { ...year, name: "6e", section: "Primaire", active: true }, "schedulePeriods/p": { ...year, startTime: "08:00", endTime: "08:45", type: "course", active: true },
  "timetables/h": { ...year, status: "PUBLISHED", activePublished: true }, "timetableEntries/e": { ...year, scheduleId: "h", teacherId: "t", classId: "c", periodId: "p", dayOfWeek: "tuesday", active: true },
  ...extra,
});
const demand = (extra: Row = {}) => ({ id: "r", ...year, teacherId: "t", userId: "u", createdBy: "u", requestedDate: "2027-01-12", requestType: "TIME_RANGE", startTime: "08:00", endTime: "10:00", recurrence: "SINGLE_DATE", reason: "Rendez-vous", status: "PENDING", createdAt: "2026-12-25T10:00:00.000Z", ...extra });
const NOW = Date.parse("2026-12-25T10:00:00Z");
/** Horaire pas encore publié. */
const DRAFT = { "timetables/h": { ...year, status: "DRAFT", activePublished: false } };
const create = (extra: Row = {}, nowMs = NOW, others: Record<string, Row> = {}) => { const db = fakeDb(seed(others)); return createAvailabilityRequest({ db, caller: { uid: "u", role: "teacher", schoolId: "s" }, request: demand(extra), nowMs } as never).then(() => db); };
const review = async (action: string, extra: Row = {}, others: Record<string, Row> = {}) => { const db = fakeDb(seed({ "teacherAvailabilityRequests/r": demand(extra), ...others })); await reviewAvailabilityRequest({ db, caller: { uid: "d", role: "study_director", schoolId: "s" }, requestId: "r", action, reviewComment: action === "REJECT" ? "Examens" : "" } as never); return db; };
const keys = (db: { rows: Map<string, Row> }, name: string) => [...db.rows.keys()].filter((key) => key.startsWith(`${name}/`));
const note = (db: { rows: Map<string, Row> }) => String(db.rows.get(keys(db, "notifications")[0])?.body);

describe("envoi", () => {
  it("le Directeur des études lit la date, les heures et les cours touchés, en français", async () => {
    expect(note(await create())).toBe("L'enseignant(e) Kabeya demande à être indisponible une seule fois, le 12/01/2027, de 08:00 à 10:00. 1 cours de l'horaire publié est concerné. Veuillez consulter cette demande et prendre une décision.");
  });
  it("chaque semaine, avant la publication : la demande part, même texte qu'avant", async () => {
    for (const recurrence of ["WEEKLY", undefined]) expect(note(await create({ recurrence }, NOW, DRAFT))).toBe("L'enseignant(e) Kabeya a soumis une demande d'indisponibilité pour la période du 2027-01-12 au 2027-01-12. Veuillez consulter cette demande afin de l'examiner et de prendre une décision.");
  });
  it("chaque semaine, après la publication : refusée avec la phrase de Pacifique, rien n'est écrit ; une seule date reste possible", async () => {
    for (const recurrence of ["WEEKLY", undefined]) await expect(create({ recurrence })).rejects.toMatchObject({ status: 409, message: "L’horaire est déjà publié. Vos jours de repos et vos disponibilités se règlent avant la génération de l’horaire. Pour un empêchement d’un jour, choisissez « Une seule date ». En cas de maladie, prévenez l’Administrateur." });
    await expect(create()).resolves.toBeTruthy();
  });
  it("horaire publié d'une autre section : « chaque semaine » reste possible, sauf si l'enseignant y a une classe", async () => {
    const other = { "timetables/h": { ...year, status: "PUBLISHED", activePublished: true, sectionId: "Secondaire" }, "users/u": { schoolId: "s", role: "teacher", name: "Kabeya", sectionIds: ["Primaire"] } };
    await expect(create({ recurrence: "WEEKLY" }, NOW, other)).resolves.toBeTruthy();
    await expect(create({ recurrence: "WEEKLY" }, NOW, { ...other, "users/u": { ...other["users/u"], sectionIds: ["Primaire", "Secondaire"] } })).rejects.toMatchObject({ status: 409 });
    await expect(create({ recurrence: "WEEKLY" }, NOW, { ...other, "classes/s1": { ...year, name: "1ère Secondaire", section: "Secondaire", active: true }, "pedagogicalAssignments/a": { ...year, teacherId: "t", classId: "s1", active: true } })).rejects.toMatchObject({ status: 409 });
  });
  it("date minimale au fuseau de l'école : après minuit à Lubumbashi, la veille est refusée même si Londres y est encore", async () => {
    const afterMidnight = Date.parse("2026-12-28T22:30:00Z"); // 29/12, 00:30 à Lubumbashi
    await expect(create({ requestedDate: "2026-12-28" }, afterMidnight)).rejects.toMatchObject({ status: 400 });
    await expect(create({ requestedDate: "2026-12-29" }, afterMidnight)).resolves.toBeTruthy();
  });
  it("refuse un choix inconnu, un dimanche, des heures fausses ou inversées, une date impossible", async () => {
    for (const extra of [{ recurrence: "AUTRE" }, { requestedDate: "2027-01-10" }, { startTime: "8h", endTime: "9h" }, { startTime: "10:00", endTime: "08:00" }, { requestedDate: "2027-02-30" }]) await expect(create(extra)).rejects.toMatchObject({ status: 400 });
  });
});

describe("décision", () => {
  it("validée : seulement cette date ; rien « chaque semaine », l'horaire publié ne change pas, « Validée par » gardé", async () => {
    const db = await review("APPROVE");
    expect(keys(db, "teacherAvailabilities")).toEqual([]);
    expect(db.rows.get("timetableEntries/e")).toEqual(seed()["timetableEntries/e"]);
    expect(db.rows.get("teacherAvailabilityRequests/r")).toMatchObject({ status: "APPROVED", reviewedByName: "Mme Mbuyi", reviewedByFunction: "Directeur des études", reviewedAt: expect.any(String) });
    expect(note(db)).toBe("Votre indisponibilité est validée le 12/01/2027, de 08:00 à 10:00. Vous n'êtes pas attendu à vos cours de ces heures ; vos autres cours restent normaux.");
  });
  it("chaque semaine et ancienne demande, avant la publication : inchangé, une indisponibilité du mardi est créée", async () => {
    for (const recurrence of ["WEEKLY", undefined]) {
      const db = await review("APPROVE", { recurrence }, DRAFT);
      expect(keys(db, "teacherAvailabilities").map((key) => db.rows.get(key))).toMatchObject([{ dayOfWeek: "tuesday", startTime: "08:00", endTime: "10:00", status: "unavailable" }]);
    }
  });
  it("chaque semaine en attente, après la publication : jamais validée même sans cours à ces heures, rien n'est écrit, refus possible", async () => {
    for (const extra of [{ recurrence: "WEEKLY" }, { recurrence: undefined }, { recurrence: "WEEKLY", startTime: "14:00", endTime: "15:00" }]) {
      const db = fakeDb(seed({ "teacherAvailabilityRequests/r": demand(extra) })), before = new Map(db.rows);
      await expect(reviewAvailabilityRequest({ db, caller: { uid: "d", role: "study_director", schoolId: "s" }, requestId: "r", action: "APPROVE" } as never)).rejects.toMatchObject({ status: 409, message: "L’horaire est déjà publié : une demande « Chaque semaine » ne peut plus être validée, seulement refusée." });
      expect(db.rows).toEqual(before);
    }
    await expect(review("REJECT", { recurrence: "WEEKLY" })).resolves.toBeTruthy();
  });
  it("liste du Directeur des études : seule « chaque semaine » en attente est marquée, et seulement après la publication", async () => {
    const rows = { "teacherAvailabilityRequests/a": demand({ id: "a", recurrence: "WEEKLY" }), "teacherAvailabilityRequests/b": demand({ id: "b" }), "teacherAvailabilityRequests/c": demand({ id: "c", recurrence: "WEEKLY", status: "APPROVED" }) };
    const marked = async (others: Record<string, Row>) => (await listAvailabilityRequests({ db: fakeDb(seed({ ...rows, ...others })), caller: { uid: "d", role: "study_director", schoolId: "s" }, schoolYearId: "y" } as never)).filter((item: Row) => item.weeklyClosed).map((item: Row) => item.id);
    expect(await marked({})).toEqual(["a"]);
    expect(await marked(DRAFT)).toEqual([]);
  });
  it("refusée : aucune indisponibilité, motif gardé", async () => {
    const db = await review("REJECT");
    expect(keys(db, "teacherAvailabilities")).toEqual([]);
    expect(db.rows.get("teacherAvailabilityRequests/r")).toMatchObject({ status: "REJECTED", reviewComment: "Examens" });
  });
});
