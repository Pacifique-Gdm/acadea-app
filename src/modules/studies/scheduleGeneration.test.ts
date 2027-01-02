import { describe, expect, it } from "vitest";
import { classHours, withBlocks } from "./blockedHours";
import { prepareIncrementalFixedEntries } from "./incrementalSchedule";
import { availability, course, faultsOf, halfDay, problemOf, realisticSchool, schoolClass, SIX_DAYS, WEEK } from "./scheduleGenerationCases";
import { validateTimetable, type ScheduleProblem } from "./scheduleValidation";
import type { BlockedHours, StudyDay, StudyDayVacation } from "./studyTypes";
import { DeterministicTimetableSolver, generationTimeLimit } from "./timetableSolver";

// Pacifique, 01/01/2027 : la génération prouvée cas par cas. « faultsOf » est un contrôle écrit à part, qui ne reprend rien du générateur.
const solve = (problem: ScheduleProblem, options = {}) => new DeterministicTimetableSolver().solve(problem, { timeoutMs: 30_000, maxBranches: 100_000, ...options });
/** Un bloc peut passer par-dessus la récréation : décision de Pacifique, 01/01/2027. */
const faults = (problem: ScheduleProblem, entries: Parameters<typeof faultsOf>[1]) => faultsOf(problem, entries).filter((item) => !item.startsWith("bloc coupé par la récréation"));
const good = (problem: ScheduleProblem, options = {}) => {
  const result = solve(problem, options);
  expect(result.failures).toEqual([]);
  expect(faults(problem, result.entries)).toEqual([]);
  expect(validateTimetable(problem, result.entries).valid).toBe(true);
  return result.entries;
};
const places = (entries: readonly { id: string; blockId?: string }[]) => entries.map((entry) => `${entry.id} ${entry.blockId ?? ""}`);
const everyDay = (value: StudyDayVacation) => Object.fromEntries(WEEK.map((day) => [day, value])) as Partial<Record<StudyDay, StudyDayVacation>>;

