// Deux rappels avant le premier cours de chaque enseignant (Pacifique, 25 et 26/12/2026) : lancés par le programme existant de
// 10 minutes, sans abonnement, une seule fois chacun par jour. Choix « 31 et 16, rattrapage » (26/12/2026) : le programme passe aussi aux
// minutes finissant en 4 et 9, pour ces rappels seulement ; un cours à 7 h 30 est rappelé à 6 h 59 et à 7 h 14.
import { createHash } from "node:crypto";
import { wallTimeToInstant, resolveSchoolTimeZone } from "./biometricSync.js";
import { leaveOn, pauseOn, schoolPauseOn, schoolToday } from "./leaveRules.js";
import { classDay, teacherDay } from "./presenceRules.js";
import { attendanceSettingsPath } from "./presenceDay.js";
import { readLeaves, readPauses } from "./schoolLeave.js";
import { getSchoolSections } from "./sectionAuthority.js";
import { readUnavailabilities } from "./teacherUnavailability.js";
import { entriesStillTaught, unavailabilitiesOn } from "./teacherUnavailabilityRules.js";
import { applyDueTimetableChanges } from "./timetableChange.js";
import { TERMINAL_COVERAGE } from "./terminalCoverage.js";
import { composePublishedEntries } from "./timetableValidationBundle.js";

const MINUTE_MS = 60_000;
/**
 * Chaque rappel part au DERNIER passage (minutes en 4 et 9) qui laisse encore `minutes` avant le cours, avec 30 secondes pour le trajet
 * jusqu'au téléphone : 31 et 16 minutes avant un cours finissant en 0 ou en 5. Passage manqué : rattrapé au suivant, 26 ou 11 minutes
 * avant au plus tard ; après, plus rien. `trace` : une trace par rappel, jamais en double. « Moins de N minutes » reste vrai même
 * sur un téléphone qui reçoit le rappel plus tard.
 */
export const REMINDERS = [
  { minutes: 30, trace: "first_course_", text: ({ start, lesson }) => `Votre premier cours commence à ${start} : ${lesson}.` },
  { minutes: 15, trace: "first_course_15_", text: ({ start, lesson, leftMs }) => `Votre premier cours commence dans moins de ${Math.ceil(leftMs / MINUTE_MS)} minutes : ${lesson}, ${start}.` },
];
const TRAVEL_MS = 30_000;
/** Limite d'envoi : 24 ou 9 minutes avant le cours, donc jamais après son début. */
const lastSendMs = (courseMs, minutes) => courseMs - (minutes - 6) * MINUTE_MS;
/** Le rappel à envoyer maintenant, ou undefined : trop tard, ou trop tôt (le passage suivant, à `nextMs`, laissera encore assez de temps). */
export const reminderDue = (courseMs, nowMs, nextMs = nowMs + 10 * MINUTE_MS) => REMINDERS.find(({ minutes }) => courseMs - nextMs < minutes * MINUTE_MS + TRAVEL_MS && lastSendMs(courseMs, minutes) - nowMs >= TRAVEL_MS);
/** Passages ajoutés : de 4 h à 22 h, à l'heure de CHAQUE école, pour lire moins. */
const hourFormats = new Map(); // un seul lecteur d'heure par fuseau : le créer est lent
const usefulHour = (nowMs, timeZone) => {
  if (!hourFormats.has(timeZone)) hourFormats.set(timeZone, new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hourCycle: "h23" }));
  const hour = Number(hourFormats.get(timeZone).format(new Date(nowMs)));
  return hour >= 4 && hour < 22;
};
/**
 * Passage suivant : minutes en 4 et 9 (4, 9, 14, 19…). Hors des heures utiles, ou si le programme en place ne connaît pas les passages
 * ajoutés, il ne vient que 10 minutes plus tard : le rappel part alors plus tôt (40 à 31 puis 25 à 16 minutes avant), jamais perdu.
 */
