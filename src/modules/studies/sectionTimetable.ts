import type { SchoolSection } from "../../types";
import { validateTimetable, type ScheduleProblem } from "./scheduleValidation";
import { overlaps, studyDayLabel } from "./studySchedule";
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

/** Horaires en place aujourd'hui, puis à la date de chaque changement prévu. */
function publishedStages(timetables: readonly PublishedView[]) {
  const planned = scheduledTimetables(timetables);
  let published: PublishedView[] = activePublishedTimetables(timetables);
  const stages: { from?: string; published: PublishedView[] }[] = [{ published }];
  for (const from of [...new Set(planned.map((item) => item.effectiveFrom!))]) {
    const next = planned.filter((item) => item.effectiveFrom === from);
    published = [...published.filter((item) => !next.some((change) => change.replaces!.includes(item.id))), ...next];
    stages.push({ from, published });
  }
  return stages;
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
  const stages = publishedStages(input.timetables);
  const started = stages.filter((stage) => !stage.from || Boolean(input.from && stage.from <= input.from)).length - 1;
  return [...new Set(stages.slice(started).flatMap((stage) => foreign(stage.published)))];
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

/** Cours d'une autre section ; `hours` = son heure, quand son changement prévu la modifie. */
export type ForeignEntry = TimetableEntry & { hours?: { startTime: string; endTime: string } };

export interface WaitingClash { kind: "teacher" | "room"; /** Cours de l'ancien horaire qui gênerait. */ entry: TimetableEntry; startTime: string; /** Autre section. */ section?: SchoolSection }
/**
 * Annuler ou reporter un changement prévu (question de Pacifique, 29/12/2026) : l'ancien horaire reste en place plus longtemps, alors qu'une
 * autre section a pu prendre l'heure qu'il devait libérer. L'ancien horaire passe donc par le contrôle de la publication
 * (`validateSectionTimetable`), face aux seuls cours qu'il n'aurait jamais dû rencontrer. Vide = permis.
 * `until` = nouvelle date de départ (absente = annulation). Un conflit déjà là avant n'empêche rien.
 */
export function clashesWithoutChange(input: { changeId: string; timetables: readonly (PublishedView & Pick<Timetable, "changeId">)[]; entries: readonly TimetableEntry[]; classes: readonly StudyClass[]; periods: readonly SchedulePeriod[]; until?: string }): WaitingClash[] {
  const change = input.timetables.filter((item) => item.changeId === input.changeId), kept = new Set(change.flatMap((item) => item.replaces ?? [])), leaves = change[0]?.effectiveFrom;
  const others = input.timetables.filter((item) => item.changeId !== input.changeId), planned = scheduledTimetables(others);
  if (!leaves || !planned.length) return [];
  /** Cours des autres horaires en place en même temps que l'ancien, s'il part à cette date. */
  const metUntil = (date?: string) => new Set(publishedStages(others).filter((stage) => !stage.from || !date || stage.from < date)
    .flatMap((stage) => composePublishedEntries({ published: stage.published, entries: input.entries, classes: input.classes })));
  const before = metUntil(leaves), after = [...metUntil(input.until)], own = after.filter((entry) => kept.has(entry.scheduleId));
  const met = withPlannedHours(after.filter((entry) => !before.has(entry) && !kept.has(entry.scheduleId)), planned);
  if (!own.length || !met.length) return [];
  // L'ancien horaire tel qu'il est écrit : une attribution changée depuis ne doit pas cacher un enseignant pris deux fois.
  const problem: ScheduleProblem = { schoolId: own[0].schoolId, schoolYearId: own[0].schoolYearId, periods: input.periods.map((item) => ({ ...item, type: "course", active: true })),
    assignments: [...new Map(own.map((entry) => [entry.assignmentId, { ...entry, id: entry.assignmentId, weeklyPeriods: 1, active: true, createdBy: "", updatedBy: "" }])).values()],
    availabilities: otherSectionsOccupancy({ entries: met, periods: input.periods, planned }) };
  const sectionOf = classSectionResolver(input.classes), ownById = new Map(own.map((entry) => [entry.id, entry])), periodOf = new Map(input.periods.map((item) => [item.id, item]));
  return validateSectionTimetable(problem, own, met).errors.flatMap((issue): WaitingClash[] => {
    const entry = ownById.get(issue.entityId ?? ""), period = periodOf.get(issue.periodId ?? "");
    if (!entry || !period) return [];
    const other = issue.code === "ROOM_OVERLAP" ? met.find((item) => item.id === issue.metadata?.conflictingEntryId)
      : issue.code === "TEACHER_UNAVAILABLE" ? met.find((item) => problem.availabilities.some((busy) => busy.id === `autre-section__${item.id}` && busy.teacherId === entry.teacherId && busy.dayOfWeek === entry.dayOfWeek && overlaps(busy, period))) : undefined;
    return other ? [{ kind: issue.code === "ROOM_OVERLAP" ? "room" : "teacher", entry, startTime: period.startTime, section: sectionOf(other.classId) }] : [];
  });
}

/** Pourquoi le changement prévu ne peut pas être annulé ou reporté. L'autre section est nommée, jamais sa classe ni sa matière. */
export function waitingClashText(clash: WaitingClash, names: { subject?: string; className?: string; teacher?: string; room?: string }, postponed: boolean) {
  const section = clash.section ? `la section ${clash.section}` : "une autre section";
  const when = `Le ${studyDayLabel(clash.entry.dayOfWeek).toLocaleLowerCase("fr")} à ${clash.startTime.replace(":", "\u00a0h\u00a0")}`, course = `${names.subject ?? "Un cours"}${names.className ? ` en ${names.className}` : ""}`;
  const twice = clash.kind === "teacher" ? `${names.teacher ?? "l’enseignant"} aurait deux cours` : `la salle${names.room ? ` ${names.room}` : ""} serait prise deux fois`;
  return `${postponed ? "Date impossible" : "Annulation impossible"}. ${when}, ${twice}. ${course} gêne ${section}. ${postponed ? "Choisissez une date plus proche" : "Annulez d’abord l’autre changement"}.`;
}

/** Donne aux cours d'un changement prévu leur nouvelle heure. */
function withPlannedHours(entries: readonly TimetableEntry[], planned: readonly Pick<Timetable, "id" | "plannedHours">[]): ForeignEntry[] {
  const plannedHours = new Map(planned.map((item) => [item.id, item.plannedHours]));
  return entries.map((entry) => { const hours = plannedHours.get(entry.scheduleId)?.[entry.periodId]; return hours ? { ...entry, hours: { startTime: hours.startTime, endTime: hours.endTime } } : entry; });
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
  const planned = scheduledTimetables(input.timetables);
  const foreignEntries = withPlannedHours(otherSectionsPublishedEntries({ section: input.section, timetables: input.timetables, entries: input.entries, classes: input.classes, from: input.from }), planned);
  const scoped = sectionScheduleProblem(input.problem, input.section);
  const problem: T = { ...scoped, availabilities: [...scoped.availabilities, ...otherSectionsOccupancy({ entries: foreignEntries, periods: input.problem.periods, planned })] };
  return { problem, foreignEntries };
}

/** Vérification d'un horaire de section : règles habituelles + salles partagées avec les autres sections. */
export function validateSectionTimetable(problem: ScheduleProblem, entries: TimetableEntry[], foreignEntries: readonly ForeignEntry[]): ScheduleValidationReport {
  const report = validateTimetable(problem, entries);
  const periods = new Map(problem.periods.map((item) => [item.id, item]));
  const roomIssues: ScheduleValidationIssue[] = [];
  for (const entry of entries) {
    const period = periods.get(entry.periodId);
    if (!entry.roomId || !period) continue;
    const clash = foreignEntries.find((other) => { const hours = other.hours ?? periods.get(other.periodId); return other.roomId === entry.roomId && other.dayOfWeek === entry.dayOfWeek && Boolean(hours) && overlaps(period, hours!); });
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
