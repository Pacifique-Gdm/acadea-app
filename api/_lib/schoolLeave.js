// « Vacances et congés » (oui de Pacifique, 25/12/2026). Deux espaces, écrits et lus par le serveur seulement (règle générale
// « tout refuser » de firestore.rules, inchangée) : « schoolPauses » et « staffLeaves ».
// Administrateur et Secrétaire : mêmes droits, motif compris. Tous les autres : « En congé » et les dates, jamais le type ni le
// motif (« Maladie » en dit déjà trop). Enseignant : seulement ses propres congés, avec leur motif (Pacifique, 25/12/2026, VC6).
// Parents : seulement les pauses des sections de leurs enfants. Les indisponibilités validées s'ajoutent en lecture seule.
import { BiometricSyncError, attendanceSettingsId, listDeskPeople, resolveSchoolTimeZone } from "./biometricSync.js";
import { LEAVE_TYPES, canDelete, leaveOn, pauseOn, periodStatus, pauseStatus, resumeDate, schoolToday, validDay } from "./leaveRules.js";
import { staffFunctionName, weekDayOf } from "./presenceRules.js";
import { getSchoolSections, normalizeSchoolSection, resolveSectionAuthority } from "./sectionAuthority.js";
import { AWAY_LABEL, teacherAway } from "./teacherAway.js";
import { readUnavailabilities } from "./teacherUnavailability.js";
import { unavailabilityCard } from "./teacherUnavailabilityRules.js";
import { composePublishedEntries, getClassSection, resolveAttendanceSchoolDays, studyClassSection } from "./timetableValidationBundle.js";

export const SCHOOL_PAUSES = "schoolPauses";
export const STAFF_LEAVES = "staffLeaves";
const EDITORS = Object.freeze({ school_admin: "Administrateur", secretary: "Secrétaire" });
const READERS = new Set(["cashier", "discipline_director", "study_director", "teacher", "pedagogical_advisor", "orientation_advisor", "prefect", "librarian"]);
const NAME_MAX = 80;
const REASON_MAX = 200;
const refuse = (statusCode, code, message) => new BiometricSyncError(statusCode, code, message);
const clean = (value) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");
const frenchDay = (date) => date.split("-").reverse().join("/");
const datesText = ({ from, to }) => (!to ? `depuis le ${frenchDay(from)}, fin pas encore fixée` : from === to ? `le ${frenchDay(from)}` : `du ${frenchDay(from)} au ${frenchDay(to)}`);
const activeUser = (user) => Boolean(user) && user.status !== "inactive" && user.active !== false && user.disabled !== true && !user.archivedAt;

export async function member(db, caller, body, allowed) {
  const schoolId = typeof body?.schoolId === "string" ? body.schoolId.trim() : "";
  if (!schoolId || caller?.schoolId !== schoolId || !allowed(caller.role)) throw refuse(403, "permission-denied", "Action refusée pour ce compte.");
  const [userSnapshot, schoolSnapshot] = await Promise.all([db.doc(`users/${caller.uid}`).get(), db.doc(`schools/${schoolId}`).get()]);
  const user = userSnapshot.exists ? userSnapshot.data() : null;
  if (!activeUser(user) || user.role !== caller.role || user.schoolId !== schoolId) throw refuse(403, "permission-denied", "Compte non autorisé.");
  const school = schoolSnapshot.exists ? schoolSnapshot.data() : null;
  if (!school || school.status !== "active") throw refuse(409, "failed-precondition", "École inactive.");
  return { schoolId, school, user, uid: caller.uid, role: caller.role, name: user.name ?? caller.name ?? "" };
}
const editor = (db, caller, body) => member(db, caller, body, (role) => Boolean(EDITORS[role]));

export async function readPauses(db, schoolId) {
  return (await db.collection(SCHOOL_PAUSES).where("schoolId", "==", schoolId).get()).docs.map((doc) => ({ ...doc.data(), id: doc.id }));
}
export async function readLeaves(db, schoolId) {
  return (await db.collection(STAFF_LEAVES).where("schoolId", "==", schoolId).get()).docs.map((doc) => ({ ...doc.data(), id: doc.id }));
}
const schoolStaff = (db, actor) => listDeskPeople(db, { role: "school_admin", teachers: true, school: actor.school }, actor.schoolId, new Map());
const personFunction = (person) => (person.personType === "teacher" ? "Enseignant" : staffFunctionName(person));