export const nextPassMs = (nowMs, timeZone, added) => {
  const minute = Math.floor(nowMs / MINUTE_MS), next = (minute + 5 - ((minute + 1) % 5)) * MINUTE_MS;
  // Vers 22 h : 10 minutes de marge, car un passage ajouté en retard tomberait hors des heures utiles.
  return added && usefulHour(next, timeZone) && usefulHour(next + 10 * MINUTE_MS, timeZone) ? next : nowMs + 10 * MINUTE_MS;
};
const part = (value) => String(value).replace(/[^a-zA-Z0-9_-]/g, "_");
/** Rappels déjà traités aujourd'hui pour cette école : le passage de rattrapage s'arrête là, sans relire les horaires. */
const donePath = (schoolId) => `${TERMINAL_COVERAGE}/first-course__${part(schoolId)}`;

const rowsOf = (snapshot) => snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id }));
const instantOf = (date, time, timeZone) => {
  const [year, month, day] = date.split("-").map(Number), [hour, minute] = time.split(":").map(Number);
  return wallTimeToInstant({ year, month, day, hour, minute, second: 0 }, timeZone);
};
const validTime = (value) => /^\d{2}:\d{2}$/.test(value ?? "");
const className = (item) => (item.subClassLabel && !String(item.name).trim().endsWith(item.subClassLabel) ? `${item.name} ${item.subClassLabel}` : item.name);

/** Premier cours du jour d'un enseignant, dans une section ouverte : { start, items } ou null. */
export function firstCourse({ entries, classes, periods, settings, pauses, sections, date }) {
  const day = teacherDay({ published: true, entries, classes, periods, settings, pauses, sections, date });
  if (!day.works || !validTime(day.lateAfter)) return null;
  const weekDay = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"][new Date(`${date}T12:00:00Z`).getUTCDay()];
  const starts = new Map(periods.map((period) => [period.id, period.startTime])), byClass = new Map(classes.map((item) => [item.id, item]));
  const items = entries.filter((entry) => entry.active !== false && entry.dayOfWeek === weekDay && starts.get(entry.periodId) === day.lateAfter
    && byClass.has(entry.classId) && classDay({ schoolClass: byClass.get(entry.classId), periods, settings, pauses, date }).works);
  return items.length ? { start: day.lateAfter, items } : null;
}

