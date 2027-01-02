// Départ anticipé (Pacifique, 26/12/2026) : saisie à la main (D4) et lecture des départs d'un jour, élèves et personnel.
// Rangé dans l'espace « staffAttendance » qui existe déjà, lu et écrit par le serveur seulement. Jamais sur la fiche de présence d'un
// élève : elle est lisible par tous les comptes de l'école, et un motif (« Malade », « Renvoyé pour frais ») ne doit pas l'être.
// Le jour s'appelle « departureDate », pas « date » : aucune lecture des présences manuelles ne trouve ces fiches.
import { absenceCountedOn, NOT_CONNECTED_MESSAGE } from "./attendanceConnection.js";
import { pickLateLimit } from "./attendanceLimits.js";
import { BiometricSyncError, deskAudit, listDeskPeople, resolveDeskActor } from "./biometricSync.js";
import { STUDENT_EVENT, writeDepartureNotices } from "./departureNotices.js";
import { checkManualDeparture, earlyDepartures, reasonText } from "./earlyDeparture.js";
import { firstNameOf } from "./familyNotices.js";
import { schoolToday, validDay } from "./leaveRules.js";
import { classPresence, countedTime, loadPresenceContext, staffPresence, studentClass, studentSection, studentShift } from "./presenceDay.js";
import { schoolFullDay, weekDayOf } from "./presenceRules.js";
import { classEnd } from "./presenceVerdict.js";
import { STAFF_ATTENDANCE } from "./staffManualAttendance.js";

const refuse = (statusCode, code, message) => new BiometricSyncError(statusCode, code, message);
const rowsOf = (snapshot) => snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id }));
const part = (value) => String(value).replace(/[^a-zA-Z0-9_-]/g, "_");
export const DEPARTURE_PEOPLE_MAX = 200;
export const departureId = (schoolId, date, personType, personId) => `departure__${[schoolId, date, personType, personId].map(part).join("__")}`;

/** Départs notés à la main ce jour-là, sans ceux qui ont été annulés (P8). */
export const readManualDepartures = async (db, schoolId, date) => rowsOf(await db.collection(STAFF_ATTENDANCE).where("schoolId", "==", schoolId).where("departureDate", "==", date).get()).filter((item) => !item.cancelledAt);

const localTime = (iso, timeZone) => new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
/** Présence manuelle telle que le calcul la lit ; at : heure de la saisie, seulement si elle a été faite ce jour-là. */
const presenceOf = (status, recordedAt, date, { timeZone }) => ({ status, at: recordedAt && schoolToday(Date.parse(recordedAt), timeZone) === date ? localTime(recordedAt, timeZone) : null });
const timesOf = (passages, personId) => passages.filter((passage) => passage.personId === personId && !passage.flags?.includes("clock_unreliable"))
  .map((passage) => ({ time: countedTime(passage), passageId: passage.id })).filter((item) => item.time);

/** Fin des cours d'un élève ce jour-là (« endAt », jamais l'heure du verdict, 40 minutes plus tôt), et sa journée. */
function studentDay(context, date, student) {
  const schoolClass = studentClass(context, student), section = studentSection(student), base = context.classes.find((item) => item.id === schoolClass?.parentClassId) ?? schoolClass;
  const { day, line } = classPresence(context, { date, schoolClass, section, passages: [] });
  if (line) return { day: { works: line.works, paused: line.paused, hours: line.hours }, end: line.endAt, arrivalSet: Boolean(line.arrival) };
  // Élève sans classe connue : sa limite de retard + 5 h (D3.3).
  const { lateAfter } = pickLateLimit(context.settings, { className: base?.name ?? student.className, option: student.option, section, day: weekDayOf(date), shift: studentShift(context, student, date) });
  return { day, end: classEnd(day.hours, lateAfter), arrivalSet: Boolean(lateAfter) };
}
/** Aucune heure d'arrivée pour sa classe : son départ est gardé, mais aucun message ne part (Pacifique, 02/01/2027). */
export const departureAnnounced = (context, date, student) => studentDay(context, date, student).arrivalSet;

/** Élèves : Map élève → départs du jour. records : leurs fiches de présence ; manual : départs notés à la main. */
export function studentDepartures(context, { date, students, passages, records, manual }) {
  const counted = absenceCountedOn(context.connection, date), recordOf = new Map((records ?? []).map((item) => [item.studentId, item]));
  const manualOf = new Map((manual ?? []).filter((item) => item.personType === "student").map((item) => [item.personId, item]));
  return new Map(students.map((student) => {
    const record = recordOf.get(student.id), byHand = record?.source === "manual", { day, end } = studentDay(context, date, student);
    return [student.id, earlyDepartures({ counted, day, end, times: timesOf(passages, student.id), manual: manualOf.get(student.id),
      presence: byHand ? presenceOf(record.status, record.recordedAt, date, context) : undefined })];
  }).filter(([, departures]) => departures.length));
}

