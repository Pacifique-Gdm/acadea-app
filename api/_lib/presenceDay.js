// Présences d'une journée (règles définitives, Pacifique, 25/12/2026) : lit une fois ce qui existe (classes, périodes, horaire
// publié, jours de cours, pauses, congés, horaires du personnel, envois du terminal), puis applique presenceRules.js.
// Lecture seule : rien n'est jamais écrit ici, et aucune présence enregistrée ne change.
import { operationalBaseClassId } from "../../src/utils/studentYearTransition.js";
import { classShift } from "./attendanceLimits.js";
import { absenceCountedOn, firstSyncOf, readAttendanceConnection, sureTime } from "./attendanceConnection.js";
import { resolveSchoolTimeZone, wallTimeToInstant } from "./biometricSync.js";
import { addDays, leaveOn, pauseOn, schoolPauseOn, schoolToday } from "./leaveRules.js";
import { presenceState, schoolFullDay, staffDay, staffFunctionName, staffRule, terminalProof } from "./presenceRules.js";
import { afterClasses, classEnd, classTimeline, longCuts, terminalDown, terminalSilent } from "./presenceVerdict.js";
import { readLeaves, readPauses } from "./schoolLeave.js";
import { readUnavailabilities } from "./teacherUnavailability.js";
import { presenceStateWithUnavailability, teacherDayWithUnavailability, unavailabilitiesOn } from "./teacherUnavailabilityRules.js";
import { getSchoolSections, normalizeSchoolSection } from "./sectionAuthority.js";
import { STAFF_SCHEDULES } from "./staffSchedule.js";
import { schoolOpenBetween } from "./schoolClosed.js";
import { studentMatchesAssignment } from "./teacherGrading.js";
import { TERMINAL_COVERAGE, contactOf, coverageOf } from "./terminalCoverage.js";
import { composePublishedEntries, getClassSection, periodsOnDay, studyClassSection } from "./timetableValidationBundle.js";

const rowsOf = (snapshot) => snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id }));
export const attendanceSettingsPath = (schoolId, yearId) => `attendanceSettings/attendance-settings__${[schoolId, yearId].map((part) => String(part).replace(/[^a-zA-Z0-9_-]/g, "_")).join("__")}`;
/** Un passage à l'heure douteuse peut appartenir à un des jours qui précèdent sa réception. */
const UNRELIABLE_DAYS = 7;
/** Jour inconnu : horloge pas à l'heure (parfois l'an 2000) ou heure future. */
const unknownDay = (passage) => ["clock_unreliable", "future_time"].some((flag) => passage.flags?.includes(flag));
/** Cette personne est-elle peut-être venue ce jour-là ? Écart d'horloge connu : le jour lu et le jour corrigé ; sinon, les jours avant la réception. */
function doubtOn(passage, date, timeZone) {
  if (!unknownDay(passage)) return [passage.localDate, passage.correctedLocalDate].includes(date);
  const received = schoolToday(Date.parse(passage.receivedAt), timeZone);
  return date <= received && received <= addDays(date, UNRELIABLE_DAYS);
}

const instantOf = (date, time, timeZone) => {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  return wallTimeToInstant({ year, month, day, hour, minute, second: 0 }, timeZone);
};

/** Une ligne par classe qui a cours ce jour-là : ses heures en millisecondes. École sans aucune classe : une ligne par section. */
export function classLines({ classes, sections, date, timeZone, ...rest }) {
  const open = classes.filter((item) => item.active !== false);
  const all = open.length ? open : sections.map((section) => ({ id: `sans:${section}`, name: section, section }));
  return all.map((schoolClass) => ({ schoolClass, ...classTimeline({ schoolClass, classes: open, date, ...rest, periods: periodsFor(rest, date) }) })).filter((line) => line.works).map((line) => {
    const ms = (time) => (time ? instantOf(date, time, timeZone) : null);
    // Panne pendant les heures de cours : heures inconnues, la journée de 8 h à 16 h (comme « terminal muet »).
    return { ...line, section: studyClassSection(line.schoolClass), startMs: ms(line.hours?.start ?? line.arrival ?? "08:00"), rollCallMs: ms(line.rollCallAt), alertMs: ms(line.alertAt), verdictMs: ms(line.verdictAt), endMs: ms(line.endAt ?? "16:00") };
  });
}
export const openRanges = (lines) => (lines ?? []).map((line) => ({ from: line.startMs, to: line.endMs }));

