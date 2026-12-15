import { describe, expect, it } from "vitest";
import { classHours, freeHours, withBlocks } from "./blockedHours";
import { classWeekDetail, freeHourCost, improveFreeHourPlacement, misplacedFreeHours, misplacedMessage, placementForSection, preferredRanks, type FreeHourPlacementSetting } from "./freeHourPlacement";
import { validateTimetable, type ScheduleProblem } from "./scheduleValidation";
import { teacherAvailableAt } from "./studySchedule";
import type { BlockedHours, PedagogicalAssignment, SchedulePeriod, StudyClass, StudyDay, TeacherAvailability, TimetableEntry } from "./studyTypes";
import { DeterministicTimetableSolver } from "./timetableSolver";

const scope = { schoolId: "s", schoolYearId: "y" }, audit = { createdAt: "n", updatedAt: "n", createdBy: "u" };
const days: StudyDay[] = ["monday", "tuesday", "wednesday", "thursday", "friday"];
const times = [["07:30", "08:20"], ["08:20", "09:10"], ["09:10", "10:00"], ["10:20", "11:10"], ["11:10", "12:00"]];
const periods: SchedulePeriod[] = [
  ...times.map(([startTime, endTime], index) => ({ ...scope, ...audit, id: `h${index + 1}`, label: `${index + 1}ère heure`, startTime, endTime, order: index < 3 ? index + 1 : index + 2, type: "course" as const, active: true })),
  { ...scope, ...audit, id: "pause", label: "Récréation", startTime: "10:00", endTime: "10:20", order: 4, type: "recess", active: true },
];
const classes = [{ ...scope, id: "p5", name: "5ème Primaire", section: "Primaire", active: true }, { ...scope, id: "h3", name: "3ème Humanité", section: "Secondaire", active: true }] as StudyClass[];
const course = (id: string, classId: string, weeklyPeriods: number, teacherId = `t-${id}`): PedagogicalAssignment => ({ ...scope, ...audit, updatedBy: "u", id, classId, teacherId, subjectId: `m-${id}`, weeklyPeriods, active: true });
const sport: BlockedHours = { id: "sport", label: "Sport commun", section: "Primaire", days: ["wednesday"], ranges: [{ startTime: "10:20", endTime: "11:10" }, { startTime: "11:10", endTime: "12:00" }] };
const meeting: BlockedHours = { id: "reunion", label: "Réunion des enseignants", days: ["friday"], ranges: [{ startTime: "11:10", endTime: "12:00" }] };
const problem = (assignments: PedagogicalAssignment[], availabilities: TeacherAvailability[] = []): ScheduleProblem =>
  withBlocks({ ...scope, classes, assignments, availabilities, periods, days, maxSameAssignmentPeriodsPerDay: 2 }, [sport, meeting]);
const nineteen = () => [course("a", "p5", 6), course("b", "p5", 5), course("c", "p5", 4), course("d", "p5", 2), course("e", "p5", 2)];
const setting = (school: FreeHourPlacementSetting["school"], sections: FreeHourPlacementSetting["sections"] = {}): FreeHourPlacementSetting => ({ school, sections });
const generate = (input: ScheduleProblem, choice: FreeHourPlacementSetting) => {
  const solved = new DeterministicTimetableSolver().solve(input, { timeoutMs: 5000, freeHourCost: freeHourCost(input, choice) });
  expect(solved.success).toBe(true);
  return improveFreeHourPlacement(input, solved.entries, choice, { check: (items) => validateTimetable(input, items).valid });
};
const freeAt = (input: ScheduleProblem, entries: TimetableEntry[]) => freeHours(input, entries).map((key) => key.split("|").slice(1).join(" "));
const position = (input: ScheduleProblem, entries: TimetableEntry[]) => freeAt(input, entries).map((key) => {
  const [day, periodId] = key.split(" "), usable = ["h1", "h2", "h3", "h4", "h5"].filter((id) => !(day === "wednesday" && ["h4", "h5"].includes(id)) && !(day === "friday" && id === "h5"));
  return usable.indexOf(periodId) === 0 ? "début" : usable.indexOf(periodId) === usable.length - 1 ? "fin" : "milieu";
});

describe("place des heures libres : le résumé avant de générer", () => {
  it("25 heures de cours − 3 heures bloquées = 22 heures disponibles ; 22 − 19 cours = 3 heures libres", () => {
    const input = problem(nineteen());
    expect(classHours(input)).toEqual([{ classId: "p5", className: "5ème Primaire", total: 25, blocked: 3, available: 22, required: 19, missing: 0, free: 3 }]);
    expect(classWeekDetail(input, "p5")).toEqual({ daysCount: 5, perDay: 5, blockLabels: ["réunion des enseignants", "sport commun"], section: "Primaire" });
  });
  it("une classe en surcharge : 24 cours pour 22 heures, il manque 2 heures et rien n'est généré", () => {
    const input = problem([...nineteen(), course("f", "p5", 5)]);
    expect(classHours(input)[0]).toMatchObject({ available: 22, required: 24, missing: 2, free: 0 });
    expect(new DeterministicTimetableSolver().solve(input, { timeoutMs: 3000, freeHourCost: freeHourCost(input, setting("end")) }).success).toBe(false);
  });
});