/** Cours d'un enseignant ce jour-là, dans l'horaire publié. */
function coursesOf(context, date, personId) {
  const ids = new Set([personId, ...context.teachers.filter((teacher) => teacher.userId === personId).map((teacher) => teacher.id)]), periods = new Map(context.periods.map((period) => [period.id, period]));
  return context.entries.filter((entry) => ids.has(entry.teacherId) && entry.active !== false && entry.dayOfWeek === weekDayOf(date)).map((entry) => periods.get(entry.periodId)).filter(Boolean)
    .map((period) => ({ start: period.startTime, end: period.endTime }));
}

const AWAY = ["on_leave", "unavailable", "paused", "no_class"];
/** D7 : congé, indisponibilité, pause, jour sans cours. Quelqu'un venu pendant une pause est « Présent », mais ne part jamais « en avance ». */
function awayOn(context, date) {
  const { classes, periods, settings, pauses, sections } = context, full = schoolFullDay({ classes, periods, settings, pauses, sections, date });
  return (state) => AWAY.includes(state.state) || (!state.hours && !full.works);
}
/** Personnel : Map personne → départs du jour. L'état et les heures viennent de staffPresence, jamais d'un second calcul. */
export function staffDepartures(context, { date, people, passages, attendance, manual }) {
  const counted = absenceCountedOn(context.connection, date);
  const manualOf = new Map((manual ?? []).filter((item) => item.personType !== "student").map((item) => [item.personId, item]));
  const states = staffPresence(context, { date, people, passages, manual: attendance }), away = awayOn(context, date);
  return new Map(states.map((state) => {
    const byHand = state.state.startsWith("manual_") ? presenceOf(state.state.slice("manual_".length), state.recordedAt, date, context) : undefined;
    return [state.personId, earlyDepartures({ counted, day: { works: !away(state), hours: state.hours }, end: state.hours?.end ?? null, times: timesOf(passages, state.personId),
      presence: byHand, manual: manualOf.get(state.personId), courses: coursesOf(context, date, state.personId) })];
  }).filter(([, departures]) => departures.length));
}

const READ_DAYS_MAX = 7;
/**
 * D5.5, D5.6 et D8 : départs de la semaine montrée. Élèves de ses sections pour le Directeur de discipline ; personnel pour
 * l'Administrateur et le Secrétaire : le motif n'est lu par personne d'autre. Réponse : { departures: { jour: { personne: [départs] } } }.
 * Un départ demande deux passages, un passage après une présence manuelle (P1) ou une saisie : les autres personnes ne sont pas lues.
 */
