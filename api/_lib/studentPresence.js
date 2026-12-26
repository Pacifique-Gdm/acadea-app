// Présence des élèves (règles définitives, Pacifique, 25/12/2026) : ce que veut dire « aucune présence enregistrée » pour chaque
// élève et chaque jour, et les messages d'absence aux parents. « Absent » seulement à la fin de sa vacation, quand le terminal a
// tout envoyé. Les états sont calculés à la lecture : aucune présence n'est créée ni changée ici.
import { resolveDeskActor, resolveSchoolTimeZone, wallTimeToInstant } from "./biometricSync.js";
import { absenceCountedOn, readAttendanceConnection } from "./attendanceConnection.js";
import { addDays, schoolToday } from "./leaveRules.js";
import { classPresence, countedTime, loadPresenceContext, studentClass, studentSection } from "./presenceDay.js";
import { classDay } from "./presenceRules.js";
import { TERMINAL_COVERAGE } from "./terminalCoverage.js";

const rowsOf = (snapshot) => snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id }));
const chunks = (values, size) => Array.from({ length: Math.ceil(values.length / size) }, (_, index) => values.slice(index * size, index * size + size));
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 7;
const passagesOn = async (db, schoolId, date) => rowsOf(await db.collection("biometricPassages").where("schoolId", "==", schoolId).where("localDate", "==", date).get());

const classOf = new WeakMap();
/** Classe d'un élève, cherchée une seule fois par lecture. */
function classIn(context, student) {
  if (!classOf.has(context)) classOf.set(context, new Map());
  const known = classOf.get(context);
  if (!known.has(student.id)) known.set(student.id, studentClass(context, student));
  return known.get(student.id);
}

/**
 * État de chaque élève ce jour-là, SANS regarder les présences enregistrées : { state, end }. L'écran montre d'abord la
 * présence enregistrée ; seule une pause efface une absence ou un retard.
 */
export function studentDayStates(context, { date, students, passages }) {
  const byClass = new Map(), own = new Map();
  for (const passage of passages) if (passage.personType === "student" && passage.personId && !passage.flags?.includes("clock_unreliable")) own.set(passage.personId, [...(own.get(passage.personId) ?? []), passage]);
  return new Map(students.map((student) => {
    const schoolClass = classIn(context, student), section = schoolClass ? null : studentSection(student), key = schoolClass?.id ?? `sans:${section}`;
    if (!byClass.has(key)) byClass.set(key, classPresence(context, { date, schoolClass, section, passages }));
    const { day, state } = byClass.get(key), mine = own.get(student.id) ?? [];
    const arrived = mine.find((passage) => countedTime(passage));
    let value = state({ personId: student.id, ...(arrived ? { arrival: { time: countedTime(arrived), late: false } } : {}) });
    // Un passage encore à traiter : cet élève est peut-être venu.
    if (!arrived && !["paused", "no_class"].includes(value) && mine.some((passage) => !passage.resolution && ["to_check", "incomplete"].includes(passage.outcome))) value = "to_verify";
    return [student.id, { state: value, end: day.hours?.end ?? null }];
  }));
}

const activeStudents = async (db, schoolId, yearId) => rowsOf(await db.collection("students").where("schoolId", "==", schoolId).where("schoolYearId", "==", yearId).get())
  .filter((student) => (student.status ?? "ACTIVE") === "ACTIVE" && !student.deletedAt);

/** Écran « Présence des élèves » : une semaine, ses sections seulement. Les élèves de même situation sont réunis (réponse courte). */
export async function readStudentPresence({ db, caller, body, nowMs = Date.now() }) {
  const { schoolId, schoolYearId, dates } = body ?? {};
  const actor = await resolveDeskActor(db, caller, schoolId);
  const refuse = (statusCode, code, message) => Object.assign(new Error(message), { statusCode, code });
  if (actor.teachers) throw refuse(403, "permission-denied", "Lecture réservée au Directeur de discipline.");
  if (typeof schoolYearId !== "string" || !schoolYearId || schoolYearId.length > 160 || !Array.isArray(dates) || !dates.length || dates.length > MAX_DAYS || dates.some((date) => typeof date !== "string" || !DATE.test(date))) throw refuse(400, "invalid-argument", "Demande invalide.");
  const days = [...new Set(dates)].sort();
  const [context, students, passages] = await Promise.all([
    loadPresenceContext({ db, schoolId, school: actor.school, nowMs, yearId: schoolYearId }), activeStudents(db, schoolId, schoolYearId),
    Promise.all(days.map((date) => passagesOn(db, schoolId, date))),
  ]);
  const mine = actor.hasScope ? students.filter((student) => actor.coversStudent(student)) : [];
  const states = days.map((date, index) => studentDayStates(context, { date, students: mine, passages: passages[index] }));
  const groups = new Map();
  for (const student of mine) {
    const week = Object.fromEntries(days.map((date, index) => [date, states[index].get(student.id).state])), key = JSON.stringify(week);
    if (!groups.has(key)) groups.set(key, { students: [], days: week });
    groups.get(key).students.push(student.id);
  }
  const active = context.terminals.filter((terminal) => !terminal.retired && terminal.since);
  return { connection: context.connection, timeZone: context.timeZone, today: context.today, groups: [...groups.values()], lastSyncAt: active.map((terminal) => terminal.lastSyncAt).filter(Boolean).sort()[0] ?? null };
}