/** Tout ce qui sert aux règles, pour l'année active. `staff` : lit aussi l'horaire publié, les attributions et les congés. */
export async function loadPresenceContext({ db, schoolId, school, staff = false, nowMs = Date.now(), yearId = school.activeSchoolYearId ?? "", date }) {
  const timeZone = resolveSchoolTimeZone(school.timeZone);
  const scoped = (name) => db.collection(name).where("schoolId", "==", schoolId).where("schoolYearId", "==", yearId);
  const [classes, periods, settings, pauses, connection, terminals, doubtful] = await Promise.all([
    scoped("classes").get().then(rowsOf), scoped("schedulePeriods").get().then(rowsOf),
    db.doc(attendanceSettingsPath(schoolId, yearId)).get(), readPauses(db, schoolId),
    readAttendanceConnection({ db, schoolId, timeZone }),
    db.collection("biometricTerminals").where("schoolId", "==", schoolId).get().then(rowsOf),
    db.collection("biometricPassages").where("schoolId", "==", schoolId).where("outcome", "==", "to_check").get().then(rowsOf),
  ]);
  const coverage = await Promise.all(terminals.map(async (terminal) => {
    const [snapshot, first] = await Promise.all([db.doc(`${TERMINAL_COVERAGE}/${terminal.id}`).get(), firstSyncOf(db, { ...terminal, schoolId })]);
    const state = coverageOf(snapshot.exists ? snapshot.data() : null, schoolId);
    return { id: terminal.id, name: terminal.name ?? "", retired: Boolean(terminal.replacedByTerminalId) || terminal.status === "disabled", since: first ? schoolToday(Date.parse(first), timeZone) : null,
      lastSyncAt: terminal.lastSyncAt ?? null, contactMs: contactOf(terminal, state.stateAt), ...state };
  }));
  const periodsOn = await readPeriodsOn({ db, schoolId, yearId, timeZone, classes, periods });
  const context = {
    schoolId, yearId, timeZone, nowMs, today: schoolToday(nowMs, timeZone), sections: getSchoolSections(school), classes, periods, periodsOn, connection, pauses, terminals: coverage,
    settings: settings.exists ? settings.data() : undefined,
    unreliable: doubtful.filter((passage) => !sureTime(passage) && !passage.resolution && passage.personId),
  };
  // Terminal en panne en ce moment : 15 minutes sans réponse, ou 40 minutes de silence complet pendant les cours (V4).
  const live = coverage.filter((terminal) => !terminal.retired && terminal.since), ranges = live.some((terminal) => terminal.stateAt) ? openRanges(classLines({ ...context, date: context.today })) : [];
  context.terminalDownNow = live.some((terminal) => terminalDown(terminal, nowMs) || terminalSilent(terminal, ranges, nowMs));
  if (!staff) return context;
  const [leaves, unavailabilities, schedule, teachers, assignments, activeTimetables] = await Promise.all([
    readLeaves(db, schoolId), readUnavailabilities(db, schoolId), db.doc(`${STAFF_SCHEDULES}/${schoolId}`).get(), scoped("teachers").get().then(rowsOf), scoped("pedagogicalAssignments").get().then(rowsOf),
    scoped("timetables").where("status", "==", "PUBLISHED").where("activePublished", "==", true).get().then(rowsOf),
  ]);
  // Aucune lecture de plus pour aujourd'hui, ni pour un horaire déjà en place ce jour-là.
  const before = date && activeTimetables.some((item) => (firstDayOf(item, timeZone) ?? date) > date);
  const published = before ? timetablesOnDay(await readPublications(db, schoolId, yearId), date, timeZone).published : activeTimetables;
  const entries = published.length ? composePublishedEntries({ published, classes,
    entries: (await Promise.all(published.map((timetable) => scoped("timetableEntries").where("scheduleId", "==", timetable.id).get().then(rowsOf)))).flat() }) : [];
  return { ...context, leaves, unavailabilities, schedule: schedule.exists ? schedule.data() : null, teachers, assignments: assignments.filter((item) => item.active !== false), entries, ...(date ? { periods: periodsFor(context, date) } : {}) };
}

