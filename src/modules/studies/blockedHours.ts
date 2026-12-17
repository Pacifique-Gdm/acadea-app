import type { SchoolSection } from "../../types";
import type { ScheduleProblem } from "./scheduleValidation";
import { assignmentsShareStudents, baseStudyClassId, classOptionId, normalizedAssignmentScope } from "./studyCourseGroups";
import { getActiveCoursePeriods, overlaps, STUDY_DAYS } from "./studySchedule";
import { assignmentVacationClasses, periodAppliesToClass, studyClassSection, studyDayVacation } from "./studyScope";
import type { BlockedHours, PedagogicalAssignment, SchedulePeriod, StudyClass, StudyDay, TimetableEntry, TimetableHourPlan } from "./studyTypes";

/**
 * Heures réservées (14/12/2026) : heures fixes sans cours (la récréation),
 * pour toute l'école ou une section. Même calcul à l'écran et sur le serveur.
 *
 * Sans heures réservées, `problem.blocks` est absent : rien ne change pour les horaires existants.
 */
export const FREE_HOUR_LABEL = "Heure libre (étude)";
export const BLOCKED_HOUR_LABEL = "Heure réservée";

type TimeRange = { startTime: string; endTime: string };

/** Blocages qui concernent une section : les siens et ceux de toute l'école. */
export function blocksForSection(blocks: readonly BlockedHours[] | undefined, section?: SchoolSection | readonly SchoolSection[]): BlockedHours[] {
  // Lot 4 : plusieurs sections (groupe CTEB + Secondaire) = blocages de l'école et de chacune d'elles.
  const sections = section === undefined ? [] : typeof section === "string" ? [section] : section;
  return (blocks ?? []).filter((block) => !sections.length || !block.section || sections.includes(block.section));
}

/** Ajoute les blocages au problème, seulement s'il y en a (empreinte et contrôles inchangés sinon). */
export function withBlocks<T extends ScheduleProblem>(problem: T, blocks: readonly BlockedHours[] | undefined): T {
  const rest: T = { ...problem };
  delete rest.blocks;
  return (blocks?.length ? { ...rest, blocks: [...blocks].sort((left, right) => left.id.localeCompare(right.id)) } : rest) as T;
}

/** Le blocage concerne-t-il cette classe ce jour-là (section, vacation, jour de cours) ? */
export function blockConcernsClass(block: BlockedHours, schoolClass: StudyClass, day: StudyDay) {
  if (!block.days.includes(day)) return false;
  if (block.section && studyClassSection(schoolClass) !== block.section) return false;
  const vacation = studyDayVacation(schoolClass, day);
  return vacation !== "none" && (!block.vacation || vacation === "full" || vacation === block.vacation);
}

export function hourIsBlockedForClass(blocks: readonly BlockedHours[] | undefined, schoolClass: StudyClass, day: StudyDay, period: TimeRange) {
  return Boolean(blocks?.some((block) => blockConcernsClass(block, schoolClass, day) && block.ranges.some((range) => overlaps(range, period))));
}

/** Une heure réservée pour UNE des classes du cours l'est pour le cours entier. */
export function hourIsBlockedForAssignment(problem: ScheduleProblem, assignment: PedagogicalAssignment, day: StudyDay, period: TimeRange) {
  if (!problem.blocks?.length) return false;
  return assignmentVacationClasses(assignment, problem.classes ?? []).some((item) => hourIsBlockedForClass(problem.blocks, item, day, period));
}

/** Groupe d'élèves qui suit un horaire : une classe, ou une option d'une classe à options. */
export interface StudentGroup { classId: string; schoolClass: StudyClass; assignments: PedagogicalAssignment[]; asAssignment: PedagogicalAssignment }

export function studentGroups(problem: ScheduleProblem): StudentGroup[] {
  const classes = problem.classes ?? [];
  const active = problem.assignments.filter((item) => item.active);
  const bases = [...new Set(active.map((item) => normalizedAssignmentScope(item, classes).baseClassId))].sort();
  return bases.flatMap((baseId) => {
    const ofBase = active.filter((item) => normalizedAssignmentScope(item, classes).baseClassId === baseId);
    const optionIds = [...new Set([
      ...classes.filter((item) => item.active !== false && baseStudyClassId(item) === baseId).map(classOptionId),
      ...ofBase.flatMap((item) => normalizedAssignmentScope(item, classes).optionIds ?? []),
    ].filter((id): id is string => Boolean(id)))].sort();
    const base = classes.find((item) => item.id === baseId) ?? classes.find((item) => item.id === ofBase[0].classId);
    const candidates = optionIds.length
      ? optionIds.map((optionId) => ({ optionId, schoolClass: classes.find((item) => item.active !== false && baseStudyClassId(item) === baseId && classOptionId(item) === optionId) }))
      : [{ optionId: undefined, schoolClass: base }];
    return candidates.flatMap(({ optionId, schoolClass }) => {
      if (!schoolClass) return [];
      const asAssignment = { ...ofBase[0], classId: baseId, courseScope: optionId ? "option" as const : undefined, targetOptionIds: optionId ? [optionId] : undefined };
      const assignments = ofBase.filter((item) => assignmentsShareStudents(item, asAssignment, classes));
      return assignments.length ? [{ classId: schoolClass.id, schoolClass, assignments, asAssignment }] : [];
    });
  });
}

