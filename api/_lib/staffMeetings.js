// « Réunions » à une date et une heure (F2). Espace à part « staffMeetings », lu et écrit par le serveur seulement (règle générale
// « tout refuser » de firestore.rules, inchangée ; oui de Pacifique, 28/12/2026).
// Écrit : l'Administrateur et le Secrétaire, pour toute l'école (Pacifique, 29/12/2026) ; la Direction des études (Directeur des études,
// Préfet, Directeur primaire, Directrice maternelle), dans ses sections. Lit : les mêmes ; un enseignant, seulement les siennes. Personne d'autre.
// Notification et historique de l'école : la date et l'heure, jamais le titre, le lieu ni un nom.
import { resolveSchoolTimeZone, wallTimeToInstant } from "./biometricSync.js";
import { addDays, pauseOn, schoolToday, validDay } from "./leaveRules.js";
import { meetingOver, overlaps, validTime, whenText } from "./meetingRules.js";
import { readPauses } from "./schoolLeave.js";
import { canManageSections, resolveSectionAuthority } from "./sectionAuthority.js";
import { staffFunctionLabel } from "./staffLabels.js";
import { comparableSection, teacherSections } from "./studySectionScope.js";
import { composePublishedEntries, scheduledTimetables } from "./timetableValidationBundle.js";
import { createClassSectionResolver } from "../../src/utils/classSection.js";

export const STAFF_MEETINGS = "staffMeetings";
export const DIRECTION = "study_director";
/** Toute l'école, même avec des sections sur le compte : ailleurs non plus, leur accès n'en dépend pas. */
const WHOLE_SCHOOL = ["school_admin", "secretary"];
const MANAGERS = [DIRECTION, ...WHOLE_SCHOOL];
const TITLE_MAX = 80;
const PLACE_MAX = 80;
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

export class StaffMeetingError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
const refuse = (status, code, message) => new StaffMeetingError(status, code, message);
const clean = (value) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");
const unique = (values) => [...new Set(values)];
const rowsOf = (snapshot) => snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id }));
export const activeAccount = (user) => Boolean(user) && user.status !== "inactive" && user.status !== "archived" && user.active !== false && user.disabled !== true && !user.archivedAt;

/** Date et heure de l'école en ce moment. */
export function schoolNow(nowMs, timeZone) {
  return { date: schoolToday(nowMs, timeZone), time: new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(nowMs)) };
}
export function schoolInstant(date, time, timeZone) {
  const [year, month, day] = date.split("-").map(Number), [hour, minute] = time.split(":").map(Number);
  return wallTimeToInstant({ year, month, day, hour, minute, second: 0 }, timeZone);
}

async function member(db, caller, body, roles) {
  const schoolId = typeof body?.schoolId === "string" ? body.schoolId.trim() : "";
  if (!schoolId || schoolId.includes("/") || caller?.schoolId !== schoolId || !roles.includes(caller.role)) throw refuse(403, "permission-denied", "Action refusée pour ce compte.");
  const [userSnapshot, schoolSnapshot] = await Promise.all([db.doc(`users/${caller.uid}`).get(), db.doc(`schools/${schoolId}`).get()]);
  const user = userSnapshot.exists ? userSnapshot.data() : null, school = schoolSnapshot.exists ? schoolSnapshot.data() : null;
  if (!activeAccount(user) || user.role !== caller.role || user.schoolId !== schoolId) throw refuse(403, "permission-denied", "Compte non autorisé.");
  if (!school || school.status !== "active") throw refuse(409, "failed-precondition", "École inactive.");
  if (!school.activeSchoolYearId) throw refuse(409, "failed-precondition", "Aucune année scolaire active.");
  const authority = resolveSectionAuthority(user, school);
  return { db, schoolId, school, user, uid: caller.uid, yearId: school.activeSchoolYearId, timeZone: resolveSchoolTimeZone(school.timeZone),
    authority: WHOLE_SCHOOL.includes(user.role) ? { ...authority, wholeSchool: true, sections: [...authority.schoolSections] } : authority };
}
const scoped = (actor, name) => actor.db.collection(name).where("schoolId", "==", actor.schoolId).where("schoolYearId", "==", actor.yearId);

