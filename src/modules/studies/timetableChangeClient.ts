import { getCurrentFirebaseIdToken } from "../../services/auth";
import { resolveApiUrl } from "../../config/apiUrl";
import { alreadyModifiedMessage } from "../../services/staffLabels";
import type { Placement } from "./publishedChange";
import type { Timetable } from "./studyTypes";

export interface ChangeResult { changeId?: string; version?: number; effectiveFrom?: string; notices?: { teachers?: number; parents?: number; waiting?: boolean } }
/** Refus du serveur, avec son code (« stale-timetable » : des données ont changé depuis « Valider »). */
export class TimetableChangeError extends Error { constructor(message: string, public code?: string) { super(message); } }
const requests = new Map<string, string>();

async function send(schoolId: string, key: string, body: Record<string, unknown>): Promise<ChangeResult> {
  // Même numéro après une panne de réseau : le serveur ne publie jamais deux fois.
  const requestId = requests.get(key) ?? crypto.randomUUID();
  requests.set(key, requestId);
  const token = await getCurrentFirebaseIdToken();
  const response = await fetch(resolveApiUrl("/api/manage-teacher-grading"), { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ ...body, schoolId, requestId }) });
  const payload = await response.json() as ChangeResult & { error?: string; code?: string; modifiedBy?: string };
  if (response.status === 409 && payload.code === "schedule-conflict") throw new Error(await alreadyModifiedMessage(schoolId, payload.modifiedBy));
  if (!response.ok) throw new TimetableChangeError(payload.error ?? "Le changement d’horaire n’a pas pu être enregistré.", payload.code);
  requests.delete(key);
  return payload;
}

/** Publie le nouvel horaire à sa date de départ. Le serveur refait tous les contrôles. */
export function publishTimetableChange(input: { base: readonly Timetable[]; timetables: readonly Timetable[]; placements: Placement[]; effectiveFrom: string; sourceFingerprint: string; restoreIds?: string[]; replaceChangeId?: string }) {
  const { base, timetables, ...rest } = input, { schoolId, schoolYearId } = base[0];
  const body = { ...rest, action: "timetable-change-publish", schoolYearId, baseIds: base.map((item) => item.id), expectedUpdatedAt: Object.fromEntries(base.map((item) => [item.id, item.updatedAt])),
    expectedPublishedIds: timetables.filter((item) => item.status === "PUBLISHED" && item.activePublished).map((item) => item.id).sort() };
  return send(schoolId, JSON.stringify(body), body);
}

export function cancelTimetableChange(schedule: Pick<Timetable, "schoolId" | "schoolYearId">, changeId: string) {
  return send(schedule.schoolId, `annuler|${changeId}`, { action: "timetable-change-cancel", schoolYearId: schedule.schoolYearId, changeId });
}