describe("place des heures libres : le choix", () => {
  it("la section garde son propre choix, sinon celui de l'école ; sans réglage, Acadéa choisit", () => {
    expect(placementForSection(undefined, "Primaire")).toEqual({ placement: "auto", fromSection: false });
    expect(placementForSection(setting("end", { Primaire: "start" }), "Primaire")).toEqual({ placement: "start", fromSection: true });
    expect(placementForSection(setting("end", { Primaire: "start" }), "Secondaire")).toEqual({ placement: "end", fromSection: false });
  });
  it("rangs voulus : début, milieu (jamais la première ni la dernière heure), fin", () => {
    expect([...preferredRanks("start", 5, 2)]).toEqual([0, 1]);
    expect([...preferredRanks("end", 5, 1)]).toEqual([4]);
    expect([...preferredRanks("middle", 5, 1)]).toEqual([2]);
    expect([...preferredRanks("middle", 5, 3)].sort()).toEqual([1, 2, 3]);
    expect(preferredRanks("auto", 5, 1).size).toBe(5);
  });
  for (const [choice, expected] of [["end", "fin"], ["start", "début"], ["middle", "milieu"]] as const) {
    it(`« ${choice} » : les 3 heures libres sont à la place choisie, et l'horaire reste juste`, () => {
      const input = problem(nineteen()), entries = generate(input, setting(choice));
      expect(entries).toHaveLength(19);
      expect(position(input, entries)).toEqual([expected, expected, expected]);
      expect(misplacedFreeHours(input, entries, setting(choice))).toEqual([]);
      expect(validateTimetable(input, entries).valid).toBe(true);
    });
  }
  it("le choix d'une section ne change pas les autres sections", () => {
    const input = problem([...nineteen(), course("x", "h3", 6), course("y", "h3", 5), course("z", "h3", 4)]);
    const entries = generate(input, setting("auto", { Secondaire: "start" }));
    expect(misplacedFreeHours(input, entries, setting("auto", { Secondaire: "start" }))).toEqual([]);
    expect(freeHours(input, entries).filter((key) => key.startsWith("h3|")).every((key) => key.endsWith("|h1") || key.endsWith("|h2"))).toBe(true);
    expect(validateTimetable(input, entries).valid).toBe(true);
  });
});

describe("place des heures libres : les disponibilités passent en premier", () => {
  // M. Kabongo n'est là qu'à la dernière heure, lundi, mardi et jeudi : sa place passe avant « En fin de journée ».
  const lastHourOnly: TeacherAvailability[] = days.map((dayOfWeek) => ["monday", "tuesday", "thursday"].includes(dayOfWeek)
    ? { ...scope, ...audit, id: `av-${dayOfWeek}`, teacherId: "t-k", dayOfWeek, status: "available", startTime: "11:10", endTime: "12:00", active: true }
    : { ...scope, ...audit, id: `av-${dayOfWeek}`, teacherId: "t-k", dayOfWeek, status: "rest", active: true });
  const input = problem([course("k", "p5", 3, "t-k"), course("b", "p5", 8), course("c", "p5", 8)], lastHourOnly);
  input.maxSameAssignmentPeriodsPerDay = 5;
  const choice = setting("end"), entries = generate(input, choice), misplaced = misplacedFreeHours(input, entries, choice);

  it("ses cours restent dans ses heures, et l'heure libre déplacée est comptée avec son nom", () => {
    expect(entries.filter((item) => item.teacherId === "t-k").every((item) => teacherAvailableAt("t-k", item.dayOfWeek, periods.find((period) => period.id === item.periodId)!, lastHourOnly))).toBe(true);
    expect(validateTimetable(input, entries).valid).toBe(true);
    expect(freeHours(input, entries)).toHaveLength(3);
    expect(misplaced.length).toBeGreaterThan(0);
    expect(misplaced.every((item) => item.teacherIds.join() === "t-k")).toBe(true);
  });
  it("le message dit combien d'heures, à cause de quel enseignant, et où elles sont", () => {
    const message = misplacedMessage(misplaced, () => "M. Kabongo", true)!;
    expect(message.title).toBe(`${misplaced.length === 1 ? "1 heure libre placée" : `${misplaced.length} heures libres placées`} autrement à cause des disponibilités de M. Kabongo.`);
    expect(message.detail).toMatch(/^Vous aviez choisi « En fin de journée »\. (Cette heure est|Ces \d heures sont) le (lundi|mardi|jeudi) à \d\d\u00a0h\u00a0\d\d/);
  });
  it("une heure libre bien placée ne donne aucun message", () => {
    expect(misplacedMessage([], () => "", true)).toBeUndefined();
  });
  it("un cours fixé (mise à jour partielle) ne bouge jamais", () => {
    const plain = problem(nineteen()), solved = new DeterministicTimetableSolver().solve(plain, { timeoutMs: 5000 }).entries;
    expect(improveFreeHourPlacement(plain, solved, setting("end"), { fixedIds: new Set(solved.map((item) => item.id)), check: () => true })).toEqual(solved);
    expect(improveFreeHourPlacement(plain, solved, setting("end"), { check: () => false })).toEqual(solved);
  });
});