/** Premier jour d'un horaire publié : sa date de départ (« Modifier »), sinon le jour de sa publication. Inconnu : null, il n'est jamais remplacé. */
function firstDayOf(item, timeZone) {
  if (item.changeState === "applied" && item.effectiveFrom) return item.effectiveFrom;
  const publishedMs = Date.parse(item.publishedAt ?? "");
  return Number.isNaN(publishedMs) ? null : schoolToday(publishedMs, timeZone);
}

/**
 * F1 (Pacifique, 26/12/2026), étendu le 30/12/2026 à la publication ordinaire et aux élèves : un jour passé se juge avec l'horaire de CE
 * jour-là. On remonte d'un horaire à celui qu'il a remplacé : noté dans `replaces` (« Modifier »), sinon retiré au même instant que sa
 * publication (« Publier » écrit la même heure sur les deux). Aucun horaire d'avant : rien n'est inventé, il reste.
 * all : tous les horaires publiés de l'année, en place ou remplacés.
 */
function timetablesOnDay(all, date, timeZone) {
  const later = (item) => { const first = firstDayOf(item, timeZone); return first !== null && first > date; };
  const replaced = new Set(), seen = new Set(), found = new Map(), wait = all.filter((item) => item.activePublished === true);
  while (wait.length) {
    const item = wait.shift();
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    const older = !later(item) ? [] : item.replaces?.length ? all.filter((row) => item.replaces.includes(row.id)) : all.filter((row) => row.activePublished === false && row.id !== item.id && row.updatedAt === item.publishedAt);
    if (!older.length) found.set(item.id, item);
    for (const row of older) { replaced.add(row.id); wait.push(row); }
  }
  // Première publication d'une section, après l'horaire de toute l'école : avant ce jour, ses classes suivaient l'horaire de toute l'école.
  const wholeSchool = [...found.values()].find((item) => !item.sectionId && !later(item));
  if (wholeSchool) for (const item of [...found.values()]) if (item.sectionId && later(item)) { found.delete(item.id); replaced.add(wholeSchool.id); }
  return { published: [...found.values()], replaced };
}

const readPublications = (db, schoolId, yearId) => db.collection("timetables").where("schoolId", "==", schoolId).where("schoolYearId", "==", yearId).where("status", "==", "PUBLISHED").get().then(rowsOf);
/**
 * Heures de cours de chaque jour, pour tous ceux qui jugent un jour passé (écran des élèves, fiche du personnel, tour des messages).
 * Sans changement d'heure gardé : undefined, rien de plus n'est lu et les heures en vigueur servent partout.
 */
export async function readPeriodsOn({ db, schoolId, yearId, timeZone, classes, periods }) {
  if (!periods.some((period) => Object.keys(period.publishedHours ?? {}).length)) return undefined;
  const all = await readPublications(db, schoolId, yearId), days = new Map();
  return (date) => {
    if (!days.has(date)) { const { published, replaced } = timetablesOnDay(all, date, timeZone); days.set(date, replaced.size ? periodsOnDay(periods, classes, published, replaced) : periods); }
    return days.get(date);
  };
}
const periodsFor = ({ periods, periodsOn }, date) => periodsOn?.(date) ?? periods;

/** Le terminal a-t-il tout envoyé pour ces heures ? Une seule réponse par horaire et par jour. */
function proofFor(context, date, passagesByTerminal) {
  const known = new Map();
  // Terminaux en service ce jour-là : un terminal ajouté plus tard, ou retiré avant, ne dit rien de ce jour.
  const terminals = context.terminals.filter((terminal) => terminal.since && terminal.since <= date && (!terminal.retired || (terminal.lastSyncAt && schoolToday(Date.parse(terminal.lastSyncAt), context.timeZone) >= date)))
    .map((terminal) => ({ ...terminal, passages: passagesByTerminal.get(terminal.id) ?? 0 }));
  const dayStartMs = instantOf(date, "00:00", context.timeZone);
  return (hours) => {
    const key = `${hours.start}-${hours.end}`;
    if (!known.has(key)) known.set(key, terminalProof({ terminals, dayStartMs, startMs: instantOf(date, hours.start, context.timeZone), endMs: instantOf(date, hours.end, context.timeZone) }));
    return known.get(key);
  };
}