export async function readDepartures({ db, caller, body, nowMs = Date.now() }) {
  const schoolId = typeof body?.schoolId === "string" ? body.schoolId.trim() : "", dates = body?.dates;
  if (!Array.isArray(dates) || !dates.length || dates.length > READ_DAYS_MAX || dates.some((date) => !validDay(date))) throw refuse(400, "invalid-argument", "Demande invalide.");
  const actor = await resolveDeskActor(db, caller, schoolId), days = [...new Set(dates)].sort(), yearId = !actor.teachers && typeof body.schoolYearId === "string" && body.schoolYearId ? body.schoolYearId : actor.school.activeSchoolYearId;
  if (!actor.hasScope) return { departures: {} };
  const mine = (type) => (actor.teachers ? type !== "student" : type === "student");
  const on = async (name, field, date) => rowsOf(await db.collection(name).where("schoolId", "==", schoolId).where(field, "==", date).get());
  // Présences manuelles seulement : celles des passages n'apprennent rien au calcul.
  const presences = async (date) => (actor.teachers ? on(STAFF_ATTENDANCE, "date", date)
    : rowsOf(await db.collection("attendance").where("schoolId", "==", schoolId).where("schoolYearId", "==", yearId).where("attendanceDate", "==", date).where("source", "==", "manual").get()));
  const read = await Promise.all(days.map(async (date) => {
    const [passages, manual, attendance] = await Promise.all([on("biometricPassages", "localDate", date), readManualDepartures(db, schoolId, date), presences(date)]);
    const own = passages.filter((passage) => passage.personId && mine(passage.personType)), noted = manual.filter((item) => mine(item.personType)), seen = new Map();
    for (const passage of own) seen.set(passage.personId, (seen.get(passage.personId) ?? 0) + 1);
    const byHand = new Set(attendance.map((item) => item.studentId ?? item.personId));
    return { date, passages: own, manual: noted, attendance, ids: new Set([...[...seen].filter(([id, count]) => count > 1 || byHand.has(id)).map(([id]) => id), ...noted.map((item) => item.personId)]) };
  }));
  const wanted = [...new Set(read.flatMap((day) => [...day.ids]))], useful = read.filter((day) => day.ids.size);
  if (!wanted.length) return { departures: {} };
  const context = await loadPresenceContext({ db, schoolId, school: actor.school, staff: actor.teachers, nowMs, yearId });
  const people = actor.teachers ? (await listDeskPeople(db, actor, schoolId, new Map())).filter((person) => wanted.includes(person.personId))
    : (await Promise.all(wanted.map(async (id) => { const found = await db.doc(`students/${id}`).get(); return found.exists ? { ...found.data(), id } : null; })))
      .filter((student) => student && student.schoolId === schoolId && student.schoolYearId === yearId && !student.deletedAt && (student.status ?? "ACTIVE") === "ACTIVE" && actor.coversStudent(student));
  const found = useful.map(({ date, passages, manual, attendance, ids }) => {
    const departures = actor.teachers
      ? staffDepartures(context, { date, people: people.filter((person) => ids.has(person.personId)), passages, manual, attendance })
      : studentDepartures(context, { date, students: people.filter((student) => ids.has(student.id)), passages, manual, records: attendance });
    return [date, Object.fromEntries([...departures].map(([id, list]) => [id, list.map(({ time, source, reason }) => ({ time, source, reason }))]))];
  });
  return { departures: Object.fromEntries(found.filter(([, byPerson]) => Object.keys(byPerson).length)) };
}

/**
 * P9 (Pacifique, 26/12/2026, « par le serveur ») : motif lu par le parent, pour SON message de départ. Vérifié à chaque lecture : compte
 * de parent actif, même école, message reçu par lui, et l'élève et sa fiche de parent se désignent l'un l'autre AUJOURD'HUI. Réponse :
 * { reasons: [{ firstName, reason }] } ; reason null : départ annulé, ou noté depuis à une autre heure. Un enfant qui n'est plus le sien n'y est pas.
 */
export async function readDepartureReasons({ db, caller, body }) {
  const refused = () => refuse(403, "permission-denied", "Motif réservé au parent de l'élève.");
  const schoolId = typeof body?.schoolId === "string" ? body.schoolId.trim() : "", noticeId = body?.notificationId, safe = (id) => typeof id === "string" && /^[A-Za-z0-9_-]{1,160}$/.test(id);
  if (caller?.role !== "parent" || !schoolId || caller.schoolId !== schoolId || !safe(caller.parentId)) throw refused();
  if (!safe(noticeId)) throw refuse(400, "invalid-argument", "Demande invalide.");
  const read = async (path) => { const found = await db.doc(path).get(); return found.exists ? found.data() : null; };
  const [user, school, parent, notice] = await Promise.all([`users/${caller.uid}`, `schools/${schoolId}`, `parents/${caller.parentId}`, `notifications/${noticeId}`].map(read));
  const open = (item) => Boolean(item) && item.schoolId === schoolId && !["inactive", "archived"].includes(item.status) && item.active !== false && !item.archivedAt;
  if (!open(user) || user.role !== "parent" || user.parentId !== caller.parentId || !open(parent) || school?.status !== "active") throw refused();
  if (!notice || notice.schoolId !== schoolId || notice.recipientUserId !== caller.uid || notice.event !== STUDENT_EVENT) throw refused();
  const reasons = (await Promise.all((notice.departuresWithReason ?? []).map(async ({ studentId, time }) => {
    if (!safe(studentId) || !parent.studentIds?.includes(studentId)) return null;
    const [student, noted] = await Promise.all([read(`students/${studentId}`), read(`${STAFF_ATTENDANCE}/${departureId(schoolId, notice.attendanceDate, "student", studentId)}`)]);
    if (!student || student.schoolId !== schoolId || student.parentId !== caller.parentId) return null;
    const current = noted && noted.schoolId === schoolId && !noted.cancelledAt && noted.time === time;
    return { firstName: firstNameOf(student), reason: current && noted.reason ? reasonText(noted.reason, student.sexe) : null };
  }))).filter(Boolean);
  if (!reasons.length) throw refused();
  return { reasons };
}

