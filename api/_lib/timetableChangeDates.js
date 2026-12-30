// Date de départ d'un changement d'horaire (Pacifique, 26/12/2026) : calculs communs au serveur et à l'écran, sans accès à la base.
// Tous les jours sont des jours de l'école (AAAA-MM-JJ, à son fuseau).
import { addDays, pauseOn, resumeDate, schoolPauseOn, validDay } from "./leaveRules.js";

const WEEKDAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const weekday = (date) => new Date(`${date}T12:00:00Z`).getUTCDay();
/** « 11/01/2027 » */
export const shortDay = (date) => date.split("-").reverse().join("/");
/** « lundi 11/01/2027 » */
export const longDay = (date) => `${WEEKDAYS[weekday(date)]} ${shortDay(date)}`;
/** Dernier jour de l'horaire actuel. */
export const dayBefore = (date) => addDays(date, -1);

/** Pause qui empêche les sections de cet horaire d'avoir cours ce jour-là (toutes ses sections, ou toute l'école). */
export function pauseAtDeparture(pauses, sections, date) {
  if (!validDay(date)) return null;
  const known = sections.filter(Boolean);
  return known.length ? schoolPauseOn(pauses, known, date) : pauseOn(pauses, null, date);
}

/** Jour de la reprise, si la date tombe pendant les vacances de ces sections ; sinon la date elle-même. */
export function departureOutsidePause(pauses, sections, date) {
  if (!pauseAtDeparture(pauses, sections, date)) return date;
  const known = sections.filter(Boolean);
  return resumeDate(pauses, known.length === 1 ? known[0] : null, addDays(date, -1), { sections: known }) ?? date;
}

/** Date déjà écrite à l'ouverture : le lundi suivant, ou la reprise s'il tombe pendant les vacances. */
export function proposedDeparture(today, pauses = [], sections = []) {
  return departureOutsidePause(pauses, sections, addDays(today, ((8 - weekday(today)) % 7) || 7));
}

/** Raison du refus, ou "" : demain au plus tôt, avant la fin de l'année scolaire. */
export function departureError(date, today, yearEnd = "") {
  if (!validDay(date)) return "Écrivez la date de départ.";
  if (date <= today) return `Le nouvel horaire commence demain au plus tôt (${longDay(addDays(today, 1))}).`;
  if (validDay(yearEnd) && date > yearEnd) return `L’année scolaire finit le ${shortDay(yearEnd)}. Choisissez une date avant.`;
  return "";
}