/**
 * Enseignants actifs que ce compte peut convoquer : ceux de ses sections (compte, fiche ou classe où ils enseignent). Comme dans la
 * liste des enseignants, un enseignant sans aucune section reste visible par toute la Direction. `sections` : seulement celles du compte.
 */
async function invitable(actor) {
  if (!actor.authority.sections.length) return [];
  const [teachers, assignments, classes, accounts] = await Promise.all([scoped(actor, "teachers").get().then(rowsOf), scoped(actor, "pedagogicalAssignments").where("active", "==", true).get().then(rowsOf),
    scoped(actor, "classes").get().then(rowsOf), actor.db.collection("users").where("schoolId", "==", actor.schoolId).where("role", "==", "teacher").get().then(rowsOf)]);
  const sectionOfClass = createClassSectionResolver({ classes });
  const classSection = new Map(classes.map((item) => [item.id, sectionOfClass(item)]));
  return accounts.filter(activeAccount).flatMap((account) => {
    const files = teachers.filter((teacher) => teacher.userId === account.id);
    if (!files.length) return [];
    const ids = files.map((file) => file.id);
    const all = unique([...files.flatMap((file) => teacherSections(file, account)), ...assignments.filter((item) => ids.includes(item.teacherId)).map((item) => classSection.get(item.classId))].filter(Boolean).map(comparableSection));
    const sections = actor.authority.sections.filter((section) => all.includes(section));
    if (all.length && !sections.length) return [];
    return [{ userId: account.id, teacherIds: ids, name: clean(account.name) || "Enseignant", sections, noSection: !all.length }];
  }).sort((left, right) => left.name.localeCompare(right.name, "fr"));
}

const cleanStep = (value) => {
  const title = clean(value.title), place = clean(value.place);
  if (!title || title.length > TITLE_MAX) throw refuse(400, "invalid-argument", `Donnez un titre à la réunion (${TITLE_MAX} caractères au plus).`);
  if (place.length > PLACE_MAX) throw refuse(400, "invalid-argument", `Lieu trop long : ${PLACE_MAX} caractères au plus.`);
  if (!validDay(value.date)) throw refuse(400, "invalid-argument", "Indiquez la date de la réunion.");
  if (!validTime(value.startTime) || !validTime(value.endTime)) throw refuse(400, "invalid-argument", "Indiquez l'heure de début et l'heure de fin.");
  if (value.endTime <= value.startTime) throw refuse(400, "invalid-argument", "L'heure de fin doit être après l'heure de début.");
  const audience = ["all", "section", "chosen"].includes(value.audience) ? value.audience : "";
  if (!audience) throw refuse(400, "invalid-argument", "Choisissez les enseignants concernés.");
  return { title, place, date: value.date, startTime: value.startTime, endTime: value.endTime, audience };
};

/** Les convoqués et les sections touchées. Seul un compte qui a TOUTES ces sections pourra modifier ou annuler (Pacifique, 28/12/2026). */
function audienceOf(actor, body, audience, people, known) {
  const mine = actor.authority.sections;
  if (audience === "section") {
    if (!mine.includes(body.section)) throw refuse(403, "permission-denied", "Cette section n'est pas dans votre compte.");
    const teacherUserIds = people.filter((person) => person.noSection || person.sections.includes(body.section)).map((person) => person.userId);
    if (!teacherUserIds.length) throw refuse(400, "invalid-argument", "Aucun enseignant actif dans cette section.");
    return { sections: [body.section], teacherUserIds };
  }
  if (audience === "all") {
    // « Tous » d'une réunion existante garde ses sections : changer l'heure ne convoque jamais une section de plus.
    const sections = known?.audience === "all" ? known.sections : mine;
    const all = people.filter((person) => person.noSection || person.sections.some((section) => sections.includes(section)));
    if (!all.length) throw refuse(400, "invalid-argument", "Aucun enseignant actif dans vos sections.");
    return { sections: [...sections], teacherUserIds: all.map((person) => person.userId) };
  }
  const wanted = unique(Array.isArray(body.teacherUserIds) ? body.teacherUserIds : []);
  if (!wanted.length) throw refuse(400, "invalid-argument", "Choisissez au moins un enseignant.");
  const chosen = people.filter((person) => wanted.includes(person.userId));
  if (chosen.length !== wanted.length) throw refuse(400, "invalid-argument", "Un enseignant choisi n'est plus actif ou n'est pas dans vos sections. La liste est rechargée.");
  const touched = mine.filter((section) => chosen.some((person) => person.sections.includes(section)));
  return { sections: touched.length ? touched : [...mine], teacherUserIds: chosen.map((person) => person.userId) };
}