/** D4.1 et D4.2 : élèves par le Directeur de discipline (ses sections), personnel par l'Administrateur et le Secrétaire. */
export async function recordManualDeparture({ db, caller, body, nowMs = Date.now() }) {
  const schoolId = typeof body?.schoolId === "string" ? body.schoolId.trim() : "";
  const actor = await resolveDeskActor(db, caller, schoolId), date = body?.date, school = actor.school, yearId = school.activeSchoolYearId;
  if (!actor.hasScope) throw refuse(403, "permission-denied", "Aucune section ne vous est attribuée.");
  if (!validDay(date)) throw refuse(400, "invalid-argument", "Jour invalide.");
  const ids = Array.isArray(body?.personIds) ? [...new Set(body.personIds)] : [];
  if (!ids.length || ids.length > DEPARTURE_PEOPLE_MAX || ids.some((id) => typeof id !== "string" || !/^[A-Za-z0-9_-]{1,160}$/.test(id))) throw refuse(400, "invalid-argument", `Choisissez de 1 à ${DEPARTURE_PEOPLE_MAX} personnes.`);
  const checked = checkManualDeparture({ time: body?.time, reason: body?.reason, other: body?.other });
  if (checked.error) throw refuse(400, "invalid-argument", checked.error);

  const context = await loadPresenceContext({ db, schoolId, school, staff: actor.teachers, nowMs, yearId });
  if (!context.connection.connected) throw refuse(409, "failed-precondition", NOT_CONNECTED_MESSAGE);
  if (!absenceCountedOn(context.connection, date)) throw refuse(409, "failed-precondition", "Ce jour est avant le premier envoi du terminal : aucun départ n'y est compté.");
  if (date > context.today || (date === context.today && checked.time > localTime(nowMs, context.timeZone))) throw refuse(400, "invalid-argument", "Choisissez une heure qui n'est pas dans le futur.");
  const passages = rowsOf(await db.collection("biometricPassages").where("schoolId", "==", schoolId).where("localDate", "==", date).get());

  let people;
  if (actor.teachers) {
    const known = new Map((await listDeskPeople(db, actor, schoolId, new Map())).map((person) => [person.personId, person]));
    if (ids.some((id) => !known.has(id))) throw refuse(404, "not-found", "Membre du personnel introuvable dans l'école.");
    const attendance = rowsOf(await db.collection(STAFF_ATTENDANCE).where("schoolId", "==", schoolId).where("date", "==", date).get());
    const states = new Map(staffPresence(context, { date, people: ids.map((id) => known.get(id)), passages, manual: attendance }).map((state) => [state.personId, state]));
    const away = awayOn(context, date);
    people = ids.map((id) => { const state = states.get(id); return { id, name: known.get(id).name, personType: known.get(id).personType, away: away(state), end: state.hours?.end ?? null, arrival: state.time,
      here: ["present", "late", "manual_present"].includes(state.state) || (state.state === "info_only" && Boolean(state.time)) }; });
  } else {
    const students = await Promise.all(ids.map(async (id) => { const found = await db.doc(`students/${id}`).get(); return found.exists ? { ...found.data(), id } : null; }));
    if (students.some((student) => !student || student.schoolId !== schoolId || student.schoolYearId !== yearId || student.deletedAt || (student.status ?? "ACTIVE") !== "ACTIVE" || !actor.coversStudent(student))) throw refuse(404, "not-found", "Élève introuvable dans vos sections.");
    const attendance = rowsOf(await db.collection("attendance").where("schoolId", "==", schoolId).where("schoolYearId", "==", yearId).where("attendanceDate", "==", date).get());
    people = students.map((student) => {
      const record = attendance.find((item) => item.studentId === student.id), { day, end } = studentDay(context, date, student);
      const arrival = timesOf(passages, student.id).map((item) => item.time.slice(0, 5)).sort()[0] ?? null;
      return { id: student.id, student, personType: "student", away: !day.works, end, arrival, here: ["present", "late"].includes(record?.status) };
    });
  }
  if (people.some((person) => person.away)) throw refuse(409, "failed-precondition", "Pas de départ ce jour-là : congé, vacances ou jour sans cours.");
  if (people.some((person) => !person.here)) throw refuse(409, "failed-precondition", "Notez d'abord la présence de cette personne : un départ suppose qu'elle est venue.");
  if (people.some((person) => person.end && checked.time >= person.end)) throw refuse(400, "invalid-argument", "Cette heure est après la fin de la journée : ce n'est pas un départ anticipé.");
  if (people.some((person) => person.arrival && checked.time <= person.arrival)) throw refuse(400, "invalid-argument", "Cette heure est avant l'arrivée.");

  const nowIso = new Date(nowMs).toISOString();
  const { corrected, ...saved } = await db.runTransaction(async (transaction) => {
    const refs = people.map((person) => db.doc(`${STAFF_ATTENDANCE}/${departureId(schoolId, date, person.personType, person.id)}`));
    const known = await Promise.all(refs.map((ref) => transaction.get(ref)));
    // Déjà noté : gardé ; pour le changer, il est d'abord annulé (P8).
    const kept = known.map((item) => item.exists && !item.data().cancelledAt), created = people.filter((_, index) => !kept[index]);
    const corrected = people.filter((_, index) => known[index].exists && known[index].data().cancelledAt && known[index].data().time !== checked.time).map((person) => person.id);
    refs.forEach((ref, index) => {
      if (kept[index]) return;
      transaction.set(ref, { id: ref.path.split("/")[1], kind: "departure", schoolId, schoolYearId: yearId, departureDate: date, personType: people[index].personType, personId: people[index].id,
        time: checked.time, reason: checked.reason, source: "manual", recordedAt: nowIso, recordedBy: actor.uid, recordedByRole: actor.role, recordedByName: actor.name });
    });
    // Historique sans le motif : il est lu par d'autres comptes.
    if (created.length) deskAudit(db, transaction, actor, schoolId, "attendance.departure_manual", `Départ anticipé noté à la main : ${created.length} ${created.length > 1 ? "personnes" : "personne"}, ${date} à ${checked.time}`, STAFF_ATTENDANCE, date, nowIso);
    return { created: created.length, existing: people.length - created.length, createdIds: created.map((person) => person.id), corrected };
  });
  // Le départ est enregistré : un message en échec ne l'annule pas.
  const created = people.filter((person) => saved.createdIds.includes(person.id));
  await writeDepartureNotices({ db, schoolId, school, yearId, date, by: actor.uid, corrected: new Set(corrected), nowMs,
    ...(actor.teachers ? { staff: created.map(({ id, name }) => ({ personId: id, name, time: checked.time })) } : { students: created.filter(({ student }) => departureAnnounced(context, date, student)).map(({ student }) => ({ student, ...checked })) }) })
    .catch((error) => console.error("Messages de départ anticipé non envoyés.", error instanceof Error ? error.message : error));
  return saved;
}

