// RÈGLES DÉFINITIVES DES PRÉSENCES (Pacifique, 25/12/2026) : un seul fichier pour le serveur, les écrans, les PDF,
// les compteurs et les messages aux parents. Aucun accès à la base ici. Rien n'est créé en double : vacations et
// périodes de la Direction des études, jours de cours du Directeur de discipline, horaire publié, « Vacances et congés ».
import { pauseOn, schoolPauseOn } from "./leaveRules.js";
import { periodAppliesToClass, studyClassSchoolDays, studyClassSection } from "./timetableValidationBundle.js";

const WEEK = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Un terminal coupé un peu avant l'arrivée a pu manquer des passages. */
export const ARRIVAL_MARGIN_MS = 60 * 60_000;

/**
 * manual_* : saisie manuelle (dernier mot) ; present, late : passage compté ; info_only : gardien, vigile, sentinelle ;
 * no_class : jour sans cours ; paused : pause de l'école ; on_leave : en congé ; not_arrived : avant la fin de sa vacation ; waiting : le terminal n'a pas tout envoyé ;
 * to_verify : terminal injoignable, ou aucun passage de la journée ; unknown_hours : heures non réglées ; absent.
 */
export const PRESENCE_STATES = Object.freeze(["manual_present", "manual_absent", "present", "late", "info_only", "no_class", "paused", "on_leave", "not_arrived", "waiting", "to_verify", "unknown_hours", "absent"]);

export const weekDayOf = (date) => WEEK[new Date(`${date}T12:00:00Z`).getUTCDay()];

const range = (periods) => {
  const valid = periods.filter((period) => TIME.test(period?.startTime ?? "") && TIME.test(period?.endTime ?? ""));
  if (!valid.length) return null;
  return { start: valid.map((period) => period.startTime).sort()[0], end: valid.map((period) => period.endTime).sort().at(-1) };
};
const coursePeriods = (periods) => (periods ?? []).filter((period) => period.active !== false && (period.type ?? "course") === "course");

/** Vacation d'une classe ce jour-là. hours null = périodes non réglées (jamais « Absent »). paused = pause de sa section. */
export function classDay({ schoolClass, periods, settings, pauses, date }) {
  const day = weekDayOf(date);
  if (pauseOn(pauses, studyClassSection(schoolClass), date)) return { works: false, hours: null, paused: true };
  if (!studyClassSchoolDays(schoolClass, settings).includes(day)) return { works: false, hours: null };
  const vacation = schoolClass.dayVacations?.[day] ?? (day === "saturday" && schoolClass.saturdayEnabled === false ? "none" : null);
  if (vacation === "none") return { works: false, hours: null };
  return { works: true, hours: range(coursePeriods(periods).filter((period) => periodAppliesToClass(period, schoolClass, day))) };
}

/** « Journée complète » de l'école : ouverture de la vacation du matin → fin de la vacation de l'après-midi. */
export function schoolFullDay({ classes, periods, settings, pauses, sections, date }) {
  if (schoolPauseOn(pauses, sections, date)) return { works: false, hours: null, paused: true };
  const days = (classes ?? []).filter((item) => item.active !== false).map((schoolClass) => classDay({ schoolClass, periods, settings, pauses, date }));
  const open = days.filter((item) => item.works);
  if (days.length && !open.length) return { works: false, hours: null, ...(days.some((item) => item.paused) ? { paused: true } : {}) };
  return { works: true, hours: range(open.filter((item) => item.hours).map((item) => ({ startTime: item.hours.start, endTime: item.hours.end }))) };
}

/**
 * Enseignant. Horaire publié : retard après le début de SA première heure ; sans cours ce jour-là, ni retard ni absence.
 * Sinon : fin de la vacation de ses classes attribuées, jamais de retard. entries : ses cases de l'horaire publié.
 */
export function teacherDay({ published, entries, assignedClasses, periods, classes, settings, pauses, sections, date }) {
  if (schoolPauseOn(pauses, sections, date)) return { works: false, hours: null, lateAfter: null, paused: true };
  const day = weekDayOf(date);
  if (published) {
    const byClass = new Map((classes ?? []).map((item) => [item.id, item]));
    const periodById = new Map((periods ?? []).map((item) => [item.id, item]));
    const dayOf = (entry) => (byClass.has(entry.classId) ? classDay({ schoolClass: byClass.get(entry.classId), periods, settings, pauses, date }) : { works: true });
    const planned = (entries ?? []).filter((entry) => entry.active !== false && entry.dayOfWeek === day);
    // Cas mixte : ses cours d'une section en vacances sont suspendus, ceux d'une section ouverte restent.
    const own = planned.filter((entry) => dayOf(entry).works);
    if (!own.length) return { works: false, hours: null, lateAfter: null, ...(planned.some((entry) => dayOf(entry).paused) ? { paused: true } : {}) };
    const hours = range(own.map((entry) => periodById.get(entry.periodId)));
    return { works: true, hours, lateAfter: hours?.start ?? null };
  }
  const whole = schoolFullDay({ classes: assignedClasses?.length ? assignedClasses : classes, periods, settings, pauses, sections, date });
  return { ...whole, lateAfter: null };
}

/** Travail de nuit ou horaires changeants : présence manuelle seulement, sauf autre choix de l'Administrateur. */
const MANUAL_ONLY_FUNCTIONS = /^(sentinelle|vigile|gardien(ne)?|agente? de securite)\b/;
const plain = (value) => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
/** Clé d'une fonction : « Caissier », « caissier » et « CAISSIER » sont la même. */
export const functionKey = plain;
export const defaultStaffRule = (functionName) => ({ mode: MANUAL_ONLY_FUNCTIONS.test(plain(functionName)) ? "manual_only" : "full_day" });

