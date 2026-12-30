import { describe, expect, it } from "vitest";
// @ts-expect-error Fichier du serveur, fabriqué depuis les mêmes sources, sans types.
import * as server from "../../../api/_lib/timetableValidationBundle.js";
import { applyExchange, buildSessions, checkChange, conflictsOf, exchangeFor, placeAll, placementsOf, placesFor, placeSession, proposalsFor, readyToPublish, sameSlot, sessionEntries, type ChangeContext, type CourseSession, type Slot } from "./publishedChange";
import type { ScheduleProblem } from "./scheduleValidation";
import { newMisplacedHours } from "./changeFreeHours";
import { clashesWithoutChange, sectionTimetableProblem } from "./sectionTimetable";
import { DeterministicTimetableSolver } from "./timetableSolver";
import type { BlockedHours, PedagogicalAssignment, SchedulePeriod, StudyClass, StudyDay, TeacherAvailability, Timetable, TimetableEntry } from "./studyTypes";

/**
 * PR 435, question de Pacifique (29/12/2026) : la modification respecte-t-elle toutes les règles du générateur ?
 * 1. un essai par règle dure, dans le calcul de l'écran ET dans celui du serveur (fichier `timetableValidationBundle.js`) ;
 * 2. beaucoup de modifications au hasard sur des horaires du vrai générateur, relues par un juge écrit à part, qui n'appelle aucun contrôle d'Acadéa.
 */
const scope = { schoolId: "s", schoolYearId: "y", createdAt: "", updatedAt: "", createdBy: "u", updatedBy: "u" };
const DAYS: StudyDay[] = ["monday", "tuesday", "wednesday", "thursday", "friday"];
const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const teacher = (id: string, extra = {}) => ({ ...scope, id, firstName: id, lastName: id, fullName: `Enseignant ${id}`, userId: `u-${id}`, status: "active" as const, ...extra });
const schoolClass = (id: string, extra: Partial<StudyClass> = {}): StudyClass => ({ ...scope, id, name: id, section: "CTEB", active: true, vacation: "morning", ...extra });
const subject = (id: string) => ({ ...scope, id, name: `Matière ${id}`, active: true });
const course = (id: string, teacherId: string, classId: string, weeklyPeriods: number, extra: Partial<PedagogicalAssignment> = {}): PedagogicalAssignment => ({ ...scope, id, teacherId, classId, subjectId: "math", weeklyPeriods, active: true, ...extra });
const period = (id: string, order: number, start: number, extra: Partial<SchedulePeriod> = {}): SchedulePeriod => ({ ...scope, id, label: id, order, startTime: clock(start), endTime: clock(start + 50), type: "course", active: true, vacation: "morning", dayScope: "weekdays", ...extra });
const away = (id: string, teacherId: string, dayOfWeek: StudyDay, status: TeacherAvailability["status"], startTime?: string, endTime?: string): TeacherAvailability => ({ ...scope, id, teacherId, dayOfWeek, status, active: true, ...(startTime ? { startTime, endTime } : {}) });

// ---------------------------------------------------------------------------------------------------------------
// 1. Un essai par règle dure
// ---------------------------------------------------------------------------------------------------------------
/** Matin : p1 p2 p3, récréation, p4. Après-midi : s1. m1 (2 h) déplacé dans chaque essai ; m2, même enseignant, autre classe ; f1, même classe. */
const PERIODS = [period("p1", 1, 480), period("p2", 2, 530), period("p3", 3, 580), period("r", 4, 630, { type: "recess", endTime: clock(650) }), period("p4", 5, 650), period("s1", 6, 780, { vacation: "afternoon" })];
const base = (extra: Partial<ScheduleProblem> = {}): ScheduleProblem => ({ schoolId: "s", schoolYearId: "y", days: DAYS.slice(0, 3), teachers: [teacher("t1"), teacher("t2"), teacher("t3")], subjects: [subject("math"), subject("fr")], classes: [schoolClass("c7"), schoolClass("c8")],
  rooms: [{ ...scope, id: "labo", name: "Labo", active: true }], assignments: [course("m1", "t1", "c7", 1, { preferredRoomId: "labo" }), course("m2", "t1", "c8", 1), course("f1", "t2", "c7", 1, { subjectId: "fr" }), course("l1", "t3", "c8", 1, { subjectId: "fr", preferredRoomId: "labo" })],
  availabilities: [], periods: PERIODS, maxSameAssignmentPeriodsPerDay: 2, ...extra });
