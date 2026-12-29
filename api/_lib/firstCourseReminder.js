// Deux rappels avant le premier cours de chaque enseignant (Pacifique, 25 et 26/12/2026) : lancés par le programme existant de
// 10 minutes, sans abonnement. Chacun une seule fois par jour : l'un jamais à moins de 30 minutes du cours, l'autre jamais à moins de 15.
import { createHash } from "node:crypto";
import { wallTimeToInstant, resolveSchoolTimeZone } from "./biometricSync.js";
import { leaveOn, pauseOn, schoolPauseOn, schoolToday } from "./leaveRules.js";
import { classDay, teacherDay } from "./presenceRules.js";
import { attendanceSettingsPath } from "./presenceDay.js";
import { readLeaves, readPauses } from "./schoolLeave.js";
import { getSchoolSections } from "./sectionAuthority.js";
import { readUnavailabilities } from "./teacherUnavailability.js";
import { entriesStillTaught, unavailabilitiesOn } from "./teacherUnavailabilityRules.js";
import { composePublishedEntries } from "./timetableValidationBundle.js";

const MINUTE_MS = 60_000;
/**
 * Plus aucun envoi à moins de `minutes` du cours ; 30 secondes de marge pour le trajet jusqu'au téléphone. Chaque fenêtre dure
 * 10 minutes et demie : un passage toutes les 10 minutes y tombe toujours. `trace` : une trace par rappel, jamais en double.
 * « Moins de N minutes » reste vrai même sur un téléphone qui reçoit le rappel quelques minutes plus tard.
 */
export const REMINDERS = [
  { minutes: 30, trace: "first_course_", text: ({ start, lesson }) => `Votre premier cours commence à ${start} : ${lesson}.` },
  { minutes: 15, trace: "first_course_15_", text: ({ start, lesson, leftMs }) => `Votre premier cours commence dans moins de ${Math.ceil(leftMs / MINUTE_MS)} minutes : ${lesson}, ${start}.` },
];
/** Le rappel à envoyer maintenant pour un cours à cette heure-là, ou undefined. */
export const reminderDue = (courseMs, nowMs) => REMINDERS.find(({ minutes }) => courseMs - nowMs >= minutes * MINUTE_MS + 30_000 && courseMs - nowMs < (minutes + 11) * MINUTE_MS);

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

async function remindSchool({ db, schoolId, timetables, nowMs }) {
  const snapshot = await db.doc(`schools/${schoolId}`).get();
  const school = snapshot.exists ? snapshot.data() : null;
  if (school?.status !== "active" || !school.activeSchoolYearId) return 0;
  const published = timetables.filter((item) => item.schoolYearId === school.activeSchoolYearId);
  if (!published.length) return 0;
  const yearId = school.activeSchoolYearId, timeZone = resolveSchoolTimeZone(school.timeZone);
  const date = schoolToday(nowMs, timeZone), sections = getSchoolSections(school);
  const scoped = (name) => db.collection(name).where("schoolId", "==", schoolId).where("schoolYearId", "==", yearId);
  // Peu de lectures : presque toujours, aucune heure de cours ne commence bientôt et l'on s'arrête ici.
  const periods = (await scoped("schedulePeriods").get().then(rowsOf)).filter((period) => period.active !== false && validTime(period.startTime));
  if (!periods.some((period) => reminderDue(instantOf(date, period.startTime, timeZone), nowMs))) return 0;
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
    const reminder = reminderDue(courseMs, nowMs);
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
        body: text, sendBefore: new Date(courseMs - reminder.minutes * MINUTE_MS).toISOString(), createdAt: nowIso, read: false });
      return 1;
    });
  }));
  return sent.reduce((total, count) => total + count, 0);
}

/** Toutes les écoles qui ont un horaire publié. Une école en erreur n'empêche pas les autres. */
export async function runFirstCourseReminders({ db, nowMs = Date.now() }) {
  const timetables = await db.collection("timetables").where("status", "==", "PUBLISHED").where("activePublished", "==", true).get().then(rowsOf);
  const schools = [...new Set(timetables.map((item) => item.schoolId).filter(Boolean))];
  const results = await Promise.allSettled(schools.map((schoolId) => remindSchool({ db, schoolId, timetables: timetables.filter((item) => item.schoolId === schoolId), nowMs })));
  return { schools: schools.length, sent: results.reduce((total, item) => total + (item.status === "fulfilled" ? item.value : 0), 0), failed: results.filter((item) => item.status === "rejected").length };
}