export const STAFF_RULE_MODES = Object.freeze(["full_day", "own_hours", "manual_only"]);
const ROLE_FUNCTIONS = { school_admin: "Administrateur", secretary: "Secrétaire", cashier: "Caissier", discipline_director: "Directeur de discipline", study_director: "Directeur des études", pedagogical_advisor: "Conseiller pédagogique", orientation_advisor: "Conseiller d'orientation", prefect: "Préfet", librarian: "Bibliothécaire" };
/** Fonction d'une personne : celle de son compte, sinon celle écrite sur sa fiche (personnel de service). */
export const staffFunctionName = ({ role, jobTitle }) => ROLE_FUNCTIONS[role] ?? (String(jobTitle ?? "").trim() || "Autre fonction");

/** Choix valable un jour donné : le dernier commencé ; avant le tout premier choix, ce premier choix. */
const versionOn = (versions, date) => {
  const sorted = [...(versions ?? [])].sort((left, right) => left.from.localeCompare(right.from));
  const found = sorted.filter((item) => item.from <= date).at(-1) ?? sorted[0];
  return found?.mode ? { mode: found.mode, ...(found.start ? { start: found.start, end: found.end } : {}), ...(found.days?.length ? { days: found.days } : {}) } : null;
};

/** Horaire d'un administratif ce jour-là : son exception, sinon celui de sa fonction, sinon le choix de départ. */
export function staffRule(schedule, { personId, functionName, date, onlyException = false }) {
  const exception = versionOn(schedule?.people?.[personId], date);
  if (exception || onlyException) return exception;
  return versionOn(schedule?.functions?.[functionKey(functionName)], date) ?? defaultStaffRule(functionName);
}

/**
 * Jours choisis (Pacifique, 25/12/2026) : avec ses heures propres, une personne peut travailler un jour où l'école n'a pas cours
 * (caissier le samedi matin). Sans jours choisis : les jours de l'école. Le dimanche est toujours fermé.
 */
export function staffDay(rule, fullDay, date) {
  if (fullDay.paused) return { ...fullDay, lateAfter: null };
  if (rule.mode === "manual_only") return { works: true, manualOnly: true, hours: null, lateAfter: null };
  const day = weekDayOf(date);
  const works = day !== "sunday" && (rule.days?.length ? rule.days.includes(day) && (rule.mode === "own_hours" || fullDay.works) : fullDay.works);
  if (!works) return { works: false, hours: null, lateAfter: null };
  const hours = rule.mode === "own_hours" ? range([{ startTime: rule.start, endTime: rule.end }]) : fullDay.hours;
  return { works: true, hours, lateAfter: hours?.start ?? null };
}

/** Réunit des périodes { from, to } en millisecondes, sans jamais combler un trou. */
export function mergeRanges(ranges) {
  const merged = [];
  for (const item of [...(ranges ?? [])].filter((range) => range.from < range.to).sort((left, right) => left.from - right.from)) {
    const last = merged.at(-1);
    if (last && item.from <= last.to) last.to = Math.max(last.to, item.to);
    else merged.push({ from: item.from, to: item.to });
  }
  return merged;
}

/**
 * Peut-on croire à une absence ? Chaque terminal de l'école doit avoir tout envoyé, sans période injoignable, et avoir
 * reçu au moins un passage ce jour-là (un terminal éteint « a tout envoyé » : il n'a rien vu).
 * terminals : [{ covered: [{from,to}], unreachable: [{from,to}], passages }] ; heures en millisecondes.
 */
export function terminalProof({ terminals, dayStartMs, startMs, endMs }) {
  if (!terminals?.length) return "waiting";
  const from = Math.max(dayStartMs, (startMs ?? dayStartMs) - ARRIVAL_MARGIN_MS);
  if (terminals.some((terminal) => (terminal.unreachable ?? []).some((item) => item.from < endMs && item.to > from))) return "to_verify";
  if (!terminals.every((terminal) => mergeRanges(terminal.covered).some((item) => item.from <= from && item.to >= endMs))) return "waiting";
  return terminals.every((terminal) => terminal.passages > 0) ? "complete" : "to_verify";
}

/**
 * État d'une personne pour un jour. arrival : { time: "HH:MM", late? } (late déjà décidé pour un élève). ended : sa vacation
 * est finie. proof : fonction appelée seulement si la question d'une absence se pose.
 * Un congé l'emporte sur tout, même saisi après coup sur une absence manuelle ; une pause efface seulement les absences et les
 * retards : quelqu'un venu à l'école ce jour-là reste « Présent ».
 */
export function presenceState({ manual, arrival, day, leave, counted, ended, proof }) {
  if (leave) return "on_leave";
  if (day.paused) return manual?.status === "present" ? "manual_present" : arrival ? "present" : "paused";
  if (manual) return manual.status === "absent" ? "manual_absent" : "manual_present";
  if (day.manualOnly) return "info_only";
  if (arrival) {
    const late = typeof arrival.late === "boolean" ? arrival.late : Boolean(day.works && day.lateAfter && arrival.time > day.lateAfter);
    return late ? "late" : "present";
  }
  if (!day.works) return "no_class";
  if (!counted) return "waiting";
  if (!day.hours) return "unknown_hours";
  // Terminal neuf : sa journée avait déjà commencé au tout premier passage reçu, on ne peut rien dire de ce jour-là.
  if (counted === "too_early") return "not_counted";
  if (!ended) return "not_arrived";
  const result = proof();
  return result === "complete" ? "absent" : result;
}
