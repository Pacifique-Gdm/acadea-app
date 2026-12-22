// Lot 2 présence par empreintes (maquettes P2a, P2b et P3 validées par Pacifique, 19/12/2026).
// Calculs seulement, sans écran : libellés, passages à traiter, numéros inconnus, fiche de présence du jour.
// Les droits sont vérifiés par le serveur : ces fonctions ne reçoivent que ce que le compte peut voir.
import type { BiometricDeskPerson, BiometricOutcome, BiometricPassageRow, BiometricVerification } from "../../services/provisioning";
import { DEFAULT_SCHOOL_TIME_ZONE, hourText } from "../../utils/schoolTime.js";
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
    case "absent": return gender === "F" ? "Absente" : "Absent";
    default: return "—";
  }
}

export function outcomeTone(outcome: string | null | undefined): Tone {
  if (outcome === "present") return "ok";
  if (outcome === "late" || outcome === "to_check") return "wait";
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

/** Passages à vérifier (heure du terminal fausse, vérification incomplète), encore à traiter, tous jours confondus. */
export function passagesToCheck(pending: BiometricPassageRow[]) {
  return pending.filter((passage) => (passage.outcome === "to_check" || passage.outcome === "incomplete") && passage.personId && !passage.resolution);
}

/** Passages du jour déjà acceptés : montrés avec qui l'a fait. */
export function acceptedPassages(passages: BiometricPassageRow[]) {
  return passages.filter((passage) => passage.resolution?.action === "accepted");
}

// ---------------------------------------------------------------------------
// Fiche de présence du jour (P3) : tout le personnel de l'école, un état par personne.
// ---------------------------------------------------------------------------
export type DayState = "present" | "late" | "to_check" | "absent" | "not_school_day";
export type DaySheetRow = {
  person: BiometricDeskPerson;
  state: DayState;
  /** Heure retenue (« 07:15 ») ; pour « à vérifier », l'heure corrigée proposée. */
  time: string | null;
  /** Heure du départ (dernier passage compté, à 10 min ou plus de l'arrivée) ; null = « — ». */
  departure: string | null;
  verification: BiometricVerification | null;
  passage: BiometricPassageRow | null;
  /** Texte de l'origine : « Empreinte », « Empreinte · heure acceptée par … », « Terminal 07 h 25, écart +10 min ». */
  origin: string;
};
export type DaySheetTotals = { members: number; present: number; late: number; toCheck: number; absent: number; notSchoolDay: number };

const withDeletedTerminal = (origin: string, passage: BiometricPassageRow) => [origin, deletedTerminalText(passage)].filter(Boolean).join(" · ");
const isStaff = (person: BiometricDeskPerson) => person.personType === "teacher" || person.personType === "staff";

// ---------------------------------------------------------------------------
// Règle arrivée / départ (demande de Pacifique, 22/12/2026) : chaque personne pointe deux fois par jour.
// 1er passage compté = ARRIVÉE (lui seul décide « à l'heure » ou « en retard ») ; dernier passage compté
// = DÉPART, seulement s'il est à 10 minutes ou plus de l'arrivée (sinon « — »). Calcul à l'affichage :
// les passages enregistrés ne changent pas.
// ---------------------------------------------------------------------------
export const DEPARTURE_MIN_GAP_MINUTES = 10;
export type CountedPassage = { passage: BiometricPassageRow; state: "present" | "late"; time: string };
export type PassageRole = "arrival" | "departure" | "extra";

const minutesOf = (time: string) => {
  const match = /^(\d{1,2}):(\d{2})/.exec(time);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};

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

/** Arrivée et départ d'une personne pour un jour, à partir de ses passages de ce jour. */
export function arrivalDeparture(passages: BiometricPassageRow[]): { arrival: CountedPassage | null; departure: CountedPassage | null } {
  const counted = passages.map(countedPassage).filter((item): item is CountedPassage => Boolean(item))
    .sort((left, right) => left.time.localeCompare(right.time) || String(left.passage.occurredAt).localeCompare(String(right.passage.occurredAt)));
  // Passage marqué « départ » par le serveur (arrivée encore « à vérifier », 22/12/2026) : jamais une arrivée.
  const arrival = counted.find((item) => !item.passage.flags?.includes("departure")) ?? null;
  if (!arrival) return { arrival: null, departure: counted[counted.length - 1] ?? null };
  const last = counted[counted.length - 1];
  const start = minutesOf(arrival.time);
  const end = minutesOf(last.time);
  const departure = last !== arrival && start !== null && end !== null && end - start >= DEPARTURE_MIN_GAP_MINUTES ? last : null;
  return { arrival, departure };
}

const passageOwner = (passage: BiometricPassageRow) => passage.personId && passage.personType ? `${passage.personType}:${passage.personId}:${passage.localDate}` : "";

/** Rôle de chaque passage compté (arrivée, départ ou passage en plus), par personne et par jour. */
export function passageRoles(passages: BiometricPassageRow[]) {
  const byOwner = new Map<string, BiometricPassageRow[]>();
  for (const passage of passages) {
    const owner = passageOwner(passage);
    if (owner) byOwner.set(owner, [...(byOwner.get(owner) ?? []), passage]);
  }
  const roles = new Map<string, PassageRole>();
  for (const own of byOwner.values()) {
    const { arrival, departure } = arrivalDeparture(own);
    for (const passage of own) {
      if (!countedPassage(passage)) continue;
      roles.set(passage.id, passage.id === arrival?.passage.id ? "arrival" : passage.id === departure?.passage.id ? "departure" : "extra");
    }
  }
  return roles;
}

/** Libellé d'un passage dans la liste : le départ et les passages en plus ne disent jamais « En retard ». */
export function passageRoleLabel(role: PassageRole | undefined, outcome: string | null | undefined, gender?: string | null) {
  if (role === "departure") return "Départ";
  if (role === "extra") return "Passage en plus";
  return outcomeLabel(outcome, gender);
}
export function passageRoleTone(role: PassageRole | undefined, outcome: string | null | undefined): Tone {
  return role === "departure" || role === "extra" ? "grey" : outcomeTone(outcome);
}

/** « 07 h 55 / 15 h 30 », « 07 h 55 / — ». */
export function arrivalDepartureText(arrival: string | null, departure: string | null) {
  return arrival ? `${hourText(arrival)} / ${departure ? hourText(departure) : "—"}` : "—";
}

export function buildDaySheet(people: BiometricDeskPerson[], passages: BiometricPassageRow[]) {
  const byPerson = new Map<string, BiometricPassageRow[]>();
  for (const passage of passages) {
    if (!passage.personId || (passage.personType !== "teacher" && passage.personType !== "staff")) continue;
    const key = `${passage.personType}:${passage.personId}`;
    byPerson.set(key, [...(byPerson.get(key) ?? []), passage]);
  }
  const rows: DaySheetRow[] = people.filter(isStaff).map((person) => {
    const own = byPerson.get(`${person.personType}:${person.personId}`) ?? [];
    // 1. Arrivée = 1er passage qui compte (son heure seule décide du retard) ; départ = dernier, à 10 min ou plus.
    const { arrival, departure } = arrivalDeparture(own);
    if (arrival) {
      const { passage, state, time } = arrival;
      const accepted = passage.resolution?.action === "accepted" ? ` · heure acceptée par ${passage.resolution.byName ?? "un membre de l'école"}` : "";
      return { person, state, time, departure: departure?.time ?? null, verification: passage.verification, passage, origin: withDeletedTerminal(`${verificationLabel(passage.verification)}${accepted}`, passage) };
    }
    // 2. Sinon, un passage encore à vérifier : rien n'a été compté tout seul.
    const toCheck = own.find((passage) => (passage.outcome === "to_check" || passage.outcome === "incomplete") && !passage.resolution);
    if (toCheck) {
      const origin = toCheck.outcome === "incomplete"
        ? `${verificationLabel(toCheck.verification)} seule : carte et empreinte exigées`
        : `Terminal ${hourText(toCheck.localTime)}, écart ${driftText(toCheck.clockDriftSeconds)}`;
      return { person, state: "to_check", time: toCheck.correctedLocalTime ?? toCheck.localTime, departure: departure?.time ?? null, verification: toCheck.verification, passage: toCheck, origin: withDeletedTerminal(origin, toCheck) };
    }
    // 3. Passé un jour sans classe : ni présent ni absent.
    const offDay = own.find((passage) => passage.outcome === "not_school_day" && !passage.resolution);
    if (offDay) return { person, state: "not_school_day", time: offDay.localTime, departure: null, verification: offDay.verification, passage: offDay, origin: withDeletedTerminal(verificationLabel(offDay.verification), offDay) };
    // 4. Absent : aucun passage ce jour de travail.
    return { person, state: "absent", time: null, departure: null, verification: null, passage: null, origin: "Aucun passage" };
  });
  const order: Record<DayState, number> = { present: 0, late: 0, to_check: 0, not_school_day: 1, absent: 2 };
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

/** Heure limite du jour (règle générale de l'école) lue sur les passages comptés ; inconnue sinon. */
export function dayLateAfter(passages: BiometricPassageRow[]) {
  return passages.find((passage) => (passage.outcome === "present" || passage.outcome === "late") && passage.lateAfter)?.lateAfter ?? null;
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

