// Lot 2 présence par empreintes (maquettes P2a, P2b et P3 validées par Pacifique, 19/12/2026).
// Calculs seulement, sans écran : libellés, passages à traiter, numéros inconnus, fiche de présence du jour.
// Les droits sont vérifiés par le serveur : ces fonctions ne reçoivent que ce que le compte peut voir.
import type { BiometricDeskPerson, BiometricOutcome, BiometricOverview, BiometricPassageRow, BiometricVerification, StaffPresenceState, TerminalAlert } from "../../services/provisioning";
import type { EarlyDeparture } from "../../../api/_lib/earlyDeparture.js";
import { dateHourText, DEFAULT_SCHOOL_TIME_ZONE, hourText } from "../../utils/schoolTime.js";
import { personFunctionLabel } from "../../utils/roleLabels";

const NBSP = String.fromCharCode(0xa0);

/** Jour de l'école (AAAA-MM-JJ) au fuseau de l'école, jamais à celui du téléphone. */
export function schoolToday(timeZone?: string | null, now = new Date()) {
  const format = (zone: string) => new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  try { return format(timeZone || DEFAULT_SCHOOL_TIME_ZONE); } catch { return format(DEFAULT_SCHOOL_TIME_ZONE); }
}

/** « Kinshasa (UTC+1) » : le nom de la ville et le décalage, jamais le code du fuseau. */
export function schoolZoneLabel(timeZone?: string | null, now = new Date()) {
  const zone = timeZone || DEFAULT_SCHOOL_TIME_ZONE;
  let offset = "";
  try {
    offset = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "shortOffset" }).formatToParts(now).find((part) => part.type === "timeZoneName")?.value ?? "";
  } catch { offset = ""; }
  const city = zone.split("/").pop()?.replace(/_/g, " ") ?? zone;
  const utc = offset.replace(/^GMT/, "UTC") || "UTC";
  return `${city} (${utc === "UTC" ? "UTC+0" : utc})`;
}

/** « 18/12/2026 » depuis « 2026-12-18 ». */
export function dayText(date?: string | null) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(date ?? ""));
  return match ? `${match[3]}/${match[2]}/${match[1]}` : "";
}
/** « 18/12 » depuis « 2026-12-18 ». */
export function shortDayText(date?: string | null) {
  return dayText(date).slice(0, 5);
}