/** P8 : annule un départ noté à la main par erreur. La fiche reste, marquée annulée ; un départ vu par le terminal n'est pas touché. */
export async function cancelManualDeparture({ db, caller, body, nowMs = Date.now() }) {
  const schoolId = typeof body?.schoolId === "string" ? body.schoolId.trim() : "", { date, personId } = body ?? {};
  const actor = await resolveDeskActor(db, caller, schoolId);
  if (!validDay(date) || typeof personId !== "string" || !/^[A-Za-z0-9_-]{1,160}$/.test(personId)) throw refuse(400, "invalid-argument", "Demande invalide.");
  const missing = () => refuse(404, "not-found", "Ce départ n'est plus dans la liste : il a peut-être déjà été annulé.");
  const noted = (await readManualDepartures(db, schoolId, date)).find((item) => item.personId === personId && (item.personType === "student") !== actor.teachers);
  if (!noted) throw missing();
  if (!actor.teachers) {
    const student = await db.doc(`students/${personId}`).get();
    if (!actor.hasScope || !student.exists || student.data().schoolId !== schoolId || !actor.coversStudent(student.data())) throw refuse(404, "not-found", "Élève introuvable dans vos sections.");
  }
  const nowIso = new Date(nowMs).toISOString(), ref = db.doc(`${STAFF_ATTENDANCE}/${noted.id}`);
  return db.runTransaction(async (transaction) => {
    const current = await transaction.get(ref);
    if (!current.exists || current.data().cancelledAt) throw missing();
    transaction.set(ref, { ...current.data(), cancelledAt: nowIso, cancelledBy: actor.uid, cancelledByRole: actor.role, cancelledByName: actor.name });
    deskAudit(db, transaction, actor, schoolId, "attendance.departure_cancelled", `Départ anticipé annulé : ${date} à ${current.data().time}`, STAFF_ATTENDANCE, noted.id, nowIso);
    return { cancelled: true };
  });
}
