import { addDays } from "../../../api/_lib/leaveRules.js";
import { teacherAway } from "../../../api/_lib/teacherAway.js";
import { shortDay } from "../../../api/_lib/timetableChangeDates.js";
import type { StaffLeaveCard } from "../../services/provisioning";
import { STUDY_DAYS } from "./studySchedule";
import type { SchedulePeriod, StudyTeacher, TimetableEntry } from "./studyTypes";

type Card = Pick<StaffLeaveCard, "id" | "personId" | "from" | "to" | "kind" | "startTime" | "endTime">;
const hour = (value: string) => value.replace(":", "\u00a0h\u00a0");

/**
 * « À savoir » (réponse 3 de Pacifique) : congés et absences d'une seule date, à partir de la date de départ. On prévient, on ne bloque
 * jamais, et le motif n'est jamais écrit. Seulement si un cours du nouvel horaire tombe pendant cette absence.
 */
export function leaveNotes({ leaves, teachers, entries, periods, from }: { leaves: readonly Card[] | undefined; teachers: readonly StudyTeacher[]; entries: readonly TimetableEntry[]; periods: readonly SchedulePeriod[]; from: string }): { id: string; text: string }[] {
  const hours = new Map(periods.map((item) => [item.id, item]));
  return [...(leaves ?? [])].filter((card) => !card.to || card.to >= from).sort((left, right) => left.from.localeCompare(right.from) || left.id.localeCompare(right.id)).flatMap((card) => {
    const teacher = teachers.find((item) => item.userId === card.personId);
    const own = teacher ? entries.filter((item) => item.teacherId === teacher.id) : [];
    const start = card.from > from ? card.from : from;
    // Une semaine suffit pour voir tous les jours de cours concernés.
    const touched = Array.from({ length: 7 }, (_, index) => addDays(start, index)).some((date) => (!card.to || date <= card.to)
      && own.some((entry) => STUDY_DAYS[new Date(`${date}T12:00:00Z`).getUTCDay() - 1] === entry.dayOfWeek && teacherAway([card], card.personId, date, hours.get(entry.periodId))));
    if (!teacher || !touched) return [];
    if (card.kind === "unavailability") return [{ id: card.id, text: `${teacher.fullName} est indisponible le ${shortDay(card.from)}${card.startTime && card.endTime ? `, de ${hour(card.startTime)} à ${hour(card.endTime)}` : ""}. Ses cours gardent leur place. L’horaire publié écrira «\u00a0Enseignant indisponible\u00a0» ce jour-là.` }];
    return [{ id: card.id, text: `${teacher.fullName} est en congé ${card.to === card.from ? `le ${shortDay(card.from)}` : card.to ? `du ${shortDay(card.from)} au ${shortDay(card.to)}` : `à partir du ${shortDay(card.from)}, sans date de fin`}. Ses cours gardent leur place. L’horaire publié écrira «\u00a0Enseignant en congé\u00a0» ${card.to === card.from ? "ce jour-là" : "ces jours-là"}.` }];
  });
}
