// Indisponibilité d'un enseignant pour UNE SEULE DATE (Pacifique, 25/12/2026, point 11.9.8) : calculs communs au serveur et aux écrans.
// Aucun accès à la base ici. Une demande « Chaque semaine » (point 11.9.7, et toutes les anciennes demandes) sert seulement à
// construire l'horaire : elle ne change jamais une présence, un rappel ni un cours publié.
import { leaveOn, periodStatus } from "./leaveRules.js";
import { classDay, presenceState, teacherDay, weekDayOf } from "./presenceRules.js";

export const WEEKLY = "WEEKLY";
export const SINGLE_DATE = "SINGLE_DATE";
/** Sans champ « recurrence » : ancienne demande, donc chaque semaine. */
export const recurrenceOf = (request) => (request?.recurrence === SINGLE_DATE ? SINGLE_DATE : WEEKLY);

/** Indisponibilités qui comptent pour cette personne ce jour-là : une seule date, validées. */
export const unavailabilitiesOn = (requests, userId, date) => (requests ?? []).filter((request) => request.status === "APPROVED"
  && recurrenceOf(request) === SINGLE_DATE && request.userId === userId && request.requestedDate === date);

/** Le cours touche-t-il ces heures ? Un cours qui commence juste à la fin de l'indisponibilité reste normal. */
export const touchesPeriod = (request, period) => request.requestType === "FULL_DAY"
  || Boolean(period && period.startTime < request.endTime && period.endTime > request.startTime);

const periodMap = (periods) => new Map((periods ?? []).map((period) => [period.id, period]));

/** Cours publiés du même jour de la semaine et des mêmes heures que la demande (les deux sortes). */
export function coursesInRequest({ request, entries, periods }) {
  const byId = periodMap(periods), day = weekDayOf(request.requestedDate);
  return (entries ?? []).filter((entry) => entry.active !== false && entry.teacherId === request.teacherId && entry.dayOfWeek === day && touchesPeriod(request, byId.get(entry.periodId)));
}

/** Cours encore assurés ce jour-là. */
export function entriesStillTaught({ entries, periods, unavailabilities }) {
  if (!unavailabilities?.length) return entries;
  const byId = periodMap(periods);
  return entries.filter((entry) => !unavailabilities.some((request) => touchesPeriod(request, byId.get(entry.periodId))));
}

/**
 * Journée d'un enseignant (voir teacherDay), indisponibilités comprises. unavailable : plus aucun cours à assurer ce jour-là.
 * Quelques heures seulement : ses autres cours restent normaux, et son retard se compte depuis le premier cours qui reste.
 */
export function teacherDayWithUnavailability(input, unavailabilities) {
  const day = teacherDay(input);
  if (!day.works || !unavailabilities?.length) return day;
  const nothingLeft = { works: false, hours: null, lateAfter: null, unavailable: true };
  if (input.published) {
    const left = teacherDay({ ...input, entries: entriesStillTaught({ entries: input.entries, periods: input.periods, unavailabilities }) });
    return left.works ? left : nothingLeft;
  }
  // Sans horaire publié, ses heures de cours sont inconnues : seule une indisponibilité qui couvre toute sa journée compte.
  const covers = (request) => request.requestType === "FULL_DAY" || Boolean(day.hours && request.startTime <= day.hours.start && request.endTime >= day.hours.end);
  return unavailabilities.some(covers) ? nothingLeft : day;
}

/**
 * État du jour (voir presenceState), avec « unavailable » : ni absence ni retard, même validée après coup.
 * Un congé passe toujours avant, donc le jour n'est jamais compté deux fois ; quelqu'un venu quand même reste « Présent ».
 */
export function presenceStateWithUnavailability(input) {
  if (input.leave || !input.day.unavailable) return presenceState(input);
  if (input.manual?.status === "present") return "manual_present";
  return input.arrival ? "present" : "unavailable";
}

/** Classes à remplacer : cours publiés de cette date sans leur enseignant. Jamais une section en pause, ni un enseignant déjà en congé. */
export function coursesToReplace({ requests, entries, classes, periods, subjects, settings, pauses, leaves, date }) {
  const classById = new Map((classes ?? []).map((item) => [item.id, item])), byId = periodMap(periods), subjectById = new Map((subjects ?? []).map((item) => [item.id, item]));
  const found = new Map();
  for (const request of requests ?? []) {
    if (!unavailabilitiesOn([request], request.userId, date).length || leaveOn(leaves, request.userId, date)) continue;
    for (const entry of coursesInRequest({ request, entries, periods })) {
      const schoolClass = classById.get(entry.classId), period = byId.get(entry.periodId);
      if (!schoolClass || !period || !classDay({ schoolClass, periods, settings, pauses, date }).works) continue;
      found.set(entry.id, { id: entry.id, classId: entry.classId, className: schoolClass.name, subject: subjectById.get(entry.subjectId)?.name ?? "", start: period.startTime, end: period.endTime, teacherId: entry.teacherId, userId: request.userId, requestId: request.id, cause: "unavailable" });
    }
  }
  return [...found.values()].sort((left, right) => `${left.start}${left.className}`.localeCompare(`${right.start}${right.className}`, "fr"));
}

/** Ligne en lecture seule de « Congés du personnel ». Jamais le motif. onLeave : ce jour est déjà compté dans un congé. */
export function unavailabilityCard(request, { personName, today, leaves }) {
  return { id: request.id, kind: "unavailability", readOnly: true, personId: request.userId, personName, personFunction: "Enseignant", from: request.requestedDate, to: request.requestedDate,
    ...(request.requestType === "TIME_RANGE" ? { startTime: request.startTime, endTime: request.endTime } : {}),
    status: periodStatus({ from: request.requestedDate, to: request.requestedDate }, today), onLeave: Boolean(leaveOn(leaves, request.userId, request.requestedDate)),
    validatedBy: { name: request.reviewedByName ?? "", function: request.reviewedByFunction ?? "" }, validatedAt: request.reviewedAt ?? null };
}
