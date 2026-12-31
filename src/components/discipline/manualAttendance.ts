// Présence manuelle exceptionnelle : textes et types partagés par la carte, le tiroir de la classe et leurs tests (23/12/2026).
import type { AttendanceRecord, AttendanceStatus } from "../../types";
import { countLabel, isPluralCount } from "../../utils/plural";

export const MANUAL_REASONS = ["panne du terminal", "coupure d'électricité", "doigt blessé", "empreinte non reconnue", "élève non enrôlé", "autre"];

/** Une présence manuelle n'a ni heure ni retard (règle définitive, 25/12/2026). */
export const MANUAL_STATUSES = ["present", "absent"] as const satisfies readonly AttendanceStatus[];

/** Départ anticipé (26/12/2026) : choix à part, jamais un statut de présence. */
export const DEPARTURE_STATUS = "departure";

/** « 3 départs enregistrés. 1 départ déjà noté, gardé tel quel. » */
export function savedDepartureMessage({ created, existing }: { created: number; existing: number }) {
  const parts = [created > 0 ? countLabel(created, "départ enregistré", "départs enregistrés") : "", existing > 0 ? `${countLabel(existing, "départ déjà noté", "départs déjà notés")}, ${isPluralCount(existing) ? "gardés tels quels" : "gardé tel quel"}` : ""].filter(Boolean);
  return parts.length ? `${parts.join(". ")}.` : "Aucun départ enregistré.";
}

export type ManualAttendanceInput = { studentId: string; attendanceDate: string; status: AttendanceStatus; manualReason: string };
export type ManualAttendanceSaveResult = { created: number; existing: number; failed: number };

/** Texte du compteur : « 0 élève coché », « 1 élève coché », « 12 élèves cochés ». */
export function checkedCountLabel(count: number) {
  return countLabel(count, "élève coché", "élèves cochés");
}

/** Message après l'enregistrement (« 12 présences enregistrées », puis les présences gardées et les échecs). */
export function savedMessage(result: ManualAttendanceSaveResult) {
  const parts: string[] = [];
  if (result.created > 0) parts.push(countLabel(result.created, "présence enregistrée", "présences enregistrées"));
  if (result.existing > 0) parts.push(`${countLabel(result.existing, "présence déjà enregistrée", "présences déjà enregistrées")}, gardée${isPluralCount(result.existing) ? "s" : ""} telle${isPluralCount(result.existing) ? "s" : ""} quelle${isPluralCount(result.existing) ? "s" : ""}`);
  if (result.failed > 0) parts.push(`${countLabel(result.failed, "présence")} non enregistrée${isPluralCount(result.failed) ? "s" : ""}`);
  return parts.length ? `${parts.join(". ")}.` : "Aucune présence enregistrée.";
}

export type CheckAction = { type: "all"; ids: string[] } | { type: "none" } | { type: "toggle"; id: string };

/** Cases cochées après « Tout cocher », « Tout décocher » ou un clic sur un élève. */
export function nextChecked(current: string[], action: CheckAction): string[] {
  if (action.type === "all") return [...action.ids];
  if (action.type === "none") return [];
  return current.includes(action.id) ? current.filter((id) => id !== action.id) : [...current, action.id];
}

/** « Enregistrer » n'est actif qu'avec au moins un élève coché, hors enregistrement ou chargement en cours. */
export function canSaveManual(checkedCount: number, busy: boolean) {
  return checkedCount > 0 && !busy;
}

/** Statut déjà enregistré ce jour-là. La lecture du serveur l'emporte sur ce que l'écran gardait en mémoire (31/12/2026). */
export function markedStatuses(students: readonly { id: string }[], date: string, known: ReadonlyMap<string, AttendanceRecord>, read: readonly AttendanceRecord[]) {
  const fresh = new Map(read.map((record) => [`${record.studentId}__${record.attendanceDate}`, record]));
  return new Map(students.flatMap(({ id }) => {
    const record = fresh.get(`${id}__${date}`) ?? known.get(`${id}__${date}`);
    return record ? [[id, record.status] as const] : [];
  }));
}