// ---------------------------------------------------------------------------
// Messages aux parents (Pacifique, 25 et 26/12/2026) : retard dès le passage au terminal ; absence à la fin de la vacation.
// ---------------------------------------------------------------------------
const instantOf = (date, time, timeZone) => {
  const [year, month, day] = date.split("-").map(Number), [hour, minute] = time.split(":").map(Number);
  return wallTimeToInstant({ year, month, day, hour, minute, second: 0 }, timeZone);
};
/** Heures de cours pas réglées : la journée ne finit qu'à minuit. */
const MIDNIGHT = "24:00";
const endedAt = (date, end, { timeZone, nowMs }) => nowMs >= (end === MIDNIGHT ? instantOf(addDays(date, 1), "00:00", timeZone) : instantOf(date, end, timeZone));
const fullName = (student) => [student.nom, student.postnom, student.prenom].filter(Boolean).join(" ");
const dayText = (date) => date.split("-").reverse().join("/");
const part = (value) => String(value).replace(/[^a-zA-Z0-9_-]/g, "_");
const recordIdOf = (schoolId, yearId, studentId, date) => `attendance__${[schoolId, yearId, studentId, date].map(part).join("__")}`;

/**
 * Écrit les messages dus, au parent lié seulement : une absence au plus par élève et par jour, et un retard au plus. Le retard est
 * à part (Pacifique, 26/12/2026) : il n'empêche jamais d'annoncer une absence notée ensuite. manual : l'absence notée à la main
 * (avec sa fiche) ; late : l'arrivée en retard au terminal (avec sa fiche).
 */
async function writeNotices({ db, schoolId, yearId, date, rows, nowIso }) {
  const ready = [];
  for (const group of chunks(rows, 50)) ready.push(...(await Promise.all(group.map(async ({ student, manual, late, time, end }) => {
    if (typeof student.parentId !== "string" || !/^[A-Za-z0-9_-]{1,160}$/.test(student.parentId)) return null;
    const recordId = recordIdOf(schoolId, yearId, student.id, date), ids = late ? [`notif-late-${recordId}`] : [`notif-${recordId}`, `notif-absence-${recordId}`];
    const [parent, ...known] = await Promise.all([db.doc(`parents/${student.parentId}`).get(), ...ids.map((id) => db.doc(`notifications/${id}`).get())]);
    if (known.some((item) => item.exists) || !parent.exists || parent.data().schoolId !== schoolId || !parent.data().studentIds?.includes(student.id)) return null;
    const studentName = fullName(student), agreed = student.sexe === "F" ? "e" : "", id = ids[manual || late ? 0 : 1];
    return { id, schoolId, schoolYearId: yearId, recipientRole: "parent", parentId: student.parentId, studentId: student.id, studentName, type: "attendance",
      // L'alerte du téléphone relit la fiche de présence : elle n'existe que pour un retard ou une absence notée à la main.
      ...(manual || late ? { module: "attendance", event: late ? "student_late" : "student_absent", attendanceId: recordId } : {}), ...(late ? { attendanceDate: date, arrivalTime: time } : {}),
      title: manual ? "Présence enregistrée" : late ? "Retard" : "Absence", createdAt: nowIso, read: false,
      body: late ? `Votre enfant ${studentName} est arrivé${agreed} en retard à l'école le ${dayText(date)} à ${time.replace(":", " h ")}.` : manual ? `Votre enfant ${studentName} a été noté${agreed} absent${agreed} le ${dayText(date)}.`
        : `Votre enfant ${studentName} n'est pas arrivé${agreed} à l'école le ${dayText(date)} (cours terminés à ${end.replace(":", " h ")}).` };
  }))).filter(Boolean));
  for (const group of chunks(ready, 400)) {
    const batch = db.batch();
    for (const notice of group) batch.set(db.doc(`notifications/${notice.id}`), notice);
    await batch.commit();
  }
  return ready.length;
}

