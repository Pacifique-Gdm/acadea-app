import type { SchoolSection } from "../../types";
import type { ScheduleProblem } from "./scheduleValidation";
import { arePeriodsPedagogicallyConsecutive, getActiveCoursePeriods, overlaps, sortTimetableEntriesForDisplay, STUDY_DAYS, studyDayLabel } from "./studySchedule";
import { assignmentsShareStudents } from "./studyCourseGroups";
import { assignmentUsesDistinctBlockDays, canonicalAssignmentBlockSizes } from "./assignmentSessionPattern";
import { classSectionResolver, validateSectionTimetable, type ForeignEntry } from "./sectionTimetable";
import { operationalClassLabel, periodAppliesToAssignment } from "./studyScope";
import { hourIsBlockedForAssignment } from "./blockedHours";
import type { PedagogicalAssignment, SchedulePeriod, ScheduleValidationIssue, ScheduleValidationReport, StudyDay, TimetableEntry } from "./studyTypes";

/**
 * Modifier un horaire déjà publié (F1, réponses de Pacifique du 26/12/2026). Même calcul à l'écran et sur le serveur.
 * Une « séance » est ce qui se déplace en une fois : une heure, ou un cours double entier. Une séance sans place est « À replacer ».
 * Les conflits viennent toujours de `validateTimetable` : aucun autre contrôle n'est écrit ici, on dit seulement son résultat en mots simples.
 */
export interface Slot { day: StudyDay; periodIds: string[] }
export interface CourseSession { id: string; assignmentId: string; size: number; /** Place dans l'horaire publié. */ origin?: Slot; /** Place dans le nouvel horaire ; absente = à replacer. */ slot?: Slot }
/** Horaire en préparation : problème limité au périmètre, et cours publiés des autres sections. */
export interface ChangeContext { problem: ScheduleProblem; foreignEntries: readonly ForeignEntry[] }

export const sameSlot = (left?: Slot, right?: Slot) => left?.day === right?.day && (left?.periodIds ?? []).join("|") === (right?.periodIds ?? []).join("|");
const nameOf = <T extends { id: string }>(items: readonly T[] | undefined, id: string, read: (item: T) => string, missing: string) => { const found = items?.find((item) => item.id === id); return found ? read(found) : missing; };
export const subjectName = (problem: ScheduleProblem, id: string) => nameOf(problem.subjects, id, (item) => item.name, "Matière");
export const className = (problem: ScheduleProblem, id: string) => nameOf(problem.classes, id, operationalClassLabel, "Classe");
export const teacherName = (problem: ScheduleProblem, id: string) => nameOf(problem.teachers, id, (item) => item.fullName, "Enseignant");
const hour = (value: string) => value.replace(":", "\u00a0h\u00a0");
/** « 07 h 30 – 08 h 20 », jamais coupé. */
export const hoursText = (startTime: string, endTime: string) => `${hour(startTime)}\u00a0–\u2060\u00a0${hour(endTime)}`;
export interface Moment { day: StudyDay; startTime: string; endTime: string }
/** « Mardi, 11 h 10 – 12 h 00 » */
export const momentText = (moment: Moment) => `${studyDayLabel(moment.day)}, ${hoursText(moment.startTime, moment.endTime)}`;
export function slotMoment(slot: Slot, periods: readonly SchedulePeriod[]): Moment {
  const own = slot.periodIds.map((id) => periods.find((item) => item.id === id));
  return { day: slot.day, startTime: own[0]?.startTime ?? "", endTime: own.at(-1)?.endTime ?? "" };
}
export const slotText = (slot: Slot, periods: readonly SchedulePeriod[]) => momentText(slotMoment(slot, periods));

const scopeKey = (item: { classId: string; subjectId: string; targetOptionIds?: string[] }) => JSON.stringify([item.classId, item.subjectId, [...(item.targetOptionIds ?? [])].sort()]);