/** « jeudi 18/12/2026 ». */
export function weekdayDayText(date: string) {
  const parsed = new Date(`${date}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return dayText(date);
  const weekday = new Intl.DateTimeFormat("fr-FR", { weekday: "long", timeZone: "UTC" }).format(parsed);
  return `${weekday} ${dayText(date)}`;
}

export type Tone = "ok" | "wait" | "grey" | "bad";

export function outcomeLabel(outcome: BiometricOutcome | "absent" | string | null | undefined, gender?: string | null) {
  switch (outcome) {
    case "present": return gender === "F" ? "Présente" : "Présent";
    case "late": return "En retard";
    case "to_check": return "À vérifier";
    case "unknown_person": return "Inconnu";
    case "incomplete": return "Incomplet";
    case "not_school_day": return "Jour sans classe";
    case "after_classes": return "Après les cours";
    case "after_day": return "Après sa journée";
    case "justified": return "Absence justifiée";
    case "absent": return gender === "F" ? "Absente" : "Absent";
    case "to_verify": return "À vérifier";
    case "not_arrived": return "Pas encore arrivé";
    case "waiting": case "unknown_hours": return "En attente";
    case "info_only": return "À noter à la main";
    case "not_counted": return "Pas compté";
    case "on_leave": return "En congé";
    case "unavailable": return "Indisponible";
    case "paused": return "Vacances";
    case "no_class": return "Pas de cours";
    default: return "—";
  }
}

export function outcomeTone(outcome: string | null | undefined): Tone {
  if (outcome === "present") return "ok";
  if (outcome === "late" || outcome === "to_check" || outcome === "to_verify") return "wait";
  if (outcome === "absent") return "bad";
  return "grey";
}

export function verificationLabel(verification: BiometricVerification | string | null | undefined) {
  switch (verification) {
    case "fingerprint": return "Empreinte";
    case "card": return "Carte";
    case "card_and_fingerprint": return "Carte et empreinte";
    case "combination": return "Autre vérification";
    default: return "—";
  }
}

/** Écart d'horloge : « +10 min », « −17 s ». */
export function driftText(seconds: number | null | undefined) {
  if (typeof seconds !== "number" || !Number.isFinite(seconds)) return "—";
  const sign = seconds > 0 ? "+" : seconds < 0 ? "−" : "";
  const value = Math.abs(Math.round(seconds));
  if (value < 60) return `${sign}${value}${NBSP}s`;
  const minutes = Math.round(value / 60);
  if (minutes < 60) return `${sign}${minutes}${NBSP}min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${sign}${hours}${NBSP}h${rest ? `${NBSP}${String(rest).padStart(2, "0")}` : ""}`;
}

/** Fonction d'un membre du personnel : sa fonction enregistrée (Sentinelle…), sinon son rôle, accordé au féminin. */
export function personFunction(person: Pick<BiometricDeskPerson, "jobTitle" | "role" | "gender">) {
  if (person.jobTitle && person.jobTitle.trim()) return person.jobTitle.trim();
  if (person.role === "teacher") return person.gender === "F" ? "Enseignante" : "Enseignant";
  return personFunctionLabel({ role: person.role ?? null }, "Personnel de service");
}

/** « 1ère Primaire » depuis « 1ère année primaire » ; une autre classe reste telle quelle. */
export function shortClassName(className?: string | null) {
  const value = String(className ?? "").trim();
  const match = /^(\d+)\s*(ère|re|er|ème|e)\s+année\s+(primaire|maternelle)$/i.exec(value);
  if (!match) return value;
  const rank = match[1] === "1" ? "1ère" : `${match[1]}ème`;
  return `${rank} ${match[3].charAt(0).toUpperCase()}${match[3].slice(1).toLowerCase()}`;
}

/** Un numéro inconnu, avec tous ses passages encore à traiter (sur plusieurs jours). */
export type UnknownNumber = { number: string; count: number; from: string; to: string; passageIds: string[] };

export function groupUnknownNumbers(pending: BiometricPassageRow[]): UnknownNumber[] {
  const groups = new Map<string, UnknownNumber>();
  for (const passage of pending) {
    if (passage.outcome !== "unknown_person" || passage.resolution) continue;
    const group = groups.get(passage.personNumber) ?? { number: passage.personNumber, count: 0, from: passage.localDate, to: passage.localDate, passageIds: [] };
    group.count += 1;
    group.passageIds.push(passage.id);
    if (passage.localDate < group.from) group.from = passage.localDate;
    if (passage.localDate > group.to) group.to = passage.localDate;
    groups.set(passage.personNumber, group);
  }
  return [...groups.values()].sort((left, right) => right.to.localeCompare(left.to) || left.number.localeCompare(right.number, "fr", { numeric: true }));
}

/** « 2, du 14/12 au 15/12 » ou « 1, le 14/12 ». */
export function unknownPassagesText(group: UnknownNumber) {
  return group.from === group.to ? `${group.count}, le ${shortDayText(group.from)}` : `${group.count}, du ${shortDayText(group.from)} au ${shortDayText(group.to)}`;
}

/** « Terminal supprimé (SN-001) » quand le Super admin a supprimé le terminal ; sinon "" (oui de Pacifique, 21/12/2026). */
export function deletedTerminalText(passage: Pick<BiometricPassageRow, "deletedTerminalSerial">) {
  if (passage.deletedTerminalSerial === null || passage.deletedTerminalSerial === undefined) return "";
  return passage.deletedTerminalSerial ? `Terminal supprimé (${passage.deletedTerminalSerial})` : "Terminal supprimé";
}

/**
 * Dernier envoi des terminaux (petit lot 1.86.2). L'heure est lue sur la fiche des terminaux encore enregistrés ;
 * un terminal supprimé n'a plus de fiche, mais ses passages restent listés. « aucun envoi reçu » n'est donc dit
 * que s'il n'y a vraiment aucun passage ; sinon l'heure du dernier envoi connue, ou rien.
 */
export function lastTerminalSend(terminals: ReadonlyArray<{ lastSyncAt?: string | null }>, passageCount: number) {
  const lastSync = terminals.map((terminal) => terminal.lastSyncAt).filter((value): value is string => Boolean(value)).sort().pop() ?? null;
  return { lastSync, nothingReceived: !lastSync && passageCount === 0 };
}

/** Message simple, avec quoi faire (règle 6, Pacifique, 25/12/2026). */
export function terminalAlertText({ kind, name, lastSyncAt }: TerminalAlert, timeZone?: string) {
  const terminal = name ? `Le terminal « ${name} »` : "Le terminal";
  switch (kind) {
    case "unreachable": return `${terminal} ne répond pas. Vérifiez qu'il est allumé et branché au réseau de l'école.`;
    case "password-refused": return `${terminal} refuse le mot de passe d'Acadéa Sync. Prévenez l'assistance Acadéa.`;
    case "clock-wrong": return `${terminal} n'est pas à l'heure. Réglez son heure : les passages restent « À vérifier » en attendant.`;
    default: return `${terminal} n'a rien envoyé depuis le ${dateHourText(lastSyncAt, timeZone).replace(/^le\s/, "")}. Vérifiez que le terminal et l'ordinateur d'Acadéa Sync sont allumés et reliés à Internet.`;
  }
}

