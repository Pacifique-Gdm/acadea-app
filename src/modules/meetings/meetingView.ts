// Textes de l'écran « Réunions » (maquettes R1 à R5 acceptées par Pacifique, 15/12/2026).
import type { DirectionMeeting, MeetingAuthor } from "../../services/staffMeetings";
import { dateHourText } from "../../utils/schoolTime.js";

export const MARK_LABEL = { cancelled: "Annulée", hour: "Heure changée", date: "Date changée" } as const;
export const teacherCountText = (count: number) => `${count}\u00a0enseignant${count > 1 ? "s" : ""}`;
const joined = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(", ")} et ${items.at(-1)}` : items[0] ?? "");
/** « Tous les enseignants (24 enseignants) », « Section Primaire (8 enseignants) », « 3 enseignants choisis ». */
export function audienceText(meeting: Pick<DirectionMeeting, "audience" | "sections" | "wholeSchool" | "teacherCount">) {
  const count = teacherCountText(meeting.teacherCount);
  if (meeting.audience === "chosen") return `${count} choisi${meeting.teacherCount > 1 ? "s" : ""}`;
  return `${meeting.audience === "all" && meeting.wholeSchool ? "Toute l'école" : `${meeting.sections.length > 1 ? "Sections" : "Section"} ${joined(meeting.sections)}`} (${count})`;
}
/** « Créée par Mukendi Alain, Préfet d'études, le 15/12/2026 à 10 h 30 ». */
export function meetingTrace(word: "Créée" | "Modifiée" | "Annulée", by: MeetingAuthor | null, at: string | null, timeZone?: string) {
  if (!by || !at) return "";
  return `${word} par ${[by.name, by.function].filter(Boolean).join(", ")}, ${dateHourText(at, timeZone)}`;
}
/** « 3 enseignants ont cours à cette heure. » */
export const busyText = (teachers: number) => `${teacherCountText(teachers)} ${teachers > 1 ? "ont" : "a"} cours à cette heure. Vous pouvez quand même enregistrer : l'horaire des cours ne change pas.`;
export const DAY_KEYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const;
export const dayKeyOf = (date: string) => DAY_KEYS[new Date(`${date}T12:00:00Z`).getUTCDay()];
