// « Vacances et congés » (Pacifique, 25/12/2026) : calculs communs au serveur, aux écrans, au PDF et aux présences.
// Aucun accès à la base ici. Tous les jours sont des jours de l'école (AAAA-MM-JJ, à son fuseau), premier et dernier compris.
export const LEAVE_TYPES = Object.freeze({ maternity: "Maternité", sickness: "Maladie", accident: "Accident", bereavement: "Congé de reconstruction", other: "Autre" });

const DAY_MS = 86_400_000;
const dayNumber = (date) => Date.parse(`${date}T12:00:00Z`) / DAY_MS;
export const addDays = (date, count) => new Date((dayNumber(date) + count) * DAY_MS).toISOString().slice(0, 10);
/** Nombre de jours, premier et dernier compris. */
export const daysBetween = (from, to) => Math.round(dayNumber(to) - dayNumber(from)) + 1;
export const validDay = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T12:00:00Z`)) && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;
/** Jour en cours à l'école : il change à minuit, heure de l'école (Kinshasa ou Lubumbashi). */
export const schoolToday = (nowMs, timeZone) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(nowMs));

/** À venir (dans X jours), en cours (jour X sur Y), terminé (Y jours). to null = fin pas encore fixée. */
export function periodStatus({ from, to }, today) {
  const total = to ? daysBetween(from, to) : null;
  if (today < from) return { state: "upcoming", inDays: daysBetween(today, from) - 1, total };
  if (to && today > to) return { state: "ended", total };
  const day = daysBetween(from, today);
  return { state: "current", day, total, percent: total ? Math.round((day / total) * 100) : null };
}

/** Une pause : en cours si une de ses sections l'est ; terminée si toutes le sont. */
export function pauseStatus(pause, today) {
  const rows = pause.ranges.map((range) => ({ ...range, status: periodStatus(range, today) }));
  const upcoming = rows.filter((row) => row.status.state === "upcoming").sort((left, right) => left.status.inDays - right.status.inDays);
  const current = rows.filter((row) => row.status.state === "current");
  const state = current.length ? "current" : upcoming.length ? "upcoming" : "ended";
  // La barre suit la période en cours la plus longue.
  const main = state === "current" ? current.sort((left, right) => right.status.total - left.status.total)[0] : upcoming[0] ?? rows[0];
  return { ...main.status, state, rows };
}

/** On supprime seulement ce qui n'a commencé pour personne. */
export const canDelete = (item, today) => (item.ranges ?? [item]).every((range) => today < range.from);

const covers = (range, date) => range.from <= date && (!range.to || date <= range.to);
/** Pause de cette section ce jour-là (section null dans une période = toutes les sections). */
export function pauseOn(pauses, section, date) {
  return (pauses ?? []).find((pause) => pause.ranges.some((range) => covers(range, date) && (range.section === null || (section && range.section === section)))) ?? null;
}
/** École fermée : toutes ses sections sont en pause. */
export function schoolPauseOn(pauses, sections, date) {
  if (!sections?.length) return pauseOn(pauses, null, date);
  const found = sections.map((section) => pauseOn(pauses, section, date));
  return found.every(Boolean) ? found[0] : null;
}
export const leaveOn = (leaves, personId, date) => (leaves ?? []).find((leave) => leave.personId === personId && covers(leave, date)) ?? null;

/**
 * Reprise : premier jour de cours après la pause, sans autre pause (Pacifique, 25/12/2026 : les jours réglés de la section, donc
 * le samedi si elle a cours ce jour-là). hasCourse(section, date) : jours réglés ; sans réglage, lundi à samedi. Jamais le dimanche.
 * section null (toute l'école) : le jour où au moins une de ses sections reprend.
 */
export function resumeDate(pauses, section, to, { sections = [], hasCourse = () => true } = {}) {
  const concerned = section === null && sections.length ? sections : [section];
  let date = addDays(to, 1);
  for (let tries = 0; tries < 400; tries += 1, date = addDays(date, 1)) {
    if (new Date(`${date}T12:00:00Z`).getUTCDay() !== 0 && concerned.some((item) => hasCourse(item, date) && !pauseOn(pauses, item, date))) return date;
  }
  return null;
}
/** Dernier jour de fermeture de toute l'école à partir de cette date (pauses qui se suivent comprises). */
export function schoolPauseUntil(pauses, sections, date) {
  let last = null;
  for (let day = date, tries = 0; tries < 400 && schoolPauseOn(pauses, sections, day); tries += 1, day = addDays(day, 1)) last = day;
  return last;
}
