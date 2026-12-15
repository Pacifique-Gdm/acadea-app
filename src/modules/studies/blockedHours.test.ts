import { describe, expect, it } from "vitest";
import { classHours, freeHours, timetableHourPlan, withBlocks } from "./blockedHours";
import { daysLabel, rangesLabel, selectableRanges } from "./BlockedHoursDrawer";
import { scheduleHourRows } from "./hourPlanRows";
import { prepareIncrementalFixedEntries } from "./incrementalSchedule";
import { timetableSourceFingerprint } from "./scheduleSource";
import { validateTimetable, type ScheduleProblem } from "./scheduleValidation";
import { sectionScheduleProblem } from "./sectionTimetable";
import { teacherAvailableAt } from "./studySchedule";
import type { BlockedHours, PedagogicalAssignment, SchedulePeriod, StudyClass, StudyDay, TeacherAvailability } from "./studyTypes";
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
const problem = (assignments: PedagogicalAssignment[], blocks: BlockedHours[] = [sport, meeting], availabilities: TeacherAvailability[] = []): ScheduleProblem =>
  withBlocks({ ...scope, classes, assignments, availabilities, periods, days, maxSameAssignmentPeriodsPerDay: 5 }, blocks);
const solve = (input: ScheduleProblem) => new DeterministicTimetableSolver().solve(input, { timeoutMs: 5000 });
const lessThanHours = () => [course("a", "p5", 8), course("b", "p5", 6), course("c", "p5", 5)];

describe("heures bloquées : génération", () => {
  it("moins de cours que d'heures : accepté, le reste devient « Heure libre (étude) »", () => {
    const input = problem(lessThanHours()), result = solve(input);
    expect(result.success).toBe(true);
    expect(result.entries).toHaveLength(19);
    expect(classHours(input)).toEqual([{ classId: "p5", className: "5ème Primaire", total: 25, blocked: 3, available: 22, required: 19, missing: 0, free: 3 }]);
    expect(freeHours(input, result.entries)).toHaveLength(3);
    expect(validateTimetable(input, result.entries).valid).toBe(true);
  });

  it("aucun cours n'est placé sur une heure bloquée, et le contrôle refuse un cours qui y serait", () => {
    const input = problem(lessThanHours()), { entries } = solve(input);
    expect(entries.some((item) => item.dayOfWeek === "wednesday" && ["h4", "h5"].includes(item.periodId) || item.dayOfWeek === "friday" && item.periodId === "h5")).toBe(false);
    const moved = entries.map((item, index) => index ? item : { ...item, dayOfWeek: "friday" as const, periodId: "h5" });
    expect(validateTimetable(input, moved).errors.map((item) => item.code)).toContain("BLOCKED_HOUR");
    expect(validateTimetable(problem(lessThanHours(), []), moved).errors.map((item) => item.code)).not.toContain("BLOCKED_HOUR");
  });

  it("surcharge : il manque exactement 2 heures, comptées après les blocages", () => {
    const tooMany = [course("a", "p5", 12), course("b", "p5", 12)];
    expect(classHours(problem(tooMany))[0]).toMatchObject({ available: 22, required: 24, missing: 2, free: 0 });
    expect(classHours(problem(tooMany, []))[0]).toMatchObject({ available: 25, required: 24, missing: 0, free: 1 });
    expect(solve(problem(tooMany)).success).toBe(false);
  });

  it("un enseignant peu disponible passe avant tout : ses cours restent dans ses heures", () => {
    const only: TeacherAvailability[] = (["monday", "tuesday", "wednesday", "thursday", "friday"] as const).map((dayOfWeek) => dayOfWeek === "tuesday"
      ? { ...scope, ...audit, id: "av-mardi", teacherId: "t-a", dayOfWeek, status: "available", startTime: "07:30", endTime: "10:00", active: true }
      : { ...scope, ...audit, id: `av-${dayOfWeek}`, teacherId: "t-a", dayOfWeek, status: "rest", active: true });
    const input = problem([course("a", "p5", 3), course("b", "p5", 10)], [sport, meeting], only), result = solve(input);
    expect(result.success).toBe(true);
    const own = result.entries.filter((item) => item.teacherId === "t-a");
    expect(own.map((item) => `${item.dayOfWeek}|${item.periodId}`).sort()).toEqual(["tuesday|h1", "tuesday|h2", "tuesday|h3"]);
    expect(own.every((item) => teacherAvailableAt("t-a", item.dayOfWeek, periods.find((period) => period.id === item.periodId)!, only))).toBe(true);
    expect(freeHours(input, result.entries)).toHaveLength(9);
  });

  it("un blocage de section ne touche pas l'autre section ; celui de l'école touche les deux", () => {
    const input = problem([course("a", "p5", 2), course("b", "h3", 2)]);
    expect(classHours(input).map((item) => [item.classId, item.blocked])).toEqual([["h3", 1], ["p5", 3]]);
    expect(sectionScheduleProblem(input, "Secondaire").blocks?.map((item) => item.id)).toEqual(["reunion"]);
    expect("blocks" in sectionScheduleProblem(problem([course("b", "h3", 2)], [sport]), "Secondaire")).toBe(false);
  });

  it("garder l'horaire existant : seul le cours tombé sur une heure bloquée est déplacé", () => {
    const before = problem([course("a", "p5", 5)], []), baseline = solve(before).entries;
    const touched = baseline[0], range = periods.find((item) => item.id === touched.periodId)!;
    const after = problem([course("a", "p5", 5)], [{ id: "x", label: "Réunion", days: [touched.dayOfWeek], ranges: [{ startTime: range.startTime, endTime: range.endTime }] }]);
    expect(prepareIncrementalFixedEntries(after, baseline)).toHaveLength(4);
  });

  it("une option de classe compte ses cours communs et les siens", () => {
    const option = (key: string, label: string) => ({ ...scope, id: `h3::${key}`, parentClassId: "h3", classOptionKey: `h3::${key}`, name: `3ème ${label}`, option: label, section: "Secondaire", active: true }) as StudyClass;
    const common = { ...course("c", "h3", 4), courseScope: "common" as const, targetOptionIds: ["h3::com", "h3::sc"] };
    const own = { ...course("o", "h3", 3), courseScope: "option" as const, targetOptionIds: ["h3::sc"] };
    const input = { ...problem([common, own]), classes: [...classes, option("sc", "Scientifique"), option("com", "Commerciale")] };
    expect(classHours(input).map((item) => [item.className, item.required, item.available])).toEqual([["3ème Commerciale", 4, 24], ["3ème Scientifique", 7, 24]]);
  });
});

