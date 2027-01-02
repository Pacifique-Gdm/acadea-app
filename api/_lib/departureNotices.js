// Messages du départ anticipé (Pacifique, 26/12/2026, D5.1 à D5.6) : parents, Directeur de discipline, Administrateur.
// Le calcul vient de manualDeparture.js, l'écriture de familyNotices.js. Dès réception : jamais d'attente d'un second enfant (V2).
// Une personne = un message par jour et par destinataire : un motif ajouté ensuite (P7) ou un renvoi du terminal n'en fait pas un autre.
import { absenceCountedOn } from "./attendanceConnection.js";
import { listDeskPeople, resolveSchoolTimeZone, wallTimeToInstant } from "./biometricSync.js";
import { departureMessage, staffDepartureMessage } from "./earlyDeparture.js";
import { familiesOf, firstNameOf, writePresenceNotices } from "./familyNotices.js";
import { addDays, schoolToday } from "./leaveRules.js";
import { departureAnnounced, readManualDepartures, staffDepartures, studentDepartures } from "./manualDeparture.js";
import { countedTime, loadPresenceContext, studentSection } from "./presenceDay.js";
import { staffOf } from "./presenceRound.js";
import { STAFF_ATTENDANCE } from "./staffManualAttendance.js";

/** « personnel » : événement à part, pour ne jamais confondre avec les élèves. */
export const STUDENT_EVENT = "student_early_departure", STAFF_EVENT = "staff_early_departure";
/** Après une coupure, le message part à la reprise avec la date, trois jours au plus (comme les retards). */
const DAYS_BACK = 3;
const rowsOf = (snapshot) => snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id }));
const fullName = (person) => [person.nom, person.postnom, person.prenom].filter(Boolean).join(" ");

/**
 * Écrit les messages. students : [{ student, time, reason }] ; staff : [{ personId, name, time }] ; by : compte qui vient de noter ces
 * départs, jamais prévenu de sa propre saisie ; corrected : personnes notées de nouveau à une autre heure après une annulation.
 */
export async function writeDepartureNotices({ db, schoolId, school, yearId, date, students = [], staff = [], by = null, corrected = new Set(), nowMs = Date.now() }) {
  const timeZone = resolveSchoolTimeZone(school.timeZone), today = schoolToday(nowMs, timeZone);
  if ((!students.length && !staff.length) || date > today || date < addDays(today, -DAYS_BACK)) return { sent: 0 };
  const midnight = () => { const [year, month, day] = addDays(today, 1).split("-").map(Number); return new Date(wallTimeToInstant({ year, month, day, hour: 0, minute: 0, second: 0 }, timeZone)).toISOString(); };
  const past = date === today ? null : date, nowIso = new Date(nowMs).toISOString();
  const told = async (event) => new Set(rowsOf(await db.collection("notifications").where("schoolId", "==", schoolId).where("event", "==", event).where("attendanceDate", "==", date).get())
    .flatMap((row) => (row.departureIds ?? []).map((id) => `${row.recipientUserId}|${id}`)));
  const write = async (event, notices) => (notices.length ? writePresenceNotices({ db, schoolId, yearId, event, date, notices, sendBefore: past ? null : midnight(), nowIso }) : 0);
  const fresh = (known, userId, list, idOf) => list.filter((item) => corrected.has(idOf(item)) || !known.has(`${userId}|${idOf(item)}`));
  const keyOf = (list, idOf) => list.map((item) => `${idOf(item)}${corrected.has(idOf(item)) ? `@${item.time}` : ""}`).sort().join();

  let sent = 0;
  if (students.length) {
    const byId = new Map(students.map((item) => [item.student.id, item])), idOf = (item) => item.student.id;
    const [known, families, directors] = await Promise.all([told(STUDENT_EVENT), familiesOf({ db, schoolId, students: students.map((item) => item.student) }), staffOf(db, schoolId, school, ["discipline_director"])]);
    const parents = families.flatMap(({ userIds, students: children }) => userIds.flatMap((userId) => {
      const mine = fresh(known, userId, children.map((child) => byId.get(child.id)), idOf);
      if (!mine.length) return [];
      const text = departureMessage(mine.map(({ student, time }) => ({ firstName: firstNameOf(student), time })), past);
      // Le motif reste au serveur : ce message dit seulement quels départs, à quelle heure, en ont un (readDepartureReasons).
      const withReason = mine.filter((item) => item.reason);
      return [{ userId, key: keyOf(mine, idOf), studentIds: mine.map(idOf), ...text,
        extra: { departureIds: mine.map(idOf), ...(withReason.length ? { departuresWithReason: withReason.map((item) => ({ studentId: idOf(item), time: item.time })) } : {}) } }];
    }));
    // D5.5 : chaque Directeur de discipline, ses sections seulement.
    const watchers = directors.filter((person) => person.userId !== by).flatMap(({ userId, covers }) => {
      const mine = fresh(known, userId, students.filter((item) => covers(studentSection(item.student))), idOf);
      return mine.length ? [{ userId, key: keyOf(mine, idOf), ...staffDepartureMessage(mine.map(({ student, time }) => ({ name: fullName(student), time })), "student", past), extra: { departureIds: mine.map(idOf) } }] : [];
    });
    sent += await write(STUDENT_EVENT, [...parents, ...watchers]);
  }
  if (staff.length) {
    // D5.6 : l'Administrateur, pour le personnel ; jamais pour son propre départ.
    const idOf = (item) => item.personId, [known, admins] = await Promise.all([told(STAFF_EVENT), staffOf(db, schoolId, school, ["school_admin"])]);
    sent += await write(STAFF_EVENT, admins.filter((person) => person.userId !== by).flatMap(({ userId }) => {
      const mine = fresh(known, userId, staff.filter((item) => item.personId !== userId), idOf);
      return mine.length ? [{ userId, key: keyOf(mine, idOf), ...staffDepartureMessage(mine, "staff", past), extra: { departureIds: mine.map(idOf) } }] : [];
    }));
  }
  return { sent };
}

