// Rappels du premier cours : 30 à 40 puis 15 à 25 minutes avant, une fois chacun par jour, jamais pendant une pause, un congé ou un jour sans cours.
import { describe, expect, it } from "vitest";
import { runFirstCourseReminders } from "./firstCourseReminder.js";

type Row = Record<string, unknown>;

function fakeDb(seed: Record<string, Row>) {
  const rows = new Map(Object.entries(seed));
  const snap = (path: string) => ({ exists: rows.has(path), id: path.split("/").pop(), ref: { path }, data: () => rows.get(path) });
  const doc = (path: string) => ({ path, get: async () => snap(path) });
  const query = (name: string, filters: [string, unknown][]) => ({
    where: (field: string, _op: string, value: unknown) => query(name, [...filters, [field, value]]),
    get: async () => ({ docs: [...rows.keys()].filter((key) => key.startsWith(`${name}/`) && filters.every(([field, value]) => rows.get(key)?.[field] === value)).map(snap) }),
    doc: () => doc(`${name}/auto-${rows.size}`),
  });
  const write = (ref: { path: string }, data: Row) => { rows.set(ref.path, data); };
  return { rows, db: { doc, collection: (name: string) => query(name, []), runTransaction: (run: (t: unknown) => unknown) => run({ get: async (ref: { path: string }) => snap(ref.path), set: write, create: write }) } };
}

const year = { schoolId: "a", schoolYearId: "y" };
const period = (startTime: string, endTime: string, vacation: string) => ({ ...year, startTime, endTime, type: "course", active: true, vacation, dayScope: "weekdays" });
const entry = (teacherId: string, classId: string, periodId: string, subjectId: string, extra: Row = {}) => ({ ...year, scheduleId: "h", teacherId, classId, periodId, subjectId, dayOfWeek: "tuesday", active: true, ...extra });
const seed = (extra: Record<string, Row> = {}): Record<string, Row> => ({
  "schools/a": { status: "active", timeZone: "Africa/Kinshasa", activeSchoolYearId: "y", educationLevels: ["Primaire", "Secondaire"] },
  "users/mixte": { role: "teacher", schoolId: "a" }, "users/soir": { role: "teacher", schoolId: "a" }, "teachers/tm": { ...year, userId: "mixte" }, "teachers/ts": { ...year, userId: "soir" },
  "classes/p": { ...year, name: "6e", subClassLabel: "A", section: "Primaire", vacation: "morning" }, "classes/s": { ...year, name: "1ère Humanité", section: "Secondaire", vacation: "afternoon" },
  "schedulePeriods/m1": period("07:30", "08:15", "morning"), "schedulePeriods/m2": period("08:15", "09:00", "morning"), "schedulePeriods/a1": period("13:00", "13:45", "afternoon"),
  "subjects/math": { ...year, name: "Mathématiques" }, "subjects/fr": { ...year, name: "Français" },
  "timetables/h": { ...year, status: "PUBLISHED", activePublished: true },
  "timetableEntries/1": entry("tm", "p", "m2", "fr"), "timetableEntries/2": entry("tm", "p", "m1", "math"), "timetableEntries/3": entry("tm", "s", "a1", "fr"), "timetableEntries/4": entry("ts", "s", "a1", "math"),
  ...extra,
});
/** Heure de Kinshasa (UTC+1) le mardi 15/12/2026, sauf autre jour. */
const at = (time: string, day = "2026-12-15") => Date.parse(`${day}T${time}+01:00`);
const notes = (rows: Map<string, Row>) => [...rows.entries()].filter(([key]) => key.startsWith("notifications/")).map(([, value]) => value);
const run = async (extra: Record<string, Row>, ...moments: number[]) => { const { db, rows } = fakeDb(seed(extra)); for (const nowMs of moments) await runFirstCourseReminders({ db, nowMs } as never); return notes(rows); };
const closed = (section: string | null) => ({ "schoolPauses/n": { schoolId: "a", name: "Vacances", ranges: [{ section, from: "2026-12-15", to: "2026-12-15" }] } });

