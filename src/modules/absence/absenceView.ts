// Textes de « Absence justifiée » (maquette acceptée par Pacifique, 29/12/2026) : jamais écrits deux fois.
import type { StudentAbsence, StudentAbsenceStatus } from "../../services/provisioning";
import { absenceDatesText } from "../../../api/_lib/studentAbsenceRules.js";
import { addDays } from "../../../api/_lib/leaveRules.js";
import { dateHourText } from "../../utils/schoolTime.js";

export const STATUS_LABEL: Record<StudentAbsenceStatus, string> = { pending: "En attente", validated: "Validée", refused: "Refusée", cancelled: "Annulée", revoked: "Annulée" };
export const frenchDay = (date: string) => date.split("-").reverse().join("/");
export const dayCount = (count: number) => `${count} jour${count > 1 ? "s" : ""}`;
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** « Du 12/01/2027 au 13/01/2027 · 2 jours », « Le 11/01/2027 · 1 jour ». */
export const datesLine = (item: Pick<StudentAbsence, "from" | "to" | "days">) => `${capital(absenceDatesText(item))} · ${dayCount(item.days)}`;
/** « Maladie », « Autre : voyage ». */
export const reasonText = (item: Pick<StudentAbsence, "reason" | "detail">) => (item.detail ? `${item.reason} : ${item.detail}` : item.reason);

/** Qui a demandé, répondu ou annulé, et quand. Le parent lit « Envoyée le… », sans son propre nom. */
export function traceLines(item: StudentAbsence, { parent, timeZone }: { parent: boolean; timeZone: string }) {
  const line = (word: string, by: StudentAbsence["requestedBy"], at: string | null) => `${word} par ${[by?.name, by?.function].filter(Boolean).join(", ") || "l'école"}${at ? `, ${dateHourText(at, timeZone)}` : ""}`;
  const lines = [item.inPerson ? line("Enregistrée en personne", item.decidedBy, item.decidedAt) : parent ? `Envoyée ${dateHourText(item.requestedAt, timeZone)}` : line("Demandé", item.requestedBy, item.requestedAt)];
  if (item.decidedBy && !item.inPerson) lines.push(line(item.status === "refused" ? "Refusée" : "Validée", item.decidedBy, item.decidedAt));
  if (item.cancelledBy) lines.push(parent && item.mine ? `Annulée par vous ${dateHourText(item.cancelledAt, timeZone)}` : line(item.status === "revoked" ? "Validation annulée" : "Annulée", item.cancelledBy, item.cancelledAt));
  return lines;
}

/** « le 11/01/2027 », « les 11/01/2027 et 12/01/2027 ». */
export const daysList = (days: string[]) => `${days.length > 1 ? "les" : "le"} ${days.map(frenchDay).join(", ").replace(/, ([^,]*)$/, " et $1")}`;

/** « La demande de Kabedi Aline a déjà été validée par Kasongo Benoît, Directeur de discipline. Votre réponse n'a rien changé. » */
export function alreadyText(name: string, { status, by }: { status: StudentAbsenceStatus; by: StudentAbsence["decidedBy"] }) {
  const word = { pending: "changée", validated: "validée", refused: "refusée", cancelled: "annulée", revoked: "annulée" }[status];
  const who = [by?.name, by?.function].filter(Boolean).join(", ");
  return `La demande de ${name} a déjà été ${word}${who ? ` par ${who}` : ""}. Votre réponse n'a rien changé.`;
}

/** Listes du Directeur des études. */
export type WeekChoice = "" | "current" | "previous" | "next" | "year";
export const WEEK_CHOICES: { value: WeekChoice; label: string }[] = [{ value: "", label: "Semaine" }, { value: "current", label: "Semaine actuelle" }, { value: "previous", label: "Semaine passée" }, { value: "next", label: "Semaine prochaine" }, { value: "year", label: "Toute l'année" }];
export function weekRange(today: string, choice: WeekChoice) {
  const shift = { current: 0, previous: -7, next: 7 }[choice as "current"];
  if (shift === undefined) return null;
  const monday = addDays(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7) + shift);
  return { from: monday, to: addDays(monday, 6) };
}
export type ListedStatus = "" | "pending" | "validated" | "refused" | "revoked";
export function filterAbsences(items: StudentAbsence[], { status, className, week, today }: { status: ListedStatus; className: string; week: WeekChoice; today: string }) {
  const range = weekRange(today, week);
  return items.filter((item) => (!status || item.status === status) && (!className || item.className === className) && (!range || (item.from <= range.to && item.to >= range.from)));
}
