import { dayBefore, longDay, shortDay } from "../../../api/_lib/timetableChangeDates.js";
import type { Timetable } from "./studyTypes";

// Nouvel écran Horaires (maquette acceptée par Pacifique, 31/12/2026) : « En cours », « En préparation », « Historique ».
// Calculs d'affichage seulement : aucun droit, aucune écriture. Un horaire CTEB + Secondaire arrive ici déjà réuni (memberIds).
export type ScheduleTab = "cours" | "preparation" | "historique";
export type Shown = Timetable & { memberIds?: string[] };
export const memberIdsOf = (item: Shown) => item.memberIds ?? [item.id];

/** Jour de l'école (AAAA-MM-JJ) d'un moment enregistré ; "" si la date manque. */
export function schoolDayOf(value?: string, timeZone = "Africa/Kinshasa") {
  const date = new Date(value ?? "");
  return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

/** Premier jour où l'école a suivi cet horaire. */
export const startOf = (item: Timetable, timeZone?: string) => item.effectiveFrom ?? schoolDayOf(item.publishedAt, timeZone);

/** Un horaire préparé publié à une date reste enregistré ; l'école suit sa copie numérotée. Copie en place d'abord, sinon copie prévue. */
function copyOf(item: Shown, items: readonly Shown[]): Shown | undefined {
  if (item.status === "PUBLISHED") return undefined;
  const ids = memberIdsOf(item), copies = items.filter((other) => other.restoredFrom?.some((id) => ids.includes(id))).sort((left, right) => right.version - left.version);
  return copies.find((other) => other.changeState === "applied") ?? copies.find((other) => other.changeState === "scheduled");
}

/** Horaire en préparation : le brouillon en cours, sinon l'horaire validé plus récent que l'horaire suivi. `own` = versions de ce choix de section. */
export function preparationOf<T extends Shown>(own: readonly T[], published?: Timetable): T | undefined {
  const open = own.filter((item) => item.persistenceState !== "PENDING" && !item.changeState && item.status !== "PUBLISHED" && !copyOf(item, own));
  return open.find((item) => item.activeDraft)
    ?? open.filter((item) => item.status === "VALID" && (!published || item.version > published.version)).sort((left, right) => right.version - left.version)[0];
}

/** Dernier horaire suivi avant celui d'aujourd'hui, pour y revenir. */
export function previousOf<T extends Shown>(own: readonly T[], published: Shown, timeZone?: string): T | undefined {
  const old = own.filter((item) => item.status === "PUBLISHED" && !item.activePublished && item.id !== published.id);
  return old.find((item) => published.replaces?.some((id) => memberIdsOf(item).includes(id)))
    ?? old.sort((left, right) => startOf(right, timeZone).localeCompare(startOf(left, timeZone)) || right.version - left.version)[0];
}

/** Jours pendant lesquels l'école a suivi un ancien horaire : jusqu'à la veille du suivant. Sans fin connue, `to` manque. */
export function followedDays(item: Shown, own: readonly Shown[], timeZone?: string): { from: string; to?: string } {
  const from = startOf(item, timeZone);
  const next = own.filter((other) => other.status === "PUBLISHED" && other.id !== item.id)
    .map((other) => ({ other, start: startOf(other, timeZone) }))
    .filter(({ other, start }) => start && from && (start > from || start === from && other.version > item.version))
    .sort((left, right) => left.start.localeCompare(right.start) || left.other.version - right.other.version)[0];
  if (!from || !next) return { from };
  // Remplacé le jour même : une seule journée.
  return { from, to: next.start === from ? from : dayBefore(next.start) };
}

const capital = (text: string) => text.charAt(0).toLocaleUpperCase("fr") + text.slice(1);
/** « du 01/09/2026 au 06/09/2026 » */
export function daysText({ from, to }: { from: string; to?: string }) {
  if (!from) return "";
  if (!to) return `à partir du ${shortDay(from)}`;
  return from === to ? `le ${shortDay(from)}` : `du ${shortDay(from)} au ${shortDay(to)}`;
}

export interface HistoryLine<T> { item: T; kind: "ancien" | "utilise" | "annule" | "valide" | "brouillon"; label: string; title: string; note: string; by?: string; verb: string }

/** Tout ce qui n'est ni suivi, ni prévu, ni en préparation : du plus récent au plus ancien. */
export function historyOf<T extends Shown>(items: readonly T[], hidden: readonly (Shown | undefined)[], timeZone?: string): HistoryLine<T>[] {
  const away = new Set(hidden.map((item) => item?.id));
  const dayOf = (item: T) => item.status === "PUBLISHED" ? startOf(item, timeZone) : schoolDayOf(item.createdAt, timeZone);
  return items.filter((item) => !away.has(item.id) && !item.activePublished && item.changeState !== "scheduled")
    .sort((left, right) => dayOf(right).localeCompare(dayOf(left)) || right.version - left.version)
    .map((item) => {
      const day = dayOf(item), title = day ? capital(longDay(day)) : `Version ${item.version}`;
      if (item.status === "PUBLISHED") return { item, kind: "ancien", label: "Ancien horaire", title: capital(daysText(followedDays(item, items, timeZone))) || title, note: "Suivi par l’école pendant ces jours.", by: item.publishedBy, verb: "Publié" };
      const copy = copyOf(item, items);
      if (copy) return { item, kind: "utilise", label: copy.changeState === "applied" ? "Déjà utilisé" : "Déjà prévu", title, note: `${copy.changeState === "applied" ? "Déjà utilisé, depuis" : "L’école le suivra à partir du"} ${copy.changeState === "applied" ? "le " : ""}${longDay(startOf(copy, timeZone))}.`, by: item.createdBy, verb: "Préparé" };
      if (item.changeState === "cancelled") return { item, kind: "annule", label: "Changement annulé", title, note: "Jamais utilisé par l’école.", by: item.createdBy, verb: "Préparé" };
      if (item.status === "VALID") return { item, kind: "valide", label: "Validé", title, note: "Jamais utilisé par l’école.", by: item.createdBy, verb: "Préparé" };
      return { item, kind: "brouillon", label: "Brouillon", title, note: "Jamais utilisé par l’école.", by: item.createdBy, verb: "Préparé" };
    });
}
