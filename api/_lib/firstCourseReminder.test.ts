// Rappels du premier cours : 31 puis 16 minutes avant (rattrapage : 26 et 11 au plus tard), une fois chacun par jour, jamais pendant une pause, un congé ou un jour sans cours.
import { describe, expect, it } from "vitest";
import { nextPassMs, reminderDue, runFirstCourseReminders } from "./firstCourseReminder.js";

type Row = Record<string, unknown>;

function fakeDb(seed: Record<string, Row>) {
  const rows = new Map(Object.entries(seed));
  const snap = (path: string) => ({ exists: rows.has(path), id: path.split("/").pop(), ref: { path }, data: () => rows.get(path) });
  const reads: string[] = [];
  const doc = (path: string) => ({ path, get: async () => { reads.push(path.split("/")[0]!); return snap(path); }, set: async (data: Row) => { rows.set(path, data); } });
  const query = (name: string, filters: [string, unknown][]) => ({
    where: (field: string, _op: string, value: unknown) => query(name, [...filters, [field, value]]),
    get: async () => { reads.push(name); return { docs: [...rows.keys()].filter((key) => key.startsWith(`${name}/`) && filters.every(([field, value]) => rows.get(key)?.[field] === value)).map(snap) }; },
    doc: () => doc(`${name}/auto-${rows.size}`),
  });
  const write = (ref: { path: string }, data: Row) => { rows.set(ref.path, data); };
  return { rows, reads, db: { doc, collection: (name: string) => query(name, []), runTransaction: (run: (t: unknown) => unknown) => run({ get: async (ref: { path: string }) => snap(ref.path), set: write, create: write }) } };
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
const run = async (extra: Record<string, Row>, ...moments: number[]) => { const { db, rows } = fakeDb(seed(extra)); for (const nowMs of moments) await runFirstCourseReminders({ db, nowMs, extra: isAdded(nowMs) } as never); return notes(rows); };
/** Passage ajouté : minutes en 4 et 9. */
const isAdded = (nowMs: number) => [4, 9].includes(Math.floor(nowMs / 60_000) % 10);
const closed = (section: string | null) => ({ "schoolPauses/n": { schoolId: "a", name: "Vacances", ranges: [{ section, from: "2026-12-15", to: "2026-12-15" }] } });

/** Passages du programme entre deux heures : toutes les 10 minutes, plus les minutes en 4 et 9. */
const passes = (from: string, to: string, day?: string) => Array.from({ length: (at(to, day) - at(from, day)) / 60_000 + 1 }, (_, index) => at(from, day) + index * 60_000).filter((ms) => [0, 4, 9].includes((ms / 60_000) % 10));
const DAY = passes("00:00:00", "23:59:00");

describe("Rappel avant le premier cours", () => {
  it("texte exact, à la bonne personne, 31 minutes avant", async () => {
    const [note, ...others] = await run({}, at("06:59:00"));
    expect(others).toEqual([]);
    expect(note).toMatchObject({ recipientUserId: "mixte", type: "first_course", body: "Votre premier cours commence à 07:30 : 6e A, Mathématiques.", sendBefore: "2026-12-15T06:06:00.000Z" });
  });
  it("jamais trop tôt, jamais après la limite du rattrapage", async () => {
    for (const time of ["03:00:00", "06:40:00", "06:48:59", "06:50:00", "06:54:00", "06:58:59", "07:05:31", "07:09:00", "07:10:00", "07:13:59", "07:20:31", "07:24:00", "07:29:00", "07:30:00", "07:31:00"]) expect(await run({}, at(time)), time).toEqual([]);
    for (const time of ["06:59:00", "06:59:59", "07:00:00", "07:04:00", "07:05:30"]) expect(await run({}, at(time)), time).toHaveLength(1);
  });
  it("second rappel : texte exact, 16 minutes avant le cours, avec sa propre limite d'envoi", async () => {
    const [note, ...others] = await run({}, at("07:14:00"));
    expect(others).toEqual([]);
    expect(note).toMatchObject({ recipientUserId: "mixte", type: "first_course", title: "Votre premier cours", body: "Votre premier cours commence dans moins de 16 minutes : 6e A, Mathématiques, 07:30.", sendBefore: "2026-12-15T06:21:00.000Z" });
  });
  it("minute par minute : 31 à 25 → premier rappel ; 16 à 10 → second ; avant, entre les deux et après → rien", async () => {
    const left = async (minutes: number) => (await run({}, at("07:30:00") - minutes * 60_000)).map((note) => (String(note.body).includes("dans moins de") ? 15 : 30));
    for (const minutes of [31, 30, 29, 26, 25]) expect(await left(minutes), String(minutes)).toEqual([30]);
    for (const minutes of [16, 15, 14, 11, 10]) expect(await left(minutes), String(minutes)).toEqual([15]);
    for (const minutes of [41, 40, 36, 32, 24, 21, 17, 9, 5, 0, -1]) expect(await left(minutes), String(minutes)).toEqual([]);
  });
  it("la minute écrite ne ment jamais : le temps restant est toujours inférieur ou égal, même reçu plus tard", async () => {
    for (let seconds = 9 * 60 + 30; seconds <= 16 * 60; seconds += 6) {
      const [note] = await run({}, at("07:30:00") - seconds * 1000), written = Number(/moins de (\d+) minutes/.exec(String(note!.body))![1]);
      expect(written * 60).toBeGreaterThanOrEqual(seconds);
      expect(written * 60 - seconds).toBeLessThan(60);
    }
  });
  it("le second rappel part même si le premier a manqué, et jamais deux fois", async () => {
    expect(await run({}, at("07:14:00"), at("07:14:05"), at("07:16:00"))).toHaveLength(1);
    expect(await run({}, at("06:59:00"), at("07:00:00"), at("07:04:00"), at("07:14:00"))).toHaveLength(2);
  });
  it("aucun des deux rappels : pause, congé, week-end ; cas mixte : les deux pour la section ouverte", async () => {
    const both = [at("06:59:00"), at("07:14:00")];
    expect(await run(closed(null), ...both)).toEqual([]);
    expect(await run(closed("Primaire"), ...both)).toEqual([]);
    expect(await run({ "staffLeaves/c": { schoolId: "a", personId: "mixte", type: "sickness", from: "2026-12-14", to: null } }, ...both)).toEqual([]);
    expect(await run({}, at("06:59:00", "2026-12-20"), at("07:14:00", "2026-12-20"))).toEqual([]);
    expect((await run(closed("Primaire"), at("12:29:00"), at("12:44:00"))).filter((note) => note.recipientUserId === "mixte").map((note) => note.body))
      .toEqual(["Votre premier cours commence à 13:00 : 1ère Humanité, Français.", "Votre premier cours commence dans moins de 16 minutes : 1ère Humanité, Français, 13:00."]);
  });
  // Passages de 10 minutes seuls (ancien programme encore en place), décalés de 0 à 9,5 minutes. Un essai par décalage : trop long en un seul.
  it.each([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 9.5])("toute la journée, toutes les 10 minutes, quel que soit le décalage du programme (%s min) : chaque rappel une seule fois", async (offset) => {
    const { db, rows } = fakeDb(seed()), moments = Array.from({ length: 144 }, (_, index) => at("00:00:00") + (index * 10 + offset) * 60_000);
    for (const nowMs of [...moments, ...moments]) await runFirstCourseReminders({ db, nowMs } as never);
    const sent = notes(rows);
    expect(sent.map((note) => note.recipientUserId).sort(), String(offset)).toEqual(["mixte", "mixte", "soir", "soir"]);
    for (const note of sent) expect(Date.parse(String(note.sendBefore)) - Date.parse(String(note.createdAt))).toBeGreaterThanOrEqual(30_000);
  });
  it.each([0, 0.3, 1.5, 4, 5, 6, 7, 8, 9, 9.5])("toute la journée, à chaque passage, quel que soit le retard du programme (%s min) : chaque rappel une seule fois", async (late) => {
    const moments = DAY.map((ms) => ms + late * 60_000);
    const sent = await run({}, ...moments, ...moments);
    expect(sent.map((note) => note.recipientUserId).sort()).toEqual(["mixte", "mixte", "soir", "soir"]);
    for (const note of sent) expect(Date.parse(String(note.sendBefore)) - Date.parse(String(note.createdAt))).toBeGreaterThanOrEqual(30_000);
  });
  it("cas mixte : Primaire en vacances → rappel pour son premier cours du Secondaire, pas pour celui du matin", async () => {
    expect(await run(closed("Primaire"), at("06:59:00"))).toEqual([]);
    const sent = await run(closed("Primaire"), at("12:29:00"));
    expect(sent.find((note) => note.recipientUserId === "mixte")?.body).toBe("Votre premier cours commence à 13:00 : 1ère Humanité, Français.");
  });
  it("aucun rappel : école en vacances, congé, week-end, école fermée, horaire non publié, compte désactivé", async () => {
    const moments = [at("06:59:00"), at("12:29:00")];
    const cases: Record<string, Row>[] = [closed(null), { "timetables/h": { ...year, status: "DRAFT", activePublished: false } }, { "schools/a": { ...seed()["schools/a"], status: "suspended" } }];
    for (const extra of cases) expect(await run(extra, ...moments)).toEqual([]);
    expect((await run({ "staffLeaves/c": { schoolId: "a", personId: "mixte", type: "sickness", from: "2026-12-14", to: null } }, ...moments)).map((note) => note.recipientUserId)).toEqual(["soir"]);
    expect((await run({ "users/mixte": { role: "teacher", schoolId: "a", status: "inactive" } }, ...moments)).map((note) => note.recipientUserId)).toEqual(["soir"]);
    const saturday = { "timetableEntries/2": entry("tm", "p", "m1", "math", { dayOfWeek: "sunday" }) };
    expect(await run(saturday, at("06:59:00", "2026-12-20"))).toEqual([]);
  });
  it("fuseau de chaque école : à Lubumbashi (UTC+2) le rappel part une heure plus tôt", async () => {
    const lubumbashi = { "schools/a": { ...seed()["schools/a"], timeZone: "Africa/Lubumbashi" } };
    expect(await run(lubumbashi, at("05:59:00"))).toHaveLength(1);
    expect(await run(lubumbashi, at("06:59:00"))).toEqual([]);
  });
  describe("indisponibilité validée pour une seule date", () => {
    const away = (extra: Row = {}) => ({ "teacherAvailabilityRequests/i": { ...year, teacherId: "tm", userId: "mixte", requestedDate: "2026-12-15", requestType: "TIME_RANGE", startTime: "07:00", endTime: "08:15", recurrence: "SINGLE_DATE", status: "APPROVED", ...extra } });
    const day = DAY;
    const mine = async (extra: Record<string, Row>) => (await run(extra, ...day, ...day)).filter((note) => note.recipientUserId === "mixte").map((note) => note.body);
    // Les deux rappels du même cours, 31 puis 16 minutes avant.
    const both = (start: string, lesson: string) => [`Votre premier cours commence à ${start} : ${lesson}.`, `Votre premier cours commence dans moins de 16 minutes : ${lesson}, ${start}.`];
    const first = both("07:30", "6e A, Mathématiques");
    it("quelques heures : les rappels sont pour le premier cours APRÈS", async () => {
      expect(await mine(away())).toEqual(both("08:15", "6e A, Français"));
      for (const time of ["06:59:00", "07:14:00"]) expect(await run(away(), at(time))).toEqual([]);
      expect(await run(away(), at("07:44:00"))).toHaveLength(1);
      expect(await run(away(), at("07:51:00"))).toEqual([]);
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

describe("« 31 et 16, rattrapage » (choix de Pacifique, 26/12/2026)", () => {
  const hour = (ms: number) => new Date(ms + 3_600_000).toISOString().slice(11, 16);
  /** Heures (Kinshasa) des rappels reçus par « mixte » dans la journée ; missed : passages manqués. */
  const times = async (extra: Record<string, Row> = {}, missed: string[] = [], moments = DAY) => (await run(extra, ...moments.filter((ms) => !missed.includes(hour(ms))))).filter((note) => note.recipientUserId === "mixte").map((note) => hour(Date.parse(String(note.createdAt)))).sort();
  const course = (startTime: string) => ({ "schedulePeriods/m1": period(startTime, "08:15", "morning") });
  it("cours à 7 h 30 : 6 h 59 et 7 h 14", async () => {
    expect(await times()).toEqual(["06:59", "07:14"]);
  });
  it("cours finissant en 0 ou en 5 : toujours 31 et 16 minutes avant ; autre minute : jamais moins de 30 ni de 15", async () => {
    for (const [start, expected] of [["07:00", ["06:29", "06:44"]], ["07:05", ["06:34", "06:49"]], ["07:40", ["07:09", "07:24"]], ["07:45", ["07:14", "07:29"]], ["07:32", ["06:59", "07:14"]], ["07:34", ["06:59", "07:14"]]] as [string, string[]][]) expect(await times(course(start)), start).toEqual(expected);
  });
  it("passage manqué : rattrapé une seule fois, 26 et 11 minutes avant au plus tard ; encore manqué : 25 et 10, puis plus rien", async () => {
    // Cours finissant en 0 : le passage de 10 minutes vient une minute après. Cours finissant en 5 : le rattrapage est à 26 et 11 minutes.
    expect(await times({}, ["06:59", "07:14"])).toEqual(["07:00", "07:19"]);
    expect(await times({}, ["06:59", "07:00", "07:14"])).toEqual(["07:04", "07:19"]);
    expect(await times(course("07:35"), ["07:04", "07:19"])).toEqual(["07:09", "07:20"]);
    expect(await times(course("07:35"), ["07:04", "07:19", "07:20"])).toEqual(["07:09", "07:24"]);
    expect(await times({}, ["06:59", "07:00", "07:04", "07:14", "07:19", "07:20"])).toEqual([]);
  });
  it("deux passages en même temps, ou note perdue : jamais de doublon", async () => {
    const { db, rows } = fakeDb(seed());
    const pass = (time: string) => runFirstCourseReminders({ db, nowMs: at(time), extra: isAdded(at(time)) } as never);
    await Promise.all([pass("06:59:00"), pass("06:59:00")]);
    rows.delete("biometricTerminalCoverage/first-course__a");
    await pass("07:00:00"); await pass("07:04:00");
    expect(notes(rows)).toHaveLength(1);
  });
  it("aucun rappel après le début du cours, ni livré après lui", async () => {
    for (const time of ["07:30:00", "07:30:01", "07:34:00", "07:40:00"]) expect(await run({}, at(time))).toEqual([]);
    for (const time of ["06:59:00", "07:04:00", "07:14:00", "07:19:00"]) for (const note of await run({}, at(time))) expect(Date.parse(String(note.sendBefore))).toBeLessThan(at("07:30:00"));
  });
  it("les deux textes restent justes : « 07:30 », puis « moins de 16 » ou « moins de 11 minutes »", async () => {
    const text = async (time: string) => (await run({}, at(time)))[0]?.body;
    for (const time of ["06:59:02", "07:04:02"]) expect(await text(time)).toBe("Votre premier cours commence à 07:30 : 6e A, Mathématiques.");
    expect(await text("07:14:02")).toBe("Votre premier cours commence dans moins de 16 minutes : 6e A, Mathématiques, 07:30.");
    expect(await text("07:19:02")).toBe("Votre premier cours commence dans moins de 11 minutes : 6e A, Mathématiques, 07:30.");
  });
  it("pause, jour sans cours, école fermée : rien de toute la journée", async () => {
    expect(await run(closed(null), ...DAY)).toEqual([]);
    expect(await run({}, ...passes("00:00:00", "23:59:00", "2026-12-20"))).toEqual([]);
    expect(await run({ "schools/a": { ...seed()["schools/a"], status: "suspended" } }, ...DAY)).toEqual([]);
  });
  it("heures utiles à l'heure de chaque école ; un cours très tôt ou du soir garde ses deux rappels", async () => {
    const all = async (extra: Record<string, Row>) => {
      const { db, rows } = fakeDb(seed(extra));
      for (const nowMs of DAY) await runFirstCourseReminders({ db, nowMs, extra: isAdded(nowMs) } as never);
      return notes(rows).filter((note) => note.recipientUserId === "mixte").map((note) => hour(Date.parse(String(note.createdAt)))).sort();
    };
    expect(await all({})).toEqual(["06:59", "07:14"]);
    expect(await all(course("04:35"))).toEqual(["04:04", "04:19"]);
    expect(await all(course("04:10"))).toEqual(["03:30", "03:50"]);
    // À Lubumbashi, une heure plus tôt : 4 h 35 là-bas = 3 h 35 à Kinshasa.
    expect(await all({ ...course("04:35"), "schools/a": { ...seed()["schools/a"], timeZone: "Africa/Lubumbashi" } })).toEqual(["03:04", "03:19"]);
    const evening = (start: string) => ({ "timetableEntries/1": {}, "timetableEntries/2": {}, "schedulePeriods/a1": period(start, "23:00", "afternoon") });
    expect(await all(evening("21:30"))).toEqual(["20:59", "21:14"]);
    expect(await all(evening("22:45"))).toEqual(["22:10", "22:30"]);
  });
  it("cours à toute minute de la journée, retard de 0 à 9,5 minutes : deux rappels, jamais après le début ni sous 24 et 9 minutes", () => {
    const lost: string[] = [], nexts = new Map<string, number>();
    const next = (nowMs: number, added: boolean) => { const key = `${added}|${nowMs}`; if (!nexts.has(key)) nexts.set(key, nextPassMs(nowMs, "Africa/Kinshasa", added) as number); return nexts.get(key)!; };
    for (const mode of ["avec passages ajoutés", "10 minutes seulement"]) for (let late = 0; late < 10; late += 0.5) for (let start = 60; start < 1440; start += 1) {
      const courseMs = at("00:00:00") + start * 60_000, left: Record<number, number> = {};
      for (let minute = start - 60; minute <= start + 10; minute += 1) {
        const added = [4, 9].includes(minute % 10); if (minute % 10 && !(added && mode[0] === "a")) continue;
        const nowMs = at("00:00:00") + (minute + late) * 60_000, hour = new Date(nowMs + 3_600_000).getUTCHours();
        if (added && (hour < 4 || hour >= 22)) continue;
        const due = (reminderDue as (course: number, now: number, next: number) => { minutes: number } | undefined)(courseMs, nowMs, next(nowMs, mode[0] === "a"));
        if (due) left[due.minutes] ??= (courseMs - nowMs) / 60_000;
      }
      if (!(left[30]! >= 24 && left[30]! < 41 && left[15]! >= 9 && left[15]! < 26)) lost.push(`${mode}, retard ${late}, cours ${start} : ${JSON.stringify(left)}`);
    }
    expect(lost).toEqual([]);
  });
  it("lectures : un rattrapage inutile ne relit pas les horaires ; après une erreur, il recommence", async () => {
    const { db, reads, rows } = fakeDb(seed());
    const pass = async (time: string, extra = false) => { reads.length = 0; await runFirstCourseReminders({ db, nowMs: at(time), extra } as never); return reads.filter((name) => ["timetableEntries", "teachers", "classes", "subjects"].includes(name)).length; };
    expect(await pass("06:59:00", true)).toBe(4);
    expect([await pass("07:00:00"), await pass("07:04:00", true)]).toEqual([0, 0]);
    // Hors des heures utiles, un passage ajouté s'arrête avant même les heures de cours.
    await pass("02:04:00", true); expect(reads).not.toContain("schedulePeriods");
    const run = db.runTransaction; db.runTransaction = () => { throw new Error("panne"); };
    await pass("07:14:00", true); expect(notes(rows)).toHaveLength(1);
    db.runTransaction = run;
    expect(await pass("07:19:00", true)).toBe(4); expect(notes(rows)).toHaveLength(2);
  });
});