/** Cours publiés rangés en séances (un cours double = une séance). */
function publishedSlots(entries: readonly TimetableEntry[], periods: SchedulePeriod[], blocks: boolean): Slot[] {
  const groups = new Map<string, TimetableEntry[]>();
  for (const entry of sortTimetableEntriesForDisplay([...entries], periods)) {
    const key = entry.blockId ? `bloc|${entry.blockId}` : blocks ? `jour|${entry.dayOfWeek}` : entry.id;
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }
  return [...groups.values()].map((group) => ({ day: group[0].dayOfWeek, periodIds: group.map((entry) => entry.periodId) }));
}

export interface AssignmentNotice { key: string; text: string }
/**
 * Séances du nouvel horaire : les attributions d'aujourd'hui, aux places de l'horaire publié (ou d'une ancienne version à reprendre).
 * Heure ajoutée à une attribution = séance à replacer ; heure retirée = place libérée ; enseignant remplacé = même place.
 */
export function buildSessions(problem: ScheduleProblem, published: readonly TimetableEntry[]): { sessions: CourseSession[]; notices: AssignmentNotice[] } {
  const assignments = problem.assignments.filter((item) => item.active).sort((left, right) => left.id.localeCompare(right.id));
  const known = new Set(assignments.map((item) => item.id));
  const taken = new Set<string>();
  const notices: AssignmentNotice[] = [];
  const sessions = assignments.flatMap((assignment): CourseSession[] => {
    const own = published.filter((entry) => entry.assignmentId === assignment.id);
    // Attribution refaite pour un autre enseignant : même classe, même matière, mêmes options.
    const base = own.length ? own : published.filter((entry) => !known.has(entry.assignmentId) && !taken.has(entry.id) && scopeKey(entry) === scopeKey(assignment));
    base.forEach((entry) => taken.add(entry.id));
    const blocks = assignmentUsesDistinctBlockDays(assignment);
    const slots = blocks ? publishedSlots(base, problem.periods, true) : sortTimetableEntriesForDisplay([...base], problem.periods).map((entry) => ({ day: entry.dayOfWeek, periodIds: [entry.periodId] }));
    const used = new Set<number>();
    const label = `${subjectName(problem, assignment.subjectId)} en ${className(problem, assignment.classId)}`;
    const before = base.length, after = assignment.weeklyPeriods, hours = (value: number) => `${value} heure${value > 1 ? "s" : ""}`;
    if (before !== after) notices.push({ key: assignment.id, text: before === 0 ? `Nouvelle attribution : ${label}, ${hours(after)} à placer.`
      : after > before ? `L’attribution de ${label} est passée de ${before} à ${hours(after)} : ${after - before > 1 ? `${hours(after - before)} sont` : "1 heure est"} à placer.`
        : `L’attribution de ${label} est passée de ${before} à ${hours(after)} : ${before - after > 1 ? `${hours(before - after)} sont retirées` : "1 heure est retirée"}.` });
    const previousTeacher = base.find((entry) => entry.teacherId !== assignment.teacherId)?.teacherId;
    if (previousTeacher) notices.push({ key: `${assignment.id}|enseignant`, text: `${label} : ${teacherName(problem, assignment.teacherId)} remplace ${nameOf(problem.teachers, previousTeacher, (item) => item.fullName, "l’enseignant d’avant")}.` });
    return canonicalAssignmentBlockSizes(assignment).map((size, index) => {
      const place = slots.findIndex((slot, position) => !used.has(position) && slot.periodIds.length === size);
      if (place >= 0) used.add(place);
      const origin = place >= 0 ? slots[place] : undefined;
      return { id: `${assignment.id}__${index}`, assignmentId: assignment.id, size, ...(origin ? { origin, slot: origin } : {}) };
    });
  });
  const removed = new Map<string, TimetableEntry[]>();
  for (const entry of published) if (!known.has(entry.assignmentId) && !taken.has(entry.id)) removed.set(scopeKey(entry), [...(removed.get(scopeKey(entry)) ?? []), entry]);
  for (const [key, entries] of removed) notices.push({ key, text: `${subjectName(problem, entries[0].subjectId)} en ${className(problem, entries[0].classId)} n’a plus d’attribution : ce cours est retiré.` });
  return { sessions, notices };
}

const entryId = (session: CourseSession, index: number) => `${session.id}__h${index}`;
const sessionOfEntry = (id: string) => id.replace(/__h\d+$/, "");