const className = (item) => (item.subClassLabel && !String(item.name).trim().endsWith(item.subClassLabel) ? `${item.name} ${item.subClassLabel}` : item.name);
/** Horaires en place à cette date : un changement déjà prévu (F1) remplace l'horaire actuel dès sa date de départ. */
async function timetablesAt(actor, date) {
  const [active, waiting] = await Promise.all([scoped(actor, "timetables").where("status", "==", "PUBLISHED").where("activePublished", "==", true).get().then(rowsOf),
    scoped(actor, "timetables").where("changeState", "==", "scheduled").get().then(rowsOf)]);
  // Du plus proche au plus lointain, comme à l'écran des horaires.
  return scheduledTimetables([...active, ...waiting]).filter((item) => item.effectiveFrom <= date)
    .reduce((published, change) => [...published.filter((item) => !change.replaces.includes(item.id)), change], active);
}
/** Cours publiés des convoqués à cette date et à cette heure (jamais une section en vacances). L'horaire n'est que lu. */
async function coursesDuring(actor, meeting, people) {
  const invited = people.filter((person) => meeting.teacherUserIds.includes(person.userId));
  const published = await timetablesAt(actor, meeting.date);
  if (!published.length) return [];
  const [classes, periods, subjects, pauses, ...lists] = await Promise.all([scoped(actor, "classes").get().then(rowsOf), scoped(actor, "schedulePeriods").get().then(rowsOf), scoped(actor, "subjects").get().then(rowsOf), readPauses(actor.db, actor.schoolId),
    ...published.map((timetable) => scoped(actor, "timetableEntries").where("scheduleId", "==", timetable.id).get().then(rowsOf))]);
  const byId = (rows) => new Map(rows.map((row) => [row.id, row])), classById = byId(classes), periodById = byId(periods), subjectById = byId(subjects);
  const sectionOfClass = createClassSectionResolver({ classes }), newHours = new Map(published.map((item) => [item.id, item.changeState === "scheduled" ? item.plannedHours : null]));
  const day = DAYS[new Date(`${meeting.date}T12:00:00Z`).getUTCDay()];
  return composePublishedEntries({ published, classes, entries: lists.flat() }).flatMap((entry) => {
    const person = invited.find((item) => item.teacherIds.includes(entry.teacherId)), period = newHours.get(entry.scheduleId)?.[entry.periodId] ?? periodById.get(entry.periodId), schoolClass = classById.get(entry.classId);
    if (!person || !period || !schoolClass || entry.active === false || entry.dayOfWeek !== day || !overlaps(period, meeting) || pauseOn(pauses, sectionOfClass(schoolClass), meeting.date)) return [];
    return [{ id: entry.id, userId: person.userId, teacherName: person.name, subject: subjectById.get(entry.subjectId)?.name ?? "", className: className(schoolClass), startTime: period.startTime, endTime: period.endTime }];
  }).sort((left, right) => left.teacherName.localeCompare(right.teacherName, "fr") || left.startTime.localeCompare(right.startTime));
}