describe("heures bloquées : rien ne change sans elles", () => {
  it("l'empreinte et le problème restent identiques sans blocage, et changent avec", () => {
    const plain: ScheduleProblem = { ...scope, classes, assignments: lessThanHours(), availabilities: [], periods, days, maxSameAssignmentPeriodsPerDay: 5 };
    expect(withBlocks(plain, [])).toEqual(plain);
    expect("blocks" in withBlocks(plain, undefined)).toBe(false);
    expect(timetableSourceFingerprint(problem(lessThanHours(), []))).toBe(timetableSourceFingerprint(plain));
    expect(timetableSourceFingerprint(problem(lessThanHours()))).not.toBe(timetableSourceFingerprint(plain));
  });
  it("un ancien horaire sans copie figée n'a aucune ligne bloquée ni libre", () => {
    expect(scheduleHourRows({ plan: undefined, classes, periods, entries: [], view: "class", selected: "", visibleClassIds: new Set(["p5"]) })).toEqual([]);
  });
});

describe("heures bloquées : affichage", () => {
  const input = problem([...lessThanHours(), course("d", "h3", 20)]), { entries } = solve(input), plan = timetableHourPlan(input, entries);
  const rows = (view: "class" | "teacher" | "day", selected: string, extra: { sectionScope?: string[]; visibleClassIds?: Set<string> } = {}) =>
    scheduleHourRows({ plan, classes, periods, entries, view, selected, visibleClassIds: new Set(["p5", "h3"]), ...extra });

  it("la copie figée garde seulement ce que l'horaire doit montrer", () => {
    expect(plan.blocks).toEqual([{ id: "reunion", label: "Réunion des enseignants", days: ["friday"], ranges: meeting.ranges }, { id: "sport", label: "Sport commun", section: "Primaire", days: ["wednesday"], ranges: sport.ranges }]);
    expect(JSON.stringify(plan)).not.toContain("updatedBy");
  });
  it("une classe voit ses heures bloquées et ses heures libres seulement", () => {
    expect(rows("class", "p5").filter((item) => item.kind === "blocked").map((item) => `${item.dayOfWeek} ${item.startTime} ${item.label}`)).toEqual(["wednesday 10:20 Sport commun", "wednesday 11:10 Sport commun", "friday 11:10 Réunion des enseignants"]);
    expect(rows("class", "p5").filter((item) => item.kind === "free")).toHaveLength(3);
    expect(rows("class", "h3").map((item) => item.label)).not.toContain("Sport commun");
  });
  it("un enseignant voit les heures bloquées de ses classes, jamais les heures libres", () => {
    expect(rows("teacher", "t-d").map((item) => item.label)).toEqual(["Réunion des enseignants"]);
    expect(rows("teacher", "t-a").map((item) => item.label)).toEqual(["Sport commun", "Sport commun", "Réunion des enseignants"]);
  });
  it("un Préfet d'une seule section ne voit ni les blocages ni les heures libres d'une autre", () => {
    const limited = rows("class", "", { sectionScope: ["Secondaire"], visibleClassIds: new Set(["h3"]) });
    expect(limited.map((item) => item.label)).not.toContain("Sport commun");
    expect(limited.filter((item) => item.kind === "free").every((item) => item.classLabel === "3ème Humanité")).toBe(true);
  });
  it("écrit les jours et les heures simplement", () => {
    expect(daysLabel(days)).toBe("Lundi à vendredi");
    expect(daysLabel(["friday", "monday"])).toBe("Lundi, vendredi");
    expect(daysLabel(["wednesday"])).toBe("Mercredi");
    expect(rangesLabel(sport.ranges).replace(/\u00a0/g, " ")).toBe("10 h 20 – 12 h 00");
  });
  it("propose les heures des périodes de la section, et garde celles déjà choisies", () => {
    const own = periods.map((item) => item.id === "h5" ? { ...item, targetPairs: ["h3|monday"] } : item);
    expect(selectableRanges({ periods: own, classes, section: "Primaire", kept: [] }).map((item) => item.startTime)).toEqual(["07:30", "08:20", "09:10", "10:00", "10:20"]);
    expect(selectableRanges({ periods: own, classes, section: "Primaire", kept: [{ startTime: "12:00", endTime: "12:50" }] }).at(-1)).toMatchObject({ startTime: "12:00", rest: false });
  });
});
