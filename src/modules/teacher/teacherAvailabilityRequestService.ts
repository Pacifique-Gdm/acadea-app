import { collection, onSnapshot, query, where, type Firestore } from "@firebase/firestore";
import { db } from "../../firebase";
import { resolveApiUrl } from "../../config/apiUrl";
import { getCurrentFirebaseIdToken } from "../../services/auth";
import type { AppUser } from "../../types";
import { schoolToday } from "../../../api/_lib/leaveRules.js";
import type { TeacherAvailabilityRequest, AvailabilityRecurrence, AvailabilityRequestType } from "../studies/teacherAvailabilityRequests";
import { validateAvailabilityRequest } from "../studies/teacherAvailabilityRequests";

export function subscribeToOwnAvailabilityRequests(input: { user: AppUser; schoolId: string; schoolYearId: string; teacherId: string; onData: (items: TeacherAvailabilityRequest[]) => void; onError: (error: Error) => void }) {
  if (!db || input.user.role !== "teacher" || input.user.schoolId !== input.schoolId || input.user.status === "inactive" || input.user.active === false) throw new Error("Accès Enseignant non autorisé.");
  return onSnapshot(query(collection(db as unknown as Firestore, "teacherAvailabilityRequests"), where("schoolId", "==", input.schoolId), where("schoolYearId", "==", input.schoolYearId), where("teacherId", "==", input.teacherId), where("userId", "==", input.user.id)), snapshot => input.onData(snapshot.docs.map(item => ({ id: item.id, ...item.data() }) as TeacherAvailabilityRequest).sort((a,b)=>b.createdAt.localeCompare(a.createdAt))), input.onError);
}

/** Jour en cours à l’école (Kinshasa ou Lubumbashi) : jamais celui de Londres, en retard d’un jour après minuit. */
export const availabilityToday = (timeZone?: string, nowMs = Date.now()) => schoolToday(nowMs, timeZone || "Africa/Kinshasa");

export async function createAvailabilityRequest(input: { user: AppUser; schoolId: string; schoolYearId: string; teacherId: string; requestedDate: string; requestType: AvailabilityRequestType; recurrence?: AvailabilityRecurrence; timeZone?: string; startTime?: string; endTime?: string; reason: string; existing: TeacherAvailabilityRequest[] }) {
  if (!db || input.user.role !== "teacher" || input.user.schoolId !== input.schoolId || input.user.status === "inactive" || input.user.active === false) throw new Error("Accès Enseignant non autorisé.");
  const error = validateAvailabilityRequest(input, availabilityToday(input.timeZone)); if (error) throw new Error(error);
  const recurrence = input.recurrence ?? "WEEKLY";
  const duplicate = input.existing.some(item => (item.recurrence ?? "WEEKLY") === recurrence && item.status === "PENDING" && item.requestedDate === input.requestedDate && item.requestType === input.requestType && (item.startTime ?? "") === (input.startTime ?? "") && (item.endTime ?? "") === (input.endTime ?? ""));
  if (duplicate) throw new Error("Une demande identique est déjà en attente.");
  const slot = input.requestType === "FULL_DAY" ? "full-day" : `${input.startTime}-${input.endTime}`.replace(/:/g, "");
  const id = `${input.schoolId}__${input.schoolYearId}__${input.teacherId}__${input.requestedDate}__${slot}${recurrence === "SINGLE_DATE" ? "__une-date" : ""}`; const now = new Date().toISOString();
  const payload: TeacherAvailabilityRequest = { id, schoolId: input.schoolId, schoolYearId: input.schoolYearId, teacherId: input.teacherId, userId: input.user.id, requestedDate: input.requestedDate, requestType: input.requestType, ...(recurrence === "SINGLE_DATE" ? { recurrence } : {}), ...(input.requestType === "TIME_RANGE" ? { startTime: input.startTime, endTime: input.endTime } : {}), reason: input.reason.trim(), status: "PENDING", createdAt: now, createdBy: input.user.id };
  const token = await getCurrentFirebaseIdToken();
  const response = await fetch(resolveApiUrl("/api/manage-teacher-availability-request"), { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ action: "CREATE", request: payload }) });
  const result = await response.json().catch(() => ({})) as { error?: string; request?: TeacherAvailabilityRequest };
  if (!response.ok || !result.request) throw new Error(result.error || "Création de la demande impossible.");
  return result.request;
}