const at = (day: StudyDay, ...periodIds: string[]): Slot => ({ day, periodIds });
const put = (problem: ScheduleProblem, slots: Record<string, Slot[]>): CourseSession[] => buildSessions(problem, []).sessions.map((item) => { const slot = slots[item.assignmentId]?.[Number(item.id.split("__").at(-1))]; return slot ? { ...item, origin: slot, slot } : item; });
const PLACES = { m1: [at("monday", "p1")], m2: [at("monday", "p2")], f1: [at("monday", "p3")], l1: [at("monday", "p4")] };

interface Rule { rule: string; problem?: ScheduleProblem; places?: Record<string, Slot[]>; foreignEntries?: TimetableEntry[]; move?: string; to: Slot; label: string; code: string; /** Jamais montré parmi les places à choisir. */ hidden?: boolean }
const blocked: BlockedHours = { id: "b", label: "Réunion", days: ["tuesday"], ranges: [{ startTime: "08:00", endTime: "08:50" }] };
const double = base({ assignments: [course("m1", "t1", "c7", 4, { blockSize: 2 }), ...base().assignments.slice(1)] }), doublePlaces = { ...PLACES, m1: [at("monday", "p1", "p2"), at("tuesday", "p1", "p2")], m2: [at("wednesday", "p2")] };
const RULES: Rule[] = [
  { rule: "enseignant libre, même heure", to: at("monday", "p2"), label: "Enseignant pris deux fois", code: "TEACHER_OVERLAP" },
  { rule: "enseignant libre, heures différentes qui se chevauchent", problem: base({ periods: [...PERIODS, period("x", 7, 550)] }), to: at("monday", "x"), label: "Enseignant pris deux fois", code: "TEACHER_OVERLAP" },
  { rule: "enseignant libre, cours dans une autre section", problem: base({ availabilities: [{ ...away("autre-section__e", "t1", "tuesday", "unavailable", "08:00", "08:50") }] }), to: at("tuesday", "p1"), label: "Déjà pris dans une autre section", code: "TEACHER_UNAVAILABLE" },
  { rule: "classe libre", to: at("monday", "p3"), label: "Classe prise deux fois", code: "CLASS_OVERLAP" },
  { rule: "classe à options : un cours commun et un cours d'option", problem: base({ classes: [schoolClass("c7", { classOptionKey: undefined }), schoolClass("c8"), schoolClass("c7-A", { parentClassId: "c7", classOptionKey: "A", option: "A" }), schoolClass("c7-B", { parentClassId: "c7", classOptionKey: "B", option: "B" })],
    assignments: [course("m1", "t1", "c7", 1, { courseScope: "option", targetOptionIds: ["A"] }), course("m2", "t1", "c8", 1), course("f1", "t2", "c7", 1, { courseScope: "common", targetOptionIds: ["A", "B"] }), course("l1", "t3", "c8", 1)] }), to: at("monday", "p3"), label: "Classe prise deux fois", code: "CLASS_OVERLAP" },
  { rule: "salle libre", to: at("monday", "p4"), label: "Salle prise deux fois", code: "ROOM_OVERLAP" },
  { rule: "salle libre, cours dans une autre section", foreignEntries: [{ ...scope, id: "e", scheduleId: "x", classId: "autre", teacherId: "t9", subjectId: "fr", assignmentId: "z", dayOfWeek: "tuesday", periodId: "p2", roomId: "labo" }], to: at("tuesday", "p2"), label: "Salle prise deux fois", code: "ROOM_OVERLAP" },
  { rule: "salle active", problem: base({ rooms: [{ ...scope, id: "labo", name: "Labo", active: false }] }), to: at("tuesday", "p1"), label: "Salle indisponible", code: "INVALID_ROOM" },
  { rule: "indisponibilité de chaque semaine", problem: base({ availabilities: [away("i", "t1", "tuesday", "unavailable", "08:10", "08:30")] }), to: at("tuesday", "p1"), label: "Enseignant indisponible", code: "TEACHER_UNAVAILABLE" },
  { rule: "disponibilité : seulement dans la plage donnée", problem: base({ availabilities: [away("d", "t1", "tuesday", "available", "08:00", "09:00")] }), to: at("tuesday", "p2"), label: "Enseignant indisponible", code: "TEACHER_UNAVAILABLE" },
  { rule: "jour de repos de l'enseignant", problem: base({ availabilities: [away("r", "t1", "tuesday", "rest")] }), to: at("tuesday", "p1"), label: "Jour de repos", code: "REST_DAY" },
  { rule: "heure réservée", problem: base({ blocks: [blocked] }), to: at("tuesday", "p1"), label: "Heure réservée", code: "BLOCKED_HOUR", hidden: true },
  { rule: "jour sans cours dans l'école", to: at("saturday", "p1"), label: "Heure sans cours", code: "NON_SCHOOL_DAY", hidden: true },
  { rule: "jour sans cours dans la section de la classe", problem: base({ classes: [schoolClass("c7", { dayVacations: { tuesday: "none" } }), schoolClass("c8")] }), to: at("tuesday", "p1"), label: "Heure sans cours", code: "CLASS_VACATION", hidden: true },
  { rule: "vacation de la classe", to: at("monday", "s1"), label: "Heure sans cours", code: "CLASS_VACATION", hidden: true },
  { rule: "récréation", to: at("monday", "r"), label: "Heure supprimée", code: "NON_TEACHING_PERIOD", hidden: true },
  { rule: "période fermée", problem: base({ periods: [...PERIODS, period("z", 8, 700, { active: false })] }), to: at("monday", "z"), label: "Heure supprimée", code: "NON_TEACHING_PERIOD", hidden: true },
  { rule: "deux heures au plus par jour pour un cours", problem: base({ assignments: [course("m1", "t1", "c7", 3), ...base().assignments.slice(1)] }), places: { ...PLACES, m1: [at("tuesday", "p1"), at("tuesday", "p2"), at("wednesday", "p1")] }, move: "m1__2", to: at("tuesday", "p3"), label: "Trop d’heures le même jour", code: "DAILY_ASSIGNMENT_LIMIT" },
  { rule: "cours double : heures qui se suivent", problem: double, places: doublePlaces, move: "m1__1", to: at("tuesday", "p1", "p3"), label: "Cours double à revoir", code: "DOUBLE_PERIOD_BROKEN", hidden: true },
  { rule: "cours double : un seul bloc par jour", problem: double, places: { ...doublePlaces, m1: [at("monday", "p1", "p2"), at("tuesday", "p1", "p2")], f1: [at("wednesday", "p3")] }, move: "m1__1", to: at("monday", "p3", "p4"), label: "Cours double à revoir", code: "DOUBLE_PERIOD_BROKEN" },
  { rule: "blocs choisis (2 + 1) : jours différents", problem: base({ assignments: [course("m1", "t1", "c7", 3, { sessionPattern: { mode: "blocks", blocks: [1, 2] } }), ...base().assignments.slice(1)] }), places: { ...PLACES, m1: [at("wednesday", "p1"), at("tuesday", "p1", "p2")] }, move: "m1__0", to: at("tuesday", "p3"), label: "Cours double à revoir", code: "SESSION_PATTERN_BROKEN" },
];

