import type { School, SchoolYear } from "../../types";
import { escapePdfHtml, pdfSection, pdfTable, renderAcadPdfPreview } from "../../utils/pdf";
import { schedulePeriodLabel, studyDayLabel } from "./studySchedule";
import { scheduleClassPresentation } from "./scheduleClassPresentation";
import { compareScheduleHours, type ScheduleHourRow } from "./hourPlanRows";
import type { PedagogicalAssignment, SchedulePeriod, StudyClass, StudyRoom, StudySubject, StudyTeacher, TimetableEntry } from "./studyTypes";

export const pdfHourClass = (kind: string | undefined) => kind === "blocked" ? "pdf-heure-bloquee" : kind === "free" ? "pdf-heure-libre" : "";

export async function exportFilteredStudySchedulePdf(input: { school: School; year: SchoolYear; entries: TimetableEntry[]; teachers: StudyTeacher[]; classes: StudyClass[]; assignments: PedagogicalAssignment[]; subjects: StudySubject[]; periods: SchedulePeriod[]; rooms: StudyRoom[]; filterLabel: string; /** Heures réservées et libres de cet horaire ; absent ou vide : PDF inchangé. */ hourRows?: ScheduleHourRow[] }) {
  const label = <T extends { id: string }>(items: T[], id: string, field: keyof T) => String(items.find((item) => item.id === id)?.[field] ?? "—");
  const startOf = new Map(input.periods.map((item) => [item.id, item.startTime]));
  const rows: Array<{ entry?: TimetableEntry; hour?: ScheduleHourRow }> = [...input.entries.map((entry) => ({ entry })), ...(input.hourRows ?? []).map((hour) => ({ hour }))];
  const when = (row: typeof rows[number]) => ({ dayOfWeek: row.hour?.dayOfWeek ?? row.entry!.dayOfWeek, startTime: row.hour?.startTime ?? startOf.get(row.entry!.periodId) });
  if (input.hourRows?.length) rows.sort((left, right) => compareScheduleHours(when(left), when(right)));
  const course = (render: (item: TimetableEntry) => string, special: (hour: ScheduleHourRow) => string) => (row: typeof rows[number]) => row.hour ? special(row.hour) : render(row.entry!);
  // Largeurs fixées seulement avec des heures réservées ou libres : leurs noms longs couperaient « Enseignant ».
  const width = (weight: number) => input.hourRows?.length ? { weight } : {};
  const table = pdfTable<typeof rows[number]>([
    { header: "Jour", ...width(11), render: course((item) => studyDayLabel(item.dayOfWeek), (hour) => studyDayLabel(hour.dayOfWeek)) },
    { header: "Classe", ...width(18), render: course((item) => {
      const assignment = input.assignments.find((candidate) => candidate.id === item.assignmentId);
      const { name, scope } = scheduleClassPresentation(item, assignment, input.classes, input.school.schoolOptions);
      return scope ? `${name} — ${scope}` : name;
    }, (hour) => hour.classLabel) },
    { header: "Enseignant", ...width(17), render: course((item) => label(input.teachers, item.teacherId, "fullName"), () => "—") },
    { header: "Cours", ...width(23), render: course((item) => label(input.subjects, item.subjectId, "name"), (hour) => hour.kind === "blocked" ? `${hour.label} (heure réservée)` : hour.label) },
    { header: "Période", ...width(22), render: course((item) => schedulePeriodLabel(item.periodId, input.periods), (hour) => hour.periodLabel) },
    { header: "Salle", ...width(9), render: course((item) => item.roomId ? label(input.rooms, item.roomId, "name") : "—", () => "—") },
  ], rows, "Aucun créneau pour ce filtre.", { rowClass: (row) => row.hour ? pdfHourClass(row.hour.kind) : "" });
  await renderAcadPdfPreview({ vectorText: true, filename: `horaire-${input.year.name}.pdf`, title: "Horaire", school: input.school, year: input.year, subtitle: input.filterLabel, sections: [pdfSection("Horaire filtré", `<p><strong>Filtre :</strong> ${escapePdfHtml(input.filterLabel)}</p>${table}`)] });
}