/** Passages à vérifier (heure du terminal fausse, vérification incomplète), encore à traiter, tous jours confondus. */
export function passagesToCheck(pending: BiometricPassageRow[]) {
  return pending.filter((passage) => (passage.outcome === "to_check" || passage.outcome === "incomplete") && passage.personId && !passage.resolution);
}

/** « 07:10:25 » : heure de l'école, et secondes de l'instant enregistré (les mêmes dans tous les fuseaux). */
export function clockText(localTime: string | null | undefined, instantMs: number) {
  if (!localTime) return "—";
  return Number.isFinite(instantMs) ? `${localTime}:${String(new Date(instantMs).getUTCSeconds()).padStart(2, "0")}` : localTime;
}
/** Heure montrée d'un passage : celle du terminal, ou l'heure corrigée une fois acceptée (heure du terminal moins son écart). */
export function passageClock(passage: BiometricPassageRow) {
  const instant = Date.parse(passage.occurredAt);
  if (passage.resolution?.action !== "accepted") return clockText(passage.localTime, instant);
  return clockText(passage.resolution.acceptedLocalTime ?? passage.correctedLocalTime, instant - Math.trunc(passage.clockDriftSeconds ?? 0) * 1000);
}
/** Du plus récent au plus ancien (Pacifique, 29/12/2026) : l'heure montrée d'abord ; à la même seconde, le dernier arrivé en haut.
 * Le serveur donne les passages dans leur ordre d'arrivée. */
export function newestFirst(passages: BiometricPassageRow[]) {
  const key = (passage: BiometricPassageRow) => `${passage.localDate} ${passageClock(passage)}`;
  return passages.map((passage) => ({ passage, key: key(passage) })).reverse()
    .sort((left, right) => (left.key < right.key ? 1 : left.key > right.key ? -1 : 0)).map(({ passage }) => passage);
}

/** Passages du jour déjà acceptés : montrés avec qui l'a fait. */
export function acceptedPassages(passages: BiometricPassageRow[]) {
  return passages.filter((passage) => passage.resolution?.action === "accepted");
}

