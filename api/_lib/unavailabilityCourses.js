// Les deux sortes d'indisponibilité et les cours qu'elles touchent (Pacifique, 25/12/2026) : mêmes calculs au serveur et aux écrans.
export const WEEKLY = "WEEKLY";
export const SINGLE_DATE = "SINGLE_DATE";
/** Sans champ « recurrence » : ancienne demande, donc chaque semaine. */
export const recurrenceOf = (request) => (request?.recurrence === SINGLE_DATE ? SINGLE_DATE : WEEKLY);

/** Le cours touche-t-il ces heures ? Un cours qui commence juste à la fin de l'indisponibilité reste normal. */
export const touchesPeriod = (request, period) => request.requestType === "FULL_DAY"
  || Boolean(period && period.startTime < request.endTime && period.endTime > request.startTime);

/** Cours publiés du même jour de la semaine et des mêmes heures que la demande (les deux sortes). */
export function coursesInRequest({ request, entries, periods }) {
  const byId = new Map((periods ?? []).map((period) => [period.id, period]));
  const day = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"][new Date(`${request.requestedDate}T12:00:00Z`).getUTCDay()];
  return (entries ?? []).filter((entry) => entry.active !== false && entry.teacherId === request.teacherId && entry.dayOfWeek === day && touchesPeriod(request, byId.get(entry.periodId)));
}