const shared = ({ id, title, place, date, startTime, endTime, status, previous }) => ({ id, title, place: place ?? "", date, startTime, endTime, status, previous: previous ?? null });
const bySoonest = (left, right) => `${left.date}${left.startTime}`.localeCompare(`${right.date}${right.startTime}`);

/** Lecture. Administrateur et Secrétaire : toutes. Direction : les réunions qui touchent au moins une de ses sections. Enseignant : les siennes, à venir ou du jour. */
export async function readStaffMeetings({ db, caller, body, nowMs = Date.now() }) {
  const actor = await member(db, caller, body, [...MANAGERS, "teacher"]);
  const now = schoolNow(nowMs, actor.timeZone);
  if (actor.user.role === "teacher") {
    const own = rowsOf(await db.collection(STAFF_MEETINGS).where("teacherUserIds", "array-contains", actor.uid).get());
    return { today: now.date, meetings: own.filter((item) => item.schoolId === actor.schoolId && item.schoolYearId === actor.yearId && item.date >= now.date).sort(bySoonest).map(shared) };
  }
  const rows = rowsOf(await scoped(actor, STAFF_MEETINGS).get()).filter((item) => (item.sections ?? []).some((section) => actor.authority.sections.includes(section)));
  const over = (item) => meetingOver(item, now);
  const upcoming = rows.filter((item) => !over(item)).sort(bySoonest), ended = rows.filter(over).sort((left, right) => bySoonest(right, left));
  const meetings = [...upcoming, ...ended].map((item) => {
    const canEdit = item.status !== "cancelled" && !over(item) && canManageSections(actor.authority, item.sections);
    return { ...shared(item), over: over(item), audience: item.audience, sections: item.sections, wholeSchool: actor.authority.schoolSections.every((section) => item.sections.includes(section)), teacherCount: item.teacherUserIds.length, version: item.version, canEdit, ...(canEdit ? { teacherUserIds: item.teacherUserIds } : {}),
      createdBy: item.createdBy, createdAt: item.createdAt, updatedBy: item.updatedBy ?? null, updatedAt: item.updatedAt ?? null, cancelledBy: item.cancelledBy ?? null, cancelledAt: item.cancelledAt ?? null };
  });
  const people = body?.withPeople === true ? (await invitable(actor)).map(({ userId, name, sections }) => ({ userId, name, sections })) : undefined;
  return { today: now.date, sections: actor.authority.sections, wholeSchool: actor.authority.wholeSchool, meetings, ...(people ? { people } : {}) };
}

const authorOf = (actor) => ({ uid: actor.uid, name: clean(actor.user.name), function: staffFunctionLabel(actor.user) });
const meetingId = (body) => {
  const id = typeof body.id === "string" && body.id ? body.id : null;
  if (id && !/^[A-Za-z0-9_-]{1,160}$/.test(id)) throw refuse(400, "invalid-argument", "Réunion invalide.");
  return id;
};
/** La réunion existe, dans cette école, dans TOUTES les sections du compte, et personne ne l'a changée entre-temps. */
function checkPrior(actor, prior, body, now) {
  if (!prior || prior.schoolId !== actor.schoolId || !(prior.sections ?? []).some((section) => actor.authority.sections.includes(section))) throw refuse(404, "not-found", "Cette réunion n'existe plus. La liste est rechargée.");
  if (!canManageSections(actor.authority, prior.sections)) throw refuse(403, "permission-denied", "Cette réunion touche une section qui n'est pas dans votre compte : vous pouvez la voir, pas la changer.");
  if (prior.version !== body.version) {
    const last = prior.cancelledBy ?? prior.updatedBy ?? prior.createdBy;
    throw refuse(409, "stale-card", `${last.name || last.function} (${last.function}) vient de changer cette réunion. Vos changements ne sont pas enregistrés : la réunion est rechargée, vérifiez puis recommencez.`);
  }
  if (prior.status === "cancelled") throw refuse(409, "failed-precondition", "Cette réunion est déjà annulée.");
  if (meetingOver(prior, now)) throw refuse(409, "failed-precondition", "Cette réunion est déjà passée : elle reste dans la liste, sans changement.");
}

