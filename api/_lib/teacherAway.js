// « Enseignant en congé » et « Enseignant indisponible » dans l'horaire (Pacifique, 25/12/2026) : calculs communs au serveur et aux
// écrans, sans accès à la base. cards : congés et indisponibilités validées ({ kind, personId, from, to, startTime, endTime }).
import { addDays } from "./leaveRules.js";

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
export const AWAY_LABEL = Object.freeze({ leave: "Enseignant en congé", unavailable: "Enseignant indisponible" });

/** Date de ce jour dans la semaine en cours ; le dimanche, c'est déjà la semaine qui commence le lendemain. */
export function schoolWeekDate(today, dayOfWeek) {
  const index = DAYS.indexOf(dayOfWeek);
  return index < 0 ? null : addDays(today, index + 1 - new Date(`${today}T12:00:00Z`).getUTCDay());
}

/** "leave", "unavailable" ou "" pour un cours de cette date. Un congé passe toujours avant : jamais les deux. */
export function teacherAway(cards, personId, date, { startTime, endTime } = {}) {
  if (!personId || !date) return "";
  const own = (cards ?? []).filter((card) => card.personId === personId && card.from <= date && (!card.to || date <= card.to));
  if (own.some((card) => card.kind !== "unavailability")) return "leave";
  return own.some((card) => !card.startTime || !startTime || !endTime || (startTime < card.endTime && endTime > card.startTime)) ? "unavailable" : "";
}
