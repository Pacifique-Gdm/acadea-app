import type { SchoolSection } from "../../types";
import { blockConcernsClass, FREE_HOUR_LABEL, parseFreeHour } from "./blockedHours";
import { baseStudyClassId, classOptionId, normalizedAssignmentScope } from "./studyCourseGroups";
import { schedulePeriodLabel } from "./studySchedule";
import { operationalClassLabel } from "./studyScope";
import type { SchedulePeriod, StudyClass, StudyDay, TimetableEntry, TimetableHourPlan } from "./studyTypes";

/** Ligne sans cours de l'horaire généré : heure réservée (jaune rayé) ou heure libre (bleu). */
export interface ScheduleHourRow {
  kind: "blocked" | "free";
  dayOfWeek: StudyDay;
  startTime: string;
  endTime: string;
  periodLabel: string;
  classLabel: string;
  label: string;
}

const DAY_ORDER: Record<string, number> = { monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6, sunday: 7 };
export function compareScheduleHours(left: { dayOfWeek: string; startTime?: string }, right: { dayOfWeek: string; startTime?: string }) {
  return (DAY_ORDER[left.dayOfWeek] ?? 9) - (DAY_ORDER[right.dayOfWeek] ?? 9) || (left.startTime ?? "99:99").localeCompare(right.startTime ?? "99:99");
}

function sameStudents(left: StudyClass, right: StudyClass) {
  const leftOption = classOptionId(left), rightOption = classOptionId(right);
  return left.id === right.id || (baseStudyClassId(left) === baseStudyClassId(right) && (!leftOption || !rightOption || leftOption === rightOption));
}

/** Lignes réservées et libres d'un horaire, selon le filtre de l'écran. Ancien horaire (sans copie figée) : aucune. */
export function scheduleHourRows(input: {
  plan: TimetableHourPlan | undefined;
  timetableSection?: SchoolSection;
  classes: readonly StudyClass[];
  periods: SchedulePeriod[];
  entries: readonly TimetableEntry[];
  view: "class" | "teacher" | "day";
  selected: string;
  /** Sections du compte ; vide = toute l'école. */
  sectionScope?: readonly string[];
  visibleClassIds: ReadonlySet<string>;
}): ScheduleHourRow[] {
  const { plan, classes, view, selected } = input;
  if (!plan) return [];
  const limited = Boolean(input.sectionScope?.length);
  const byId = new Map(classes.map((item) => [item.id, item]));
  const chosenClass = view === "class" && selected ? byId.get(selected) : undefined;
  const teacherClasses = view === "teacher" && selected ? classes.filter((item) => input.entries.some((entry) => {
    if (entry.teacherId !== selected) return false;
    const scope = normalizedAssignmentScope(entry, classes), option = classOptionId(item);
    return baseStudyClassId(item) === scope.baseClassId && (!scope.optionIds?.length || !option || scope.optionIds.includes(option));
  })) : undefined;
  const concerned = chosenClass ? [chosenClass] : teacherClasses;
  const blocked = plan.blocks
    .filter((block) => !limited || !block.section || input.sectionScope!.includes(block.section))
    .flatMap((block) => block.days
      .filter((day) => (view !== "day" || !selected || day === selected) && (!concerned || concerned.some((item) => blockConcernsClass(block, item, day))))
      .flatMap((day) => block.ranges.map((range): ScheduleHourRow => {
        const section = block.section ?? input.timetableSection;
        return { kind: "blocked", dayOfWeek: day, startTime: range.startTime, endTime: range.endTime, periodLabel: `${range.startTime} – ${range.endTime}`,
          classLabel: chosenClass ? operationalClassLabel(chosenClass) : section ? `Section ${section}` : "Toute l’école", label: block.label };
      })));
  const free = view === "teacher" ? [] : plan.free.flatMap((key): ScheduleHourRow[] => {
    const hour = parseFreeHour(key), schoolClass = hour && byId.get(hour.classId), period = hour && input.periods.find((item) => item.id === hour.periodId);
    if (!hour || !schoolClass || !period || limited && !input.visibleClassIds.has(schoolClass.id)) return [];
    if (chosenClass && !sameStudents(chosenClass, schoolClass) || view === "day" && selected && hour.dayOfWeek !== selected) return [];
    return [{ kind: "free", dayOfWeek: hour.dayOfWeek, startTime: period.startTime, endTime: period.endTime, periodLabel: schedulePeriodLabel(period.id, input.periods), classLabel: operationalClassLabel(schoolClass), label: FREE_HOUR_LABEL }];
  });
  return [...blocked, ...free].sort((left, right) => compareScheduleHours(left, right) || left.classLabel.localeCompare(right.classLabel, "fr", { numeric: true }) || left.label.localeCompare(right.label, "fr"));
}