const NOTICES = {
  created: { title: "Nouvelle réunion", body: (when) => `Elle est prévue le ${when}. Détail dans «\u00a0Mes réunions\u00a0».` },
  updated: { title: "Réunion modifiée", body: (when) => `Maintenant prévue le ${when}. Détail dans «\u00a0Mes réunions\u00a0».` },
  cancelled: { title: "Réunion annulée", body: (when) => `Elle était prévue le ${when}.` },
  removed: { title: "Réunion annulée pour vous", body: (when) => `Elle était prévue le ${when}.` },
};
/** Jamais de message la nuit, comme les présences : gardé dans la réunion, il part au premier passage du matin. */
const DAY_START = "05:00", DAY_END = "22:00";
export const quietHours = (nowMs, timeZone) => { const { time } = schoolNow(nowMs, timeZone); return time < DAY_START || time >= DAY_END; };
/** Un seul message par enseignant au matin : le dernier ; ajoutée puis changée = « Nouvelle réunion », ajoutée puis annulée = rien. */
function merged(waiting, fresh) {
  const byUser = new Map(waiting.map((notice) => [notice.recipientUserId, notice]));
  for (const { kind, build, prior } of fresh) {
    const notice = { ...build(kind), ...(kind === "updated" ? { known: prior } : {}) }, held = byUser.get(notice.recipientUserId), unseen = held?.title === NOTICES.created.title;
    if (unseen && ["cancelled", "removed"].includes(kind)) byUser.delete(notice.recipientUserId);
    else if (unseen) byUser.set(notice.recipientUserId, build("created"));
    else if (kind === "created" && held) byUser.set(notice.recipientUserId, build("updated"));
    // Déplacée puis annulée la même nuit : l'enseignant lit l'heure qu'il connaît.
    else if (held?.known) byUser.set(notice.recipientUserId, kind === "updated" ? { ...notice, known: held.known } : { ...notice, body: NOTICES[kind].body(whenText(held.known)) });
    else byUser.set(notice.recipientUserId, notice);
  }
  return [...byUser.values()];
}
/** Notification d'un enseignant (cloche et téléphone). Jamais livrée après la réunion. */
export function meetingNotice({ id, userId, meeting, title, body, sendBefore, nowIso }) {
  return { id, schoolId: meeting.schoolId, schoolYearId: meeting.schoolYearId, recipientUserId: userId, type: "staff_meeting", destination: "/dashboard", title, body, sendBefore: new Date(sendBefore).toISOString(), createdAt: nowIso, read: false };
}
/** « known » (l'heure connue avant) sert la nuit seulement ; jamais dans la notification. */
export const withoutKnown = ({ known: _known, ...notice }) => notice;
const notices = (actor, meeting, kind, userIds, nowIso, prior = meeting) => userIds.map((userId) => ({ kind, prior: { date: prior.date, startTime: prior.startTime, endTime: prior.endTime }, build: (as) => meetingNotice({
  id: `staff_meeting_${meeting.id}_${meeting.version}_${userId}`, userId, meeting, title: NOTICES[as].title, body: NOTICES[as].body(whenText(meeting)), sendBefore: schoolInstant(meeting.date, meeting.endTime, actor.timeZone), nowIso }) }));
/** Enregistre la réunion avec ses messages : envoyés le jour, gardés la nuit. */
function store(transaction, actor, ref, meeting, fresh, nowMs) {
  const all = merged(meeting.waiting ?? [], fresh), night = quietHours(nowMs, actor.timeZone);
  transaction.set(ref, { ...meeting, waiting: night ? all : [], hasWaiting: night && all.length > 0 });
  if (!night) for (const notice of all) transaction.set(actor.db.doc(`notifications/${notice.id}`), withoutKnown(notice));
}
/** Historique de l'école : la date et l'heure seulement. Qui a fait quoi reste dans la réunion, visible par ceux qui la gèrent. */
function audit(transaction, actor, meeting, event, text, nowIso) {
  const ref = actor.db.collection("auditLogs").doc();
  transaction.set(ref, { id: ref.path.split("/")[1], eventType: `${STAFF_MEETINGS}.${event}`, schoolId: actor.schoolId, actorRole: actor.user.role, actorName: actor.user.role === DIRECTION ? "Direction des études" : staffFunctionLabel(actor.user), action: text, resourceType: STAFF_MEETINGS, source: "server", createdAt: nowIso });
}

