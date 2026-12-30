// « Absence justifiée » (Pacifique, 29/12/2026) : calculs et textes communs au serveur et aux écrans. Aucun accès à la base ici.
import { addDays, daysBetween, validDay } from "./leaveRules.js";

export const ABSENCE_REASONS = Object.freeze({ sickness: "Maladie", medical: "Rendez-vous médical", bereavement: "Deuil", family: "Raison familiale", other: "Autre" });
/** Une absence commence 7 jours avant aujourd'hui au plus, et dure 14 jours au plus, week-end compris. */
export const ABSENCE_DAYS_BACK = 7, ABSENCE_DAYS_MAX = 14;
export const DETAIL_MAX = 120, REFUSAL_MAX = 200;
/** Au-delà, l'année écrite est sûrement une faute de frappe. */
const DAYS_AHEAD = 365;

export const absenceDays = ({ from, to }) => Array.from({ length: daysBetween(from, to) }, (_, index) => addDays(from, index));
export const covers = ({ from, to }, date) => from <= date && date <= to;
const frenchDay = (date) => date.split("-").reverse().join("/");
/** « du 12/01/2027 au 13/01/2027 », « le 12/01/2027 ». */
export const absenceDatesText = ({ from, to }) => (from === to ? `le ${frenchDay(from)}` : `du ${frenchDay(from)} au ${frenchDay(to)}`);

/** Ce qui manque ou ne va pas dans les dates, en français ; vide si elles sont bonnes. */
export function absenceDatesProblem({ from, to }, today) {
  if (!validDay(from)) return "Indiquez la date de début.";
  if (!validDay(to)) return "Indiquez la date de fin.";
  if (to < from) return "La date de fin doit être le même jour que le début, ou après.";
  if (from < addDays(today, -ABSENCE_DAYS_BACK)) return `L'absence peut commencer ${ABSENCE_DAYS_BACK} jours avant aujourd'hui, pas plus.`;
  if (daysBetween(from, to) > ABSENCE_DAYS_MAX) return `L'absence dure ${ABSENCE_DAYS_MAX} jours au plus, week-end compris.`;
  if (from > addDays(today, DAYS_AHEAD)) return "Cette date est trop loin : vérifiez l'année.";
  return "";
}
export function absenceReasonProblem({ reason, detail }) {
  if (!Object.hasOwn(ABSENCE_REASONS, String(reason))) return "Choisissez le motif.";
  if (reason === "other" && !String(detail ?? "").trim()) return "Pour « Autre », précisez le motif.";
  return String(detail ?? "").trim().length > DETAIL_MAX ? `Motif trop long : ${DETAIL_MAX} caractères au plus.` : "";
}

/** États où l'élève n'est pas là : une absence validée les remplace. Un élève qui a pointé, une pause ou un jour sans cours ne changent jamais. */
const REPLACED = ["absent", "to_verify", "waiting", "not_arrived", "unknown_hours"];
export const justifiedState = (state) => (REPLACED.includes(state) ? "justified" : state);
