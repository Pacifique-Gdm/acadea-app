// Correction de Pacifique (15/12/2026) : une heure ne se coupe JAMAIS sur deux lignes.
// Toutes les espaces d'une heure sont insécables (U+00A0), ici et dans les messages du serveur.
const NBSP = " ";
export const DEFAULT_SCHOOL_TIME_ZONE = "Africa/Kinshasa";

/** « 07:30 » → « 07 h 30 » insécable ; une valeur inconnue est rendue telle quelle. */
export function hourText(value) {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(value ?? ""));
  return match ? `${match[1].padStart(2, "0")}${NBSP}h${NBSP}${match[2]}` : String(value ?? "");
}

/** « 07 h 30 – 08 h 20 », d'un seul tenant. */
export function hourRangeText(start, end) {
  return `${hourText(start)}${NBSP}–${NBSP}${hourText(end)}`;
}

function zonedParts(value, timeZone) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return undefined;
  const options = { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
  let parts;
  try { parts = new Intl.DateTimeFormat("fr-FR", { ...options, timeZone: timeZone || DEFAULT_SCHOOL_TIME_ZONE }).formatToParts(date); }
  catch { parts = new Intl.DateTimeFormat("fr-FR", { ...options, timeZone: DEFAULT_SCHOOL_TIME_ZONE }).formatToParts(date); }
  return Object.fromEntries(parts.map((part) => [part.type, part.value]));
}

/** « le 12/12/2026 à 14 h 05 », au fuseau de l'école ; vide si la date est inconnue. */
export function dateHourText(value, timeZone) {
  const parts = zonedParts(value, timeZone);
  return parts ? `le${NBSP}${parts.day}/${parts.month}/${parts.year} à${NBSP}${hourText(`${parts.hour}:${parts.minute}`)}` : "";
}

/** « Déjà publié par Jean Mukendi, Directeur des études, le 12/12/2026 à 14 h 05. » */
export function alreadyDoneText(verb, { name, functionLabel, at, timeZone } = {}) {
  const who = name ? `${name}${functionLabel ? `, ${functionLabel}` : ""}` : "une autre personne";
  const when = dateHourText(at, timeZone);
  return `Déjà ${verb} par ${who}${when ? `, ${when}` : ""}.`;
}