describe("Rappel avant le premier cours", () => {
  it("texte exact, à la bonne personne, 40 minutes avant", async () => {
    const [note, ...others] = await run({}, at("06:50:00"));
    expect(others).toEqual([]);
    expect(note).toMatchObject({ recipientUserId: "mixte", type: "first_course", body: "Votre premier cours commence à 07:30 : 6e A, Mathématiques.", sendBefore: "2026-12-15T06:00:00.000Z" });
  });
  it("jamais à moins de 30 minutes, jamais trop tôt", async () => {
    for (const time of ["07:00:00", "07:00:01", "07:03:59", "07:14:31", "07:15:00", "07:29:00", "07:31:00", "06:48:59", "06:40:00", "03:00:00"]) expect(await run({}, at(time))).toEqual([]);
    for (const time of ["06:49:30", "06:55:00", "06:59:30"]) expect(await run({}, at(time))).toHaveLength(1);
  });
  it("second rappel : texte exact, 15 minutes au moins avant le cours, avec sa propre limite d'envoi", async () => {
    const [note, ...others] = await run({}, at("07:15:00") - 30_000);
    expect(others).toEqual([]);
    expect(note).toMatchObject({ recipientUserId: "mixte", type: "first_course", title: "Votre premier cours", body: "Votre premier cours commence dans moins de 16 minutes : 6e A, Mathématiques, 07:30.", sendBefore: "2026-12-15T06:15:00.000Z" });
  });
  it("minute par minute : 40 et 31 → premier rappel ; 25 et 16 → second ; 41, 30, 29, 26, 15 et 14 → rien", async () => {
    const left = async (minutes: number) => (await run({}, at("07:30:00") - minutes * 60_000)).map((note) => (String(note.body).includes("dans moins de") ? 15 : 30));
    for (const minutes of [40, 31]) expect(await left(minutes)).toEqual([30]);
    for (const minutes of [25, 16]) expect(await left(minutes)).toEqual([15]);
    // Pile 30 ou 15 minutes : le trajet jusqu'au téléphone ferait passer sous la limite.
    for (const minutes of [41, 30, 29, 26, 15, 14]) expect(await left(minutes)).toEqual([]);
  });
  it("la minute écrite ne ment jamais : le temps restant est toujours inférieur ou égal, même reçu plus tard", async () => {
    for (let seconds = 15 * 60 + 30; seconds < 26 * 60; seconds += 7) {
      const [note] = await run({}, at("07:30:00") - seconds * 1000), written = Number(/moins de (\d+) minutes/.exec(String(note!.body))![1]);
      expect(written * 60).toBeGreaterThanOrEqual(seconds);
      expect(written * 60 - seconds).toBeLessThan(60);
    }
  });
  it("le second rappel part même si le premier a manqué, et jamais deux fois", async () => {
    expect(await run({}, at("07:10:00"), at("07:10:05"), at("07:12:00"))).toHaveLength(1);
    expect(await run({}, at("06:50:00"), at("06:58:00"), at("07:06:00"), at("07:14:00"))).toHaveLength(2);
  });
  it("aucun des deux rappels : pause, congé, week-end ; cas mixte : les deux pour la section ouverte", async () => {
    const both = [at("06:50:00"), at("07:10:00")];
    expect(await run(closed(null), ...both)).toEqual([]);
    expect(await run(closed("Primaire"), ...both)).toEqual([]);
    expect(await run({ "staffLeaves/c": { schoolId: "a", personId: "mixte", type: "sickness", from: "2026-12-14", to: null } }, ...both)).toEqual([]);
    expect(await run({}, at("06:50:00", "2026-12-20"), at("07:10:00", "2026-12-20"))).toEqual([]);
    expect((await run(closed("Primaire"), at("12:20:00"), at("12:40:00"))).filter((note) => note.recipientUserId === "mixte").map((note) => note.body))
      .toEqual(["Votre premier cours commence à 13:00 : 1ère Humanité, Français.", "Votre premier cours commence dans moins de 20 minutes : 1ère Humanité, Français, 13:00."]);
  });
  it("toute la journée, toutes les 10 minutes, quel que soit le décalage du programme : chaque rappel une seule fois", async () => {
    for (const offset of [0, 3, 7, 9.5]) {
      const moments = Array.from({ length: 144 }, (_, index) => at("00:00:00") + (index * 10 + offset) * 60_000);
      const sent = await run({}, ...moments, ...moments);
      expect(sent.map((note) => note.recipientUserId).sort()).toEqual(["mixte", "mixte", "soir", "soir"]);
      for (const note of sent) expect(Date.parse(String(note.sendBefore)) - Date.parse(String(note.createdAt))).toBeGreaterThanOrEqual(30_000);
    }
  });
  it("cas mixte : Primaire en vacances → rappel pour son premier cours du Secondaire, pas pour celui du matin", async () => {
    expect(await run(closed("Primaire"), at("06:50:00"))).toEqual([]);
    const sent = await run(closed("Primaire"), at("12:20:00"));
    expect(sent.find((note) => note.recipientUserId === "mixte")?.body).toBe("Votre premier cours commence à 13:00 : 1ère Humanité, Français.");
  });
  it("aucun rappel : école en vacances, congé, week-end, école fermée, horaire non publié, compte désactivé", async () => {
    const moments = [at("06:50:00"), at("12:20:00")];
    const cases: Record<string, Row>[] = [closed(null), { "timetables/h": { ...year, status: "DRAFT", activePublished: false } }, { "schools/a": { ...seed()["schools/a"], status: "suspended" } }];
    for (const extra of cases) expect(await run(extra, ...moments)).toEqual([]);
    expect((await run({ "staffLeaves/c": { schoolId: "a", personId: "mixte", type: "sickness", from: "2026-12-14", to: null } }, ...moments)).map((note) => note.recipientUserId)).toEqual(["soir"]);
    expect((await run({ "users/mixte": { role: "teacher", schoolId: "a", status: "inactive" } }, ...moments)).map((note) => note.recipientUserId)).toEqual(["soir"]);
    const saturday = { "timetableEntries/2": entry("tm", "p", "m1", "math", { dayOfWeek: "sunday" }) };
    expect(await run(saturday, at("06:50:00", "2026-12-20"))).toEqual([]);
  });
  it("fuseau de chaque école : à Lubumbashi (UTC+2) le rappel part une heure plus tôt", async () => {
    const lubumbashi = { "schools/a": { ...seed()["schools/a"], timeZone: "Africa/Lubumbashi" } };
    expect(await run(lubumbashi, at("05:50:00"))).toHaveLength(1);
    expect(await run(lubumbashi, at("06:50:00"))).toEqual([]);
  });
  describe("indisponibilité validée pour une seule date", () => {
    const away = (extra: Row = {}) => ({ "teacherAvailabilityRequests/i": { ...year, teacherId: "tm", userId: "mixte", requestedDate: "2026-12-15", requestType: "TIME_RANGE", startTime: "07:00", endTime: "08:15", recurrence: "SINGLE_DATE", status: "APPROVED", ...extra } });
    const day = Array.from({ length: 144 }, (_, index) => at("00:00:00") + index * 10 * 60_000);
    const mine = async (extra: Record<string, Row>) => (await run(extra, ...day, ...day)).filter((note) => note.recipientUserId === "mixte").map((note) => note.body);
    // Les deux rappels du même cours, 40 puis 20 minutes avant.
    const both = (start: string, lesson: string) => [`Votre premier cours commence à ${start} : ${lesson}.`, `Votre premier cours commence dans moins de 20 minutes : ${lesson}, ${start}.`];
    const first = both("07:30", "6e A, Mathématiques");
    it("quelques heures : les rappels sont pour le premier cours APRÈS", async () => {
      expect((await mine(away())).map((body) => String(body).replace("moins de 25", "moins de 20"))).toEqual(both("08:15", "6e A, Français"));
      for (const time of ["06:50:00", "07:10:00"]) expect(await run(away(), at(time))).toEqual([]);
      expect(await run(away(), at("07:35:00"))).toHaveLength(1);
      expect(await run(away(), at("07:45:00"))).toEqual([]);
    });
    it("toute la matinée : rappel du cours de l'après-midi ; toute la journée : aucun rappel", async () => {
      expect(await mine(away({ endTime: "12:00" }))).toEqual(both("13:00", "1ère Humanité, Français"));
      expect(await mine(away({ requestType: "FULL_DAY" }))).toEqual([]);
    });
    it("indisponible plus tard dans la journée : le premier cours garde ses rappels", async () => {
      expect(await mine(away({ startTime: "13:00", endTime: "14:00" }))).toEqual(first);
    });
    it("en attente, refusée, autre date, chaque semaine ou ancienne demande : rien ne change", async () => {
      for (const extra of [{ status: "PENDING" }, { status: "REJECTED" }, { requestedDate: "2026-12-08" }, { recurrence: "WEEKLY" }, { recurrence: undefined }]) expect(await mine(away(extra))).toEqual(first);
    });
    it("les autres enseignants gardent leur rappel, une autre école n'est pas touchée", async () => {
      expect((await run(away({ requestType: "FULL_DAY" }), ...day)).map((note) => note.recipientUserId)).toEqual(["soir", "soir"]);
      expect(await mine(away({ schoolId: "b" }))).toEqual(first);
    });
  });
});