export function groupHours(problem: ScheduleProblem, group: StudentGroup) {
  const periods = getActiveCoursePeriods(problem.periods);
  return (problem.days ?? STUDY_DAYS).flatMap((day) => periods
    .filter((period) => periodAppliesToClass(period, group.schoolClass, day))
    .map((period) => ({ day, period, blocked: hourIsBlockedForClass(problem.blocks, group.schoolClass, day, period) })));
}

export interface ClassHours {
  classId: string;
  className: string;
  /** Heures de cours de la semaine, avant les blocages. */
  total: number;
  blocked: number;
  /** Heures disponibles après les blocages. */
  available: number;
  /** Cours à placer par semaine. */
  required: number;
  /** Heures qui manquent (surcharge) ; 0 si tout tient. */
  missing: number;
  /** Heures sans cours, qui deviennent des heures libres (étude). */
  free: number;
}

/** Compte, pour chaque classe, les cours à placer et les heures qui restent après les blocages. */
export function classHours(problem: ScheduleProblem): ClassHours[] {
  return studentGroups(problem).map((group) => {
    const hours = groupHours(problem, group);
    const blocked = hours.filter((item) => item.blocked).length, available = hours.length - blocked;
    const required = group.assignments.reduce((total, item) => total + item.weeklyPeriods, 0);
    return { classId: group.classId, className: group.schoolClass.name, total: hours.length, blocked, available, required,
      missing: Math.max(0, required - available), free: Math.max(0, available - required) };
  }).sort((left, right) => left.className.localeCompare(right.className, "fr", { numeric: true }));
}

const freeHourKey = (classId: string, day: StudyDay, periodId: string) => `${classId}|${day}|${periodId}`;

export function parseFreeHour(key: string): { classId: string; dayOfWeek: StudyDay; periodId: string } | undefined {
  const [classId, dayOfWeek, periodId, extra] = key.split("|");
  return classId && periodId && extra === undefined && STUDY_DAYS.includes(dayOfWeek as StudyDay) ? { classId, dayOfWeek: dayOfWeek as StudyDay, periodId } : undefined;
}

/** Heures de la semaine où une classe n'a ni cours ni blocage : « Heure libre (étude) ». */
export function freeHours(problem: ScheduleProblem, entries: readonly TimetableEntry[]): string[] {
  const periods = new Map(problem.periods.map((item) => [item.id, item]));
  const assignments = new Map(problem.assignments.map((item) => [item.id, item]));
  return studentGroups(problem).flatMap((group) => {
    const own = entries.filter((entry) => {
      const assignment = assignments.get(entry.assignmentId);
      return Boolean(assignment && assignmentsShareStudents(assignment, group.asAssignment, problem.classes ?? []));
    });
    return groupHours(problem, group)
      .filter(({ day, period, blocked }) => !blocked && !own.some((entry) => entry.dayOfWeek === day && (entry.periodId === period.id || overlaps(periods.get(entry.periodId) ?? {}, period))))
      .map(({ day, period }) => freeHourKey(group.classId, day, period.id));
  }).sort();
}

/**
 * Copie figée avec l'horaire : ses heures réservées et ses heures libres. Changer un blocage plus tard
 * ne change donc pas un horaire déjà généré, validé ou publié.
 */
export function timetableHourPlan(problem: ScheduleProblem, entries: readonly TimetableEntry[]): TimetableHourPlan {
  return {
    blocks: (problem.blocks ?? []).map((block) => ({ id: block.id, label: block.label, days: [...block.days], ranges: block.ranges.map(({ startTime, endTime }) => ({ startTime, endTime })),
      ...(block.section ? { section: block.section } : {}), ...(block.vacation ? { vacation: block.vacation } : {}) })),
    free: freeHours(problem, entries),
  };
}

export function periodRange(period: Pick<SchedulePeriod, "startTime" | "endTime">) {
  return `${period.startTime} – ${period.endTime}`;
}