/** Cours du nouvel horaire, dans la forme enregistrée. `finalIds` : identifiants définitifs (seulement quand rien ne se chevauche). */
export function sessionEntries(problem: ScheduleProblem, sessions: readonly CourseSession[], finalIds = false): TimetableEntry[] {
  const assignments = new Map(problem.assignments.map((item) => [item.id, item]));
  const blockIndex = new Map<string, number>();
  return sessions.flatMap((session): TimetableEntry[] => {
    const assignment = assignments.get(session.assignmentId);
    if (!assignment || !session.slot) return [];
    const index = blockIndex.get(assignment.id) ?? 0;
    blockIndex.set(assignment.id, index + 1);
    return session.slot.periodIds.map((periodId, position) => ({
      id: finalIds ? `${assignment.id}__${session.slot!.day}__${periodId}` : entryId(session, position), scheduleId: "pending",
      schoolId: problem.schoolId, schoolYearId: problem.schoolYearId, classId: assignment.classId, teacherId: assignment.teacherId, subjectId: assignment.subjectId, assignmentId: assignment.id,
      ...(assignment.courseScope ? { courseScope: assignment.courseScope, targetOptionIds: assignment.targetOptionIds ?? [], ...(assignment.studentGroupKey ? { studentGroupKey: assignment.studentGroupKey } : {}) } : {}),
      dayOfWeek: session.slot!.day, periodId, roomId: assignment.preferredRoomId ?? null,
      ...(assignmentUsesDistinctBlockDays(assignment) ? { blockId: `${assignment.id}__block_${index}` } : {}), createdAt: "", updatedAt: "",
    }));
  });
}

export const checkChange = (context: ChangeContext, sessions: readonly CourseSession[]): ScheduleValidationReport => validateSectionTimetable(context.problem, sessionEntries(context.problem, sessions), context.foreignEntries);
export const sessionsToPlace = (sessions: readonly CourseSession[]) => sessions.filter((item) => !item.slot);
export const hoursToPlace = (sessions: readonly CourseSession[]) => sessionsToPlace(sessions).reduce((total, item) => total + item.size, 0);
export const changedSessions = (sessions: readonly CourseSession[]) => sessions.filter((item) => item.origin ? !sameSlot(item.origin, item.slot) : Boolean(item.slot));
export const placeSession = (sessions: readonly CourseSession[], id: string, slot?: Slot): CourseSession[] => sessions.map((item) => { if (item.id !== id) return item; const { slot: _old, ...rest } = item; void _old; return slot ? { ...rest, slot } : rest; });

export interface ConflictReason { label: string; /** Phrase de l'étape « Conflits ». */ text: string; /** Phrase courte, sous une place. */ short: string }
export interface ChangeConflict { session: CourseSession; reasons: ConflictReason[] }