const isTerminalLate = (record) => record?.source === "biometric" && record.status === "late";
const isManualAbsence = (record) => record?.source === "manual" && record.status === "absent";

/**
 * Absences notées à la main, juste après leur saisie : le message part tout de suite si la vacation est finie, sinon à sa fin
 * (avec sendAbsenceNotices). Pause ou jour sans cours : aucun message.
 */
export async function sendManualAbsenceNotices({ db, schoolId, school, schoolYearId, date, studentIds, nowMs = Date.now(), covers = () => true }) {
  const rows = (await Promise.all([...new Set(studentIds)].map(async (id) => {
    const [student, record] = await Promise.all([db.doc(`students/${id}`).get(), db.doc(`attendance/${recordIdOf(schoolId, schoolYearId, id, date)}`).get()]);
    const data = student.exists ? { ...student.data(), id } : null;
    return data?.schoolId === schoolId && data.schoolYearId === schoolYearId && covers(data) && record.exists && isManualAbsence(record.data()) ? data : null;
  }))).filter(Boolean);
  if (!rows.length) return { sent: 0 };
  const context = await loadPresenceContext({ db, schoolId, school, nowMs, yearId: schoolYearId });
  if (!absenceCountedOn(context.connection, date)) return { sent: 0 };
  const states = studentDayStates(context, { date, students: rows, passages: [] });
  const due = rows.filter((student) => { const { state, end } = states.get(student.id); return !["paused", "no_class"].includes(state) && endedAt(date, end ?? MIDNIGHT, context); });
  return { sent: await writeNotices({ db, schoolId, yearId: schoolYearId, date, nowIso: new Date(nowMs).toISOString(), rows: due.map((student) => ({ student, manual: true })) }) };
}

/** Action du Directeur de discipline, après une saisie en ligne. */
export async function requestManualAbsenceNotices({ db, caller, body, nowMs = Date.now() }) {
  const { schoolId, schoolYearId, date, studentIds } = body ?? {};
  const actor = await resolveDeskActor(db, caller, schoolId);
  const refuse = (statusCode, code, message) => Object.assign(new Error(message), { statusCode, code });
  if (actor.teachers || !actor.hasScope) throw refuse(403, "permission-denied", "Action réservée au Directeur de discipline.");
  if (schoolYearId !== actor.school.activeSchoolYearId || typeof date !== "string" || !DATE.test(date) || !Array.isArray(studentIds) || !studentIds.length || studentIds.length > 500
    || studentIds.some((id) => typeof id !== "string" || !/^[A-Za-z0-9_-]{1,160}$/.test(id))) throw refuse(400, "invalid-argument", "Demande invalide.");
  return sendManualAbsenceNotices({ db, schoolId, school: actor.school, schoolYearId, date, studentIds, nowMs, covers: (student) => actor.coversStudent(student) });
}

/**
 * Retards, dès la réception des passages (26/12/2026) : à appeler une fois TOUT l'envoi traité, car un passage plus tôt du même
 * envoi peut mettre l'élève à l'heure. La fiche de présence est relue : elle a le dernier mot. École coupée : le message part à
 * la reprise avec la date du retard, trois jours au plus. Pause et jour sans cours : le passage n'est jamais « en retard ».
 */
