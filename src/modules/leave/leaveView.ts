// Textes communs à l'écran et au PDF de « Vacances et congés » (maquettes acceptées par Pacifique, 25/12/2026).
import { LEAVE_TYPES } from "../../../api/_lib/leaveRules.js";
import type { LeaveAuthor, LeaveStatus, PauseRange, SchoolLeaveView, SchoolPauseCard, StaffLeaveCard } from "../../services/provisioning";
import { pdfSection, pdfTable } from "../../utils/pdf";

export const LEAVE_TYPE_OPTIONS = Object.entries(LEAVE_TYPES).map(([value, label]) => ({ value, label: value === "bereavement" ? `${label} (perte d'un être cher)` : label }));
export const frenchDay = (date: string) => date.split("-").reverse().join("/");
export const dayCount = (count: number) => `${count} jour${count > 1 ? "s" : ""}`;
export const STATUS_LABEL = { upcoming: "À venir", current: "En cours", ended: "Terminé" } as const;

/** Ce qui manque dans une période, en français ; vide si elle est complète. */
export function datesProblem({ from, to }: { from: string; to: string }, { oneDay = false, openEnd = false } = {}) {
  if (!from) return oneDay ? "Indiquez la date." : "Indiquez la date de début.";
  if (oneDay || openEnd) return "";
  if (!to) return "Indiquez la date de fin.";
  return to < from ? "La date de fin doit être le même jour que le début, ou après." : "";
}

export function datesText({ from, to }: { from: string; to: string | null }) {
  if (!to) return `Depuis le ${frenchDay(from)}`;
  return from === to ? `${frenchDay(from)} · un seul jour` : `${frenchDay(from)} au ${frenchDay(to)}`;
}
/** Dates d'un congé, ou date et heures d'une indisponibilité : « 12/01/2027 · de 10:00 à 12:00 ». */
export function leaveDatesText(leave: Pick<StaffLeaveCard, "from" | "to" | "kind" | "startTime" | "endTime">) {
  return leave.kind === "unavailability" ? `${frenchDay(leave.from)} · ${hoursText(leave)}` : datesText(leave);
}
const hoursText = ({ startTime, endTime }: Pick<StaffLeaveCard, "startTime" | "endTime">) => (startTime && endTime ? `de ${startTime} à ${endTime}` : "toute la journée");
/** « jour 2 sur 12 », « Commence dans 21 jours », « 3 jours » ; rien de plus pour un seul jour déjà dit. */
export function progressText(status: LeaveStatus) {
  if (status.state === "upcoming") return status.inDays === 1 ? "Commence demain" : `Commence dans ${dayCount(status.inDays ?? 0)}`;
  if (status.state === "ended") return status.total && status.total > 1 ? dayCount(status.total) : "";
  if (status.total === 1) return "Aujourd'hui";
  return status.total ? `jour ${status.day} sur ${status.total}` : `jour ${status.day}`;
}
export const sectionText = (section: string | null) => section ?? "Toutes les sections";
export const sameDates = (ranges: PauseRange[]) => ranges.every((range) => range.from === ranges[0]?.from && range.to === ranges[0]?.to);

/** « Autre : mariage », « Maladie : opération » ; « En congé » pour les rôles qui n'ont pas le droit de voir le type ni le motif. */
export function leaveTypeText(leave: Pick<StaffLeaveCard, "type" | "reason" | "kind">) {
  if (leave.kind === "unavailability") return leave.reason ? `Indisponibilité : ${leave.reason}` : "Indisponibilité";
  if (!leave.type) return "En congé";
  const label = LEAVE_TYPES[leave.type as keyof typeof LEAVE_TYPES] ?? "Congé";
  return leave.reason ? `${label} : ${leave.reason}` : label;
}
/** « Ajouté par Mukendi Alain, Administrateur, le 15/12/2026 ». */
export function traceText(word: "Ajouté" | "Modifié" | "Validée", by: Pick<LeaveAuthor, "name" | "function"> | null | undefined, at: string | null | undefined, timeZone: string) {
  if (!by || !at) return "";
  const day = new Intl.DateTimeFormat("fr-FR", { timeZone, day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(at));
  const who = [by.name, by.function].filter(Boolean).join(", ");
  return who ? `${word} par ${who}, le ${day}` : `${word} le ${day}`;
}
/** Phrase des parents : « Du 24/12/2026 au 04/01/2027, reprise le 05/01/2027 ». */
export function parentPauseText({ from, to, resume }: PauseRange & { resume: string }) {
  return `${from === to ? `Le ${frenchDay(from)}` : `Du ${frenchDay(from)} au ${frenchDay(to)}`}, reprise le ${frenchDay(resume)}`;
}

export type LeaveTab = "pauses" | "leaves";
export function leavePdfSection(view: Pick<SchoolLeaveView, "pauses" | "leaves">, tab: LeaveTab) {
  const daysCell = (status: LeaveStatus) => (status.total === null ? "—" : String(status.total));
  const stateCell = (status: LeaveStatus) => [STATUS_LABEL[status.state], status.state === "ended" ? "" : progressText(status)].filter(Boolean).join(" · ");
  if (tab === "pauses") {
    const rows = view.pauses.flatMap((pause: SchoolPauseCard) => pause.status.rows.map((row, index) => ({ ...row, name: pause.name, resume: pause.ranges[index]?.resume ?? "" })));
    return pdfSection("Pauses de l'école", pdfTable([
      { header: "N°", render: (_row: (typeof rows)[number], index) => index + 1, align: "center" },
      { header: "Pause", render: (row) => row.name },
      { header: "Section", render: (row) => sectionText(row.section) },
      { header: "Du", render: (row) => frenchDay(row.from), align: "center" },
      { header: "Au", render: (row) => frenchDay(row.to), align: "center" },
      { header: "Jours", render: (row) => daysCell(row.status), align: "center" },
      { header: "Reprise", render: (row) => (row.resume ? frenchDay(row.resume) : "—"), align: "center" },
      { header: "Statut", render: (row) => stateCell(row.status) },
    ], rows, "Aucune pause enregistrée.", { fitContent: true }));
  }
  return pdfSection("Congés du personnel", pdfTable([
    { header: "N°", render: (_row: StaffLeaveCard, index) => index + 1, align: "center" },
    { header: "Nom", render: (row: StaffLeaveCard) => row.personName },
    { header: "Fonction", render: (row: StaffLeaveCard) => row.personFunction },
    // Décision de Pacifique (31/12/2026) : jamais de motif dans un PDF ; le type seul, le motif reste à l'écran.
    { header: "Type", render: (row: StaffLeaveCard) => { const type = leaveTypeText({ type: row.type, kind: row.kind }); return row.kind ? `${type}, ${hoursText(row)}` : type; } },
    { header: "Du", render: (row: StaffLeaveCard) => frenchDay(row.from), align: "center" },
    { header: "Au", render: (row: StaffLeaveCard) => (row.to ? frenchDay(row.to) : "pas encore fixée"), align: "center" },
    { header: "Jours", render: (row: StaffLeaveCard) => daysCell(row.status), align: "center" },
    { header: "Statut", render: (row: StaffLeaveCard) => stateCell(row.status) },
  ], view.leaves ?? [], "Aucun congé enregistré.", { fitContent: true }));
}