function dayTools(context, date, passages) {
  const byTerminal = new Map();
  // Un passage à l'heure douteuse ne prouve pas que le terminal marchait ce jour-là.
  for (const passage of passages) if (!unknownDay(passage)) byTerminal.set(passage.terminalId, (byTerminal.get(passage.terminalId) ?? 0) + 1);
  const proof = proofFor(context, date, byTerminal);
  const doubted = new Set(context.unreliable.filter((passage) => doubtOn(passage, date, context.timeZone)).map((passage) => passage.personId));
  // Terminal neuf (Pacifique, 25/12/2026) : le jour du premier passage, personne n'est absent pour des heures d'avant ce passage.
  const firstDay = context.connection.since === date;
  const first = firstDay ? passages.filter((passage) => passage.localTime && sureTime(passage)).map((passage) => passage.localTime.slice(0, 5)).sort()[0] : null;
  const counted = absenceCountedOn(context.connection, date);
  return {
    counted: (hours) => (counted && firstDay && hours && !(first && first <= hours.start) ? "too_early" : counted),
    ended: (hours) => Boolean(hours) && context.nowMs >= instantOf(date, hours.end, context.timeZone),
    proof: (hours, personId) => (personId && doubted.has(personId) ? "to_verify" : proof(hours)),
  };
}
const rules = (context, date) => ({ periods: periodsFor(context, date), classes: context.classes.filter((item) => item.active !== false), settings: context.settings, pauses: context.pauses, sections: context.sections, blocks: context.blocks, date });

/** Heure d'un passage qui compte (jamais ignoré, incomplet, ou encore à vérifier). */
export function countedTime(passage) {
  if (passage.resolution) return passage.resolution.action === "accepted" ? passage.resolution.acceptedLocalTime ?? null : null;
  return ["present", "late", "not_school_day"].includes(passage.outcome) ? passage.localTime : null;
}

/** Journée de travail d'un membre du personnel : horaire publié d'un enseignant, « Horaires du personnel » pour les autres. */
function staffDays(context, date) {
  const base = rules(context, date), fullDay = schoolFullDay(base);
  const teacherIds = new Map();
  for (const teacher of context.teachers) if (teacher.userId && teacher.status !== "inactive") teacherIds.set(teacher.userId, [...(teacherIds.get(teacher.userId) ?? []), teacher.id]);
  return (person) => {
    const ids = teacherIds.get(person.personId) ?? [person.personId];
    // Horaire publié pour une autre section seulement, ou aucune attribution : statut et heure, sans retard.
    const entries = context.entries.filter((entry) => ids.includes(entry.teacherId));
    return person.personType === "teacher"
      ? teacherDayWithUnavailability({ ...base, published: entries.length > 0 && context.assignments.some((item) => ids.includes(item.teacherId)), entries,
        assignedClasses: base.classes.filter((item) => context.assignments.some((assignment) => ids.includes(assignment.teacherId) && assignment.classId === item.id)) }, unavailabilitiesOn(context.unavailabilities, person.personId, date))
      : staffDay(staffRule(context.schedule, { personId: person.personId, functionName: staffFunctionName(person), date }), fullDay, date);
  };
}

/** Passage un jour sans cours pour cette personne (ni pause, ni jour travaillé) : ni présence, ni retard. */
const offDay = (day, outcome) => !day.works && !day.paused && outcome === "not_school_day";
const LATE_RULE_MISSING = "late_rule_missing";
/**
 * P5 pour le personnel (Pacifique, 26/12/2026) : premier passage du jour après la fin de SA journée (sa dernière vacation) : gardé dans
 * l'historique, il ne donne ni présence ni retard. Heures non réglées (« hours » vide) : le passage compte comme avant.
 */
const AFTER_DAY = "after_day";
const afterDay = (day, time) => afterClasses(time, day.hours?.end);

/**
 * Passages du personnel tels que les écrans doivent les montrer : même résultat que la Fiche de présence. Chaque heure est comparée
 * à la journée de CETTE personne, jamais à l'heure limite des élèves. Heure non réglée : « Présent », avec la note.
 */