// ---------------------------------------------------------------------------
// Fiche de présence du jour (P3) : tout le personnel de l'école, un état par personne.
// ---------------------------------------------------------------------------
/** « not_counted » (24/12/2026) : aucun passage un jour d'avant le premier envoi du terminal ; jamais « Absent ». */
export type DayState = "present" | "late" | "to_check" | "absent" | "not_school_day" | "not_counted"
  /** États des règles définitives (25/12/2026), donnés par le serveur. */
  | "to_verify" | "not_arrived" | "waiting" | "unknown_hours" | "info_only" | "on_leave" | "unavailable" | "paused" | "no_class";
export type DaySheetRow = {
  person: BiometricDeskPerson;
  state: DayState;
  /** Heure retenue (« 07:15 ») ; pour « à vérifier », l'heure corrigée proposée. */
  time: string | null;
  verification: BiometricVerification | null;
  passage: BiometricPassageRow | null;
  /** Texte de l'origine : « Empreinte », « Empreinte · heure acceptée par … », « Terminal 07 h 25, écart +10 min ». */
  origin: string;
  /** Saisie manuelle : sans heure ni retard, avec son motif et son auteur. */
  manual?: { reason: string; byName: string | null };
  /** Départs anticipés du jour (26/12/2026), s'il y en a : la personne reste présente. */
  departures?: EarlyDeparture[];
};
export type DaySheetTotals = { members: number; present: number; late: number; toCheck: number; absent: number; notSchoolDay: number };

/** Personnel sans heure d'arrivée connue (horaire pas publié, vacations pas réglées) : « Présent », avec cette note. */
export const lateRuleNote = (passage: Pick<BiometricPassageRow, "personType" | "flags">) =>
  !passage.flags.includes("late_rule_missing") ? "" : passage.personType === "student" ? "heure limite de retard pas encore réglée" : passage.personType === "teacher" || passage.personType === "staff" ? "heure de travail pas encore réglée" : "";
/** Horloge du terminal fausse : le jour du passage n'est pas sûr, il n'est jamais deviné (25/12/2026). */
export const dayUnknown = (passage: Pick<BiometricPassageRow, "flags">) => passage.flags.includes("clock_unreliable");
const withDeletedTerminal = (origin: string, passage: BiometricPassageRow) => [origin, deletedTerminalText(passage)].filter(Boolean).join(" · ");
const isStaff = (person: BiometricDeskPerson) => person.personType === "teacher" || person.personType === "staff";

// ---------------------------------------------------------------------------
// Règle de l'arrivée (22/12/2026) : le 1er passage compté du jour = ARRIVÉE ; lui seul décide « à l'heure » ou
// « en retard ». Les passages suivants sont des « passages en plus », jamais « en retard ». Le départ est reporté
// à 2027 (décision de Pacifique) : il n'est affiché nulle part. Calcul à l'affichage : les passages ne changent pas.
// ---------------------------------------------------------------------------
export type CountedPassage = { passage: BiometricPassageRow; state: "present" | "late"; time: string };
export type PassageRole = "arrival" | "extra";

/** Passage qui compte : présent ou en retard, ou heure corrigée acceptée ; jamais un passage ignoré. */
export function countedPassage(passage: BiometricPassageRow): CountedPassage | null {
  if (passage.resolution?.action === "ignored") return null;
  if (passage.resolution?.action === "accepted") {
    const outcome = passage.resolution.acceptedOutcome;
    const time = passage.resolution.acceptedLocalTime ?? passage.correctedLocalTime;
    return (outcome === "present" || outcome === "late") && time ? { passage, state: outcome, time } : null;
  }
  return passage.outcome === "present" || passage.outcome === "late" ? { passage, state: passage.outcome, time: passage.localTime } : null;
}

