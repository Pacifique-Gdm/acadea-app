// « Réunions » (F2, décisions de Pacifique du 15 et du 28/12/2026) : calculs communs au serveur, aux écrans et aux rappels, sans accès à la base.
// Une réunion a une DATE et une HEURE ; elle ne change jamais l'horaire des cours.
const DAY_NAMES = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
const NBSP = "\u00a0";

export const validTime = (value) => typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const frenchDay = (date) => date.split("-").reverse().join("/");
/** « 13 h 00 », jamais « 13:00 », jamais coupé. */
export const hourText = (time) => time.replace(":", `${NBSP}h${NBSP}`);
/** « 13 h 00 – 14 h 30 », jamais coupé. */
export const hoursText = ({ startTime, endTime }) => `${hourText(startTime)}${NBSP}–${NBSP}${hourText(endTime)}`;
/** « Jeudi 17/12/2026 ». */
export const dayText = (date) => `${DAY_NAMES[new Date(`${date}T12:00:00Z`).getUTCDay()]}${NBSP}${frenchDay(date)}`;
/** Seul texte permis hors de l'écran « Réunions » (notification, historique) : la date et l'heure. */
export const whenText = (meeting) => `${frenchDay(meeting.date)}, ${hoursText(meeting)}`;

/** Deux heures qui se touchent (10:00 fin, 10:00 début) ne se croisent pas. */
export const overlaps = (left, right) => left.startTime < right.endTime && left.endTime > right.startTime;
/** Passée dès son heure de fin, à l'heure de l'école. now : { date, time }. */
export const meetingOver = (meeting, now) => meeting.date < now.date || (meeting.date === now.date && meeting.endTime <= now.time);

/** « Heure changée », « Date changée », « Annulée » ou rien. */
export function meetingMark(meeting) {
  if (meeting.status === "cancelled") return "cancelled";
  if (!meeting.previous) return "";
  return meeting.previous.date === meeting.date ? "hour" : "date";
}
/** « Avant : 13 h 00 – 14 h 30 », avec le jour s'il a changé. */
export function previousText(meeting) {
  if (!meeting.previous) return "";
  const hours = hoursText(meeting.previous);
  return meeting.previous.date === meeting.date ? hours : `${dayText(meeting.previous.date)}, ${hours}`;
}
