import type { SchoolSection } from "../../types";
import { validateTimetable, type ScheduleProblem } from "./scheduleValidation";
import { overlaps } from "./studySchedule";
import { logicalStudyClasses } from "./studyCourseGroups";
import { studyClassSection } from "./studyScope";
import { blocksForSection, withBlocks } from "./blockedHours";
import type { SchedulePeriod, ScheduleValidationIssue, ScheduleValidationReport, StudyClass, TeacherAvailability, Timetable, TimetableEntry } from "./studyTypes";

/**
 * Lot R5 — horaire par section.
 *
 * Un horaire SANS `sectionId` est un horaire « toute l'école » (tous les horaires
 * existants, et ceux d'un compte qui agit pour toute l'école). Un horaire AVEC
 * `sectionId` ne concerne que les classes de cette section.
 *
 * Horaire publié visible : celui de chaque section qui a publié le sien ; pour
 * les autres sections, l'horaire publié pour toute l'école. Sans publication de
 * section, l'horaire publié pour toute l'école est rendu tel quel.
 */
export const TIMETABLE_SECTIONS: readonly SchoolSection[] = ["Maternelle", "Primaire", "CTEB", "Secondaire"];

export function timetableSection(timetable: Pick<Timetable, "sectionId"> | undefined): SchoolSection | undefined {
  const value = timetable?.sectionId;
  return value && TIMETABLE_SECTIONS.includes(value) ? value : undefined;
}

/**
 * Lot 4 (17/12/2026, décision de Pacifique) : CTEB et Secondaire ont UN SEUL horaire
 * (même Direction, mêmes enseignants). Le groupe est affiché et traité ensemble
 * (génération et vérification sur l'union de leurs classes), mais il est rangé comme
 * avant : un document `sectionId: "CTEB"` et un document `sectionId: "Secondaire"`,
 * même version, reliés par `sectionGroup`. Règles de la base et anciens horaires inchangés.
 * Seul l'horaire est concerné : droits, sections des comptes, frais… ne changent pas.
 */
export const CTEB_SECONDAIRE = "CTEB+Secondaire" as const;
export type TimetableGroup = typeof CTEB_SECONDAIRE;
/** Ce que l'écran Horaires propose : une section, ou le groupe CTEB + Secondaire. */
export type TimetableScope = SchoolSection | TimetableGroup;
const GROUP_SECTIONS: Record<TimetableGroup, readonly SchoolSection[]> = { [CTEB_SECONDAIRE]: ["CTEB", "Secondaire"] };

/** Sections couvertes par un choix de l'écran (vide = toute l'école). */
export function scopeSections(scope: TimetableScope | undefined): SchoolSection[] {
  if (!scope) return [];
  return scope === CTEB_SECONDAIRE ? [...GROUP_SECTIONS[CTEB_SECONDAIRE]] : [scope];
}

/** Choix de l'écran pour une section : CTEB et Secondaire donnent le groupe. */
export function sectionTimetableScope(section: SchoolSection): TimetableScope {
  return GROUP_SECTIONS[CTEB_SECONDAIRE].includes(section) ? CTEB_SECONDAIRE : section;
}

/** Choix proposés pour une liste de sections, dans l'ordre, sans doublon. */
export function timetableScopes(sections: readonly SchoolSection[]): TimetableScope[] {
  return [...new Set(sections.map(sectionTimetableScope))];
}

export function timetableScopeLabel(scope: TimetableScope) {
  return scope === CTEB_SECONDAIRE ? "CTEB + Secondaire" : scope;
}

/** Groupe d'un document : seulement s'il porte le lien ET une section du groupe. */
export function timetableGroup(timetable: Pick<Timetable, "sectionId" | "sectionGroup"> | undefined): TimetableGroup | undefined {
  const section = timetableSection(timetable);
  return timetable?.sectionGroup === CTEB_SECONDAIRE && section && GROUP_SECTIONS[CTEB_SECONDAIRE].includes(section) ? CTEB_SECONDAIRE : undefined;
}

/** Documents d'une même version du groupe (CTEB et Secondaire), dans l'ordre des sections. */
export function groupMembers<T extends Pick<Timetable, "id" | "sectionId" | "sectionGroup" | "version">>(timetables: readonly T[], reference: Pick<Timetable, "sectionId" | "sectionGroup" | "version">): T[] {
  const group = timetableGroup(reference);
  if (!group) return [];
  return GROUP_SECTIONS[group].flatMap((section) => timetables.filter((item) => timetableGroup(item) === group && item.version === reference.version && timetableSection(item) === section).slice(0, 1));
}

/** Même périmètre : même section, ou tous deux « toute l'école ». */
export function timetableInScope(timetable: Pick<Timetable, "sectionId">, section?: SchoolSection) {
  return (timetableSection(timetable) ?? null) === (section ?? null);
}

