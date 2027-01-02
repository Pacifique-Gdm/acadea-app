// VERDICT DES PRÉSENCES DES ÉLÈVES (décisions définitives de Pacifique, 26/12/2026) : heures et textes, sans aucun accès à la base.
// Les numéros (3.1, 5.2…) sont ceux de ses décisions. L'heure de fin d'une classe et la limite de retard viennent des règles
// déjà en place (presenceRules.js, attendanceLimits.js) : rien n'est calculé une seconde fois ici.
import { classLateLimit } from "./attendanceLimits.js";
import { classDay, mergeRanges, weekDayOf } from "./presenceRules.js";
import { blockConcernsClass, periodAppliesToClass } from "./timetableValidationBundle.js";

/** 5.1 : verdict 40 minutes avant la fin du dernier cours. 5.2 et 3.2 : horaire inconnu, à partir de l'heure d'arrivée. */
export const VERDICT_BEFORE_END = 40, VERDICT_AFTER_ARRIVAL = 4 * 60 + 20, ROLL_CALL_AFTER_ARRIVAL = 2 * 60 + 30;
/** 29/12/2026 (Pacifique) : le personnel n'est jamais prévenu d'une panne avant « fin de la récréation + 30 minutes » ; récréation inconnue : début des cours + 3 h 30. */
const ALERT_AFTER_RECESS = 30, RECESS_AFTER_START = 3 * 60 + 30;
/** P5 : fin des cours, horaire inconnu : heure d'arrivée + 5 h (40 minutes après le verdict). */
const END_AFTER_ARRIVAL = 5 * 60;

/** 2.6 : pour le VERDICT, un terminal qui ne répond pas depuis 15 minutes met les élèves « À vérifier », jamais « Absent ». */
const OUTAGE_MS = 15 * 60_000;
export const terminalDown = (terminal, nowMs) => terminal.state === "unreachable" && Boolean(terminal.downSince) && nowMs - Date.parse(terminal.downSince) >= OUTAGE_MS;
/**
 * V4 : Acadéa Sync ne donne plus aucune nouvelle (PC éteint, sans connexion) depuis 40 minutes. Il donne l'état du terminal au moins toutes
 * les 30 minutes, même sans aucun passage : une heure où personne n'arrive n'est jamais une panne (Pacifique, 29/12/2026).
 */
export const SILENCE_MS = 40 * 60_000;
/** Temps de cours écoulé entre deux instants. ranges : heures de cours du jour. */
const openMs = (ranges, fromMs, nowMs) => mergeRanges(ranges).reduce((total, { from, to }) => total + Math.max(0, Math.min(to, nowMs) - Math.max(from, fromMs)), 0);
/**
 * Silence complet, compté seulement pendant les heures de cours : ranges = [{ from, to }] du jour, jamais la nuit. Une version d'Acadéa
 * Sync qui n'a jamais donné l'état du terminal (stateAt vide) se tait normalement : jamais une panne.
 */
