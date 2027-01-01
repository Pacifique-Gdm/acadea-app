// Écoles fictives et contrôle indépendant pour les essais de génération (Pacifique, 01/01/2027). Jamais importé par l'application.
import type { ScheduleProblem } from "./scheduleValidation";
import type { PedagogicalAssignment, SchedulePeriod, StudyClass, StudyDay, TeacherAvailability, TimetableEntry } from "./studyTypes";

export const scope = { schoolId: "s", schoolYearId: "y" }, audit = { createdAt: "n", updatedAt: "n", createdBy: "u" };
export const WEEK: StudyDay[] = ["monday", "tuesday", "wednesday", "thursday", "friday"], SIX_DAYS: StudyDay[] = [...WEEK, "saturday"];
const at = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** Une vacation : des heures de 50 minutes, une récréation de 20 minutes après `before` heures. */
export function halfDay(vacation: "morning" | "afternoon", dayScope: "weekdays" | "saturday", before: number, after: number): SchedulePeriod[] {
  let time = vacation === "morning" ? 450 : 780, order = 1;
  const add = (type: SchedulePeriod["type"], length: number): SchedulePeriod => {
    const item = { ...scope, ...audit, id: `${vacation}-${dayScope}-${order}`, label: type === "course" ? `Heure ${order}` : "Récréation", type, order, vacation, dayScope, active: true, startTime: at(time), endTime: at(time + length) };
    time += length; order += 1;
    return item;
  };
  return [...Array.from({ length: before }, () => add("course", 50)), ...(after ? [add("recess", 20)] : []), ...Array.from({ length: after }, () => add("course", 50))];
}
export const fullWeekPeriods = () => [...halfDay("morning", "weekdays", 3, 3), ...halfDay("morning", "saturday", 2, 2), ...halfDay("afternoon", "weekdays", 3, 3), ...halfDay("afternoon", "saturday", 2, 2)];

export const schoolClass = (id: string, section: StudyClass["section"], extra: Partial<StudyClass> = {}): StudyClass => ({ ...scope, id, name: id, section, active: true, vacation: "morning", saturdayVacation: "morning", saturdayEnabled: false, ...extra });
export const course = (id: string, classId: string, teacherId: string, weeklyPeriods: number, blocks?: number[]): PedagogicalAssignment => ({ ...scope, ...audit, updatedBy: "u", id, classId, teacherId, subjectId: `m-${id}`, weeklyPeriods, active: true, ...(blocks ? { sessionPattern: { mode: "blocks" as const, blocks } } : {}) });
export const availability = (teacherId: string, dayOfWeek: StudyDay, status: TeacherAvailability["status"], startTime?: string, endTime?: string): TeacherAvailability => ({ ...scope, ...audit, id: `${teacherId}-${dayOfWeek}-${status}-${startTime ?? ""}`, teacherId, dayOfWeek, status, startTime, endTime, active: true });
export const problemOf = (classes: StudyClass[], assignments: PedagogicalAssignment[], extra: Partial<ScheduleProblem> = {}): ScheduleProblem => ({ ...scope, classes, assignments, availabilities: [], periods: fullWeekPeriods(), days: SIX_DAYS, maxSameAssignmentPeriodsPerDay: 2, ...extra });

/**
 * École réaliste : Maternelle et Primaire (un titulaire par classe), CTEB et Humanités (enseignants partagés, blocs, samedi, après-midi).
 * `copies` multiplie les classes : 1 = 14 classes.
 */
export function realisticSchool(copies = 1): ScheduleProblem {
  const classes: StudyClass[] = [], assignments: PedagogicalAssignment[] = [], availabilities: TeacherAvailability[] = [];
  const SUBJECTS: Array<[string, number, number[]?]> = [["math", 5, [2, 2, 1]], ["francais", 5], ["anglais", 3], ["physique", 3, [2, 1]], ["chimie", 2, [2]], ["biologie", 2], ["histoire", 2], ["geographie", 2], ["informatique", 2, [2]], ["sport", 1], ["religion", 1]];
  for (let copy = 0; copy < copies; copy += 1) {
    for (const [name, section, hours] of [["Mat-1", "Maternelle", 20], ["Mat-2", "Maternelle", 20], ...[1, 2, 3, 4, 5, 6].map((level) => [`Pri-${level}`, "Primaire", 28])] as Array<[string, StudyClass["section"], number]>) {
      const id = `${name}-${copy}`;
      classes.push(schoolClass(id, section));
      for (let left = hours, index = 0; left > 0; index += 1) { const count = Math.min(left, 7); assignments.push(course(`${id}-${index}`, id, `titulaire-${id}`, count)); left -= count; }
    }
    const upper = [["7e", "CTEB", {}], ["8e", "CTEB", {}], ["1H", "Secondaire", { saturdayEnabled: true }], ["2H", "Secondaire", { saturdayEnabled: true }], ["3H", "Secondaire", { vacation: "afternoon", saturdayVacation: "afternoon" }], ["4H", "Secondaire", { vacation: "afternoon", saturdayVacation: "afternoon", saturdayEnabled: true }]] as Array<[string, StudyClass["section"], Partial<StudyClass>]>;
    upper.forEach(([name, section, extra], classIndex) => {
      const id = `${name}-${copy}`;
      classes.push(schoolClass(id, section, extra));
      // Un enseignant suit trois classes : il passe du CTEB aux Humanités, et du matin à l'après-midi.
      for (const [subject, hours, blocks] of SUBJECTS) assignments.push(course(`${id}-${subject}`, id, `prof-${subject}-${copy}-${classIndex % 2}`, hours, blocks));
    });
    for (const half of [0, 1]) {
      availabilities.push(availability(`prof-math-${copy}-${half}`, "wednesday", "rest"), availability(`prof-francais-${copy}-${half}`, "friday", "unavailable", "07:30", "10:00"),
        availability(`prof-anglais-${copy}-${half}`, "monday", "available", "08:20", "18:30"), availability(`prof-sport-${copy}-${half}`, "tuesday", "rest"));
    }
  }
  return problemOf(classes, assignments, { availabilities });
}