export function activePublishedTimetables<T extends Pick<Timetable, "status" | "activePublished">>(timetables: readonly T[]) {
  return timetables.filter((item) => item.status === "PUBLISHED" && item.activePublished === true);
}

function classSections(classes: readonly StudyClass[]) {
  // Les classes « de base » des options peuvent ne pas exister comme documents.
  const all = [...logicalStudyClasses(classes, classes).filter((item) => !classes.some((source) => source.id === item.id)), ...classes];
  return new Map(all.map((item) => [item.id, studyClassSection(item)]));
}

type SectionList = SchoolSection | readonly SchoolSection[];
const sectionList = (value: SectionList): readonly SchoolSection[] => typeof value === "string" ? [value] : value;

/** Données de l'horaire limitées aux classes (et affectations) d'une section, ou de plusieurs (groupe). */
export function sectionScheduleProblem<T extends ScheduleProblem>(problem: T, section: SectionList): T {
  const sections = sectionList(section);
  const classes = (problem.classes ?? []).filter((item) => { const value = studyClassSection(item); return Boolean(value && sections.includes(value)); });
  const classIds = new Set(classes.map((item) => item.id));
  return withBlocks({ ...problem, classes, assignments: problem.assignments.filter((item) => classIds.has(item.classId)) }, blocksForSection(problem.blocks, sections));
}

/** Section de chaque classe (classes « de base » des options comprises). */
export function classSectionResolver(classes: readonly StudyClass[]) {
  const sections = classSections(classes);
  return (classId: string) => sections.get(classId);
}

/**
 * Créneaux de l'horaire publié visible. Sans publication de section, ce sont
 * exactement les créneaux de l'horaire publié pour toute l'école (même ordre).
 */
export function composePublishedEntries<T extends Pick<TimetableEntry, "scheduleId" | "classId">>(input: {
  published: readonly Pick<Timetable, "id" | "sectionId">[];
  entries: readonly T[];
  classes: readonly StudyClass[];
}): T[] {
  const wholeSchoolIds = new Set(input.published.filter((item) => !timetableSection(item)).map((item) => item.id));
  const sectionScheduleIds = new Set(input.published.filter((item) => timetableSection(item)).map((item) => item.id));
  const ownSections = new Set(input.published.map(timetableSection).filter(Boolean));
  if (!ownSections.size) return input.entries.filter((entry) => wholeSchoolIds.has(entry.scheduleId));
  const sections = classSections(input.classes);
  return input.entries.filter((entry) => {
    if (sectionScheduleIds.has(entry.scheduleId)) return true;
    if (!wholeSchoolIds.has(entry.scheduleId)) return false;
    const section = sections.get(entry.classId);
    return !section || !ownSections.has(section);
  });
}

type PublishedView = Pick<Timetable, "id" | "sectionId" | "status" | "activePublished"> & Partial<Pick<Timetable, "changeState" | "effectiveFrom" | "replaces" | "plannedHours">>;

/** Changements prévus qui prendront la place d'un horaire publié actif, du plus proche au plus lointain. */
export function scheduledTimetables<T extends PublishedView>(timetables: readonly T[]): T[] {
  const active = new Set(activePublishedTimetables(timetables).map((item) => item.id));
  return timetables.filter((item) => item.changeState === "scheduled" && item.status === "VALID" && item.effectiveFrom && item.replaces?.some((id) => active.has(id)))
    .sort((left, right) => left.effectiveFrom!.localeCompare(right.effectiveFrom!) || left.id.localeCompare(right.id));
}

/**
 * Créneaux publiés des AUTRES sections (ce qu'une section doit respecter).
 * F1 : `from` = date de départ de l'horaire contrôlé (absente = tout de suite). Un changement prévu d'une autre section compte
 * aussi : seul, s'il commence avant ou le même jour ; avec l'horaire actuel, s'il commence après. Sans changement prévu, rien ne change.
 */
export function otherSectionsPublishedEntries<T extends Pick<TimetableEntry, "scheduleId" | "classId">>(input: {
  section: SectionList;
  timetables: readonly PublishedView[];
  entries: readonly T[];
  classes: readonly StudyClass[];
  from?: string;
}): T[] {
  const sections = classSections(input.classes);
  const foreign = (published: readonly PublishedView[]) => composePublishedEntries({ published, entries: input.entries, classes: input.classes })
    .filter((entry) => { const value = sections.get(entry.classId); return !value || !sectionList(input.section).includes(value); });
  let published: PublishedView[] = activePublishedTimetables(input.timetables);
  const planned = scheduledTimetables(input.timetables);
  if (!planned.length) return foreign(published);
  const found = new Set<T>();
  const dates = [...new Set(planned.map((item) => item.effectiveFrom!))];
  const already = dates.filter((date) => input.from && date <= input.from);
  const apply = (date: string) => { const next = planned.filter((item) => item.effectiveFrom === date); published = [...published.filter((item) => !next.some((change) => change.replaces!.includes(item.id))), ...next]; };
  already.forEach(apply);
  foreign(published).forEach((entry) => found.add(entry));
  for (const date of dates.filter((item) => !already.includes(item))) { apply(date); foreign(published).forEach((entry) => found.add(entry)); }
  return [...found];
}