const sameHours = (left, right) => left.startTime === right.startTime && left.endTime === right.endTime;
const sameTime = (left, right) => left.date === right.date && sameHours(left, right);
/** Mêmes enseignants, ou mêmes sections, quel que soit l'ordre. */
const sameList = (left, right) => left.length === right.length && left.every((item) => right.includes(item));
/** Contrôles communs à l'enregistrement et à l'avertissement : compte, sections, date, convoqués. */
async function prepare({ db, caller, body, nowMs }) {
  const actor = await member(db, caller, body, MANAGERS);
  if (!actor.authority.sections.length) throw refuse(403, "permission-denied", "Aucune section n'est attribuée à votre compte.");
  const id = meetingId(body), now = schoolNow(nowMs, actor.timeZone), step = cleanStep(body);
  if (step.date > addDays(now.date, 366)) throw refuse(400, "invalid-argument", "Date trop lointaine : vérifiez l'année.");
  if (meetingOver(step, now) || (step.date === now.date && step.startTime <= now.time)) throw refuse(400, "invalid-argument", "Cette date ou cette heure est déjà passée.");
  const [before, people] = await Promise.all([id ? db.doc(`${STAFF_MEETINGS}/${id}`).get() : null, invitable(actor)]);
  const known = before?.exists ? before.data() : null;
  if (id) checkPrior(actor, known, body, now);
  const value = { ...step, ...audienceOf(actor, body, step.audience, people, known) };
  // Mêmes enseignants choisis : les sections touchées restent celles du départ, même si un compte plus large change l'heure.
  if (known?.audience === "chosen" && value.audience === "chosen" && sameList(known.teacherUserIds, value.teacherUserIds)) value.sections = known.sections;
  return { actor, id, now, people, known, value };
}

/**
 * Avertissement pendant la saisie : les cours des convoqués à cette date et à cette heure. Lecture seule, il informe et ne bloque rien
 * (Pacifique, 29/12/2026) : l'enregistrement n'en dépend pas. À la modification : seulement si la date, l'heure ou un enseignant ajouté change.
 */
export async function readMeetingCourses({ db, caller, body, nowMs = Date.now() }) {
  // Le titre peut encore manquer pendant la saisie.
  const { actor, people, known, value } = await prepare({ db, caller, body: { ...body, title: "En cours de saisie", place: "" }, nowMs });
  if (known && sameTime(known, value) && value.teacherUserIds.every((userId) => known.teacherUserIds.includes(userId))) return { teachers: 0, courses: [] };
  const courses = await coursesDuring(actor, value, people);
  return { teachers: new Set(courses.map((course) => course.userId)).size, courses: courses.map(({ userId: _userId, ...course }) => course) };
}

/** Ce qui vient de changer, pour « Avant : … » ; un ancien changement d'un autre élément reste affiché. `{}` : seulement le titre ou les enseignants. */
const previousOf = (prior, value) => ({ ...(prior.previous ?? {}), ...(prior.date !== value.date ? { date: prior.date } : {}),
  ...(!sameHours(prior, value) ? { startTime: prior.startTime, endTime: prior.endTime } : {}), ...((prior.place ?? "") !== value.place ? { place: prior.place ?? "" } : {}) });