/** En cours, puis à venir (la plus proche d'abord), puis terminé (la plus récente d'abord). */
const RANK = { current: 0, upcoming: 1, ended: 2 };
const startOf = (item) => (item.ranges ? item.ranges.map((range) => range.from).sort()[0] : item.from);
const ordered = (rows) => rows.sort((left, right) => RANK[left.status.state] - RANK[right.status.state]
  || (left.status.state === "ended" ? startOf(right).localeCompare(startOf(left)) : startOf(left).localeCompare(startOf(right))));
const trace = ({ createdBy, createdAt, updatedBy, updatedAt, version }) => ({ createdBy, createdAt, updatedBy: updatedBy ?? null, updatedAt: updatedAt ?? null, version });
/** Jours de cours réglés par le Directeur de discipline, section par section : ils donnent la date de reprise. */
async function courseDays(db, actor) {
  const snapshot = await db.doc(`attendanceSettings/${attendanceSettingsId(actor.schoolId, actor.school.activeSchoolYearId ?? "")}`).get();
  const settings = snapshot.exists ? snapshot.data() : undefined;
  return { sections: getSchoolSections(actor.school), hasCourse: (section, date) => resolveAttendanceSchoolDays(settings, section).includes(weekDayOf(date)) };
}
const pauseView = (pause, pauses, today, days) => ({ id: pause.id, name: pause.name, ranges: pause.ranges.map((range) => ({ ...range, resume: resumeDate(pauses, range.section, range.to, days) })), status: pauseStatus(pause, today) });

/** Lecture : chaque rôle reçoit seulement ce qu'il a le droit de voir. */
export async function readSchoolLeave({ db, caller, body, nowMs = Date.now() }) {
  const actor = await member(db, caller, body, (role) => Boolean(EDITORS[role]) || READERS.has(role) || role === "parent");
  const today = schoolToday(nowMs, resolveSchoolTimeZone(actor.school.timeZone));
  const sections = getSchoolSections(actor.school);
  const [pauses, days] = await Promise.all([readPauses(db, actor.schoolId), courseDays(db, actor)]);
  if (actor.role === "parent") return { today, pauses: await parentPauses(db, actor, pauses, today, days) };
  const [leaves, requests, people] = await Promise.all([readLeaves(db, actor.schoolId), readUnavailabilities(db, actor.schoolId), schoolStaff(db, actor)]);
  const byId = new Map(people.map((person) => [person.personId, person]));
  const canEdit = Boolean(EDITORS[actor.role]), ownOnly = actor.role === "teacher";
  const mine = (personId) => !ownOnly || personId === actor.uid;
  const leaveRows = leaves.filter((leave) => mine(leave.personId)).map((leave) => {
    const person = byId.get(leave.personId);
    const seen = { id: leave.id, personId: leave.personId, personName: person?.name || leave.personName, personFunction: person ? personFunction(person) : leave.personFunction, from: leave.from, to: leave.to, status: periodStatus(leave, today) };
    if (canEdit) return { ...seen, type: leave.type, reason: leave.reason, canDelete: canDelete(leave, today), ...trace(leave) };
    return ownOnly ? { ...seen, type: leave.type, reason: leave.reason } : seen;
  });
  const unavailable = requests.map((request) => ({ ...unavailabilityCard(request, { personName: byId.get(request.userId)?.name || "Enseignant", today, leaves }), ...(ownOnly ? { reason: request.reason ?? "" } : {}) }));
  return {
    today, sections, canEdit,
    pauses: ordered(pauses.map((pause) => ({ ...pauseView(pause, pauses, today, days), ...(canEdit ? { canDelete: canDelete(pause, today), ...trace(pause) } : {}) }))),
    leaves: ordered([...leaveRows, ...unavailable.filter((card) => mine(card.personId))]),
    ...(body?.withClasses === true && CLASS_READERS.has(actor.role) ? { uncovered: await classesWithoutTeacher(db, actor, { pauses, cards: [...leaves, ...unavailable], today }) } : {}),
    ...(canEdit ? { people: people.map((person) => ({ personId: person.personId, name: person.name, function: personFunction(person) })) } : {}),
  };
}