describe("génération de l'horaire : chaque cas", () => {
  it("école réaliste (Maternelle, Primaire, CTEB, Humanités ; blocs, enseignants partagés, samedi, après-midi) : aucune faute", () => {
    const problem = realisticSchool(), entries = good(problem);
    expect(entries).toHaveLength(376);
    const sections = (teacher: string) => new Set(entries.filter((entry) => entry.teacherId === teacher).map((entry) => problem.classes!.find((item) => item.id === entry.classId)!.section));
    expect([...sections("prof-math-0-0")].sort()).toEqual(["CTEB", "Secondaire"]);
    expect(entries.some((entry) => entry.dayOfWeek === "saturday")).toBe(true);
  }, 60_000);

  it("grande école de 28 classes et 752 heures : le générateur finit, sans revenir en arrière", () => {
    const problem = realisticSchool(2), result = solve(problem);
    expect(result.success).toBe(true);
    expect(result.entries).toHaveLength(752);
    expect(result.statistics.backtracks).toBe(0);
    expect(faults(problem, result.entries)).toEqual([]);
  }, 90_000);

  it("temps laissé : 5 secondes comme avant pour une petite école, plus pour une grande, 20 secondes au plus", () => {
    const limit = (copies: number) => generationTimeLimit(realisticSchool(copies).assignments);
    expect(generationTimeLimit([])).toBe(5_000);
    expect([limit(1), limit(2), limit(4)]).toEqual([7_520, 15_040, 20_000]);
  });

  it("très grande école de 56 classes et 1504 heures : tous les cours placés, aucune faute", () => {
    const problem = realisticSchool(4), result = solve(problem);
    expect(result.success).toBe(true);
    expect(result.entries).toHaveLength(1504);
    expect(faults(problem, result.entries)).toEqual([]);
  }, 90_000);

  it("même horaire deux fois de suite avec les mêmes données, même si elles arrivent dans un autre ordre", () => {
    const problem = realisticSchool(), first = places(good(problem)).sort();
    expect(places(good(problem)).sort()).toEqual(first);
    expect(places(good({ ...problem, assignments: [...problem.assignments].reverse(), periods: [...problem.periods].reverse() })).sort()).toEqual(first);
  }, 90_000);

  it("« Garder l'horaire » sans rien changer : aucun cours ne bouge, rien n'est perdu", () => {
    const problem = realisticSchool(), first = good(problem), fixedEntries = prepareIncrementalFixedEntries(problem, first);
    expect(fixedEntries).toHaveLength(first.length);
    // Cours, jour et heure identiques ; le numéro interne de deux blocs de même taille peut s’échanger, sans effet visible.
    const hours = (entries: readonly { id: string }[]) => entries.map((entry) => entry.id).sort();
    expect(hours(good(problem, { fixedEntries, baselineEntries: first }))).toEqual(hours(first));
  }, 90_000);

  it.each([[[2]], [[3]], [[2, 2, 1]], [[3, 2]]])("classe du matin et de l'après-midi : blocs %j, jamais à cheval sur les deux vacations", (blocks) => {
    const total = blocks.reduce((sum, size) => sum + size, 0);
    good(problemOf([schoolClass("c", "Secondaire", { dayVacations: everyDay("full") })], [course("a", "c", "t", total, blocks), course("b", "c", "t2", 4)]));
  });

  it("matin plein : aucun bloc ne déborde sur l'après-midi, même si l'enseignant est libre", () => {
    const entries = good(problemOf([schoolClass("m", "Secondaire"), schoolClass("s", "Secondaire", { vacation: "afternoon" })], [course("a", "m", "t", 9, [3, 3, 3]), course("b", "s", "t", 9, [3, 3, 3])]));
    expect(entries.filter((entry) => entry.classId === "m").every((entry) => entry.periodId.startsWith("morning-weekdays"))).toBe(true);
    expect(entries.filter((entry) => entry.classId === "s").every((entry) => entry.periodId.startsWith("afternoon-weekdays"))).toBe(true);
  });

  it("samedi : une classe à 6 jours l'utilise quand il faut, la classe à 5 jours jamais", () => {
    const six = [course("x1", "six", "t1", 12), course("x2", "six", "t2", 12), course("x3", "six", "t3", 10)], five = [course("y1", "five", "t1", 10), course("y2", "five", "t4", 10), course("y3", "five", "t5", 10)];
    const entries = good(problemOf([schoolClass("six", "Secondaire", { saturdayEnabled: true }), schoolClass("five", "CTEB")], [...six, ...five]));
    expect(entries.filter((entry) => entry.classId === "six" && entry.dayOfWeek === "saturday")).toHaveLength(4);
    expect(entries.filter((entry) => entry.classId === "five" && entry.dayOfWeek === "saturday")).toHaveLength(0);
  });

  it("disponibilités de chaque semaine : repos, absence d'une partie du jour, présence seulement à certaines heures", () => {
    good(problemOf([schoolClass("c", "Secondaire")], [course("a", "c", "t", 6), course("b", "c", "u", 4, [2, 2]), course("d", "c", "v", 3)], { availabilities: [
      availability("t", "monday", "rest"), availability("t", "tuesday", "unavailable", "07:30", "10:00"), availability("u", "wednesday", "available", "10:20", "12:50"), availability("u", "friday", "rest"), ...WEEK.slice(0, 4).map((day) => availability("v", day, "unavailable"))].filter((item) => !(item.teacherId === "v" && item.dayOfWeek === "thursday")) }));
  });

  it("heures réservées par le Directeur des études et récréation : jamais un cours dessus", () => {
    const blocks: BlockedHours[] = [{ id: "reunion", label: "Réunion", days: ["friday"], ranges: [{ startTime: "12:00", endTime: "12:50" }] }, { id: "sport", label: "Sport", section: "Secondaire", days: ["wednesday"], ranges: [{ startTime: "07:30", endTime: "09:10" }] }];
    const problem = withBlocks(problemOf([schoolClass("c", "Secondaire"), schoolClass("p", "Primaire")], [...[1, 2, 3].map((n) => course(`a${n}`, "c", `t${n}`, 9)), ...[1, 2, 3].map((n) => course(`b${n}`, "p", "titulaire", 9))]), blocks);
    expect(good(problem)).toHaveLength(54);
  });

  it("enseignant seul pour trop d'heures : refusé avec une phrase claire en français, sans horaire à moitié fait", () => {
    const classes = ["c1", "c2", "c3", "c4"].map((id) => schoolClass(id, "Secondaire")), result = solve(problemOf(classes, classes.map((item) => course(`a-${item.id}`, item.id, "t", 8))));
    expect(result.success).toBe(false);
    expect(result.entries).toEqual([]);
    expect(result.failures[0].reason).toMatch(/enseignant/i);
    expect(result.failures[0].reason).not.toMatch(/undefined|null|error/i);
  });

  it("classe avec plus de cours que d'heures : le nombre exact d'heures en trop est donné, et « Vérifier » refuse un horaire incomplet", () => {
    const problem = problemOf([schoolClass("c", "Primaire")], [1, 2, 3, 4].map((n) => course(`a${n}`, "c", `t${n}`, 8)));
    expect(classHours(problem)[0].missing).toBe(2);
    expect(solve(problem)).toMatchObject({ success: false, entries: [] });
    const smaller = { ...problem, assignments: problem.assignments.slice(0, 3) };
    expect(validateTimetable(problem, good(smaller)).valid).toBe(false);
  });

  it("plus d'une récréation et classe pleine à 100 % : tous les cours sont placés", () => {
    const classes = [schoolClass("c", "Secondaire"), schoolClass("d", "CTEB")];
    expect(good(problemOf(classes, classes.flatMap((item) => [1, 2, 3].map((n) => course(`${item.id}${n}`, item.id, `t${n}`, 10))), { days: WEEK, periods: halfDay("morning", "weekdays", 3, 3) }))).toHaveLength(60);
  });

  it("le contrôle à part sait voir chaque faute (sinon ces essais ne prouveraient rien)", () => {
    const problem = problemOf([schoolClass("c", "Secondaire"), schoolClass("d", "Secondaire")], [course("a", "c", "t", 2, [2]), course("b", "d", "t", 1)], { availabilities: [availability("t", "friday", "rest")], days: SIX_DAYS });
    const entries = good(problem), other = entries.find((entry) => entry.assignmentId === "b")!, block = entries.filter((entry) => entry.assignmentId === "a");
    const change = (values: object) => faultsOf(problem, [...block, { ...other, ...values }]).join();
    expect(change({ dayOfWeek: block[0].dayOfWeek, periodId: block[0].periodId })).toContain("enseignant à deux endroits");
    expect(change({ dayOfWeek: "friday" })).toContain("enseignant absent");
    expect(change({ dayOfWeek: "saturday" })).toContain("classe sans cours ce jour");
    expect(change({ periodId: "afternoon-weekdays-1" })).toContain("mauvaise vacation");
    expect(change({ periodId: "morning-weekdays-4" })).toContain("récréation");
    expect(change({ classId: "c", dayOfWeek: block[0].dayOfWeek, periodId: block[0].periodId })).toContain("classe avec deux cours");
    expect(faultsOf(problem, block).join()).toContain("volume : b 0/1");
    expect(faultsOf(problem, [block[0], { ...block[1], blockId: "autre" }, other]).join()).toContain("blocs : a");
  });
});