/** Dit un problème trouvé par le contrôle, du point de vue d'une séance. */
function reasonOf(context: ChangeContext, issue: ScheduleValidationIssue, session: CourseSession, other?: CourseSession): ConflictReason {
  const { problem } = context, assignment = problem.assignments.find((item) => item.id === session.assignmentId);
  const course = other && problem.assignments.find((item) => item.id === other.assignmentId);
  const reason = (label: string, text: string, short = text): ConflictReason => ({ label, text, short });
  const otherCourse = course ? `${subjectName(problem, course.subjectId)} en ${className(problem, course.classId)}` : "un autre cours";
  switch (issue.code) {
    case "TEACHER_OVERLAP": return reason("Enseignant pris deux fois", `À cette heure, l’enseignant a déjà ${otherCourse}.`, course ? `L’enseignant a déjà un cours en ${className(problem, course.classId)}.` : "L’enseignant a déjà un cours.");
    case "CLASS_OVERLAP": return reason("Classe prise deux fois", `À cette heure, la classe a déjà ${course ? `${subjectName(problem, course.subjectId)} avec ${teacherName(problem, course.teacherId)}` : "un cours"}.`, `La classe a déjà ${course ? subjectName(problem, course.subjectId) : "un cours"}.`);
    case "ROOM_OVERLAP": return other ? reason("Salle prise deux fois", `À cette heure, la salle est déjà prise par ${otherCourse}.`, "La salle est déjà prise.")
      : reason("Salle prise deux fois", "À cette heure, la salle est déjà prise par une autre section.", "La salle est déjà prise par une autre section.");
    case "TEACHER_UNAVAILABLE": {
      const section = foreignSection(context, session, issue);
      return section !== undefined ? reason("Déjà pris dans une autre section", `À cette heure, l’enseignant a déjà un cours dans ${section ? `la section ${section}` : "une autre section"}.`, `L’enseignant a déjà un cours dans ${section ? `la section ${section}` : "une autre section"}.`)
        : reason("Enseignant indisponible", `${teacherName(problem, assignment?.teacherId ?? "")} est indisponible à cette heure, chaque semaine.`, "L’enseignant est indisponible.");
    }
    case "REST_DAY": return reason("Jour de repos", `${studyDayLabel(issue.day ?? "")} est le jour de repos de ${teacherName(problem, assignment?.teacherId ?? "")}.`, "C’est le jour de repos de l’enseignant.");
    case "BLOCKED_HOUR": return reason("Heure réservée", "Cette heure est réservée : aucun cours ne peut y être placé.");
    case "CLASS_VACATION": case "NON_SCHOOL_DAY": return reason("Heure sans cours", "La classe n’a pas cours à cette heure.");
    case "NON_TEACHING_PERIOD": case "INVALID_TIME": return reason("Heure supprimée", "Cette heure n’existe plus dans les périodes de cours.");
    case "INVALID_ROOM": return reason("Salle indisponible", "La salle de ce cours n’est plus active. Changez-la dans l’attribution.");
    case "DAILY_ASSIGNMENT_LIMIT": return reason("Trop d’heures le même jour", "Ce cours a déjà deux heures ce jour-là.");
    case "SESSION_PATTERN_BROKEN": case "DOUBLE_PERIOD_BROKEN": return reason("Cours double à revoir", "Un cours double reste ensemble, et ses séances sont sur des jours différents.");
    case "WEEKLY_VOLUME_MISMATCH": return reason("Attribution à revoir", "Les séances de ce cours ne font pas son nombre d’heures par semaine. Corrigez l’attribution dans « Enseignants », puis revenez ici.");
    default: return reason("Attribution à revoir", "L’attribution de ce cours n’est plus correcte. Corrigez-la dans « Enseignants », puis revenez ici.");
  }
}

/** Section où l'enseignant a déjà cours : son nom seulement, jamais la classe ni la matière. undefined = ce n'est pas une autre section. */
function foreignSection({ problem, foreignEntries }: ChangeContext, session: CourseSession, issue: ScheduleValidationIssue): SchoolSection | "" | undefined {
  const assignment = problem.assignments.find((item) => item.id === session.assignmentId), period = problem.periods.find((item) => item.id === issue.periodId);
  const busy = period && problem.availabilities.find((item) => item.id.startsWith("autre-section__") && item.teacherId === assignment?.teacherId && item.dayOfWeek === issue.day && overlaps(item, period));
  if (!busy) return undefined;
  const entry = foreignEntries.find((item) => `autre-section__${item.id}` === busy.id);
  return entry ? classSectionResolver(problem.classes ?? [])(entry.classId) ?? "" : "";
}

