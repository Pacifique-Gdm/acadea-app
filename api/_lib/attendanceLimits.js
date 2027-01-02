// Limite de retard des élèves (H1 à H3, H6, Pacifique, 25/12/2026). Du plus précis au plus général : classe, section, vacation, école.
// Une classe de l'après-midi n'est jamais « en retard » à cause de la limite du matin : une limite de section, de vacation ou d'école
// bien avant le début de ses cours est laissée de côté. Les heures de cours viennent de la Direction des études, les limites du
// Directeur de discipline : une contradiction est dite, avec les mêmes mots, aux deux.
import { readAttendanceConnection } from "./attendanceConnection.js";
import { resolveSchoolTimeZone } from "./biometricSync.js";
import { classDay, weekDayOf } from "./presenceRules.js";
import { resolveSectionAuthority } from "./sectionAuthority.js";
import { GradingApiError } from "./teacherGrading.js";
import { attendanceSettingsId, studyClassSection } from "./timetableValidationBundle.js";

const minutesOf = (time) => { const [hour, minute] = String(time).split(":").map(Number); return hour * 60 + minute; };
const EARLY_MARGIN = 60, NOON = 12 * 60;
const pick = (schedule) => schedule?.lateAfter || schedule?.normalArrival || null;
/** Limite bien trop tôt pour cette classe : plus d'une heure avant ses cours (heures inconnues : avant midi). */
const tooEarly = (time, start) => minutesOf(time) < (start ? minutesOf(start) - EARLY_MARGIN : NOON);

/** shift : { vacation: "morning" | "afternoon" | "full" | null, start: "13:00" | null }. ignored = limite du matin laissée de côté. */
export function pickLateLimit(settings, { className, option, section, day, shift }) {
  const classKey = option ? `${className}__${option}` : className;
  const vacation = shift?.vacation === "full" ? "morning" : shift?.vacation;
  const candidates = [
    // Ordre de Pacifique (02/01/2027) : classe, section, vacation, règle générale. À chaque niveau, l'ancien format suit le nouveau :
    // une ancienne heure de classe passe avant la règle générale.
    ["class", pick(settings?.classSchedule?.[classKey]?.[day])], ["class", settings?.classLateAfter?.[classKey]],
    ["section", pick(settings?.sectionSchedule?.[section]?.[day])], ["section", settings?.sectionLateAfter?.[section]],
    ["vacation", vacation ? pick(settings?.vacationSchedule?.[vacation]?.[day]) : null],
    ["school", pick(settings?.defaultSchedule?.[day])], ["school", settings?.defaultLateAfter],
  ];
  let ignored = null;
  for (const [source, time] of candidates) {
    if (!time) continue;
    if (source !== "class" && vacation === "afternoon" && tooEarly(time, shift.start)) { ignored ??= time; continue; }
    return { lateAfter: time, source, ignored };
  }
  return { lateAfter: null, source: null, ignored };
}

const dayVacation = (item, day) => item.dayVacations?.[day] ?? (day === "saturday" ? (item.saturdayEnabled === false ? "none" : item.saturdayVacation) : null) ?? item.vacation ?? "morning";
/** Vacation et début des cours d'une classe ce jour-là (sans regarder les vacances). */
export function classShift(schoolClass, { periods, settings, date }) {
  const day = classDay({ schoolClass, periods, settings, pauses: [], date });
  return { works: day.works, vacation: dayVacation(schoolClass, weekDayOf(date)), start: day.hours?.start ?? null, end: day.hours?.end ?? null };
}

/** Limite de retard d'une classe ce jour-là, avec sa vacation : { shift, lateAfter, source, ignored }. */
export function classLateLimit({ schoolClass, classes, periods, settings, date }) {
  const base = (classes ?? []).find((item) => item.id === schoolClass.parentClassId) ?? schoolClass, shift = classShift(schoolClass, { periods, settings, date });
  return { shift, ...pickLateLimit(settings, { className: base.name, option: schoolClass.option ?? base.option, section: studyClassSection(schoolClass), day: weekDayOf(date), shift }) };
}

const hourText = (time) => time.replace(":", "\u00a0h\u00a0");
/** Même texte pour les deux directeurs. discipline / studies : à qui de régler ; une contradiction concerne les deux. */
const ISSUES = {
  after_end: { who: "both", text: ({ limit, end }) => `Limite de retard à ${hourText(limit)}, après la fin des cours (${hourText(end)}) : personne ne serait jamais en retard.` },
  morning_limit: { who: "both", text: ({ limit, start }) => `Classe de l'après-midi${start ? ` (cours dès ${hourText(start)})` : ""}, mais seule la limite du matin (${hourText(limit)}) est réglée. Elle n'est pas appliquée : ces élèves sont notés « présents ». Réglez une limite pour l'après-midi.` },
  too_early: { who: "both", text: ({ limit, start }) => `Limite de retard à ${hourText(limit)}, bien avant le début des cours (${hourText(start)}) : tout le monde serait en retard.` },
  no_limit: { who: "discipline", text: () => "Heure limite de retard pas réglée : ces élèves sont notés « présents », jamais en retard." },
  no_hours: { who: "studies", text: () => "Heures de cours pas réglées dans « Périodes » : aucune absence ne peut être établie." },
};
const WEEK = [["monday", "2026-01-05"], ["tuesday", "2026-01-06"], ["wednesday", "2026-01-07"], ["thursday", "2026-01-08"], ["friday", "2026-01-09"], ["saturday", "2026-01-10"]];

