import type { SchoolSection } from "../../types";
import { countLabel } from "../../utils/plural";
import { groupHours, hourIsBlockedForAssignment, studentGroups, type StudentGroup } from "./blockedHours";
import type { ScheduleProblem } from "./scheduleValidation";
import { assignmentsShareStudents } from "./studyCourseGroups";
import { getActiveCoursePeriods, overlaps, STUDY_DAYS, studyDayLabel, teacherAvailableAt } from "./studySchedule";
import { periodAppliesToAssignment, studyClassSection } from "./studyScope";
import type { PedagogicalAssignment, StudyDay, TimetableEntry } from "./studyTypes";

/**
 * Place des heures libres (15/12/2026) : quand une classe a moins de cours que d'heures, où mettre ses heures
 * libres (étude). C'est une PRÉFÉRENCE, jamais une obligation : les disponibilités des enseignants passent
 * toujours en premier, et l'écran dit quelles heures libres ont été placées autrement.
 * Réglée pour toute l'école, modifiable par section ; sans réglage : « Laisser Acadéa choisir ».
 */
export type FreeHourPlacement = "start" | "middle" | "end" | "auto";
export interface FreeHourPlacementSetting {
  school: FreeHourPlacement;
  /** Choix propres à une section ; une section absente suit l'école. */
  sections: Partial<Record<SchoolSection, FreeHourPlacement>>;
  updatedAt?: string;
}
export const DEFAULT_FREE_HOUR_PLACEMENT: FreeHourPlacementSetting = { school: "auto", sections: {} };

export const FREE_HOUR_PLACEMENTS: ReadonlyArray<{ value: FreeHourPlacement; title: string; hint: string; preview: number[] }> = [
  { value: "start", title: "En début de journée", hint: "Les élèves commencent plus tard.", preview: [0] },
  { value: "middle", title: "Au milieu", hint: "Étude entre deux cours.", preview: [2] },
  { value: "end", title: "En fin de journée", hint: "Les élèves finissent plus tôt.", preview: [5] },
  { value: "auto", title: "Laisser Acadéa choisir", hint: "Choix normal, si vous ne réglez rien.", preview: [1, 4] },
];
export const placementTitle = (value: FreeHourPlacement) => FREE_HOUR_PLACEMENTS.find((item) => item.value === value)?.title ?? "Laisser Acadéa choisir";
export const isFreeHourPlacement = (value: unknown): value is FreeHourPlacement => FREE_HOUR_PLACEMENTS.some((item) => item.value === value);

/** Choix qui s'applique à une section : le sien s'il existe, sinon celui de l'école. */
export function placementForSection(setting: FreeHourPlacementSetting | undefined, section: SchoolSection | undefined) {
  const own = section ? setting?.sections[section] : undefined;
  return own ? { placement: own, fromSection: true } : { placement: setting?.school ?? "auto", fromSection: false };
}

/**
 * Rangs préférés pour `count` heures libres parmi `size` heures d'une journée.
 * Fin : les dernières ; début : les premières ; milieu : les plus proches du centre, jamais la première ni la dernière s'il y a le choix.
 */
export function preferredRanks(placement: FreeHourPlacement, size: number, count: number): Set<number> {
  const ranks = Array.from({ length: size }, (_, index) => index);
  if (placement === "auto" || count >= size) return new Set(ranks);
  if (placement === "start") return new Set(ranks.slice(0, count));
  if (placement === "end") return new Set(ranks.slice(size - count));
  const center = (size - 1) / 2, inner = size > 2 ? ranks.slice(1, -1) : ranks;
  const ordered = [...inner].sort((left, right) => Math.abs(left - center) - Math.abs(right - center) || left - right);
  return new Set([...ordered, ...ranks.filter((rank) => !inner.includes(rank))].slice(0, count));
}

/** Coût (0 à 0,9) d'un cours à ce rang : plus bas là où le cours doit aller, pour laisser libre la place choisie. */
function rankCost(placement: FreeHourPlacement, rank: number, size: number) {
  if (placement === "auto" || size < 2) return 0;
  const position = rank / (size - 1);
  const cost = placement === "end" ? position : placement === "start" ? 1 - position : 1 - Math.abs(position - 0.5) * 2;
  return 0.9 * cost;
}

const sectionOfAssignment = (problem: ScheduleProblem, assignment: PedagogicalAssignment) => {
  const schoolClass = (problem.classes ?? []).find((item) => item.id === assignment.classId);
  return schoolClass ? studyClassSection(schoolClass) : undefined;
};

/**
 * Coût ajouté au moteur pour chaque place essayée. Il reste sous 1 : il départage seulement des places
 * équivalentes, sans jamais passer avant les autres règles du moteur (ni avant les disponibilités).
 */