/** Conflits à régler avant de publier, une carte par séance. Le nombre d'heures manquant n'en est pas un : c'est « À replacer ». */
export function conflictsOf(context: ChangeContext, sessions: readonly CourseSession[], report = checkChange(context, sessions)): ChangeConflict[] {
  const byId = new Map(sessions.map((item) => [item.id, item]));
  const moved = (item: CourseSession) => !sameSlot(item.origin, item.slot);
  const waiting = new Set(sessionsToPlace(sessions).map((item) => item.assignmentId));
  const found = new Map<string, ConflictReason[]>();
  const add = (session: CourseSession | undefined, issue: ScheduleValidationIssue, other?: CourseSession) => {
    if (!session) return;
    const reasons = found.get(session.id) ?? [], next = reasonOf(context, issue, session, other);
    if (!reasons.some((item) => item.text === next.text)) found.set(session.id, [...reasons, next]);
  };
  for (const issue of report.errors) {
    // Heures sans place : c'est « À replacer ». Tout est placé et le compte n'y est pas : l'attribution elle-même est à corriger.
    if (issue.code === "EMPTY_TIMETABLE" || issue.code === "WEEKLY_VOLUME_MISMATCH" && waiting.has(issue.entityId ?? "")) continue;
    const session = byId.get(sessionOfEntry(issue.entityId ?? ""));
    if (session) {
      const other = byId.get(sessionOfEntry(String(issue.metadata?.conflictingEntryId ?? "")));
      // La carte porte le cours déplacé ; le cours qui n'a pas bougé est seulement nommé.
      if (other && moved(other) && !moved(session)) add(other, issue, session); else add(session, issue, other);
      continue;
    }
    const own = sessions.filter((item) => item.assignmentId === issue.entityId && item.slot && (!issue.day || item.slot.day === issue.day));
    if (["SESSION_PATTERN_BROKEN", "DOUBLE_PERIOD_BROKEN"].includes(issue.code) && waiting.has(issue.entityId ?? "") && new Set(own.map((item) => item.slot!.day)).size === own.length) continue;
    add(own.filter(moved).at(-1) ?? own.at(-1), issue);
  }
  return [...found].map(([id, reasons]) => ({ session: byId.get(id)!, reasons }));
}

/** Rien ne reste à régler : ni conflit, ni heure à replacer. Même réponse à l'écran et sur le serveur. */
export const readyToPublish = (sessions: readonly CourseSession[], report: ScheduleValidationReport) => !sessionsToPlace(sessions).length && report.valid;

/** Problème réduit aux cours qui peuvent gêner celui-ci : même enseignant, mêmes élèves ou même salle. */
function nearContext(context: ChangeContext, sessions: readonly CourseSession[], session: CourseSession) {
  const { problem } = context, classes = problem.classes ?? [], own = problem.assignments.find((item) => item.id === session.assignmentId);
  if (!own) return undefined;
  const near = problem.assignments.filter((item) => item.id === own.id || item.active && (item.teacherId === own.teacherId || assignmentsShareStudents(item, own, classes) || Boolean(own.preferredRoomId) && item.preferredRoomId === own.preferredRoomId));
  const ids = new Set(near.map((item) => item.id));
  return { own, others: sessions.filter((item) => item.id !== session.id && ids.has(item.assignmentId) && (item.slot || item.assignmentId === own.id)), context: { problem: { ...problem, assignments: near }, foreignEntries: context.foreignEntries.filter((item) => item.roomId && item.roomId === own.preferredRoomId || item.teacherId === own.teacherId) } };
}

export interface Place { slot: Slot; reasons: string[] }
/** Places où la classe a cours : jamais une pause, une heure réservée, un jour sans cours ni une autre vacation. */
export function possibleSlots(problem: ScheduleProblem, assignment: PedagogicalAssignment, size: number): Slot[] {
  const periods = getActiveCoursePeriods(problem.periods), classes = problem.classes ?? [];
  return (problem.days ?? STUDY_DAYS).flatMap((day) => {
    const open = periods.filter((period) => periodAppliesToAssignment(period, assignment, classes, day) && !hourIsBlockedForAssignment(problem, assignment, day, period))
      .sort((left, right) => left.startTime.localeCompare(right.startTime));
    return open.flatMap((_, index) => { const block = open.slice(index, index + size); return block.length === size && arePeriodsPedagogicallyConsecutive(block, problem.periods) ? [{ day, periodIds: block.map((item) => item.id) }] : []; });
  });
}
export function placesFor(context: ChangeContext, sessions: readonly CourseSession[], session: CourseSession): { free: Place[]; conflicted: Place[] } {
  const near = nearContext(context, sessions, session);
  if (!near) return { free: [], conflicted: [] };
  const places = possibleSlots(context.problem, near.own, session.size).filter((slot) => !sameSlot(slot, session.slot)).map((slot): Place => {
    const candidate = { ...session, origin: undefined, slot };
    // Seul le cours à placer compte comme « déplacé » : les autres sont pris là où ils sont.
    const trial = [...near.others.map((item) => ({ ...item, origin: item.slot })), candidate];
    return { slot, reasons: conflictsOf(near.context, trial).filter((item) => item.session.id === session.id).flatMap((item) => item.reasons.map((reason) => reason.short)) };
  });
  return { free: places.filter((item) => !item.reasons.length), conflicted: places.filter((item) => item.reasons.length) };
}