const CLASS_READERS = new Set(["school_admin", "secretary", "study_director"]);
/** Cours d'aujourd'hui (horaire publié) dont l'enseignant est en congé ou indisponible à cette heure ; jamais une section en vacances ni hors de ses sections. */
async function classesWithoutTeacher(db, actor, { pauses, cards, today }) {
  const away = cards.filter((card) => leaveOn([card], card.personId, today));
  const yearId = actor.school.activeSchoolYearId;
  if (!away.length || !yearId || !resolveSectionAuthority(actor.user, actor.school).sections.length) return [];
  const scoped = (name) => db.collection(name).where("schoolId", "==", actor.schoolId).where("schoolYearId", "==", yearId);
  const rowsOf = (snapshot) => snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id }));
  const [published, teachers] = await Promise.all([scoped("timetables").where("status", "==", "PUBLISHED").where("activePublished", "==", true).get().then(rowsOf), scoped("teachers").get().then(rowsOf)]);
  const cardByTeacher = new Map(teachers.flatMap((teacher) => { const card = away.find((item) => item.personId === teacher.userId); return card ? [[teacher.id, card]] : []; }));
  if (!published.length || !cardByTeacher.size) return [];
  const day = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"][new Date(`${today}T12:00:00Z`).getUTCDay()];
  const [classes, periods, subjects, ...lists] = await Promise.all([scoped("classes").get().then(rowsOf), scoped("schedulePeriods").get().then(rowsOf), scoped("subjects").get().then(rowsOf),
    ...published.map((timetable) => scoped("timetableEntries").where("scheduleId", "==", timetable.id).get().then(rowsOf))]);
  const byId = (rows) => new Map(rows.map((row) => [row.id, row]));
  const classById = byId(classes), periodById = byId(periods), subjectById = byId(subjects), { sections, wholeSchool } = resolveSectionAuthority(actor.user, actor.school);
  return composePublishedEntries({ published, classes, entries: lists.flat() }).filter((entry) => entry.active !== false && entry.dayOfWeek === day && cardByTeacher.has(entry.teacherId) && classById.has(entry.classId) && periodById.has(entry.periodId))
    .filter((entry) => { const section = studyClassSection(classById.get(entry.classId)); return (wholeSchool || sections.includes(section)) && !pauseOn(pauses, section, today); })
    .flatMap((entry) => {
      const period = periodById.get(entry.periodId), person = cardByTeacher.get(entry.teacherId), reason = teacherAway(away, person.personId, today, period);
      return reason ? [{ id: entry.id, className: classById.get(entry.classId).name, subject: subjectById.get(entry.subjectId)?.name ?? "", start: period.startTime, end: period.endTime, teacherName: person.personName, reason: AWAY_LABEL[reason] }] : [];
    })
    .sort((left, right) => `${left.start}${left.className}`.localeCompare(`${right.start}${right.className}`, "fr"));
}

/** Parent : les pauses de la section de chaque enfant, avec la date de reprise. Jamais un congé du personnel. */
async function parentPauses(db, actor, pauses, today, days) {
  if (!actor.user.parentId || !actor.school.activeSchoolYearId) return [];
  const students = await db.collection("students").where("schoolId", "==", actor.schoolId).where("parentId", "==", actor.user.parentId).get();
  const sections = [...new Set(students.docs.map((doc) => doc.data()).filter((student) => student.schoolYearId === actor.school.activeSchoolYearId && student.status === "ACTIVE" && !student.deletedAt)
    .map((student) => normalizeSchoolSection(student.className ? getClassSection(student.className) : undefined)).filter(Boolean))];
  return ordered(pauses.map((pause) => ({ ...pause, ranges: sections.flatMap((section) => pause.ranges.filter((range) => range.section === null || range.section === section).map((range) => ({ ...range, section }))) }))
    .filter((pause) => pause.ranges.length).map((pause) => pauseView(pause, pauses, today, days)));
}