async function remindSchool({ db, schoolId, timetables, nowMs, extra }) {
  const snapshot = await db.doc(`schools/${schoolId}`).get();
  const school = snapshot.exists ? snapshot.data() : null;
  if (school?.status !== "active" || !school.activeSchoolYearId) return 0;
  const published = timetables.filter((item) => item.schoolYearId === school.activeSchoolYearId);
  if (!published.length) return 0;
  const yearId = school.activeSchoolYearId, timeZone = resolveSchoolTimeZone(school.timeZone);
  if (extra && !usefulHour(nowMs, timeZone)) return 0;
  const date = schoolToday(nowMs, timeZone), sections = getSchoolSections(school), nextMs = nextPassMs(nowMs, timeZone, extra !== undefined);
  const scoped = (name) => db.collection(name).where("schoolId", "==", schoolId).where("schoolYearId", "==", yearId);
  // Peu de lectures : presque toujours, aucune heure de cours ne commence bientôt et l'on s'arrête ici.
  const periods = (await scoped("schedulePeriods").get().then(rowsOf)).filter((period) => period.active !== false && validTime(period.startTime));
  const due = [...new Set(periods.map(({ startTime }) => { const reminder = reminderDue(instantOf(date, startTime, timeZone), nowMs, nextMs); return reminder ? `${reminder.minutes}|${startTime}` : null; }).filter(Boolean))];
  if (!due.length) return 0;
  const doneRef = db.doc(donePath(schoolId)), doneSnapshot = await doneRef.get(), known = doneSnapshot.exists ? doneSnapshot.data() : null;
  const done = known?.schoolId === schoolId && known.date === date ? known.done ?? [] : [];
  if (due.every((item) => done.includes(item))) return 0;
  const pauses = await readPauses(db, schoolId);
  if (schoolPauseOn(pauses, sections, date) || (sections.length && sections.every((section) => pauseOn(pauses, section, date)))) return 0;
  const [classes, settings, leaves, unavailabilities, teachers, subjects, ...entryLists] = await Promise.all([
    scoped("classes").get().then((found) => rowsOf(found).filter((item) => item.active !== false)), db.doc(attendanceSettingsPath(schoolId, yearId)).get(), readLeaves(db, schoolId), readUnavailabilities(db, schoolId, date),
    scoped("teachers").get().then(rowsOf), scoped("subjects").get().then(rowsOf),
    ...published.map((timetable) => scoped("timetableEntries").where("scheduleId", "==", timetable.id).get().then(rowsOf)),
  ]);
  const entries = composePublishedEntries({ published, classes, entries: entryLists.flat() });
  const context = { classes, periods, settings: settings.exists ? settings.data() : undefined, pauses, sections, date };
  const classById = new Map(classes.map((item) => [item.id, item])), subjectById = new Map(subjects.map((item) => [item.id, item]));
  const byUser = new Map();
  for (const teacher of teachers) if (teacher.userId && teacher.status !== "inactive" && teacher.active !== false) byUser.set(teacher.userId, [...(byUser.get(teacher.userId) ?? []), teacher.id]);
  const nowIso = new Date(nowMs).toISOString();
  const sent = await Promise.all([...byUser].map(async ([userId, teacherIds]) => {
    if (leaveOn(leaves, userId, date)) return 0;
    // Indisponibilité validée de quelques heures : son premier cours est le premier APRÈS ; toute la journée : aucun rappel.
    const own = entries.filter((entry) => teacherIds.includes(entry.teacherId));
    const course = firstCourse({ ...context, entries: entriesStillTaught({ entries: own, periods, unavailabilities: unavailabilitiesOn(unavailabilities, userId, date) }) });
    if (!course) return 0;
    const courseMs = instantOf(date, course.start, timeZone);
    const reminder = reminderDue(courseMs, nowMs, nextMs);
    if (!reminder) return 0;
    const names = [...new Set(course.items.map((item) => className(classById.get(item.classId))))].join(" + ");
    const lessons = [...new Set(course.items.map((item) => subjectById.get(item.subjectId)?.name).filter(Boolean))].join(" + ");
    const text = reminder.text({ start: course.start, lesson: `${names}${lessons ? `, ${lessons}` : ""}`, leftMs: courseMs - nowMs });
    // Chaque rappel une seule fois par enseignant et par jour, même si le programme est relancé ou si l'horaire change ensuite.
    const id = `${reminder.trace}${createHash("sha256").update(`${schoolId}\0${userId}\0${date}`).digest("hex").slice(0, 32)}`, ref = db.doc(`notifications/${id}`);
    return db.runTransaction(async (transaction) => {
      const [existing, user] = await Promise.all([transaction.get(ref), transaction.get(db.doc(`users/${userId}`))]);
      const account = user.exists ? user.data() : null;
      if (existing.exists || !account || account.schoolId !== schoolId || account.status === "inactive" || account.active === false) return 0;
      transaction.create(ref, { id, schoolId, schoolYearId: yearId, recipientUserId: userId, type: "first_course", destination: "/dashboard", title: "Votre premier cours",
        body: text, sendBefore: new Date(lastSendMs(courseMs, reminder.minutes)).toISOString(), createdAt: nowIso, read: false });
      return 1;
    });
  }));
  // Noté seulement quand tout est passé : après une erreur, le passage suivant recommence, et les traces évitent tout doublon.
  await doneRef.set({ schoolId, date, done: [...new Set([...done, ...due])] }).catch((error) => console.warn("Rappels : passage non noté.", error instanceof Error ? error.message : ""));
  return sent.reduce((total, count) => total + count, 0);
}

/** Toutes les écoles qui ont un horaire publié. Une école en erreur n'empêche pas les autres. extra : passage ajouté (minutes 4 et 9) ou non ;
 * absent : ancien programme, toutes les 10 minutes seulement. */
export async function runFirstCourseReminders({ db, nowMs = Date.now(), extra = undefined }) {
  const published = await db.collection("timetables").where("status", "==", "PUBLISHED").where("activePublished", "==", true).get().then(rowsOf);
  // F1 : les changements d'horaire prévus aujourd'hui prennent leur place avant les rappels.
  const timetables = await applyDueTimetableChanges({ db, timetables: published, nowMs });
  const schools = [...new Set(timetables.map((item) => item.schoolId).filter(Boolean))];
  const results = await Promise.allSettled(schools.map((schoolId) => remindSchool({ db, schoolId, timetables: timetables.filter((item) => item.schoolId === schoolId), nowMs, extra })));
  return { schools: schools.length, sent: results.reduce((total, item) => total + (item.status === "fulfilled" ? item.value : 0), 0), failed: results.filter((item) => item.status === "rejected").length };
}