export function staffPassageRows(context, { date, people, passages }) {
  const dayOf = staffDays(context, date), days = new Map(people.map((person) => [person.personId, dayOf(person)]));
  const unknown = { works: true, hours: null, lateAfter: null };
  // Quelqu'un arrivé pendant sa journée : son passage du soir reste un « passage en plus ».
  const cameIn = new Set(passages.filter((passage) => { const time = countedTime(passage); return time && !afterDay(days.get(passage.personId) ?? unknown, time); }).map((passage) => passage.personId));
  return passages.map((passage) => {
    if (passage.personType !== "teacher" && passage.personType !== "staff") return passage;
    const accepted = passage.resolution?.action === "accepted", stored = accepted ? passage.resolution.acceptedOutcome ?? passage.outcome : passage.outcome;
    const time = countedTime(passage), day = days.get(passage.personId) ?? unknown;
    if (!time || offDay(day, stored)) return time ? { ...passage, lateAfter: null } : passage;
    const outcome = afterDay(day, time) && !cameIn.has(passage.personId) ? AFTER_DAY : presenceState({ arrival: { time }, day: { ...day, manualOnly: false } });
    const flags = passage.flags.filter((flag) => flag !== LATE_RULE_MISSING);
    return { ...passage, lateAfter: day.lateAfter ?? null, flags: day.works && !day.manualOnly && !day.lateAfter ? [...flags, LATE_RULE_MISSING] : flags,
      ...(accepted ? { resolution: { ...passage.resolution, acceptedOutcome: outcome } } : { outcome }) };
  });
}

/** Tout le personnel : un état par personne. manual : présences manuelles du jour. */
export function staffPresence(context, { date, people, passages, manual }) {
  const tools = dayTools(context, date, passages), dayOf = staffDays(context, date);
  const manualBy = new Map((manual ?? []).map((item) => [item.personId, item]));
  return people.map((person) => {
    const own = passages.filter((passage) => passage.personId === person.personId && !passage.flags?.includes("clock_unreliable"));
    const day = dayOf(person);
    const first = own.filter((passage) => !offDay(day, passage.resolution ? passage.acceptedOutcome : passage.outcome)).map((passage) => ({ time: countedTime(passage), passageId: passage.id })).filter((item) => item.time).sort((left, right) => left.time.localeCompare(right.time))[0];
    const after = Boolean(first) && afterDay(day, first.time), arrival = after ? undefined : first;
    const pending = own.find((passage) => !passage.resolution && ["to_check", "incomplete"].includes(passage.outcome));
    const leave = leaveOn(context.leaves, person.personId, date), entry = manualBy.get(person.personId);
    const state = presenceStateWithUnavailability({ manual: entry, arrival, day, leave, counted: tools.counted(day.hours), ended: tools.ended(day.hours), proof: () => (pending ? "to_verify" : tools.proof(day.hours, person.personId)) });
    return { personId: person.personId, state: pending && !entry && !arrival && !["on_leave", "unavailable", "paused", "info_only"].includes(state) ? "to_verify" : state,
      // Une présence manuelle n'a ni heure ni retard ; l'heure du terminal reste montrée pour information dans les autres cas.
      time: state.startsWith("manual_") ? null : arrival?.time ?? null, passageId: arrival?.passageId ?? pending?.id ?? null, lateAfter: day.lateAfter ?? null, hours: day.hours,
      ...(after ? { passedAfter: first.time } : {}),
      ...(state === "on_leave" ? { leave: { from: leave.from, to: leave.to } } : {}), ...(state.startsWith("manual_") ? { reason: entry.reason, recordedByName: entry.recordedByName ?? null, recordedAt: entry.recordedAt } : {}) };
  });
}

/** Classe d'un élève dans la liste de l'école (même correspondance que les cotes). */
export function studentClass(context, student) {
  const scope = { schoolId: context.schoolId, schoolYearId: context.yearId };
  const own = { ...scope, ...student };
  const subClass = student.subClassId && context.classes.find((item) => item.id === student.subClassId && item.active !== false);
  return subClass || (context.classes.find((item) => item.active !== false && studentMatchesAssignment(own, { classId: item.id, ...scope }, { ...scope, ...item }, context.classes.find((base) => base.id === operationalBaseClassId(item)))) ?? null);
}

/** Vacation et début des cours de l'élève ce jour-là, pour choisir SA limite de retard ; null = classe inconnue. */
export function studentShift(context, student, date) {
  const schoolClass = student.className ? studentClass(context, { status: "ACTIVE", ...student }) : null;
  return schoolClass ? classShift(schoolClass, { periods: periodsFor(context, date), settings: context.settings, date }) : null;
}