/** Arrivée d'une personne pour un jour : le 1er passage qui compte (le plus tôt), sinon null. */
export function dayArrival(passages: BiometricPassageRow[]): CountedPassage | null {
  const counted = passages.map(countedPassage).filter((item): item is CountedPassage => Boolean(item))
    .sort((left, right) => left.time.localeCompare(right.time) || String(left.passage.occurredAt).localeCompare(String(right.passage.occurredAt)));
  return counted[0] ?? null;
}

const passageOwner = (passage: BiometricPassageRow) => passage.personId && passage.personType ? `${passage.personType}:${passage.personId}:${passage.localDate}` : "";

/** Rôle de chaque passage compté (arrivée ou passage en plus), par personne et par jour. */
export function passageRoles(passages: BiometricPassageRow[]) {
  const byOwner = new Map<string, BiometricPassageRow[]>();
  for (const passage of passages) {
    const owner = passageOwner(passage);
    if (owner) byOwner.set(owner, [...(byOwner.get(owner) ?? []), passage]);
  }
  const roles = new Map<string, PassageRole>();
  for (const own of byOwner.values()) {
    const arrival = dayArrival(own);
    for (const passage of own) {
      if (!countedPassage(passage)) continue;
      roles.set(passage.id, passage.id === arrival?.passage.id ? "arrival" : "extra");
    }
  }
  return roles;
}

/**
 * Liste des passages (décision de Pacifique, 22/12/2026) : seulement le PREMIER passage compté de chaque personne par
 * jour ; les passages suivants ne s'affichent pas (ni dans la liste ni dans son compteur). Affichage seulement : tous
 * les passages restent enregistrés par le serveur (le départ pourra être calculé en 2027). Les passages qui ne comptent
 * pas (à vérifier, numéro inconnu, jour sans classe, ignoré) restent affichés comme avant.
 */
export function firstPassagesOnly(passages: BiometricPassageRow[]) {
  const roles = passageRoles(passages);
  return passages.filter((passage) => roles.get(passage.id) !== "extra");
}

/** Libellé d'un passage dans la liste : un passage en plus ne dit jamais « En retard ». */
export function passageRoleLabel(role: PassageRole | undefined, outcome: string | null | undefined, gender?: string | null) {
  if (role === "extra") return "Passage en plus";
  return outcomeLabel(outcome, gender);
}
export function passageRoleTone(role: PassageRole | undefined, outcome: string | null | undefined): Tone {
  return role === "extra" ? "grey" : outcomeTone(outcome);
}