export interface Exchange { slot: Slot; moved: CourseSession; to: Slot }
/** Aucune place libre : un autre cours de cet horaire laisse la sienne et passe à une place libre. */
export function exchangeFor(context: ChangeContext, sessions: readonly CourseSession[], session: CourseSession): Exchange | undefined {
  const near = nearContext(context, sessions, session);
  if (!near) return undefined;
  for (const { slot } of placesFor(context, sessions, session).conflicted) {
    const blocking = near.others.filter((item) => item.slot?.day === slot.day);
    for (const other of blocking) {
      const without = placeSession(sessions, other.id);
      if (!placesFor(context, without, session).free.some((place) => sameSlot(place.slot, slot))) continue;
      const placed = placeSession(without, session.id, slot), waiting = placed.find((item) => item.id === other.id)!;
      const to = placesFor(context, placed, waiting).free.find((place) => !sameSlot(place.slot, other.slot));
      if (to) return { slot, moved: other, to: to.slot };
    }
  }
  return undefined;
}
export const applyExchange = (sessions: readonly CourseSession[], session: CourseSession, exchange: Exchange) => placeSession(placeSession(sessions, exchange.moved.id, exchange.to), session.id, exchange.slot);

/** « Tout placer » : seulement des places libres, sûres ensemble ; un échange si besoin. Ce qui n'a pas de solution reste à replacer. */
export function placeAll(context: ChangeContext, sessions: readonly CourseSession[], maxSteps = 400, budgetMs = 1200): CourseSession[] {
  const deadline = Date.now() + budgetMs;
  let steps = 0, best: CourseSession[] = [...sessions];
  const search = (current: CourseSession[]): boolean => {
    if (sessionsToPlace(current).length < sessionsToPlace(best).length) best = current;
    const waiting = sessionsToPlace(current).map((item) => ({ item, free: placesFor(context, current, item).free })).sort((left, right) => left.free.length - right.free.length || left.item.id.localeCompare(right.item.id));
    if (!waiting.length) return true;
    if ((steps += 1) > maxSteps || Date.now() > deadline) return false;
    // Une séance sans place libre attend l'échange ; les autres continuent.
    const next = waiting.find((entry) => entry.free.length);
    return Boolean(next?.free.some((place) => search(placeSession(current, next.item.id, place.slot)) || steps > maxSteps || Date.now() > deadline));
  };
  search([...sessions]);
  for (const waiting of sessionsToPlace(best)) {
    const free = placesFor(context, best, waiting).free[0], exchange = free ? undefined : exchangeFor(context, best, waiting);
    if (free) best = placeSession(best, waiting.id, free.slot); else if (exchange) best = applyExchange(best, waiting, exchange);
  }
  return best;
}

/** Deux places conseillées : la première vient de « Tout placer », donc toutes les premières places vont ensemble. */
export function proposalsFor(context: ChangeContext, sessions: readonly CourseSession[], session: CourseSession, solution: readonly CourseSession[]): Slot[] {
  const free = placesFor(context, sessions, session).free.map((item) => item.slot), first = solution.find((item) => item.id === session.id)?.slot;
  const sure = first && free.find((slot) => sameSlot(slot, first));
  return [...(sure ? [sure] : []), ...free.filter((slot) => slot !== sure)].slice(0, 2);
}

// --- Avant et après : le même calcul sert au résumé et aux messages ---

export interface CourseChange { classId: string; subjectId: string; targetOptionIds?: string[]; teacherBefore?: string; teacherAfter?: string; before?: Moment; after?: Moment }
interface Lesson { slot: Slot; moment: Moment; teacherId: string }
const sameMoment = (left: Moment, right: Moment) => left.day === right.day && left.startTime === right.startTime && left.endTime === right.endTime;

