// « Départ anticipé » (Pacifique, 26/12/2026, détails D1 à D8) : calcul pur, commun au serveur, aux écrans et aux PDF.
// Aucun accès à la base ici, et rien n'est écrit : le départ est lu dans les passages déjà enregistrés. L'arrivée, le retard et
// l'absence ne changent jamais. Les heures de fin viennent de presenceRules.js (classDay, teacherDay, staffDay).
const TIME = /^([01]\d|2[0-3]):[0-5]\d/;
/** D3.1 : un passage plus proche de l'arrivée est un doigt posé deux fois. */
export const MIN_MINUTES_AFTER_ARRIVAL = 25;
/** D3.3 : horaire de la classe non défini, heure d'arrivée réglée + 5 h. */
export const FALLBACK_MINUTES = 5 * 60;

/** D4.4 : motifs d'un départ noté à la main ; « Autre » demande un motif écrit (D4.5). */
export const DEPARTURE_REASONS = Object.freeze(["Renvoyé pour frais", "Malade", "Parent venu le chercher", "Autorisation", "Autre"]);
export const OTHER_REASON = "Autre";
export const DEPARTURE_REASON_MAX = 120;

const minutesOf = (time) => (TIME.test(time ?? "") ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) : null);
const timeOf = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** Fin des cours d'un élève : celle de sa classe (D3.2), sinon l'heure d'arrivée réglée + 5 h (D3.3) ; null = inconnue. */
export function studentEnd(day, arrivalLimit) {
  if (day?.hours?.end) return day.hours.end;
  const limit = minutesOf(arrivalLimit);
  return limit === null || limit + FALLBACK_MINUTES >= 24 * 60 ? null : timeOf(limit + FALLBACK_MINUTES);
}

/**
 * Départ d'une personne pour un jour, ou null.
 * day : sa journée ({ works, paused, unavailable }) ; end : fin de SA journée ; times : [{ time, passageId }], ses passages comptés, dans
 * n'importe quel ordre ; presence : sa présence manuelle ; manual : départ noté à la main ({ time, reason }).
 * counted : école dont le terminal est activé, à partir de son premier passage.
 */
export function earlyDeparture({ counted, day, leave, end, times, presence, manual }) {
  // D7 : pause, congé, jour sans cours, école fermée. « Absent » noté à la main garde le dernier mot.
  if (!counted || leave || !day?.works || day.paused || presence?.status === "absent") return null;
  const passages = (times ?? []).map((item) => ({ ...item, minutes: minutesOf(item.time) })).filter((item) => item.minutes !== null).sort((left, right) => left.minutes - right.minutes);
  const last = minutesOf(end), arrival = passages[0]?.minutes;
  const seen = last === null ? undefined : passages.find((item) => item.minutes - arrival >= MIN_MINUTES_AFTER_ARRIVAL && item.minutes < last);
  // Noté à la main : son heure et son motif l'emportent, sans faire un second départ.
  if (manual && minutesOf(manual.time) !== null) return { time: manual.time.slice(0, 5), source: "manual", reason: manual.reason ?? null, passageId: seen?.passageId ?? null };
  return seen ? { time: seen.time.slice(0, 5), source: "terminal", reason: null, passageId: seen.passageId ?? null } : null;
}

const NBSP = "\u00a0";
/** D3.6 et D8 : « Départ anticipé à 10 h 40 », avec le motif s'il y en a un. */
export const departureLabel = ({ time, reason }) => `Départ anticipé à ${time.replace(":", `${NBSP}h${NBSP}`)}${reason ? ` (${reason})` : ""}`;

/** D4.3 à D4.5 : contrôle d'une saisie. Renvoie { time, reason } ou { error } en français simple. */
export function checkManualDeparture({ time, reason, other }) {
  if (typeof time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { error: "Indiquez l'heure du départ." };
  if (!DEPARTURE_REASONS.includes(reason)) return { error: "Choisissez le motif du départ." };
  if (reason !== OTHER_REASON) return { time, reason };
  const written = typeof other === "string" ? other.replace(/\s+/g, " ").trim() : "";
  if (!written) return { error: "Écrivez le motif du départ." };
  return written.length > DEPARTURE_REASON_MAX ? { error: `Motif trop long : ${DEPARTURE_REASON_MAX} caractères au plus.` } : { time, reason: written };
}