describe("un essai par règle dure du générateur : la modification refuse et dit pourquoi", () => {
  it.each(RULES)("$rule", ({ problem = base(), places = PLACES, foreignEntries = [], move = "m1__0", to, label, code, hidden }) => {
    const context: ChangeContext = { problem, foreignEntries }, before = put(problem, places);
    // Une salle fermée gêne déjà l'horaire de départ ; partout ailleurs, on part d'un horaire juste.
    if (code !== "INVALID_ROOM") expect(checkChange(context, before).errors).toEqual([]);
    const after = placeSession(before, move, to), report = checkChange(context, after);
    // Écran : refusé, avec le bon code et une carte qui le dit.
    expect(report.errors.map((item) => item.code)).toContain(code);
    expect(readyToPublish(after, report)).toBe(false);
    expect(conflictsOf(context, after).flatMap((item) => item.reasons.map((reason) => reason.label))).toContain(label);
    // Serveur : même demande, relue par le fichier du serveur, même refus.
    const reread = server.applyPlacements(server.buildSessions(problem, []).sessions, server.placementsOf(after))!;
    const serverReport = server.checkChange(context, reread);
    expect(serverReport.errors).toEqual(checkChange(context, reread).errors);
    expect(server.readyToPublish(reread, serverReport)).toBe(false);
    // Places proposées : jamais celle-ci parmi les libres ; et il en reste d'autres à proposer.
    const own = before.find((item) => item.id === move)!, choices = placesFor(context, before, own);
    expect(choices.free.some((item) => sameSlot(item.slot, to))).toBe(false);
    expect(choices.conflicted.some((item) => sameSlot(item.slot, to))).toBe(!hidden);
    if (code !== "INVALID_ROOM") expect(choices.free.length).toBeGreaterThan(0);
  });

  it("nombre d'heures : une heure sans place, une attribution de plus ou un enseignant parti empêchent de publier", () => {
    const context = { problem: base(), foreignEntries: [] }, missing = placeSession(put(context.problem, PLACES), "m1__0");
    expect(checkChange(context, missing).errors.map((item) => item.code)).toContain("WEEKLY_VOLUME_MISMATCH");
    expect(readyToPublish(missing, checkChange(context, missing))).toBe(false);
    for (const extra of [{ teachers: [teacher("t1", { status: "inactive" }), teacher("t2"), teacher("t3")] }, { subjects: [subject("fr")] }, { classes: [schoolClass("c7", { active: false }), schoolClass("c8")] }]) {
      const other = { problem: base(extra), foreignEntries: [] }, report = checkChange(other, put(other.problem, PLACES));
      expect(report.errors.map((item) => item.code)).toContain("INVALID_ASSIGNMENT");
      expect(report.valid).toBe(false);
    }
    // Une séance inconnue, en double ou avec une heure de trop n'est jamais acceptée par le serveur.
    const sessions = put(context.problem, PLACES), places = placementsOf(sessions);
    for (const wrong of [[...places, places[0]], [...places.slice(1), { ...places[0], sessionId: "inconnu__0" }], [...places.slice(1), { ...places[0], periodIds: ["p1", "p2"] }]]) expect(server.applyPlacements(sessions, wrong)).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------------------------------------------
// 2. Au hasard
// ---------------------------------------------------------------------------------------------------------------
/** Hasard rejouable : la même graine donne toujours la même école. */
function dice(seed: number) {
  let state = seed >>> 0;
  const next = () => { state = (state + 0x6d2b79f5) >>> 0; let value = Math.imul(state ^ (state >>> 15), 1 | state); value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value; return ((value ^ (value >>> 14)) >>> 0) / 4294967296; };
  return { next, int: (max: number) => Math.floor(next() * max), pick: <T,>(items: readonly T[]) => items[Math.floor(next() * items.length)], chance: (part: number) => next() < part };
}

/** École au hasard : Primaire et CTEB, matin, après-midi ou journée, options, salles, repos, indisponibilités, heures réservées, cours doubles. */
function randomSchool(seed: number): ScheduleProblem {
  const { int, pick, chance } = dice(seed);
  const periods = [0, 1, 2, 3, 4].flatMap((index) => [period(`m${index}`, index + 1 + (index > 2 ? 1 : 0), 450 + index * 50 + (index > 2 ? 20 : 0)), period(`a${index}`, index + 1 + (index > 2 ? 1 : 0), 780 + index * 50 + (index > 2 ? 20 : 0), { vacation: "afternoon" })])
    .concat([period("rm", 4, 600, { type: "recess", endTime: clock(620) }), period("ra", 4, 930, { type: "recess", endTime: clock(950), vacation: "afternoon" })]);
  const classes = [schoolClass("p5", { section: "Primaire" }), schoolClass("p6", { section: "Primaire", vacation: chance(0.4) ? "afternoon" : "morning" }), schoolClass("c7", { vacation: chance(0.3) ? "afternoon" : "morning", ...(chance(0.3) ? { dayVacations: { friday: "none" as const } } : {}) }), schoolClass("c8", chance(0.3) ? { dayVacations: { monday: "full", tuesday: "full" } } : {}),
    schoolClass("c8-A", { parentClassId: "c8", classOptionKey: "A", option: "A" }), schoolClass("c8-B", { parentClassId: "c8", classOptionKey: "B", option: "B" })];
  classes.filter((item) => item.parentClassId).forEach((item) => { item.dayVacations = classes[3].dayVacations; });
  const teachers = ["t1", "t2", "t3", "t4", "t5"].map((id) => teacher(id)), rooms = ["labo", "info"].map((id) => ({ ...scope, id, name: id, active: true }));
  const assignments = ["p5", "p6", "c7", "c8"].flatMap((classId) => Array.from({ length: 4 }, (_, index) => {
    const kind = int(6), extra: Partial<PedagogicalAssignment> = { subjectId: pick(["math", "fr"]), ...(chance(0.3) ? { preferredRoomId: pick(["labo", "info"]) } : {}) };
    if (classId === "c8") Object.assign(extra, chance(0.5) ? { courseScope: "common", targetOptionIds: ["A", "B"] } : { courseScope: "option", targetOptionIds: [pick(["A", "B"])] });
    if (kind === 0) return course(`${classId}-${index}`, pick(teachers).id, classId, 4, { ...extra, blockSize: 2 });
    if (kind === 1) return course(`${classId}-${index}`, pick(teachers).id, classId, 3, { ...extra, sessionPattern: { mode: "blocks", blocks: [1, 2] } });
    return course(`${classId}-${index}`, pick(teachers).id, classId, 2 + int(3), extra);
  }));
  const availabilities = teachers.flatMap(({ id }) => chance(0.5) ? [away(`v-${id}`, id, pick(DAYS), pick(["rest", "unavailable", "available"] as const), "07:30", "10:00")] : []).map((item) => { if (item.status !== "rest") return item; const { startTime: _start, endTime: _end, ...rest } = item; void _start; void _end; return rest; });
  return { schoolId: "s", schoolYearId: "y", days: DAYS, teachers, subjects: [subject("math"), subject("fr")], classes, rooms, assignments, availabilities, periods, maxSameAssignmentPeriodsPerDay: 2,
    ...(chance(0.5) ? { blocks: [{ id: "b", label: "Réunion", days: [pick(DAYS)], ranges: [{ startTime: "08:20", endTime: "09:10" }], ...(chance(0.5) ? { section: "CTEB" as const } : {}) }] } : {}) };
}

const time = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
const cross = (left: { startTime?: string; endTime?: string }, right: { startTime?: string; endTime?: string }) => time(left.startTime!) < time(right.endTime!) && time(right.startTime!) < time(left.endTime!);
/** Le juge : écrit à part, il relit l'école comme un humain et n'appelle aucun contrôle d'Acadéa. Rend les règles violées. */
function judge(problem: ScheduleProblem, entries: readonly TimetableEntry[], others: readonly TimetableEntry[] = []): string[] {
  const broken = new Set<string>(), periodOf = new Map(problem.periods.map((item) => [item.id, item])), classOf = new Map(problem.classes!.map((item) => [item.id, item]));
  const options = (entry: TimetableEntry) => entry.courseScope ? entry.targetOptionIds! : ["A", "B", "tous"];
  const all = [...entries, ...others];
  all.forEach((left, index) => all.slice(index + 1).forEach((right) => {
    if (left.dayOfWeek !== right.dayOfWeek || !cross(periodOf.get(left.periodId)!, periodOf.get(right.periodId)!)) return;
    if (left.teacherId === right.teacherId) broken.add("enseignant");
    if (left.classId === right.classId && options(left).some((option) => options(right).includes(option))) broken.add("classe");
    if (left.roomId && left.roomId === right.roomId) broken.add("salle");
  }));
  for (const entry of entries) {
    const hour = periodOf.get(entry.periodId)!, own = classOf.get(entry.classId)!, vacation = own.dayVacations?.[entry.dayOfWeek] ?? own.vacation!;
    if (hour.type !== "course") broken.add("pause");
    if (!problem.days!.includes(entry.dayOfWeek) || vacation === "none" || vacation !== "full" && vacation !== hour.vacation) broken.add("vacation");
    for (const block of problem.blocks ?? []) if (block.days.includes(entry.dayOfWeek) && (!block.section || block.section === own.section) && block.ranges.some((range) => cross(range, hour))) broken.add("réservée");
    const cards = problem.availabilities.filter((item) => item.teacherId === entry.teacherId && item.dayOfWeek === entry.dayOfWeek && !item.id.startsWith("autre-section__"));
    if (cards.some((item) => item.status === "rest")) broken.add("repos");
    if (cards.some((item) => item.status === "unavailable" && cross(item, hour))) broken.add("indisponible");
    if (cards.some((item) => item.status === "available" && !(time(item.startTime!) <= time(hour.startTime) && time(hour.endTime) <= time(item.endTime!)))) broken.add("indisponible");
  }
  for (const item of problem.assignments) {
    const own = entries.filter((entry) => entry.assignmentId === item.id), perDay = DAYS.map((day) => own.filter((entry) => entry.dayOfWeek === day)).filter((list) => list.length);
    if (own.length !== item.weeklyPeriods) broken.add("volume");
    if (own.some((entry) => entry.teacherId !== item.teacherId || entry.classId !== item.classId || entry.subjectId !== item.subjectId)) broken.add("attribution");
    const blocks = item.blockSize === 2 ? [2, 2] : item.sessionPattern?.blocks;
    if (!blocks) { if (perDay.some((list) => list.length > 2)) broken.add("deux par jour"); continue; }
    if (JSON.stringify(perDay.map((list) => list.length).sort()) !== JSON.stringify(blocks)) broken.add("bloc");
    // Heures d'un bloc : même vacation, qui se suivent ; la récréation peut être entre les deux.
    for (const list of perDay) { const names = list.map((entry) => entry.periodId).sort(); if (names.some((name, index) => index > 0 && (name[0] !== names[index - 1][0] || Number(name[1]) !== Number(names[index - 1][1]) + 1))) broken.add("bloc"); }
  }
  return [...broken].sort();
}

const solver = new DeterministicTimetableSolver();
/** Une école, son horaire généré, et le contexte de la section modifiée (ou de toute l'école). */
function generated(seed: number): { context: ChangeContext; sessions: CourseSession[]; others: TimetableEntry[] } | undefined {
  const problem = randomSchool(seed), solved = solver.solve(problem, { timeoutMs: 60_000, maxBranches: 4000 });
  if (!solved.success) return undefined;
  if (seed % 2) return { context: { problem, foreignEntries: [] }, sessions: buildSessions(problem, solved.entries).sessions, others: [] };
  // Une section sur deux écoles : le Primaire a son propre horaire publié, le CTEB est modifié.
  const sectionOf = (classId: string) => classId.startsWith("p") ? "Primaire" as const : "CTEB" as const;
  const timetables = (["Primaire", "CTEB"] as const).map((sectionId) => ({ id: sectionId, sectionId, status: "PUBLISHED", activePublished: true })) as unknown as Timetable[];
  const entries = solved.entries.map((entry) => ({ ...entry, id: `pub-${entry.id}`, scheduleId: sectionOf(entry.classId) }));
  const context = sectionTimetableProblem({ problem, section: "CTEB", timetables, entries, classes: problem.classes! });
  return { context, sessions: buildSessions(context.problem, entries.filter((entry) => entry.scheduleId === "CTEB")).sessions, others: entries.filter((entry) => entry.scheduleId === "Primaire") };
}
const SEEDS = Array.from({ length: 60 }, (_, index) => index + 1);

describe("modifications au hasard sur des horaires du vrai générateur", () => {
  const schools = SEEDS.flatMap((seed) => { const school = generated(seed); return school ? [{ seed, ...school }] : []; });

  it("assez d'écoles, et l'horaire généré est juste pour le contrôle comme pour le juge", () => {
    expect(schools.length).toBeGreaterThanOrEqual(30);
    for (const { seed, context, sessions, others } of schools) {
      expect(judge(context.problem, sessionEntries(context.problem, sessions), others), `école ${seed}`).toEqual([]);
      expect(readyToPublish(sessions, checkChange(context, sessions)), `école ${seed}`).toBe(true);
    }
  }, 60_000);

  it("places tirées au hasard, même impossibles : le contrôle accepte exactement ce que le juge accepte, à l'écran et au serveur", () => {
    let accepted = 0, refused = 0;
    const seen = new Set<string>();
    for (const { seed, context, sessions, others } of schools) {
      const { int, pick } = dice(seed + 1000), periods = context.problem.periods;
      for (let round = 0; round < 16; round += 1) {
        let changed = sessions;
        for (let moves = 1 + int(3); moves > 0; moves -= 1) {
          const session = pick(changed), places = round % 4 ? placesFor(context, changed, session) : { free: [], conflicted: [] }, known = pick([...places.free, ...places.conflicted]);
          const wild: Slot = { day: pick(DAYS), periodIds: Array.from({ length: session.size }, () => pick(periods).id) };
          const slot = known?.slot ?? wild;
          if (new Set(slot.periodIds).size === session.size) changed = placeSession(changed, session.id, slot);
        }
        const verdict = judge(context.problem, sessionEntries(context.problem, changed), others), ready = readyToPublish(changed, checkChange(context, changed));
        verdict.forEach((item) => seen.add(item));
        expect(ready, `école ${seed}, tour ${round} : ${verdict.join(", ")}`).toBe(verdict.length === 0);
        const reread = server.applyPlacements(sessions, server.placementsOf(changed))!;
        expect(server.readyToPublish(reread, server.checkChange(context, reread)), `serveur, école ${seed}, tour ${round}`).toBe(verdict.length === 0);
        if (ready) accepted += 1; else { refused += 1; expect(conflictsOf(context, changed).length, `raison dite, école ${seed}, tour ${round}`).toBeGreaterThan(0); }
      }
    }
    console.info(`Au hasard : ${schools.length} écoles, ${accepted} modifications acceptées, ${refused} refusées.`);
    // L'essai sert seulement s'il voit beaucoup des deux cas, et toutes les règles.
    expect(accepted).toBeGreaterThan(50);
    expect(refused).toBeGreaterThan(200);
    expect([...seen].sort()).toEqual(["bloc", "classe", "deux par jour", "enseignant", "indisponible", "pause", "repos", "réservée", "salle", "vacation"]);
  }, 240_000);

  it("suite de places « libres » : après chaque déplacement, aucun télescopage et l'horaire reste publiable", () => {
    let moves = 0;
    for (const { seed, context, sessions, others } of schools) {
      const { pick } = dice(seed + 2000);
      let changed = sessions;
      for (let step = 0; step < 15; step += 1) {
        const session = pick(changed), places = placesFor(context, changed, session).free;
        if (!places.length) continue;
        changed = placeSession(changed, session.id, pick(places).slot); moves += 1;
        expect(judge(context.problem, sessionEntries(context.problem, changed), others), `école ${seed}, pas ${step}`).toEqual([]);
        expect(readyToPublish(changed, checkChange(context, changed)), `école ${seed}, pas ${step}`).toBe(true);
      }
    }
    console.info(`Places libres prises : ${moves}.`);
    expect(moves).toBeGreaterThan(200);
  }, 240_000);

  it("annuler ou reporter un changement prévu : refusé exactement quand un enseignant ou une salle serait pris deux fois avec l'autre section", () => {
    let refused = 0, allowed = 0;
    for (const { seed, context, others } of schools.filter((item) => item.others.length)) {
      const { pick, int } = dice(seed + 4000), all = randomSchool(seed), classes = all.classes!, periods = all.periods;
      const document = (id: string, sectionId: string, extra = {}) => ({ id, sectionId, status: "PUBLISHED", activePublished: true, ...extra });
      const planned = (id: string, sectionId: string, effectiveFrom: string) => document(id, sectionId, { status: "VALID", activePublished: false, changeState: "scheduled", changeId: `ch-${id}`, effectiveFrom, replaces: [sectionId] });
      const cteb = schools.find((item) => item.seed === seed)!.sessions, ctebNow = sessionEntries(context.problem, cteb).map((entry) => ({ ...entry, id: `now-${entry.id}`, scheduleId: "CTEB" }));
      for (let round = 0; round < 6; round += 1) {
        // 1. Le Primaire prévoit un changement le 11 ; 2. le CTEB en prévoit un le 11 ou le 18, avec les heures que le Primaire libère.
        const later = ["2027-01-11", "2027-01-18"][int(2)], published = [document("Primaire", "Primaire"), document("CTEB", "CTEB")] as unknown as Timetable[];
        const primary = sectionTimetableProblem({ problem: all, section: "Primaire", timetables: published, entries: [...others, ...ctebNow], classes, from: "2027-01-11" });
        let moved = buildSessions(primary.problem, others).sessions;
        for (let step = 0; step < 4; step += 1) { const session = pick(moved), free = placesFor(primary, moved, session).free; if (free.length) moved = placeSession(moved, session.id, pick(free).slot); }
        const next = sessionEntries(primary.problem, moved).map((entry) => ({ ...entry, id: `p2-${entry.id}`, scheduleId: "P2" })), first = [...published, planned("P2", "Primaire", "2027-01-11")] as unknown as Timetable[];
        const second = sectionTimetableProblem({ problem: all, section: "CTEB", timetables: first, entries: [...others, ...ctebNow, ...next], classes, from: later });
        let changed = cteb;
        for (const session of cteb) {
          const freed = placesFor(second, changed, session).free.filter((place) => place.slot.periodIds.some((periodId) => others.some((entry) => entry.teacherId === second.problem.assignments.find((item) => item.id === session.assignmentId)!.teacherId && entry.dayOfWeek === place.slot.day && entry.periodId === periodId)));
          if (freed.length && round % 2) { changed = placeSession(changed, session.id, pick(freed).slot); break; }
        }
        const taken = sessionEntries(second.problem, changed).map((entry) => ({ ...entry, id: `c2-${entry.id}`, scheduleId: "C2" }));
        expect(judge(second.problem, taken, next), `école ${seed}, tour ${round}`).toEqual([]);
        // 3. Le juge : l'ancien horaire du Primaire à côté du nouvel horaire du CTEB.
        const twice = taken.some((entry) => others.some((other) => entry.dayOfWeek === other.dayOfWeek && cross(periods.find((item) => item.id === entry.periodId)!, periods.find((item) => item.id === other.periodId)!) && (entry.teacherId === other.teacherId || Boolean(entry.roomId) && entry.roomId === other.roomId)));
        const input = { changeId: "ch-P2", timetables: [...first, planned("C2", "CTEB", later)] as unknown as Timetable[], entries: [...others, ...ctebNow, ...next, ...taken], classes, periods };
        for (const check of [clashesWithoutChange, server.clashesWithoutChange as typeof clashesWithoutChange]) {
          expect(check(input).length > 0, `annuler, école ${seed}, tour ${round}`).toBe(twice);
          expect(check({ ...input, until: "2027-01-25" }).length > 0, `reporter, école ${seed}, tour ${round}`).toBe(twice);
          // Le CTEB commence ce jour-là : l'ancien horaire du Primaire est déjà parti.
          expect(check({ ...input, until: later })).toEqual([]);
        }
        if (twice) refused += 1; else allowed += 1;
      }
    }
    console.info(`Annulations et reports : ${refused} refusés, ${allowed} permis.`);
    expect(refused).toBeGreaterThan(20);
    expect(allowed).toBeGreaterThan(20);
  }, 240_000);

  it("place des heures libres : l'avertissement ne change jamais la réponse, et l'horaire publié n'en a jamais", () => {
    let warned = 0;
    for (const { seed, context, sessions, others } of schools) {
      const { pick } = dice(seed + 5000), { problem } = context, setting = { school: pick(["start", "middle", "end"] as const), sections: {} }, before = sessionEntries(problem, sessions);
      expect(newMisplacedHours(problem, before, before, setting)).toEqual([]);
      for (let step = 0; step < 6; step += 1) {
        const session = pick(sessions), places = placesFor(context, sessions, session).free;
        if (!places.length) continue;
        const changed = placeSession(sessions, session.id, pick(places).slot), after = sessionEntries(problem, changed);
        if (newMisplacedHours(problem, before, after, setting).length) warned += 1;
        expect(readyToPublish(changed, checkChange(context, changed)), `école ${seed}`).toBe(true);
        expect(judge(problem, after, others)).toEqual([]);
      }
    }
    console.info(`Déplacements avertis et acceptés : ${warned}.`);
    expect(warned).toBeGreaterThan(50);
  }, 240_000);

  it("« Tout placer », propositions et échange : jamais un télescopage", () => {
    let placed = 0, proposals = 0, exchanges = 0;
    for (const { seed, context, sessions, others } of schools) {
      const { pick } = dice(seed + 3000);
      const removed = new Set([pick(sessions).id, pick(sessions).id, pick(sessions).id]);
      const waiting = sessions.map((item) => removed.has(item.id) ? placeSession([item], item.id)[0] : item), done = placeAll(context, waiting);
      const clean = (list: readonly CourseSession[]) => judge(context.problem, sessionEntries(context.problem, list), others).filter((item) => !["volume", "bloc"].includes(item));
      expect(clean(done), `école ${seed}, tout placer`).toEqual([]);
      if (done.every((item) => item.slot)) { placed += 1; expect(judge(context.problem, sessionEntries(context.problem, done), others)).toEqual([]); }
      for (const session of waiting.filter((item) => !item.slot)) {
        for (const slot of proposalsFor(context, waiting, session, done)) { proposals += 1; expect(clean(placeSession(waiting, session.id, slot)), `école ${seed}, proposition`).toEqual([]); }
        const exchange = exchangeFor(context, waiting, session);
        if (exchange) { exchanges += 1; expect(clean(applyExchange(waiting, session, exchange)), `école ${seed}, échange`).toEqual([]); }
      }
    }
    console.info(`Tout placer : ${placed} écoles ; propositions : ${proposals} ; échanges : ${exchanges}.`);
    expect(placed).toBeGreaterThan(20);
    expect(proposals).toBeGreaterThan(50);
    expect(exchanges).toBeGreaterThan(0);
  }, 240_000);
});
