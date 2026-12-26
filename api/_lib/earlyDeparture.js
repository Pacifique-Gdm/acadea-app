// « Départ anticipé » (Pacifique, 26/12/2026, détails D1 à D8) : calcul pur, commun au serveur, aux écrans et aux PDF.
// Aucun accès à la base ici, et rien n'est écrit : le départ est lu dans les passages déjà enregistrés. L'arrivée, le retard et
// l'absence ne changent jamais. Les heures de fin viennent de presenceRules.js (classDay, teacherDay, staffDay).
/**
 * LES NEUF CHOIX P1 à P9 : RÉPONSES DE PACIFIQUE (26/12/2026, 10 h), réunies à ce seul endroit.
 */
export const DEPARTURE_CHOICES = Object.freeze({
  /** P1. Présence manuelle « Présent », puis un premier passage au moins 25 minutes plus tard : c'est un départ (doigt oublié le matin). */
  P1_firstPassageAfterManualPresence: true,
  /** P2. Un seul départ par jour, le premier, même si la personne revient puis repasse. */
  P2_onePerDay: true,
  /** P3. Jamais de départ avant le début de la journée (doigt reposé avant le premier cours). */
  P3_notBeforeStart: true,
  /** P4. Enseignant : un passage entre deux de ses cours n'est pas un départ. */
  P4_notBetweenCourses: true,
  /** P5. Passage après la fin : gardé dans l'historique, sans changer ni verdict, ni statut, ni envoyer de message (réception des passages). */
  P5_ignoreOnlyPassageAfterEnd: true,
  /** P6. Aucune heure réglée, ou gardien : départ à la main seulement (aucune autre règle n'est écrite). */
  P6_manualOnlyWithoutHours: true,
  /** P7. Vu par le terminal puis noté à la main : un seul départ, aucun second message. */
  P7_manualCompletesTerminal: true,
  /** P8. Un départ noté à la main par erreur peut être annulé (cancelManualDeparture). */
  P8_manualCanBeCancelled: true,
  /** P9. Le motif s'affiche aussi dans l'alerte du téléphone. false = règle actuelle des alertes (écran verrouillé). */
  P9_reasonOnPhoneAlert: false,
});

const TIME = /^([01]\d|2[0-3]):[0-5]\d/;
/** D3.1 : un passage plus proche de l'arrivée est un doigt posé deux fois. */
export const MIN_MINUTES_AFTER_ARRIVAL = 25;

/** D4.4 : motifs d'un départ noté à la main ; « Autre » demande un motif écrit (D4.5). */
export const DEPARTURE_REASONS = Object.freeze(["Renvoyé pour frais", "Malade", "Parent venu le chercher", "Autorisation", "Autre"]);
export const OTHER_REASON = "Autre";
export const DEPARTURE_REASON_MAX = 120;

const minutesOf = (time) => (TIME.test(time ?? "") ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) : null);

/**
 * Départs d'une personne pour un jour, dans l'ordre ; [] = aucun.
 * day : sa journée ({ works, paused, hours }) ; end : fin de SA journée ; times : [{ time, passageId }], ses passages comptés, dans
 * n'importe quel ordre ; presence : sa présence manuelle ({ status, at : heure de saisie si c'est le même jour }) ; manual : départ
 * noté à la main ({ time, reason }) ; courses : heures de cours d'un enseignant ce jour-là.
 * counted : école dont le terminal est activé, à partir de son premier passage.
 */
export function earlyDepartures({ counted, day, leave, end, times, presence, manual, courses }, choices = DEPARTURE_CHOICES) {
  // D7 : pause, congé, jour sans cours, école fermée. « Absent » noté à la main garde le dernier mot.
  if (!counted || leave || !day?.works || day.paused || presence?.status === "absent") return [];
  const passages = (times ?? []).map((item) => ({ ...item, minutes: minutesOf(item.time) })).filter((item) => item.minutes !== null).sort((left, right) => left.minutes - right.minutes);
  const last = minutesOf(end), start = minutesOf(day.hours?.start), noted = presence?.status === "present" ? minutesOf(presence.at) : null;
  const slots = (courses ?? []).map((item) => ({ start: minutesOf(item.start), end: minutesOf(item.end) }));
  const betweenCourses = (minutes) => slots.some((item) => item.end <= minutes) && slots.some((item) => item.start > minutes) && !slots.some((item) => item.start <= minutes && minutes < item.end);
  const seen = [];
  let from = passages[0]?.minutes;
  if (choices.P1_firstPassageAfterManualPresence && noted !== null && from > noted) from = noted;
  for (const item of last === null ? [] : passages) {
    if (item.minutes - from < MIN_MINUTES_AFTER_ARRIVAL || item.minutes >= last) continue;
    if (choices.P3_notBeforeStart && start !== null && item.minutes < start) continue;
    if (choices.P4_notBetweenCourses && betweenCourses(item.minutes)) continue;
    seen.push({ time: item.time.slice(0, 5), source: "terminal", reason: null, passageId: item.passageId ?? null });
    from = item.minutes;
    if (choices.P2_onePerDay) break;
  }
  if (!manual || minutesOf(manual.time) === null) return seen;
  // Noté à la main : son heure et son motif l'emportent, sans faire un second départ (P7).
  const own = { time: manual.time.slice(0, 5), source: "manual", reason: manual.reason ?? null, passageId: seen[0]?.passageId ?? null };
  return choices.P7_manualCompletesTerminal ? [own] : [...seen, { ...own, passageId: null }].sort((left, right) => left.time.localeCompare(right.time));
}
/** Départ montré sur les fiches et les PDF : le premier du jour, ou null. */
export const earlyDeparture = (input, choices) => earlyDepartures(input, choices)[0] ?? null;

