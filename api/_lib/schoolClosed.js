// « École fermée » pour Acadéa Sync (Pacifique, 25/12/2026) : quand le terminal peut rester muet sans alerte.
// Ouverte de 60 minutes avant la première heure de cours à la dernière, toutes sections réunies. Fermée le reste du temps :
// nuit, dimanche, jour sans cours, et jours où TOUTES les sections de l'école sont en pause en même temps.
// En cas de doute (jour de cours aux heures non réglées) : pas fermée. Les congés du personnel ne ferment jamais l'école.
import { wallTimeToInstant, zoneOffsetMinutes } from "./biometricSync.js";
import { addDays, schoolPauseOn, schoolPauseUntil, schoolToday } from "./leaveRules.js";
import { classDay, weekDayOf } from "./presenceRules.js";
import { resolveAttendanceSchoolDays, studyClassSection } from "./timetableValidationBundle.js";

const DAYS_AHEAD = 14;
const MAX_PERIODS = 60;
const OPENING_MARGIN_MS = 60 * 60_000;
/** Classes et périodes changent rarement : relues au plus toutes les 10 minutes, pas à chaque envoi du terminal. */
const CACHE_MS = 10 * 60_000;

const instantOf = (date, time, timeZone) => {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  return wallTimeToInstant({ year, month, day, hour, minute, second: 0 }, timeZone);
};
/** « 2026-12-25T17:00:00+01:00 » : heure de l'école, avec son décalage. */
function isoWithOffset(ms, timeZone) {
  const offset = zoneOffsetMinutes(timeZone, ms), size = Math.abs(offset), two = (value) => String(value).padStart(2, "0");
  return `${new Date(ms + offset * 60_000).toISOString().slice(0, 19)}${offset < 0 ? "-" : "+"}${two(Math.floor(size / 60))}:${two(size % 60)}`;
}

/** Heures d'ouverture d'un jour : null = fermée toute la journée ; { unknown } = heures non réglées, donc pas fermée. */
function openingOf({ classes, periods, settings, pauses, sections, date }) {
  if (weekDayOf(date) === "sunday" || schoolPauseOn(pauses, sections, date)) return null;
  const groups = new Map();
  for (const schoolClass of (classes ?? []).filter((item) => item.active !== false)) {
    const section = studyClassSection(schoolClass);
    groups.set(section, [...(groups.get(section) ?? []), classDay({ schoolClass, periods, settings, pauses, date })]);
  }
  if (!groups.size) return (sections.length ? sections : [undefined]).some((section) => resolveAttendanceSchoolDays(settings, section).includes(weekDayOf(date))) ? { unknown: true } : null;
  const hours = [];
  for (const days of groups.values()) {
    const working = days.filter((day) => day.works), known = working.filter((day) => day.hours);
    if (working.length && !known.length) return { unknown: true };
    hours.push(...known.map((day) => day.hours));
  }
  return hours.length ? { start: hours.map((item) => item.start).sort()[0], end: hours.map((item) => item.end).sort().at(-1) } : null;
}

/** L'école a-t-elle été ouverte entre deux instants (30 jours au plus) ? Sinon un terminal muet est normal : nuit, dimanche, vacances. */
export function schoolOpenBetween({ timeZone, fromMs, toMs, ...hours }) {
  const today = schoolToday(toMs, timeZone);
  for (let index = 0; index <= 30; index += 1) {
    const date = addDays(today, -index), dayEnd = instantOf(addDays(date, 1), "00:00", timeZone);
    if (dayEnd <= fromMs) return false;
    const opening = openingOf({ ...hours, date });
    if (!opening) continue;
    // Heures de cours pas réglées : la journée seulement, jamais une alerte la nuit.
    const start = instantOf(date, opening.unknown ? "08:00" : opening.start, timeZone), end = instantOf(date, opening.unknown ? "16:00" : opening.end, timeZone);
    if (start < toMs && end > fromMs) return true;
  }
  return false;
}

/** Fermetures des 14 jours à venir, triées, sans chevauchement : [{ from, to, pauseUntil? }]. Vide = aucune fermeture. */
export function schoolClosedPeriods({ classes, periods, settings, pauses, sections, timeZone, nowMs }) {
  const today = schoolToday(nowMs, timeZone);
  const dates = Array.from({ length: DAYS_AHEAD }, (_, index) => addDays(today, index));
  const end = instantOf(addDays(today, DAYS_AHEAD), "00:00", timeZone);
  const closed = [];
  let from = instantOf(today, "00:00", timeZone);
  for (const date of [...dates, addDays(today, DAYS_AHEAD)]) {
    const opening = openingOf({ classes, periods, settings, pauses, sections, date });
    if (!opening) continue;
    const start = opening.unknown ? instantOf(date, "00:00", timeZone) : instantOf(date, opening.start, timeZone) - OPENING_MARGIN_MS;
    if (Math.min(start, end) > from) closed.push({ from, to: Math.min(start, end) });
    from = Math.max(from, opening.unknown ? instantOf(addDays(date, 1), "00:00", timeZone) : instantOf(date, opening.end, timeZone));
  }
  if (from < end) closed.push({ from, to: end });
  return closed.slice(0, MAX_PERIODS).map((period) => {
    // Vacances qui touchent une nuit ou un week-end : une seule période, et le dernier jour commun de vacances.
    const lastPaused = dates.filter((date) => { const noon = instantOf(date, "12:00", timeZone); return noon >= period.from && noon < period.to && schoolPauseOn(pauses, sections, date); }).at(-1);
    return { from: isoWithOffset(period.from, timeZone), to: isoWithOffset(period.to, timeZone), ...(lastPaused ? { pauseUntil: schoolPauseUntil(pauses, sections, lastPaused) } : {}) };
  });
}

const cache = new WeakMap();
export async function readClassHours({ db, schoolId, schoolYearId, nowMs }) {
  if (!schoolYearId) return { classes: [], periods: [] };
  if (!cache.has(db)) cache.set(db, new Map());
  const known = cache.get(db), key = `${schoolId}|${schoolYearId}`, prior = known.get(key);
  if (prior && Math.abs(nowMs - prior.at) < CACHE_MS) return prior.value;
  const [classes, periods] = await Promise.all(["classes", "schedulePeriods"].map(async (name) =>
    (await db.collection(name).where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId).get()).docs.map((doc) => ({ ...doc.data(), id: doc.id }))));
  const value = { classes, periods };
  known.set(key, { at: nowMs, value });
  return value;
}