/**
 * Terminal : à appeler une fois TOUT l'envoi enregistré. people : [{ personId, personType, date }] vus dans cet envoi. Un départ demande
 * deux passages, ou un passage après une présence manuelle (P1) : sans cela, rien d'autre n'est lu.
 */
export async function sendTerminalDepartures({ db, schoolId, school, schoolYearId: yearId, people, nowMs = Date.now() }) {
  const today = schoolToday(nowMs, resolveSchoolTimeZone(school.timeZone)), days = new Map();
  for (const person of people) if (person.date <= today && person.date >= addDays(today, -DAYS_BACK)) days.set(person.date, (days.get(person.date) ?? new Map()).set(person.personId, person));
  const on = (name, field, date, id) => { const base = db.collection(name).where("schoolId", "==", schoolId).where(field, "==", date); return (id ? base.where("personId", "==", id) : base).get().then(rowsOf); };
  const pupilRecord = (date, id) => db.collection("attendance").where("schoolId", "==", schoolId).where("schoolYearId", "==", yearId).where("attendanceDate", "==", date).where("studentId", "==", id).get().then(rowsOf);
  let sent = 0;
  for (const [date, seen] of days) {
    const read = (await Promise.all([...seen.values()].map(async (person) => {
      const passages = (await on("biometricPassages", "localDate", date, person.personId)).filter((passage) => countedTime(passage));
      if (!passages.length) return null;
      const attendance = await (person.personType === "student" ? pupilRecord(date, person.personId) : on(STAFF_ATTENDANCE, "date", date, person.personId));
      return passages.length > 1 || attendance.some((item) => item.source === "manual" || person.personType !== "student") ? { ...person, passages, attendance } : null;
    }))).filter(Boolean);
    if (!read.length) continue;
    const pupils = read.filter((item) => item.personType === "student"), workers = read.filter((item) => item.personType !== "student");
    const [context, manual] = await Promise.all([loadPresenceContext({ db, schoolId, school, staff: workers.length > 0, nowMs, yearId }), readManualDepartures(db, schoolId, date)]);
    if (!absenceCountedOn(context.connection, date)) continue;
    const both = (list) => ({ passages: list.flatMap((item) => item.passages), attendance: list.flatMap((item) => item.attendance), manual });
    const students = pupils.length ? (await Promise.all(pupils.map(async ({ personId }) => { const found = await db.doc(`students/${personId}`).get(); return found.exists ? { ...found.data(), id: personId } : null; })))
      .filter((student) => student?.schoolId === schoolId && student.schoolYearId === yearId && !student.deletedAt && (student.status ?? "ACTIVE") === "ACTIVE") : [];
    const mine = both(pupils), left = studentDepartures(context, { date, students, passages: mine.passages, records: mine.attendance, manual });
    const ids = new Set(workers.map((item) => item.personId)), known = ids.size ? (await listDeskPeople(db, { teachers: true, school }, schoolId, new Map())).filter((person) => ids.has(person.personId)) : [];
    const gone = known.length ? staffDepartures(context, { date, people: known, ...both(workers) }) : new Map();
    // Déjà noté à la main : les messages sont partis à ce moment-là (P7), et celui qui l'a noté n'est jamais prévenu.
    const seenByTerminal = (found, id) => found.get(id)?.[0].source === "terminal";
    sent += (await writeDepartureNotices({ db, schoolId, school, yearId, date, nowMs, students: students.filter((student) => seenByTerminal(left, student.id) && departureAnnounced(context, date, student)).map((student) => ({ student, ...left.get(student.id)[0] })),
      staff: known.filter(({ personId }) => seenByTerminal(gone, personId)).map((person) => ({ personId: person.personId, name: person.name, time: gone.get(person.personId)[0].time })) })).sent;
  }
  return { sent };
}
