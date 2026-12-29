// « Réunions » (F2, 28/12/2026) : tout passe par le serveur (api/manage-teacher-grading, actions « staff-meetings »…), qui n'envoie à chacun que ce qu'il a le droit de voir.
import type { MeetingPrevious } from "../../api/_lib/meetingRules.js";
import { resolveApiUrl } from "../config/apiUrl";
import { getCurrentFirebaseIdToken } from "./auth";

export type MeetingAuthor = { uid: string; name: string; function: string };
/** Ce que reçoit un enseignant : ni les autres convoqués, ni « qui, quand ». */
export type MyMeeting = { id: string; title: string; place: string; date: string; startTime: string; endTime: string; status: "planned" | "cancelled"; previous: MeetingPrevious | null };
export type MeetingAudience = "all" | "section" | "chosen";
export type DirectionMeeting = MyMeeting & {
  over: boolean; audience: MeetingAudience; sections: string[]; wholeSchool: boolean; teacherCount: number; version: number; canEdit: boolean; teacherUserIds?: string[];
  createdBy: MeetingAuthor; createdAt: string; updatedBy: MeetingAuthor | null; updatedAt: string | null; cancelledBy: MeetingAuthor | null; cancelledAt: string | null;
};
export type MeetingPerson = { userId: string; name: string; sections: string[] };
export type DirectionMeetings = { today: string; sections: string[]; wholeSchool: boolean; meetings: DirectionMeeting[]; people: MeetingPerson[] };
export type MeetingCourse = { id: string; teacherName: string; subject: string; className: string; startTime: string; endTime: string };
export type MeetingInput = { title: string; place: string; date: string; startTime: string; endTime: string; audience: MeetingAudience; section?: string; teacherUserIds?: string[] };
/** Cours des convoqués à cette heure : une information, jamais un refus. */
export type MeetingCourses = { teachers: number; courses: MeetingCourse[] };

async function staffMeetingRequest<T>(input: Record<string, unknown>): Promise<T> {
  const token = await getCurrentFirebaseIdToken();
  const response = await fetch(resolveApiUrl("/api/manage-teacher-grading"), { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(input) });
  const payload = await response.json().catch(() => ({})) as T & { error?: string; code?: string };
  if (!response.ok) throw Object.assign(new Error(payload.error || "Les réunions sont momentanément indisponibles. Réessayez dans un instant."), { code: payload.code, status: response.status });
  return payload;
}
export const requestMyMeetings = (schoolId: string) => staffMeetingRequest<{ today: string; meetings: MyMeeting[] }>({ action: "staff-meetings", schoolId });
export const requestDirectionMeetings = (schoolId: string) => staffMeetingRequest<DirectionMeetings>({ action: "staff-meetings", schoolId, withPeople: true });
export const saveMeetingRequest = (input: MeetingInput & { schoolId: string; id?: string; version?: number }) => staffMeetingRequest<{ saved: true; id: string }>({ action: "save-staff-meeting", ...input });
export const requestMeetingCourses = (input: Omit<MeetingInput, "title" | "place"> & { schoolId: string; id?: string; version?: number }) => staffMeetingRequest<MeetingCourses>({ action: "staff-meeting-courses", ...input });
export const cancelMeetingRequest = (input: { schoolId: string; id: string; version: number }) => staffMeetingRequest<{ id: string }>({ action: "cancel-staff-meeting", ...input });