/** absencesCounted : faux si l'école n'est pas connectée à un terminal, ou avant le jour du premier envoi (24/12/2026). */
export function buildDaySheet(people: BiometricDeskPerson[], passages: BiometricPassageRow[], absencesCounted = true) {
  const byPerson = new Map<string, BiometricPassageRow[]>();
  for (const passage of passages) {
    if (!passage.personId || (passage.personType !== "teacher" && passage.personType !== "staff")) continue;
    const key = `${passage.personType}:${passage.personId}`;
    byPerson.set(key, [...(byPerson.get(key) ?? []), passage]);
  }
  const rows: DaySheetRow[] = people.filter(isStaff).map((person) => {
    const own = byPerson.get(`${person.personType}:${person.personId}`) ?? [];
    // 1. Arrivée = 1er passage qui compte (son heure seule décide du retard).
    const arrival = dayArrival(own);
    if (arrival) {
      const { passage, state, time } = arrival;
      const accepted = passage.resolution?.action === "accepted" ? ` · heure acceptée par ${passage.resolution.byName ?? "un membre de l'école"}` : "";
      return { person, state, time, verification: passage.verification, passage, origin: withDeletedTerminal([`${verificationLabel(passage.verification)}${accepted}`, lateRuleNote(passage)].filter(Boolean).join(" · "), passage) };
    }
    // 2. Sinon, un passage encore à vérifier : rien n'a été compté tout seul.
    const toCheck = own.find((passage) => (passage.outcome === "to_check" || passage.outcome === "incomplete") && !passage.resolution);
    if (toCheck) {
      const origin = toCheck.outcome === "incomplete"
        ? `${verificationLabel(toCheck.verification)} seule : carte et empreinte exigées`
        : `Terminal ${hourText(toCheck.localTime)}, écart ${driftText(toCheck.clockDriftSeconds)}`;
      return { person, state: "to_check", time: toCheck.correctedLocalTime ?? toCheck.localTime, verification: toCheck.verification, passage: toCheck, origin: withDeletedTerminal(origin, toCheck) };
    }
    // 3. Passé un jour sans classe : ni présent ni absent.
    const offDay = own.find((passage) => passage.outcome === "not_school_day" && !passage.resolution);
    if (offDay) return { person, state: "not_school_day", time: offDay.localTime, verification: offDay.verification, passage: offDay, origin: withDeletedTerminal(verificationLabel(offDay.verification), offDay) };
    // 4. Absent : aucun passage ce jour de travail, si les absences comptent ce jour-là.
    if (!absencesCounted) return { person, state: "not_counted", time: null, verification: null, passage: null, origin: "—" };
    return { person, state: "absent", time: null, verification: null, passage: null, origin: "Aucun passage" };
  });
  const order: Record<DayState, number> = { present: 0, late: 0, to_check: 0, to_verify: 0, not_school_day: 1, absent: 2, not_counted: 2, not_arrived: 3, waiting: 3, unknown_hours: 3, info_only: 3, on_leave: 4, unavailable: 4, paused: 4, no_class: 4 };
  rows.sort((left, right) => order[left.state] - order[right.state] || String(left.time ?? "").localeCompare(String(right.time ?? "")) || left.person.name.localeCompare(right.person.name, "fr"));
  const totals: DaySheetTotals = {
    members: rows.length,
    present: rows.filter((row) => row.state === "present").length,
    late: rows.filter((row) => row.state === "late").length,
    toCheck: rows.filter((row) => row.state === "to_check").length,
    absent: rows.filter((row) => row.state === "absent").length,
    notSchoolDay: rows.filter((row) => row.state === "not_school_day").length,
  };
  return { rows, totals };
}

/** Pourquoi cet état, en français simple, quand il n'y a ni passage compté ni saisie manuelle. */
function stateNote(state: StaffPresenceState, terminal: NonNullable<BiometricOverview["presence"]>["terminal"], timeZone?: string) {
  switch (state.state) {
    case "waiting": return terminal?.lastSyncAt ? `Données du terminal attendues (dernier envoi : ${dateHourText(terminal.lastSyncAt, timeZone)})` : "Données du terminal attendues";
    case "not_arrived": return state.hours ? `Fin de sa journée à ${hourText(state.hours.end)}` : "Journée en cours";
    case "unknown_hours": return "Heures de travail pas encore réglées";
    case "not_counted": return "Premier jour du terminal : sa journée avait déjà commencé";
    case "to_verify": return "Terminal injoignable ou sans passage ce jour-là";
    case "info_only": return state.time ? `Passage à ${hourText(state.time)}, pour information` : "Présence notée par l'Administrateur ou le Secrétaire";
    case "on_leave": return state.leave ? (state.leave.to ? `Du ${dayText(state.leave.from)} au ${dayText(state.leave.to)}` : `Depuis le ${dayText(state.leave.from)}, fin pas encore fixée`) : "En congé";
    case "unavailable": return "Indisponibilité validée par le Directeur des études";
    case "paused": return "Pause de l'école";
    case "no_class": return "Aucun cours ou travail prévu ce jour-là";
    default: return state.passedAfter ? `Passage à ${hourText(state.passedAfter)}, après sa journée` : "Aucun passage";
  }
}