function cleanRange({ from, to }, { openEnded = false } = {}) {
  if (!validDay(from)) throw refuse(400, "invalid-argument", "Indiquez la date de début.");
  if (openEnded && (to === null || to === undefined)) return { from, to: null };
  if (!validDay(to)) throw refuse(400, "invalid-argument", "Indiquez la date de fin.");
  if (to < from) throw refuse(400, "invalid-argument", "La date de fin doit être le même jour que le début, ou après.");
  if (Date.parse(to) - Date.parse(from) > 730 * 86_400_000) throw refuse(400, "invalid-argument", "Période trop longue : vérifiez les dates.");
  return { from, to };
}

function cleanPause(body, school) {
  const name = clean(body.name);
  if (!name || name.length > NAME_MAX) throw refuse(400, "invalid-argument", `Donnez un nom à la pause (${NAME_MAX} caractères au plus).`);
  const rows = Array.isArray(body.ranges) ? body.ranges : [];
  if (!rows.length) throw refuse(400, "invalid-argument", "Choisissez au moins une section.");
  const known = getSchoolSections(school);
  const ranges = rows.map((row) => {
    if (row?.section !== null && !known.includes(row?.section)) throw refuse(400, "invalid-argument", "Cette section n'existe pas dans l'école.");
    return { section: row.section, ...cleanRange(row) };
  });
  const used = ranges.map((range) => range.section);
  if (new Set(used).size !== used.length || (used.includes(null) && used.length > 1)) throw refuse(400, "invalid-argument", "Une section est choisie deux fois.");
  return { name, ranges: ranges.sort((left, right) => known.indexOf(left.section) - known.indexOf(right.section)) };
}

function cleanLeave(body, people) {
  const person = people.find((item) => item.personId === body.personId);
  if (!person) throw refuse(404, "not-found", "Choisissez une personne du personnel de l'école.");
  if (!Object.hasOwn(LEAVE_TYPES, body.type)) throw refuse(400, "invalid-argument", "Choisissez le type de congé.");
  const reason = clean(body.reason);
  if (body.type === "other" && !reason) throw refuse(400, "invalid-argument", "Pour « Autre », écrivez le motif.");
  if (reason.length > REASON_MAX) throw refuse(400, "invalid-argument", `Motif trop long : ${REASON_MAX} caractères au plus.`);
  return { personId: person.personId, personName: person.name, personFunction: personFunction(person), type: body.type, reason, ...cleanRange(body, { openEnded: true }) };
}

const pauseText = (pause) => {
  const same = pause.ranges.every((range) => range.from === pause.ranges[0].from && range.to === pause.ranges[0].to);
  return `${pause.name}, ${same ? datesText(pause.ranges[0]) : pause.ranges.map((range) => `${range.section} ${datesText(range)}`).join(" ; ")}`;
};
// Lisible par d'autres rôles (messages internes, journal) : jamais le type ni le motif.
const leaveText = (leave) => `congé de ${leave.personName}, ${datesText(leave)}`;