const NBSP = "\u00a0";
const clock = (time) => time.replace(":", `${NBSP}h${NBSP}`);
const dayText = (date) => date.split("-").reverse().join("/"), onDay = (date) => (date ? `le ${dayText(date)} ` : "");
/** Dans un message : « 8 h 10 », comme le message de présence. */
const spoken = (time) => clock(time).replace(/^0/, "");
const FEMININE = { "Renvoyé pour frais": "Renvoyée pour frais", "Parent venu le chercher": "Parent venu la chercher" };
/** D5.3 : motif accordé pour une fille ou une femme ; sexe inconnu ou motif écrit à la main : tel quel. */
export const reasonText = (reason, gender) => (gender === "F" ? FEMININE[reason] : null) ?? reason;
/** D3.6 et D8 : « Départ anticipé à 10 h 40 », avec le motif s'il y en a un. */
export const departureLabel = ({ time, reason }, gender) => `Départ anticipé à ${clock(time)}${reason ? ` (${reasonText(reason, gender)})` : ""}`;

/** Tous les départs d'une personne ce jour-là, sur une ligne ; "" = aucun. */
export const departuresText = (departures, gender) => (departures ?? []).map((departure) => departureLabel(departure, gender)).join(" ; ");

/**
 * D5.1 à D5.4 : l'unique message d'un parent pour des départs arrivés en même temps. children : [{ firstName, gender, time, reason }].
 * body : dans l'application, avec le motif d'un départ noté à la main ; pushBody : alerte du téléphone, motif selon le choix P9. past : date d'un message
 * parti après une coupure, ou d'un départ noté un autre jour.
 */
export function departureMessage(children, choices = DEPARTURE_CHOICES, past = null) {
  const sentence = ({ firstName, gender, time, reason }, withReason) => `${firstName} a quitté l'école ${onDay(past)}à ${spoken(time)}, avant la fin des cours.${withReason && reason ? ` Motif : ${reasonText(reason, gender).replace(/[.\s]+$/, "")}.` : ""}`;
  const text = (withReason) => children.map((child) => sentence(child, withReason)).join(" ");
  return { title: children.length > 1 ? "Départs anticipés" : "Départ anticipé", body: text(true), pushBody: text(choices.P9_reasonOnPhoneAlert) };
}

/** Trois noms au plus ; au-delà, le nombre seulement. */
const NAMES_MAX = 3;
/**
 * D5.5 et D5.6 : message du Directeur de discipline (« student ») ou de l'Administrateur (« staff »). people : [{ name, time }]. Jamais
 * le motif : il est dans la liste. pushBody : l'alerte du téléphone dit le nombre, sans aucun nom.
 */
export function staffDepartureMessage(people, kind, past = null) {
  const many = people.length > 1, before = kind === "student" ? "avant la fin des cours" : `avant la fin de ${many ? "leur" : "sa"} journée`, day = past ? ` le ${dayText(past)}` : "";
  const who = kind === "student" ? (many ? "élèves" : "élève") : many ? "membres du personnel" : "membre du personnel";
  const count = `${people.length} ${who} ${many ? "ont" : "a"} quitté l'école${day}, ${before}.`;
  const names = [...people].sort((left, right) => left.time.localeCompare(right.time) || left.name.localeCompare(right.name, "fr")).map(({ name, time }) => `${name} (${spoken(time)})`);
  const listed = names.length > 1 ? `${names.slice(0, -1).join(", ")} et ${names.at(-1)}` : names[0];
  return { title: many ? "Départs anticipés" : "Départ anticipé", body: people.length <= NAMES_MAX ? `${listed} ${many ? "ont" : "a"} quitté l'école${day}, ${before}.` : count, pushBody: count };
}

/** D4.3 à D4.5 : contrôle d'une saisie. Renvoie { time, reason } ou { error } en français simple. */
export function checkManualDeparture({ time, reason, other }) {
  if (typeof time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { error: "Indiquez l'heure du départ." };
  if (!DEPARTURE_REASONS.includes(reason)) return { error: "Choisissez le motif du départ." };
  if (reason !== OTHER_REASON) return { time, reason };
  const written = typeof other === "string" ? other.replace(/\s+/g, " ").trim() : "";
  if (!written) return { error: "Écrivez le motif du départ." };
  return written.length > DEPARTURE_REASON_MAX ? { error: `Motif trop long : ${DEPARTURE_REASON_MAX} caractères au plus.` } : { time, reason: written };
}
