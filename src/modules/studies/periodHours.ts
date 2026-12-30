import { activePublishedTimetables, groupMembers, timetableSection } from "./sectionTimetable";
import { STUDY_DAYS } from "./studySchedule";
import { periodAppliesToClass, studyClassSection } from "./studyScope";
import type { SchoolSection } from "../../types";
import type { PeriodHours, SchedulePeriod, StudyClass, Timetable } from "./studyTypes";

/**
 * Changer l'heure d'une période déjà utilisée (F3, 26/12/2026). Un changement d'heure ne modifie JAMAIS un horaire publié.
 * - `startTime` / `endTime` : toujours l'heure EN VIGUEUR. Présences, rappels, limites de retard, horaire publié la lisent sans rien savoir du reste.
 * - `nextHours` : la nouvelle heure, en attente. Seul le prochain horaire (génération, contrôles, brouillon, validé) la lit.
 * - À la publication de cet horaire, `nextHours` devient l'heure en vigueur ; l'ancienne est gardée dans `publishedHours`
 *   pour chaque horaire publié avant, qui s'affiche donc toujours comme avant.
 * Sans changement d'heure, `nextHours` et `publishedHours` sont absents : rien ne change.
 */
type Published = Pick<Timetable, "id" | "status" | "activePublished" | "sectionId" | "sectionGroup" | "version">;

const withHours = <T extends SchedulePeriod>(period: T, hours: PeriodHours | undefined): T => hours ? { ...period, startTime: hours.startTime, endTime: hours.endTime } : period;

/** Heure du prochain horaire : la nouvelle si elle attend, sinon celle en vigueur. */
export function plannedPeriod<T extends SchedulePeriod>(period: T): T {
  if (!period.nextHours) return period;
  const planned = withHours(period, period.nextHours);
  delete planned.nextHours;
  return planned;
}

/** Sections des classes que cette période concerne. */
function periodSections(period: SchedulePeriod, classes: readonly StudyClass[]) {
  return new Set(classes.filter((item) => item.active !== false && STUDY_DAYS.some((day) => periodAppliesToClass(period, item, day))).map((item) => studyClassSection(item)));
}

/** La nouvelle heure attend-elle CET horaire ? `sections` vide = horaire de toute l'école. */
export function awaitsTimetable(period: SchedulePeriod, classes: readonly StudyClass[], sections: readonly SchoolSection[]) {
  if (!period.nextHours) return false;
  return !sections.length || [...periodSections(period, classes)].some((section) => Boolean(section && sections.includes(section)));
}

/** Périodes à utiliser pour préparer l'horaire de ces sections ; celles des autres sections gardent l'heure en vigueur. */
export function periodsForDraft(periods: SchedulePeriod[], classes: readonly StudyClass[], sections: readonly SchoolSection[]): SchedulePeriod[] {
  return periods.some((item) => item.nextHours) ? periods.map((item) => awaitsTimetable(item, classes, sections) ? plannedPeriod(item) : item) : periods;
}

/** Périodes à afficher (écran, PDF) pour cet horaire : les heures qu'il a, ou qu'il avait, à lui. */
export function periodsForTimetable(periods: SchedulePeriod[], timetable: (Pick<Timetable, "id" | "status"> & { memberIds?: string[] }) | undefined): SchedulePeriod[] {
  if (!timetable || !periods.some((item) => item.nextHours || item.publishedHours)) return periods;
  if (timetable.status !== "PUBLISHED") return periods.map(plannedPeriod);
  const ids = timetable.memberIds ?? [timetable.id];
  return periods.map((item) => withHours(item, ids.map((id) => item.publishedHours?.[id]).find(Boolean)));
}

/** Horaires publiés actifs qui donnent leurs cours aux classes de cette période. CTEB + Secondaire de la même version = un seul. */
export function periodPublications(period: SchedulePeriod, classes: readonly StudyClass[], timetables: readonly Published[]) {
  const active = activePublishedTimetables(timetables);
  const found = new Map<string, Published[]>();
  for (const section of periodSections(period, classes)) {
    const own = active.find((item) => timetableSection(item) === section) ?? active.find((item) => !timetableSection(item));
    if (!own) continue;
    const key = groupMembers(active, own)[0]?.id ?? own.id;
    if (!(found.get(key) ?? []).includes(own)) found.set(key, [...(found.get(key) ?? []), own]);
  }
  return [...found.values()];
}

/** Ancienne heure gardée pour chaque horaire déjà publié ; une heure déjà gardée n'est jamais remplacée. */
export function keepPublishedHours(period: SchedulePeriod, timetables: readonly Pick<Timetable, "id" | "status">[]): Record<string, PeriodHours> | undefined {
  const kept = { ...period.publishedHours };
  for (const item of timetables) if (item.status === "PUBLISHED") kept[item.id] ??= { startTime: period.startTime, endTime: period.endTime };
  return Object.keys(kept).length ? kept : undefined;
}

/** À la publication : la nouvelle heure devient l'heure en vigueur, l'ancienne reste aux horaires publiés avant. */
export function applyNextHours(period: SchedulePeriod, timetables: readonly Pick<Timetable, "id" | "status">[]): SchedulePeriod {
  const publishedHours = keepPublishedHours(period, timetables);
  return { ...plannedPeriod(period), ...(publishedHours ? { publishedHours } : {}) };
}

/**
 * F1 : heures d'un jour passé, avant un changement d'horaire. `onDay` : horaires en place ce jour-là. Une période suit l'horaire de SES
 * classes : l'ancienne heure ne revient que si cet horaire a été remplacé depuis.
 */
export function periodsOnDay(periods: SchedulePeriod[], classes: readonly StudyClass[], onDay: readonly Published[], replacedIds: ReadonlySet<string>): SchedulePeriod[] {
  const active = onDay.map((item) => ({ ...item, status: "PUBLISHED" as const, activePublished: true }));
  return periods.map((period) => withHours(period, periodPublications(period, classes, active).flat().filter((item) => replacedIds.has(item.id)).map((item) => period.publishedHours?.[item.id]).find(Boolean)));
}