export function freeHourCost(problem: ScheduleProblem, setting: FreeHourPlacementSetting | undefined) {
  const periods = getActiveCoursePeriods(problem.periods), memo = new Map<string, string[]>();
  return (assignment: PedagogicalAssignment, day: StudyDay, periodIds: readonly string[]) => {
    const { placement } = placementForSection(setting, sectionOfAssignment(problem, assignment));
    if (placement === "auto") return 0;
    const key = `${assignment.id}|${day}`;
    let usable = memo.get(key);
    if (!usable) {
      usable = periods.filter((period) => periodAppliesToAssignment(period, assignment, problem.classes ?? [], day) && !hourIsBlockedForAssignment(problem, assignment, day, period)).map((period) => period.id);
      memo.set(key, usable);
    }
    const costs = periodIds.map((id) => rankCost(placement, Math.max(0, usable.indexOf(id)), usable.length));
    return costs.length ? costs.reduce((total, value) => total + value, 0) / costs.length : 0;
  };
}

interface DaySlots { day: StudyDay; periodIds: string[] }
/** Heures utilisables (ni réservées ni hors vacation) d'un groupe, jour par jour, dans l'ordre. */
function usableDays(problem: ScheduleProblem, group: StudentGroup): DaySlots[] {
  const hours = groupHours(problem, group);
  return (problem.days ?? STUDY_DAYS).map((day) => ({ day, periodIds: hours.filter((item) => item.day === day && !item.blocked).map((item) => item.period.id) })).filter((item) => item.periodIds.length);
}

function groupEntries(problem: ScheduleProblem, group: StudentGroup, entries: readonly TimetableEntry[]) {
  const assignments = new Map(problem.assignments.map((item) => [item.id, item]));
  return entries.filter((entry) => { const assignment = assignments.get(entry.assignmentId); return Boolean(assignment && assignmentsShareStudents(assignment, group.asAssignment, problem.classes ?? [])); });
}

function occupiedAt(problem: ScheduleProblem, own: readonly TimetableEntry[], day: StudyDay, periodId: string) {
  const period = problem.periods.find((item) => item.id === periodId);
  return own.filter((entry) => entry.dayOfWeek === day && (entry.periodId === periodId || Boolean(period && overlaps(problem.periods.find((item) => item.id === entry.periodId) ?? { startTime: "", endTime: "" }, period))));
}

export interface MisplacedFreeHour { classId: string; className: string; dayOfWeek: StudyDay; periodId: string; startTime: string; placement: FreeHourPlacement; teacherIds: string[] }

/** Heures libres qui ne sont pas à la place choisie, et les enseignants dont les disponibilités l'ont empêché. */
export function misplacedFreeHours(problem: ScheduleProblem, entries: readonly TimetableEntry[], setting: FreeHourPlacementSetting | undefined): MisplacedFreeHour[] {
  return studentGroups(problem).flatMap((group) => {
    const { placement } = placementForSection(setting, studyClassSection(group.schoolClass));
    if (placement === "auto") return [];
    const own = groupEntries(problem, group, entries);
    return usableDays(problem, group).flatMap(({ day, periodIds }) => {
      const free = periodIds.map((id, rank) => ({ id, rank })).filter(({ id }) => !occupiedAt(problem, own, day, id).length);
      if (!free.length) return [];
      const preferred = preferredRanks(placement, periodIds.length, free.length);
      const wrong = free.filter(({ rank }) => !preferred.has(rank));
      // Cours assis à la place choisie : s'ils ne pouvaient pas aller à l'heure libre, c'est la disponibilité de leur enseignant.
      const sitting = [...preferred].flatMap((rank) => occupiedAt(problem, own, day, periodIds[rank]));
      return wrong.map(({ id }): MisplacedFreeHour => {
        const period = problem.periods.find((item) => item.id === id)!;
        const teacherIds = [...new Set(sitting.filter((entry) => !teacherAvailableAt(entry.teacherId, day, period, problem.availabilities)).map((entry) => entry.teacherId))].sort();
        return { classId: group.classId, className: group.schoolClass.name, dayOfWeek: day, periodId: id, startTime: period.startTime, placement, teacherIds };
      });
    });
  }).sort((left, right) => left.className.localeCompare(right.className, "fr", { numeric: true }) || STUDY_DAYS.indexOf(left.dayOfWeek) - STUDY_DAYS.indexOf(right.dayOfWeek) || left.startTime.localeCompare(right.startTime));
}

/**
 * Après le moteur : déplace, le même jour, un cours d'une seule heure de la place choisie vers l'heure libre,
 * seulement si l'enseignant est disponible et libre, et si aucun élève n'a déjà cours. Les séances fixées
 * (mise à jour partielle) ne bougent jamais. `check` revérifie tout l'horaire : s'il refuse, rien ne change.
 */