/** Ajoute ou modifie, dès le premier envoi : un cours à la même heure ne refuse ni ne retarde rien. L'horaire des cours n'est jamais touché. */
export async function saveStaffMeeting({ db, caller, body, nowMs = Date.now() }) {
  const { actor, id, now, value } = await prepare({ db, caller, body, nowMs });
  const ref = id ? db.doc(`${STAFF_MEETINGS}/${id}`) : db.collection(STAFF_MEETINGS).doc(), cardId = ref.path.split("/")[1], nowIso = new Date(nowMs).toISOString(), by = authorOf(actor);
  return db.runTransaction(async (transaction) => {
    const snapshot = id ? await transaction.get(ref) : null, prior = snapshot?.exists ? snapshot.data() : null;
    if (id) checkPrior(actor, prior, body, now);
    if (!prior) {
      const meeting = { id: cardId, schoolId: actor.schoolId, schoolYearId: actor.yearId, ...value, status: "planned", version: 1, scheduledAt: nowIso, createdBy: by, createdAt: nowIso };
      store(transaction, actor, ref, meeting, notices(actor, meeting, "created", meeting.teacherUserIds, nowIso), nowMs);
      audit(transaction, actor, meeting, "created", `Réunion ajoutée : ${whenText(meeting)}`, nowIso);
      return { id: cardId, saved: true };
    }
    const moved = !sameTime(prior, value), people = !sameList(prior.teacherUserIds, value.teacherUserIds);
    const seen = moved || prior.title !== value.title || (prior.place ?? "") !== value.place;
    // Changer seulement la section s'enregistre aussi (petite école : mêmes enseignants), sans message de plus.
    if (!seen && !people && prior.audience === value.audience && sameList(prior.sections ?? [], value.sections)) return { id: cardId, saved: true };
    const meeting = { ...prior, ...value, version: prior.version + 1, updatedBy: by, updatedAt: nowIso, previous: previousOf(prior, value), ...(moved ? { scheduledAt: nowIso } : {}) };
    const kept = value.teacherUserIds.filter((userId) => prior.teacherUserIds.includes(userId));
    store(transaction, actor, ref, meeting, [
      ...(seen ? notices(actor, meeting, "updated", kept, nowIso, prior) : []),
      ...notices(actor, meeting, "created", value.teacherUserIds.filter((userId) => !kept.includes(userId)), nowIso),
      // Un enseignant retiré connaît l'ancienne date, pas la nouvelle.
      ...notices(actor, { ...prior, version: meeting.version }, "removed", prior.teacherUserIds.filter((userId) => !kept.includes(userId)), nowIso),
    ], nowMs);
    audit(transaction, actor, meeting, "updated", `Réunion modifiée : ${whenText(meeting)}${moved ? ` (avant : ${whenText(prior)})` : ""}`, nowIso);
    return { id: cardId, saved: true };
  });
}

/** Annuler : la réunion n'est jamais effacée, elle reste visible avec « Annulée par… ». */
export async function cancelStaffMeeting({ db, caller, body, nowMs = Date.now() }) {
  const actor = await member(db, caller, body, MANAGERS);
  const id = meetingId(body), now = schoolNow(nowMs, actor.timeZone), nowIso = new Date(nowMs).toISOString();
  if (!id) throw refuse(400, "invalid-argument", "Réunion invalide.");
  const ref = db.doc(`${STAFF_MEETINGS}/${id}`);
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref), prior = snapshot.exists ? snapshot.data() : null;
    checkPrior(actor, prior, body, now);
    const meeting = { ...prior, status: "cancelled", version: prior.version + 1, cancelledBy: authorOf(actor), cancelledAt: nowIso };
    store(transaction, actor, ref, meeting, notices(actor, meeting, "cancelled", meeting.teacherUserIds, nowIso), nowMs);
    audit(transaction, actor, meeting, "cancelled", `Réunion annulée : ${whenText(meeting)}`, nowIso);
    return { id, saved: true };
  });
}

export const STAFF_MEETING_ACTIONS = Object.freeze({ "staff-meetings": readStaffMeetings, "staff-meeting-courses": readMeetingCourses, "save-staff-meeting": saveStaffMeeting, "cancel-staff-meeting": cancelStaffMeeting });