/** Cours qui changent (place, heure ou enseignant), comparés d'après ce qui est écrit dans les deux horaires. */
export function timetableChanges(input: { before: readonly TimetableEntry[]; after: readonly TimetableEntry[]; beforePeriods: SchedulePeriod[]; afterPeriods: SchedulePeriod[] }): CourseChange[] {
  const lessons = (entries: readonly TimetableEntry[], periods: SchedulePeriod[]) => {
    const found = new Map<string, { sample: TimetableEntry; items: Lesson[] }>();
    for (const [key, group] of groupEntries(entries)) found.set(key, { sample: group[0], items: publishedSlots(group, periods, false).map((slot) => ({ slot, moment: slotMoment(slot, periods), teacherId: group.find((entry) => entry.dayOfWeek === slot.day && entry.periodId === slot.periodIds[0])!.teacherId })) });
    return found;
  };
  const before = lessons(input.before, input.beforePeriods), after = lessons(input.after, input.afterPeriods);
  const changes: CourseChange[] = [];
  for (const key of [...new Set([...before.keys(), ...after.keys()])].sort()) {
    const sample = (after.get(key) ?? before.get(key))!.sample;
    const course = { classId: sample.classId, subjectId: sample.subjectId, ...(sample.targetOptionIds?.length ? { targetOptionIds: [...sample.targetOptionIds].sort() } : {}) };
    const old = [...(before.get(key)?.items ?? [])], next = [...(after.get(key)?.items ?? [])];
    // Un cours resté à sa place ne change que si son heure ou son enseignant change.
    for (const item of [...old]) {
      const kept = next.find((other) => sameSlot(other.slot, item.slot));
      if (!kept) continue;
      old.splice(old.indexOf(item), 1); next.splice(next.indexOf(kept), 1);
      if (kept.teacherId !== item.teacherId || !sameMoment(kept.moment, item.moment)) changes.push({ ...course, teacherBefore: item.teacherId, teacherAfter: kept.teacherId, before: item.moment, after: kept.moment });
    }
    for (let index = 0; index < Math.max(old.length, next.length); index += 1) changes.push({ ...course, ...(old[index] ? { teacherBefore: old[index].teacherId, before: old[index].moment } : {}), ...(next[index] ? { teacherAfter: next[index].teacherId, after: next[index].moment } : {}) });
  }
  return changes;
}
function groupEntries(entries: readonly TimetableEntry[]) {
  const groups = new Map<string, TimetableEntry[]>();
  for (const entry of entries) groups.set(scopeKey(entry), [...(groups.get(scopeKey(entry)) ?? []), entry]);
  return groups;
}
/** L'élève voit une différence : la place ou l'heure change. Un nouvel enseignant à la même heure ne concerne pas les parents. */
export const changesForStudents = (changes: readonly CourseChange[]) => changes.filter((item) => !item.before || !item.after || !sameMoment(item.before, item.after));
export const teachersTouched = (changes: readonly CourseChange[]) => [...new Set(changes.flatMap((item) => [item.teacherBefore, item.teacherAfter]).filter((id): id is string => Boolean(id)))].sort();
export const classesTouched = (changes: readonly CourseChange[]) => [...new Set(changesForStudents(changes).map((item) => item.classId))].sort();

/** Séances demandées par l'écran, relues par le serveur ; undefined si la demande ne correspond pas aux attributions. */
export interface Placement { sessionId: string; day: StudyDay; periodIds: string[] }
export const placementsOf = (sessions: readonly CourseSession[]): Placement[] => sessions.flatMap((item) => item.slot ? [{ sessionId: item.id, day: item.slot.day, periodIds: item.slot.periodIds }] : []);
export function applyPlacements(sessions: readonly CourseSession[], placements: readonly Placement[]): CourseSession[] | undefined {
  const wanted = new Map(placements.map((item) => [item.sessionId, item]));
  if (wanted.size !== placements.length || placements.some((item) => { const session = sessions.find((other) => other.id === item.sessionId); return !session || item.periodIds.length !== session.size || !STUDY_DAYS.includes(item.day); })) return undefined;
  return sessions.map((session) => { const place = wanted.get(session.id); return placeSession([session], session.id, place ? { day: place.day, periodIds: [...place.periodIds] } : undefined)[0]; });
}
