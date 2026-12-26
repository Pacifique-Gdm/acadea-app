// VERDICT DES PRÉSENCES DES ÉLÈVES (décisions définitives de Pacifique, 26/12/2026) : heures et textes, sans aucun accès à la base.
// Les numéros (3.1, 5.2…) sont ceux de ses décisions. L'heure de fin d'une classe et la limite de retard viennent des règles
// déjà en place (presenceRules.js, attendanceLimits.js) : rien n'est calculé une seconde fois ici.
import { classLateLimit } from "./attendanceLimits.js";
import { classDay, weekDayOf } from "./presenceRules.js";
import { blockConcernsClass, periodAppliesToClass } from "./timetableValidationBundle.js";

/** 5.1 : verdict 40 minutes avant la fin du dernier cours. 5.2 et 3.2 : horaire inconnu, à partir de l'heure d'arrivée. */
export const VERDICT_BEFORE_END = 40, VERDICT_AFTER_ARRIVAL = 4 * 60 + 20, ROLL_CALL_AFTER_ARRIVAL = 2 * 60 + 30;
/** P5 : fin des cours, horaire inconnu : heure d'arrivée + 5 h (40 minutes après le verdict). */
const END_AFTER_ARRIVAL = 5 * 60;

/**
 * Choix qui ATTENDENT LE OUI DE PACIFIQUE : chacun se change ici seulement. En attendant, sa règle écrite s'applique.
 * V6 (ni horaire ni heure d'arrivée) : aucun verdict, voir classTimeline.
 */
export const CHOICES = {
  /** V1 : verdict corrigé après l'envoi : nouveau message au parent ? */
  resendAfterCorrection: false,
  /** V2 : enfants aux heures différentes : attendre le dernier verdict pour l'unique message (6.5). */
  waitForLastChild: true,
  /** V3 : élève sans empreinte ni carte et sans présence manuelle : « absent » (5.5) ou « to_verify ». */
  unknownToTerminal: "absent",
  /** V5 : « Excusé » : « absent » (5.5) ou null (aucun message). */
  excused: "absent",
  /** V7 : coupure de moins de 15 minutes, toutes les données reçues ensuite : met quand même « À vérifier » ? */
  shortCutToVerify: true,
  /** V8 : panne de plusieurs jours : une alerte par jour de cours, ou une seule en tout ? */
  alertEveryDay: false,
};
/** 2.6 : panne = le terminal ne répond pas depuis 15 minutes de suite. Le silence complet (PC éteint) attend le oui : pas une panne. */
const OUTAGE_MS = 15 * 60_000;
/** V7 : seul endroit où une coupure courte peut être laissée de côté pour le verdict. */
export const cutsForVerdict = (cuts) => (CHOICES.shortCutToVerify ? cuts : cuts.filter((cut) => cut.to - cut.from >= OUTAGE_MS));
export const terminalDown = (terminal, nowMs) => terminal.state === "unreachable" && Boolean(terminal.downSince) && nowMs - Date.parse(terminal.downSince) >= OUTAGE_MS;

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
 * Heures d'une classe ce jour-là : { works, paused?, hours, arrival, rollCallAt, verdictAt, endAt }. arrival = « Limite de retard » du
 * Directeur de discipline. Une heure null = pas réglée. Pause ou jour sans cours : works faux, aucune heure (7.1 à 7.3).
 */
export function classTimeline({ schoolClass, classes, periods, settings, pauses, blocks, date }) {
  const day = classDay({ schoolClass, periods, settings, pauses, date });
  if (!day.works) return { ...day, arrival: null, rollCallAt: null, verdictAt: null, endAt: null };
  const arrival = classLateLimit({ schoolClass, classes, periods, settings, date }).lateAfter;
  return { ...day, arrival,
    rollCallAt: firstRecessEnd({ schoolClass, periods, blocks, date }) ?? shift(arrival, ROLL_CALL_AFTER_ARRIVAL),
    verdictAt: day.hours ? shift(day.hours.end, -VERDICT_BEFORE_END) : shift(arrival, VERDICT_AFTER_ARRIVAL), endAt: classEnd(day.hours, arrival) };
}

/**
 * Verdict d'un élève : « present » ou « absent » ; « pending » avant l'heure ; « to_verify » ou « waiting » (données du terminal
 * attendues) ; null = aucun verdict ce jour-là. record : présence enregistrée, à la main elle a le dernier mot (5.6).
 */
export function studentVerdict({ record, state, works, passed, knownToTerminal = true }) {
  if (!works) return null;
  if (!passed) return "pending";
  if (record) return record.status === "excused" ? CHOICES.excused : record.status === "absent" ? "absent" : "present";
  if (state === "present" || state === "late") return "present";
  if (state === "absent") return knownToTerminal ? "absent" : CHOICES.unknownToTerminal;
  return state === "to_verify" || state === "waiting" ? state : null;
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

/** 2.1 à 2.5. hours : heures de la présence manuelle encore à venir ; late : elles sont toutes passées. */
export function terminalDownText({ role, hours, late = false }) {
  const when = late ? "maintenant" : `juste après la récréation${hours.length ? ` (vers ${hours.map(hourText).join(" et ")})` : ""}`;
  return `Le terminal ne fonctionne pas. ${role === "discipline_director" ? "Faites" : "Que le Directeur de discipline fasse"} la présence manuelle ${when}.`;
}

/** 2.8 : time = première lecture réussie, à l'heure de l'école ; null = heure pas sûre, donc pas dite. */
export const terminalBackText = (time) => `Le terminal fonctionne de nouveau${time ? ` depuis ${hourText(time)}` : ""}.`;

const pupils = (count) => `${count} ${count > 1 ? "élèves" : "élève"}`;
/** Classe entière sans passage : son nom suffit. classes : [{ name, total, missing: [noms] }]. */
const classList = (classes) => classes.map(({ name, total, missing }) => (missing.length === total ? `${name} : toute la classe (${pupils(total)})` : `${name} : ${missing.join(", ")}`)).join(" ; ");
/** 4.1 : la liste est dans l'application ; l'écran verrouillé du téléphone ne montre aucun nom. */
export function missingListText(classes) {
  const count = classes.reduce((total, item) => total + item.missing.length, 0);
  return { body: `${pupils(count)} sans passage au terminal, à vérifier en classe. ${classList(classes)}.`, pushBody: `${pupils(count)} sans passage au terminal. Vérifiez en classe.` };
}
/** 5.8 : relance, tant que la présence manuelle n'est pas faite. */
export function reminderText(classes) {
  const count = classes.reduce((total, item) => total + item.missing.length, 0), start = `${pupils(count)} « À vérifier » : faites la présence manuelle maintenant.`;
  return { body: `${start} ${classList(classes)}.`, pushBody: start };
}