/**
 * P5 (26/12/2026) : ce passage d'élève est-il après la fin de SES cours ? arrival : sa limite de retard, si l'horaire est inconnu.
 * Classe introuvable dans une école qui a des classes : on ne sait pas, le passage compte comme avant.
 */
export function studentAfterClasses(context, student, date, time, arrival) {
  const known = studentShift(context, student, date);
  if (!known && context.classes.some((item) => item.active !== false)) return false;
  return afterClasses(time, classEnd(known, arrival));
}

/**
 * Élèves : ce que veut dire « aucune présence enregistrée » ce jour-là, le même pour toute une classe. « Absent » à l'heure du
 * verdict (26/12/2026, presenceVerdict.js). Classe sans fiche, ou ni horaire ni heure d'arrivée : heures inconnues, donc jamais
 * « Absent ». Terminal en panne au moment du verdict : « À vérifier ». Le retard d'un élève est décidé à son passage.
 */
export function classPresence(context, { date, schoolClass, section, passages }) {
  const line = schoolClass ? { schoolClass, ...classTimeline({ ...rules(context, date), schoolClass }) } : null;
  const day = line ? { ...line, hours: line.verdictAt ? { start: line.hours?.start ?? line.arrival, end: line.verdictAt } : null }
    : schoolPauseOn(context.pauses, context.sections, date) || pauseOn(context.pauses, section, date) ? { works: false, hours: null, paused: true } : { works: true, hours: null };
  const tools = dayTools(context, date, passages), down = date === context.today && context.terminalDownNow;
  // V7 : une coupure de moins de 15 minutes est oubliée seulement si TOUTES les données de la journée sont ensuite reçues.
  const short = dayTools({ ...context, terminals: context.terminals.map((terminal) => ({ ...terminal, unreachable: longCuts(terminal.unreachable) })) }, date, passages);
  const proof = (personId) => {
    const found = tools.proof(day.hours, personId);
    if (found === "to_verify" && short.proof(day.hours, personId) === "complete") return "complete";
    return found === "waiting" && down ? "to_verify" : found;
  };
  // V6 : ni horaire ni heure d'arrivée, personne ne peut rien dire : à vérifier à la main.
  const unset = Boolean(line?.works && !line.verdictAt) && date <= context.today;
  const state = (extra = {}) => {
    const found = presenceState({ day, counted: tools.counted(day.hours), ended: tools.ended(day.hours), proof: () => proof(extra.personId), ...extra });
    return found === "unknown_hours" && unset ? "to_verify" : found;
  };
  return { day, line, state };
}
export const studentSection = (student) => normalizeSchoolSection(student.section) ?? normalizeSchoolSection(student.className ? getClassSection(student.className) : undefined);

/** Rien reçu depuis plus de 24 heures : même délai que le tableau du Super admin. */
const SILENT_MS = 24 * 60 * 60_000;
/** Dernier envoi et état des terminaux en service, pour « En attente des données du terminal (dernier envoi à …) ». */
export function terminalNotice(context) {
  const active = context.terminals.filter((terminal) => !terminal.retired && terminal.since);
  if (!active.length) return null;
  const oldest = (field) => active.map((terminal) => terminal[field]).sort((left, right) => String(left ?? "").localeCompare(String(right ?? "")))[0] ?? null;
  // Alerte simple pour l'école (règle 6, 25/12/2026) : jamais la nuit, le dimanche ou pendant les vacances.
  const { classes, periods, settings, pauses, sections, timeZone, nowMs } = context;
  const openSince = (fromMs) => schoolOpenBetween({ classes, periods, settings, pauses, sections, timeZone, fromMs, toMs: nowMs });
  const kindOf = ({ state, lastSyncAt }) => (state === "password-refused" || state === "clock-wrong" ? state
    : state === "unreachable" ? (openSince(nowMs - 1) ? state : null) : lastSyncAt && nowMs - Date.parse(lastSyncAt) >= SILENT_MS && openSince(Date.parse(lastSyncAt)) ? "silent" : null);
  const alerts = active.map((terminal) => ({ kind: kindOf(terminal), name: terminal.name, lastSyncAt: terminal.lastSyncAt })).filter((item) => item.kind);
  return { alerts, lastSyncAt: oldest("lastSyncAt"), completeUntil: oldest("completeUntil"), problem: active.find((terminal) => terminal.state && terminal.state !== "ok")?.state ?? null };
}