/** Fiche du personnel selon les règles définitives (25/12/2026) : l'état vient du serveur, l'origine vient du passage. */
export function buildStaffDaySheet(people: BiometricDeskPerson[], passages: BiometricPassageRow[], presence: NonNullable<BiometricOverview["presence"]>, timeZone?: string) {
  const states = new Map(presence.states.map((state) => [state.personId, state]));
  const base = buildDaySheet(people, passages, true).rows;
  const rows = base.map((row): DaySheetRow => {
    const known = states.get(row.person.personId);
    if (!known) return { ...row, state: "waiting", time: null, passage: null, verification: null, origin: "Données du terminal attendues" };
    if (known.state === "manual_present" || known.state === "manual_absent") return { person: row.person, state: known.state === "manual_present" ? "present" : "absent", time: null, verification: null, passage: null,
      origin: `Manuelle · ${known.reason ?? ""}`, manual: { reason: known.reason ?? "", byName: known.recordedByName ?? null } };
    // Un passage encore à vérifier garde son heure proposée et son écart d'horloge.
    if (known.state === "to_verify" && row.state === "to_check") return row;
    if (known.state === "present" || known.state === "late") return { ...row, state: known.state, time: known.time };
    return { person: row.person, state: known.state, time: known.state === "info_only" ? known.time : null, verification: null, passage: null, origin: stateNote(known, presence.terminal, timeZone) };
  }).map((row): DaySheetRow => { const left = presence.departures?.[row.person.personId]; return left?.length ? { ...row, departures: left } : row; });
  const order = (state: DayState) => (["present", "late", "to_check", "to_verify"].includes(state) ? 0 : state === "absent" ? 1 : ["on_leave", "unavailable", "paused", "no_class"].includes(state) ? 3 : 2);
  rows.sort((left, right) => order(left.state) - order(right.state) || String(left.time ?? "99").localeCompare(String(right.time ?? "99")) || left.person.name.localeCompare(right.person.name, "fr"));
  const count = (...wanted: DayState[]) => rows.filter((row) => wanted.includes(row.state)).length;
  const optional = [{ label: "En attente", value: count("waiting", "not_arrived", "unknown_hours", "info_only") }, { label: "Pas comptés", value: count("not_counted") }, { label: "En congé", value: count("on_leave") }, { label: "Indisponibles", value: count("unavailable") }, { label: "Vacances", value: count("paused") }, { label: "Pas de cours", value: count("no_class") }, { label: "Départs anticipés", value: rows.filter((row) => row.departures).length }];
  const tiles = [{ label: "Membres", value: rows.length }, { label: "Présents", value: count("present") }, { label: "En retard", value: count("late") }, { label: "À vérifier", value: count("to_check", "to_verify") }, { label: "Absents", value: count("absent") }, ...optional.filter((tile) => tile.value > 0)];
  return { rows, tiles };
}

/** Heure limite du jour (règle générale de l'école) lue sur les passages comptés ; inconnue sinon. */
export function dayLateAfter(passages: BiometricPassageRow[]) {
  // Chacun a la sienne (classe, horaire publié, fonction) : écrite en tête seulement si elle est la même pour tous.
  const limits = new Set(passages.filter((passage) => passage.outcome === "present" || passage.outcome === "late").map((passage) => passage.lateAfter));
  return limits.size === 1 ? [...limits][0] ?? null : null;
}

/** Choix « Toutes les fonctions (9) », « Enseignants (4) »… dans l'ordre d'apparition. */
export function functionChoices(people: BiometricDeskPerson[]) {
  const counts = new Map<string, number>();
  for (const person of people.filter(isStaff)) {
    const label = functionGroup(person);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts.entries()].sort((left, right) => left[0].localeCompare(right[0], "fr")).map(([label, count]) => ({ label, count }));
}

/** Groupe de fonction pour le filtre : les enseignants ensemble, quel que soit leur sexe. */
export function functionGroup(person: BiometricDeskPerson) {
  return person.role === "teacher" && !(person.jobTitle && person.jobTitle.trim()) ? "Enseignants" : personFunction({ ...person, gender: "M" });
}