export async function sendLateNotices({ db, schoolId, school, schoolYearId, arrivals, nowMs = Date.now() }) {
  const timeZone = resolveSchoolTimeZone(school.timeZone), today = schoolToday(nowMs, timeZone), byDate = new Map();
  for (const { studentId, date } of arrivals) if (date >= addDays(today, -DAYS_BACK) && date <= today) byDate.set(date, (byDate.get(date) ?? new Set()).add(studentId));
  if (!byDate.size) return { sent: 0 };
  const connection = await readAttendanceConnection({ db, schoolId, timeZone });
  const hour = new Intl.DateTimeFormat("fr-FR", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const sent = await Promise.all([...byDate].filter(([date]) => absenceCountedOn(connection, date)).map(async ([date, studentIds]) => {
    const rows = (await Promise.all([...studentIds].map(async (id) => {
      const [student, record] = await Promise.all([db.doc(`students/${id}`).get(), db.doc(`attendance/${recordIdOf(schoolId, schoolYearId, id, date)}`).get()]);
      if (!student.exists || student.data().schoolId !== schoolId || !record.exists || !isTerminalLate(record.data())) return null;
      return { student: { ...student.data(), id }, late: true, time: hour.format(new Date(record.data().recordedAt)) };
    }))).filter(Boolean);
    return writeNotices({ db, schoolId, yearId: schoolYearId, date, rows, nowIso: new Date(nowMs).toISOString() });
  }));
  return { sent: sent.reduce((total, count) => total + count, 0) };
}

const noticesPath = (schoolId) => `${TERMINAL_COVERAGE}/absence-notices__${part(schoolId)}`;
const DAYS_BACK = 3;
/** Un second terminal muet ne fait pas tout relire à chaque envoi. */
const RETRY_MS = 10 * 60_000;

/**
 * À chaque envoi du terminal : une vacation vient-elle de finir, avec toutes ses données ? Aucun programme à heure fixe. Ce qui
 * est déjà traité est noté (jour et heure de fin). Une coupure le soir : le message part à la reprise, trois jours au plus.
 */
export async function sendAbsenceNotices({ db, schoolId, school, schoolYearId, classes, periods, settings, pauses, nowMs = Date.now() }) {
  const timeZone = resolveSchoolTimeZone(school.timeZone), today = schoolToday(nowMs, timeZone), clock = { timeZone, nowMs };
  const ref = db.doc(noticesPath(schoolId)), snapshot = await ref.get(), prior = snapshot.exists ? snapshot.data() : null;
  // Première fois : aujourd'hui seulement, jamais de vieux messages.
  const since = prior?.since ?? today, dates = Array.from({ length: DAYS_BACK + 1 }, (_, index) => addDays(today, index - DAYS_BACK)).filter((date) => date >= since);
  const done = Object.fromEntries(dates.map((date) => [date, { manual: prior?.days?.[date]?.manual ?? [], auto: prior?.days?.[date]?.auto ?? [] }]));
  const open = (classes ?? []).filter((item) => item.active !== false);
  const pending = dates.map((date) => {
    const ends = new Set(open.map((schoolClass) => classDay({ schoolClass, periods, settings, pauses, date })).filter((day) => day.works).map((day) => day.hours?.end ?? MIDNIGHT));
    const ended = [...ends].filter((end) => endedAt(date, end, clock));
    // Dernier regard à minuit : une absence notée à la main dont le message n'est pas parti.
    const manual = [...new Set([...ended, ...(ends.size && endedAt(date, MIDNIGHT, clock) ? [MIDNIGHT] : [])])].filter((end) => !done[date].manual.includes(end));
    return { date, manual, auto: ended.filter((end) => end !== MIDNIGHT && !done[date].auto.includes(end)) };
  }).filter((item) => item.manual.length || item.auto.length);
  if (!pending.length) return { sent: 0 };
  if (!pending.some((item) => item.manual.length) && prior?.triedAt && nowMs - Date.parse(prior.triedAt) < RETRY_MS) return { sent: 0 };

  const [context, students, enrolled] = await Promise.all([loadPresenceContext({ db, schoolId, school, nowMs, yearId: schoolYearId }), activeStudents(db, schoolId, schoolYearId),
    db.collection("biometricPersonNumbers").where("schoolId", "==", schoolId).get().then(rowsOf)]);
  // Élève jamais vu par le terminal (empreinte ou carte pas encore enregistrée) : aucun message automatique à ses parents.
  const seen = new Set(enrolled.filter((item) => item.personType === "student" && (item.last || item.firstFingerprintAt || item.firstCardAt)).map((item) => item.personId));
  const nowIso = new Date(nowMs).toISOString();
  let sent = 0;
  for (const { date, manual, auto } of pending) {
    if (!absenceCountedOn(context.connection, date)) continue;
    const [passages, attendance] = await Promise.all([passagesOn(db, schoolId, date),
      db.collection("attendance").where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId).where("attendanceDate", "==", date).get().then(rowsOf)]);
    const records = new Map(attendance.map((record) => [record.studentId, record])), states = studentDayStates(context, { date, students, passages });
    const rows = students.flatMap((student) => {
      const { state, end } = states.get(student.id), record = records.get(student.id);
      if (isManualAbsence(record)) return !["paused", "no_class"].includes(state) && (manual.includes(end ?? MIDNIGHT) || manual.includes(MIDNIGHT)) ? [{ student, manual: true }] : [];
      return !record && state === "absent" && auto.includes(end) && seen.has(student.id) ? [{ student, manual: false, end }] : [];
    });
    sent += await writeNotices({ db, schoolId, yearId: schoolYearId, date, rows, nowIso });
    // Données pas encore toutes arrivées pour cette vacation : on y revient au prochain envoi.
    const waiting = new Set(open.map((schoolClass) => classPresence(context, { date, schoolClass, passages })).filter(({ state }) => state() === "waiting").map(({ day }) => day.hours?.end));
    done[date] = { manual: [...done[date].manual, ...manual], auto: [...done[date].auto, ...auto.filter((end) => !waiting.has(end))] };
  }
  await ref.set({ schoolId, since, days: done, triedAt: nowIso });
  return { sent };
}