/** Heures de cours et limites de chaque classe sur une semaine ordinaire, puis les alertes réunies par texte. reminders : rappels « pas réglé ». */
export function lateLimitReport({ classes, periods, settings, reminders = false }) {
  const byId = new Map(classes.map((item) => [item.id, item]));
  const rows = classes.filter((item) => item.active !== false).map((schoolClass) => {
    const base = byId.get(schoolClass.parentClassId) ?? schoolClass, section = studyClassSection(schoolClass);
    const days = {};
    for (const [day, date] of WEEK) {
      const { shift, lateAfter, source, ignored } = classLateLimit({ schoolClass, classes, periods, settings, date });
      if (!shift.works) continue;
      days[day] = { vacation: shift.vacation, start: shift.start, end: shift.end, limit: lateAfter, source, ignored };
    }
    return { id: schoolClass.id, name: schoolClass.name, className: base.name, option: schoolClass.option ?? base.option ?? null, section, days };
  });
  const issues = new Map();
  for (const row of rows) for (const [day, value] of Object.entries(row.days)) {
    const type = value.limit && value.end && minutesOf(value.limit) > minutesOf(value.end) ? "after_end"
      : value.limit && value.start && tooEarly(value.limit, value.start) ? "too_early"
        : !value.limit && value.ignored ? "morning_limit"
          : reminders && !value.limit ? "no_limit" : reminders && !value.start ? "no_hours" : null;
    if (!type) continue;
    const text = ISSUES[type].text({ limit: value.limit ?? value.ignored, start: value.start, end: value.end });
    const issue = issues.get(text) ?? { type, who: ISSUES[type].who, text, classes: [], days: [] };
    if (!issue.classes.includes(row.name)) issue.classes.push(row.name);
    if (!issue.days.includes(day)) issue.days.push(day);
    issues.set(text, issue);
  }
  return { classes: rows, issues: [...issues.values()] };
}

/** Directeur de discipline et Directeur des études : ses classes seulement. Lecture seule. */
export async function readAttendanceLimits({ db, caller, body }) {
  const { schoolId, schoolYearId } = body ?? {}, valid = (value) => typeof value === "string" && value.length > 0 && value.length <= 300 && !value.includes("/");
  if (!valid(schoolId) || !valid(schoolYearId)) throw new GradingApiError(400, "invalid-argument", "Demande invalide.");
  const denied = () => new GradingApiError(403, "permission-denied", "Lecture non autorisée.");
  if (!["discipline_director", "study_director"].includes(caller?.role) || caller.schoolId !== schoolId) throw denied();
  const [userSnapshot, schoolSnapshot, settingsSnapshot, classes, periods] = await Promise.all([
    db.doc(`users/${caller.uid}`).get(), db.doc(`schools/${schoolId}`).get(), db.doc(`attendanceSettings/${attendanceSettingsId(schoolId, schoolYearId)}`).get(),
    ...["classes", "schedulePeriods"].map(async (name) => (await db.collection(name).where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId).get()).docs.map((doc) => ({ ...doc.data(), id: doc.id }))),
  ]);
  const user = userSnapshot.exists ? userSnapshot.data() : null, school = schoolSnapshot.exists ? schoolSnapshot.data() : null;
  if (!user || user.role !== caller.role || user.schoolId !== schoolId || user.status === "inactive" || user.active === false || !school) throw denied();
  const authority = resolveSectionAuthority(user, school);
  const connection = await readAttendanceConnection({ db, schoolId, timeZone: resolveSchoolTimeZone(school.timeZone) });
  const own = classes.filter((item) => authority.wholeSchool || authority.sections.includes(studyClassSection(item)));
  const ids = new Set(own.map((item) => item.id));
  // Rappels « pas réglé » : seulement quand l'école est connectée à un terminal (sinon aucun retard ni absence n'est calculé).
  const report = lateLimitReport({ classes: [...own, ...classes.filter((item) => !ids.has(item.id)).map((item) => ({ ...item, active: false }))], periods, settings: settingsSnapshot.exists ? settingsSnapshot.data() : undefined, reminders: connection.connected });
  const mine = caller.role === "discipline_director" ? "discipline" : "studies";
  return { ...report, issues: report.issues.filter((issue) => issue.who === "both" || issue.who === mine) };
}