/** Recherche simple : nom ou numéro, sans tenir compte des accents ni des majuscules. */
export function matchesSearch(person: BiometricDeskPerson, query: string) {
  const plain = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const wanted = plain(query.trim());
  if (!wanted) return true;
  return plain(`${person.name} ${person.terminalNumber ?? ""}`).includes(wanted);
}

/** « 18/12 à 07 h 25 », « 18/12, à vérifier » ou « aucun passage compté ». */
export function lastPassageText(person: Pick<BiometricDeskPerson, "last">) {
  const last = person.last;
  if (!last?.localDate) return "aucun passage compté";
  if (last.outcome === "to_check" || last.outcome === "incomplete") return `${shortDayText(last.localDate)}, à vérifier`;
  return last.localTime ? `${shortDayText(last.localDate)} à ${hourText(last.localTime)}` : shortDayText(last.localDate);
}


/** Recherche (23/12/2026) : sans accents, en minuscules ; « Kabéya » se trouve en tapant « kabeya ». */
export function searchText(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

/** Liste « Numéros » (23/12/2026) : rangée par numéro (PER000001, PER000002…), « Sans matricule » en premier. */
export function byTerminalNumber(left: Pick<BiometricDeskPerson, "terminalNumber" | "name">, right: Pick<BiometricDeskPerson, "terminalNumber" | "name">) {
  if (!left.terminalNumber !== !right.terminalNumber) return left.terminalNumber ? 1 : -1;
  return (left.terminalNumber ?? "").localeCompare(right.terminalNumber ?? "", "fr", { numeric: true }) || left.name.localeCompare(right.name, "fr");
}

export const WEEK_DAYS = [["monday", "Lundi"], ["tuesday", "Mardi"], ["wednesday", "Mercredi"], ["thursday", "Jeudi"], ["friday", "Vendredi"], ["saturday", "Samedi"]] as const;
/** « Lundi à vendredi », « Lundi, samedi » : jours qui se suivent réunis. */
/** « 2 personnes, dont 1 avec un horaire spécial » (mots de Pacifique, 25/12/2026). */
export function peopleCountText(people: number, special: number) {
  const count = `${people} personne${people > 1 ? "s" : ""}`;
  return !special ? count : people === 1 ? `${count}, avec un horaire spécial` : `${count}, dont ${special} avec un horaire spécial`;
}

/** Cadre bleu des horaires : toujours la date du jour, donnée par le serveur à l'heure de l'école ; jamais un autre jour sans le dire. */
export function fullDayNotice({ today, fullDay }: { today: string; fullDay: { date: string; hours: { start: string; end: string } | null } | null }) {
  const now = `Aujourd'hui, ${weekdayDayText(today)}`;
  if (!fullDay) return `${now}. Aucun jour de cours dans les deux semaines qui viennent.`;
  const day = fullDay.date === today ? `${now}.` : `${now} : pas de cours. Prochain jour de cours : ${weekdayDayText(fullDay.date)}.`;
  return `${day} ${fullDay.hours ? "De la première à la dernière heure de cours de l'école." : "Le Directeur des études n'a pas encore réglé les périodes de cours : ni retard ni absence ne sont comptés pour le personnel en journée complète."}`;
}

export function daysText(days: readonly string[]) {
  const indexes = WEEK_DAYS.map(([key], index) => (days.includes(key) ? index : -1)).filter((index) => index >= 0);
  const names = indexes.map((index) => WEEK_DAYS[index][1]);
  const follows = indexes.every((index, position) => !position || index === indexes[position - 1] + 1);
  const text = names.length > 2 && follows ? `${names[0]} à ${names.at(-1)}` : names.join(", ");
  return text.charAt(0) + text.slice(1).toLowerCase();
}