export function improveFreeHourPlacement(problem: ScheduleProblem, entries: TimetableEntry[], setting: FreeHourPlacementSetting | undefined,
  options: { fixedIds?: ReadonlySet<string>; check: (entries: TimetableEntry[]) => boolean }): TimetableEntry[] {
  if (!setting || (setting.school === "auto" && !Object.values(setting.sections).some((value) => value && value !== "auto"))) return entries;
  const assignments = new Map(problem.assignments.map((item) => [item.id, item])), classes = problem.classes ?? [];
  let current = [...entries];
  for (let step = 0; step < 400; step += 1) {
    const move = misplacedFreeHours(problem, current, setting).flatMap((hole) => {
      const group = studentGroups(problem).find((item) => item.classId === hole.classId);
      if (!group) return [];
      const slots = usableDays(problem, group).find((item) => item.day === hole.dayOfWeek)!, own = groupEntries(problem, group, current);
      const freeCount = slots.periodIds.filter((id) => !occupiedAt(problem, own, hole.dayOfWeek, id).length).length;
      const target = problem.periods.find((item) => item.id === hole.periodId)!;
      return [...preferredRanks(hole.placement, slots.periodIds.length, freeCount)].flatMap((rank) => occupiedAt(problem, own, hole.dayOfWeek, slots.periodIds[rank]))
        .filter((entry) => {
          const assignment = assignments.get(entry.assignmentId);
          if (!assignment || entry.blockId || options.fixedIds?.has(entry.id)) return false;
          if (!periodAppliesToAssignment(target, assignment, classes, hole.dayOfWeek) || hourIsBlockedForAssignment(problem, assignment, hole.dayOfWeek, target)) return false;
          if (!teacherAvailableAt(entry.teacherId, hole.dayOfWeek, target, problem.availabilities)) return false;
          return !current.some((other) => other.id !== entry.id && other.dayOfWeek === hole.dayOfWeek && overlaps(problem.periods.find((item) => item.id === other.periodId) ?? { startTime: "", endTime: "" }, target)
            && (other.teacherId === entry.teacherId || (() => { const otherAssignment = assignments.get(other.assignmentId); return Boolean(otherAssignment && assignmentsShareStudents(otherAssignment, assignment, classes)); })()));
        }).map((entry) => ({ entry, periodId: hole.periodId }));
    })[0];
    if (!move) break;
    const before = misplacedFreeHours(problem, current, setting).length;
    const next = current.map((entry) => entry.id === move.entry.id ? { ...entry, id: `${entry.assignmentId}__${entry.dayOfWeek}__${move.periodId}`, periodId: move.periodId } : entry);
    if (misplacedFreeHours(problem, next, setting).length >= before) break;
    current = next;
  }
  return current === entries || options.check(current) ? current : entries;
}

const clock = (time: string) => time.replace(":", "\u00a0h\u00a0");

/** Message après génération (L4) : combien d'heures libres sont placées autrement, et à cause de quels enseignants. */
export function misplacedMessage(misplaced: readonly MisplacedFreeHour[], teacherName: (id: string) => string, oneClass: boolean) {
  if (!misplaced.length) return undefined;
  const teachers = [...new Set(misplaced.flatMap((item) => item.teacherIds))].map(teacherName);
  const count = countLabel(misplaced.length, "heure libre placée autrement", "heures libres placées autrement");
  const title = teachers.length ? `${count} à cause des disponibilités de ${teachers.length > 1 ? `${teachers.slice(0, -1).join(", ")} et ${teachers.at(-1)}` : teachers[0]}.` : `${count} pour que tous les cours aient une place.`;
  const choices = [...new Set(misplaced.map((item) => placementTitle(item.placement)))];
  const places = misplaced.slice(0, 6).map((item) => `${oneClass ? "" : `${item.className}, `}le ${studyDayLabel(item.dayOfWeek).toLocaleLowerCase("fr")} à ${clock(item.startTime)}`);
  const more = misplaced.length > places.length ? ` et ${countLabel(misplaced.length - places.length, "autre")}` : "";
  return { title, detail: `Vous aviez choisi ${choices.map((item) => `« ${item} »`).join(" ou ")}. ${misplaced.length > 1 ? `Ces ${misplaced.length} heures sont` : "Cette heure est"} ${places.join(", ")}${more}.` };
}

/** Détail d'une classe pour le résumé « Avant de générer » (L3, L5). */
export function classWeekDetail(problem: ScheduleProblem, classId: string) {
  const group = studentGroups(problem).find((item) => item.classId === classId);
  if (!group) return undefined;
  const hours = groupHours(problem, group), days = [...new Set(hours.map((item) => item.day))];
  const perDay = days.map((day) => hours.filter((item) => item.day === day).length);
  const blockLabels = [...new Set((problem.blocks ?? []).filter((block) => hours.some((item) => item.blocked && block.days.includes(item.day)
    && block.ranges.some((range) => overlaps(range, item.period)) && (!block.section || block.section === studyClassSection(group.schoolClass)))).map((block) => block.label.toLocaleLowerCase("fr")))];
  return { daysCount: days.length, perDay: perDay.every((value) => value === perDay[0]) ? perDay[0] : undefined, blockLabels, section: studyClassSection(group.schoolClass) };
}