/** Contrôle écrit à part, sans rien reprendre du générateur ni de « Vérifier ». Une phrase par faute trouvée. */
export function faultsOf(problem: ScheduleProblem, entries: readonly TimetableEntry[]): string[] {
  const faults: string[] = [], periods = new Map(problem.periods.map((item) => [item.id, item])), classes = new Map(problem.classes!.map((item) => [item.id, item]));
  const meets = (a: { startTime: string; endTime: string }, b: { startTime: string; endTime: string }) => minutesOf(a.startTime) < minutesOf(b.endTime) && minutesOf(b.startTime) < minutesOf(a.endTime);
  const byDay = new Map<string, TimetableEntry[]>();
  for (const entry of entries) {
    const period = periods.get(entry.periodId)!, group = classes.get(entry.classId)!, saturday = entry.dayOfWeek === "saturday", where = `${entry.assignmentId} ${entry.dayOfWeek} ${entry.periodId}`;
    if (!period || period.type !== "course") { faults.push(`récréation : ${where}`); continue; }
    if (!problem.days!.includes(entry.dayOfWeek)) faults.push(`jour sans école : ${where}`);
    const wanted = group.dayVacations?.[entry.dayOfWeek] ?? (saturday ? group.saturdayEnabled === false ? "none" : group.saturdayVacation ?? group.vacation : group.vacation);
    if (wanted === "none") faults.push(`classe sans cours ce jour : ${where}`);
    else if (wanted !== "full" && period.vacation !== wanted) faults.push(`mauvaise vacation : ${where}`);
    if ((period.dayScope === "saturday") !== saturday) faults.push(`heures d'un autre jour : ${where}`);
    for (const rule of problem.availabilities.filter((item) => item.teacherId === entry.teacherId && item.dayOfWeek === entry.dayOfWeek && item.active)) {
      const range = { startTime: rule.startTime ?? "00:00", endTime: rule.endTime ?? "23:59" };
      if (rule.status === "rest" || rule.status === "unavailable" && meets(range, period)) faults.push(`enseignant absent : ${where}`);
      if (rule.status === "available" && (minutesOf(period.startTime) < minutesOf(range.startTime) || minutesOf(period.endTime) > minutesOf(range.endTime))) faults.push(`hors disponibilité : ${where}`);
    }
    for (const block of problem.blocks ?? []) if (block.days.includes(entry.dayOfWeek) && (!block.section || block.section === group.section) && (!block.vacation || block.vacation === period.vacation) && block.ranges.some((range) => meets(range, period))) faults.push(`heure réservée : ${where}`);
    for (const other of byDay.get(entry.dayOfWeek) ?? []) if (meets(period, periods.get(other.periodId)!)) {
      if (other.teacherId === entry.teacherId) faults.push(`enseignant à deux endroits : ${where} / ${other.assignmentId}`);
      if (other.classId === entry.classId) faults.push(`classe avec deux cours : ${where} / ${other.assignmentId}`);
    }
    byDay.set(entry.dayOfWeek, [...(byDay.get(entry.dayOfWeek) ?? []), entry]);
  }
  for (const item of problem.assignments.filter((assignment) => assignment.active)) {
    const mine = entries.filter((entry) => entry.assignmentId === item.id);
    if (mine.length !== item.weeklyPeriods) faults.push(`volume : ${item.id} ${mine.length}/${item.weeklyPeriods}`);
    if (item.sessionPattern?.mode !== "blocks") continue;
    const blocks = [...new Set(mine.map((entry) => entry.blockId))].map((id) => mine.filter((entry) => entry.blockId === id));
    if (JSON.stringify(blocks.map((block) => block.length).sort()) !== JSON.stringify([...item.sessionPattern.blocks].sort())) faults.push(`blocs : ${item.id}`);
    for (const block of blocks) {
      const hours = block.map((entry) => periods.get(entry.periodId)!).sort((a, b) => minutesOf(a.startTime) - minutesOf(b.startTime));
      if (new Set(block.map((entry) => entry.dayOfWeek)).size !== 1 || new Set(hours.map((hour) => hour.vacation)).size !== 1) faults.push(`bloc sur deux jours ou deux vacations : ${item.id}`);
      hours.slice(1).forEach((hour, index) => {
        const gap = problem.periods.filter((other) => other.type !== "course" && other.vacation === hour.vacation && other.dayScope === hour.dayScope && minutesOf(other.startTime) >= minutesOf(hours[index].endTime) && minutesOf(other.endTime) <= minutesOf(hour.startTime));
        if (hour.startTime !== hours[index].endTime) faults.push(gap.length ? `bloc coupé par la récréation : ${item.id}` : `bloc avec un trou : ${item.id}`);
      });
    }
  }
  return faults;
}