export function terminalSilent({ stateAt, contactMs }, ranges, nowMs) {
  if (!stateAt || !contactMs) return false;
  return openMs(ranges, contactMs, nowMs) >= SILENCE_MS;
}
/** Règle de Pacifique, 29/12/2026 : une coupure de courant ou de connexion est courante ; aucun MESSAGE avant 40 minutes de cours. */
export const ALERT_MS = 40 * 60_000;
/** Début de la panne à annoncer (terminal sans réponse pendant 40 minutes de cours, ou silence complet) ; null = pas de message. */
export function outageSince(terminal, ranges, nowMs) {
  const downMs = terminal.state === "unreachable" && terminal.downSince ? Date.parse(terminal.downSince) : NaN;
  if (openMs(ranges, downMs, nowMs) >= ALERT_MS) return downMs;
  return terminalSilent(terminal, ranges, nowMs) ? terminal.contactMs : null;
}
/** V7 : coupures d'au moins 15 minutes ; une plus courte ne compte pas quand toutes les données ont ensuite été reçues. */
export const longCuts = (cuts) => (cuts ?? []).filter((cut) => cut.to - cut.from >= OUTAGE_MS);

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const minutesOf = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const shift = (time, minutes) => {
  if (!time) return null;
  const total = minutesOf(time) + minutes;
  return total >= 0 && total < 24 * 60 ? `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}` : null;
};
/** P5 : fin des cours d'une classe ce jour-là ; null = ni horaire ni heure d'arrivée. */
export const classEnd = (hours, arrival) => hours?.end ?? shift(TIME.test(arrival ?? "") ? arrival : null, END_AFTER_ARRIVAL);
/** P5 : un passage après la fin des cours reste dans l'historique, mais ne compte ni comme arrivée ni comme retard. */
export const afterClasses = (time, end) => Boolean(end) && String(time).slice(0, 5) > end;
const isRecess = (label) => /^recreation\b/.test(String(label ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase());

/** 3.1 : fin de la première « Récréation » de la classe, période ou heure réservée de « Périodes & tranches horaires ». */
function firstRecessEnd({ schoolClass, periods, blocks, date }) {
  const day = weekDayOf(date);
  const ranges = [
    ...(periods ?? []).filter((period) => period.active !== false && period.type === "recess" && periodAppliesToClass(period, schoolClass, day)),
    ...(blocks ?? []).filter((block) => isRecess(block.label) && blockConcernsClass(block, schoolClass, day)).flatMap((block) => block.ranges),
  ].filter((range) => TIME.test(range?.startTime ?? "") && TIME.test(range?.endTime ?? ""));
  return ranges.sort((left, right) => left.startTime.localeCompare(right.startTime))[0]?.endTime ?? null;
}

/**
 * Heures d'une classe ce jour-là : { works, paused?, hours, arrival, rollCallAt, alertAt, verdictAt, endAt }. arrival = « Limite de retard » du
 * Directeur de discipline. Une heure null = pas réglée. Pause ou jour sans cours : works faux, aucune heure (7.1 à 7.3).
 */
export function classTimeline({ schoolClass, classes, periods, settings, pauses, blocks, date }) {
  const day = classDay({ schoolClass, periods, settings, pauses, date });
  if (!day.works) return { ...day, arrival: null, rollCallAt: null, alertAt: null, verdictAt: null, endAt: null };
  const arrival = classLateLimit({ schoolClass, classes, periods, settings, date }).lateAfter;
  const recess = firstRecessEnd({ schoolClass, periods, blocks, date });
  return { ...day, arrival,
    rollCallAt: recess ?? shift(arrival, ROLL_CALL_AFTER_ARRIVAL), alertAt: shift(recess ?? shift(day.hours?.start ?? arrival, RECESS_AFTER_START), ALERT_AFTER_RECESS),
    verdictAt: day.hours ? shift(day.hours.end, -VERDICT_BEFORE_END) : shift(arrival, VERDICT_AFTER_ARRIVAL), endAt: classEnd(day.hours, arrival) };
}

/**
 * Verdict d'un élève : « present » ou « absent » ; « pending » avant l'heure ; « to_verify » ou « waiting » (données du terminal
 * attendues) ; null = aucun verdict ce jour-là. record : présence enregistrée, à la main elle a le dernier mot (5.6). V5 : « Excusé »
 * reste à l'écran, sans message. Absence justifiée (29/12/2026) : aucun message non plus, même si « Absent » est noté à la main. V3 : un élève pas encore enregistré au terminal est « to_verify » (studentPresence.js).
 */
export function studentVerdict({ record, state, works, passed }) {
  if (!works) return null;
  if (!passed) return "pending";
  if (record) return record.status === "excused" || (record.status === "absent" && state === "justified") ? null : record.status === "absent" ? "absent" : "present";
  if (state === "present" || state === "late") return "present";
  return ["absent", "to_verify", "waiting"].includes(state) ? state : null;
}

/** « 7 h 22 », « 10 h 00 ». */
export const hourText = (time) => `${Number(time.slice(0, 2))} h ${time.slice(3)}`;
const dayText = (date) => date.split("-").reverse().join("/");
const agreed = (word, sex) => (sex === "F" ? `${word}e` : sex === "M" ? word : `${word}(e)`);
const wordOf = ({ verdict, sex }) => agreed(verdict === "present" ? "présent" : "absent", sex);

/** 6.3 à 6.6. children : [{ firstName, sex, verdict, time? }]. past : date d'un message parti après une coupure. */
export function familyVerdictText(children, past = null) {
  if (children.length > 1) return `${past ? `Le ${dayText(past)} — ` : ""}${children.map((child) => `${child.firstName} : ${wordOf(child)}`).join(" · ")}`;
  const [child] = children;
  return `${child.firstName} ${past ? "était" : "est"} ${wordOf(child)} ${past ? `le ${dayText(past)}` : "aujourd'hui"}${child.verdict === "present" && child.time ? ` (arrivée à ${hourText(child.time)})` : ""}.`;
}

/** V1 : une présence manuelle a changé un verdict déjà annoncé. */
export const correctionText = (children, past = null) => `Correction — ${familyVerdictText(children, past)}`;

/** Texte prudent (Pacifique, 29/12/2026) : la LECTURE du terminal, jamais l'absence de passages ; ni cause affirmée, ni ordre. date : seulement si la panne a commencé un autre jour. */
export const terminalDownText = ({ time, date = null }) => `Le terminal ne répond plus depuis ${date ? `le ${dayText(date)} à ` : ""}${hourText(time)} : à vérifier (coupure de courant ou de connexion possible).`;

/** 2.8 : time = première lecture réussie, à l'heure de l'école ; null = heure pas sûre, donc pas dite. */
export const terminalBackText = (time) => `Le terminal fonctionne de nouveau${time ? ` depuis ${hourText(time)}` : ""}.`;

const pupils = (count) => `${count} ${count > 1 ? "élèves" : "élève"}`;
/** Classe entière sans passage : son nom suffit. classes : [{ name, total, missing: [noms] }]. */
const classList = (classes) => classes.map(({ name, total, missing }) => (missing.length === total ? `${name} : toute la classe (${pupils(total)})` : `${name} : ${missing.join(", ")}`)).join(" ; ");
const countOf = (classes) => classes.reduce((total, item) => total + item.missing.length, 0);
/** V3 : au-delà, le message donne le nombre et l'écran donne la liste. */
const NAMES_SHOWN = 10;
const registered = (count) => `${pupils(count)} pas encore ${count > 1 ? "enregistrés" : "enregistré"} au terminal (empreinte ou carte)`;
/**
 * 4.1 et V3 : deux listes séparées, sans passage (à chercher en classe) et pas encore enregistrés (à enregistrer). La liste est dans
 * l'application ; l'écran verrouillé du téléphone ne montre aucun nom.
 */
export function missingListText(classes, unregistered = []) {
  const count = countOf(classes), others = countOf(unregistered);
  const where = others > NAMES_SHOWN ? "La liste est dans « Empreintes et Cartes », « Pas encore enregistrés »." : `${classList(unregistered)}.`;
  return {
    body: [count && `${pupils(count)} sans passage au terminal, à vérifier en classe. ${classList(classes)}.`, others && `${registered(others)} : à enregistrer vite. ${where}`].filter(Boolean).join("\n"),
    pushBody: [count && `${pupils(count)} sans passage au terminal. Vérifiez en classe.`, others && `${registered(others)}.`].filter(Boolean).join(" "),
  };
}
/** V6 : ni horaire ni heure d'arrivée : aucun verdict possible, le Directeur de discipline règle l'heure. classes : leurs noms. */
export const arrivalTimeText = (classes) => `Aucune heure d'arrivée pour ${classes.length > 5 ? `${classes.length} classes` : classes.join(", ")}. Réglez l'heure d'arrivée (ou la règle générale) dans Paramètres présence.`;
/** 5.8 : relance, tant que la présence manuelle n'est pas faite. */
export function reminderText(classes) {
  const count = classes.reduce((total, item) => total + item.missing.length, 0), start = `${pupils(count)} « À vérifier » : faites la présence manuelle maintenant.`;
  return { body: `${start} ${classList(classes)}.`, pushBody: start };
}