/**
 * Un enseignant qui a déjà cours dans une autre section est « occupé » sur ce
 * créneau : la génération et la vérification de la section en tiennent compte.
 */
export function otherSectionsOccupancy(input: {
  entries: readonly (Pick<TimetableEntry, "id" | "teacherId" | "dayOfWeek" | "periodId" | "schoolId" | "schoolYearId"> & { scheduleId?: string })[];
  periods: readonly SchedulePeriod[];
  /** F1 : changements prévus des autres sections, avec leurs nouvelles heures. */
  planned?: readonly Pick<Timetable, "id" | "plannedHours">[];
}): TeacherAvailability[] {
  const periods = new Map(input.periods.map((item) => [item.id, item]));
  const hours = new Map((input.planned ?? []).map((item) => [item.id, item.plannedHours]));
  return input.entries.flatMap((entry) => {
    const period = hours.get(entry.scheduleId ?? "")?.[entry.periodId] ?? periods.get(entry.periodId);
    if (!period?.startTime || !period.endTime) return [];
    return [{ id: `autre-section__${entry.id}`, schoolId: entry.schoolId, schoolYearId: entry.schoolYearId, teacherId: entry.teacherId,
      dayOfWeek: entry.dayOfWeek, status: "unavailable" as const, startTime: period.startTime, endTime: period.endTime, active: true,
      createdBy: "autre-section", createdAt: "", updatedAt: "" }];
  }).sort((left, right) => left.id.localeCompare(right.id));
}

/** Problème complet d'un horaire de section : ses classes + occupation des autres sections. */
export function sectionTimetableProblem<T extends ScheduleProblem>(input: {
  problem: T;
  section: SectionList;
  timetables: readonly PublishedView[];
  entries: readonly TimetableEntry[];
  classes: readonly StudyClass[];
  from?: string;
}) {
  const foreignEntries = otherSectionsPublishedEntries({ section: input.section, timetables: input.timetables, entries: input.entries, classes: input.classes, from: input.from });
  const scoped = sectionScheduleProblem(input.problem, input.section);
  const problem: T = { ...scoped, availabilities: [...scoped.availabilities, ...otherSectionsOccupancy({ entries: foreignEntries, periods: input.problem.periods, planned: scheduledTimetables(input.timetables) })] };
  return { problem, foreignEntries };
}

/** Vérification d'un horaire de section : règles habituelles + salles partagées avec les autres sections. */
export function validateSectionTimetable(problem: ScheduleProblem, entries: TimetableEntry[], foreignEntries: readonly TimetableEntry[]): ScheduleValidationReport {
  const report = validateTimetable(problem, entries);
  const periods = new Map(problem.periods.map((item) => [item.id, item]));
  const roomIssues: ScheduleValidationIssue[] = [];
  for (const entry of entries) {
    const period = periods.get(entry.periodId);
    if (!entry.roomId || !period) continue;
    const clash = foreignEntries.find((other) => other.roomId === entry.roomId && other.dayOfWeek === entry.dayOfWeek
      && Boolean(periods.get(other.periodId)) && overlaps(period, periods.get(other.periodId)!));
    if (clash) roomIssues.push({ code: "ROOM_OVERLAP", message: "Cette salle est déjà occupée par une autre section sur ce créneau. Changez de salle ou de créneau.",
      entityId: entry.id, day: entry.dayOfWeek, periodId: entry.periodId, metadata: { conflictingEntryId: clash.id } });
  }
  if (!roomIssues.length) return report;
  return { ...report, valid: false, errors: [...report.errors, ...roomIssues] };
}

/**
 * Lot 4 : range les créneaux d'un horaire de groupe dans la section de leur classe.
 * Un créneau dont la classe n'est dans aucune section du groupe est refusé (jamais rangé au hasard).
 */
export function splitEntriesBySection<T extends Pick<TimetableEntry, "classId">>(entries: readonly T[], classes: readonly StudyClass[], sections: readonly SchoolSection[]) {
  const sectionOf = classSectionResolver(classes);
  const parts = sections.map((section) => ({ section, entries: [] as T[] }));
  for (const entry of entries) {
    const part = parts.find((item) => item.section === sectionOf(entry.classId));
    if (!part) throw new Error("Un cours de l’horaire concerne une classe hors des sections CTEB et Secondaire. Vérifiez la section de la classe.");
    part.entries.push(entry);
  }
  return parts;
}