/** Écrit, trace, et prévient l'autre (Administrateur ou Secrétaire). Rien ne s'efface en silence : la version doit être la bonne. */
async function write({ db, actor, collection, body, value, text, nowMs, check }) {
  const [admins, secretaries] = await Promise.all(Object.keys(EDITORS).map((role) => db.collection("users").where("schoolId", "==", actor.schoolId).where("role", "==", role).get()));
  const others = [...admins.docs, ...secretaries.docs].filter((doc) => doc.id !== actor.uid && activeUser(doc.data())).map((doc) => doc.id);
  const nowIso = new Date(nowMs).toISOString();
  const by = { uid: actor.uid, name: actor.name, function: EDITORS[actor.role] };
  const id = typeof body.id === "string" && body.id ? body.id : null;
  if (id && !/^[A-Za-z0-9_-]{1,160}$/.test(id)) throw refuse(400, "invalid-argument", "Carte invalide.");
  const ref = id ? db.doc(`${collection}/${id}`) : db.collection(collection).doc();
  const cardId = ref.path.split("/")[1];
  return db.runTransaction(async (transaction) => {
    const snapshot = id ? await transaction.get(ref) : null;
    const prior = snapshot?.exists ? snapshot.data() : null;
    if (id && prior?.schoolId !== actor.schoolId) throw refuse(404, "not-found", "Cette carte n'existe plus. La liste est rechargée.");
    if (id && prior.version !== body.version) {
      const last = prior.updatedBy ?? prior.createdBy;
      throw refuse(409, "stale-card", `${last.name || last.function} (${last.function}) vient de modifier cette carte. Vos changements ne sont pas enregistrés : la carte est rechargée, vérifiez puis recommencez.`);
    }
    await check?.(transaction, prior, cardId);
    if (value === null) transaction.delete(ref);
    else if (prior) transaction.set(ref, { ...prior, ...value, version: prior.version + 1, updatedBy: by, updatedAt: nowIso });
    else transaction.create(ref, { id: cardId, schoolId: actor.schoolId, ...value, version: 1, createdBy: by, createdAt: nowIso });
    const verb = value === null ? "a supprimé" : prior ? "a modifié" : "a ajouté";
    const summary = `${verb} : ${text(value ?? prior)}`;
    const auditRef = db.collection("auditLogs").doc();
    transaction.set(auditRef, { id: auditRef.path.split("/")[1], eventType: `${collection}.${value === null ? "deleted" : prior ? "updated" : "created"}`, schoolId: actor.schoolId, actorId: actor.uid, actorRole: actor.role, actorName: actor.name,
      action: `Vacances et congés, ${by.function} ${summary}${prior && value ? ` (avant : ${text(prior)})` : ""}`, resourceType: collection, resourceId: cardId, source: "server", createdAt: nowIso });
    for (const userId of others) {
      const noteId = `school_leave_${cardId}_${value === null ? "x" : (prior?.version ?? 0) + 1}_${userId}`;
      transaction.set(db.doc(`notifications/${noteId}`), { id: noteId, schoolId: actor.schoolId, schoolYearId: actor.school.activeSchoolYearId ?? null, recipientRole: "school", recipientUserId: userId,
        type: "school_leave", destination: "/dashboard", title: "Vacances et congés", body: `${actor.name ? `${actor.name} (${by.function})` : by.function} ${summary}.`, createdAt: nowIso, read: false });
    }
    return { id: cardId, saved: true };
  });
}

export async function saveSchoolPause({ db, caller, body, nowMs = Date.now() }) {
  const actor = await editor(db, caller, body);
  return write({ db, actor, collection: SCHOOL_PAUSES, body, value: cleanPause(body, actor.school), text: pauseText, nowMs });
}

export async function saveStaffLeave({ db, caller, body, nowMs = Date.now() }) {
  const actor = await editor(db, caller, body);
  const value = cleanLeave(body, await schoolStaff(db, actor));
  const check = async (transaction, prior, cardId) => {
    if (prior && prior.personId !== value.personId) throw refuse(400, "invalid-argument", "La personne d'un congé ne change pas : ajoutez un autre congé.");
    const own = (await transaction.get(db.collection(STAFF_LEAVES).where("schoolId", "==", actor.schoolId).where("personId", "==", value.personId))).docs.map((doc) => ({ ...doc.data(), id: doc.id })).filter((leave) => leave.id !== cardId);
    const clash = own.find((leave) => leaveOn([leave], value.personId, value.from) || leaveOn([value], value.personId, leave.from));
    if (clash) throw refuse(409, "leave-overlap", `${value.personName} a déjà un congé ${datesText(clash)}. Modifiez cette carte.`);
  };
  return write({ db, actor, collection: STAFF_LEAVES, body, value, text: leaveText, nowMs, check });
}

export async function deleteSchoolLeave({ db, caller, body, nowMs = Date.now() }) {
  const actor = await editor(db, caller, body);
  if (![SCHOOL_PAUSES, STAFF_LEAVES].includes(body?.kind) || !body.id) throw refuse(400, "invalid-argument", "Carte invalide.");
  const today = schoolToday(nowMs, resolveSchoolTimeZone(actor.school.timeZone));
  const check = (_transaction, prior) => { if (!canDelete(prior, today)) throw refuse(409, "already-started", "Déjà commencé ou terminé : cette carte reste dans l'historique. Vous pouvez la modifier."); };
  return write({ db, actor, collection: body.kind, body, value: null, text: body.kind === SCHOOL_PAUSES ? pauseText : leaveText, nowMs, check });
}
