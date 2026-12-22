import type { School, SchoolYear } from "../../types";
import { pdfSection, pdfTable, renderAcadPdfPreview } from "../../utils/pdf";
import { studyDayLabel } from "./studySchedule";
import { pdfHourClass } from "./studySchedulePdf";
import type { PublishedTimetableRow } from "./publishedTimetableService";

export type PublishedTimetableFilterType = "class" | "teacher" | "day";
export type PublishedTimetableFilters = { type: PublishedTimetableFilterType; value: string };
export const emptyPublishedTimetableFilters: PublishedTimetableFilters = { type: "class", value: "" };

type Choice = { value: string; label: string };
const classKey = (row: PublishedTimetableRow) => row.classLabel;
const teacherKey = (row: PublishedTimetableRow) => row.teacherDisplayName;
const isCourse = (row: PublishedTimetableRow) => !row.kind || row.kind === "course";
const concernsClass = (row: PublishedTimetableRow, label: string) => classKey(row) === label || Boolean(row.classLabels?.includes(label));
/** Une heure réservée concerne un enseignant s'il a cours dans une classe concernée ; une heure libre est celle d'une classe. */
function concernsTeacher(row: PublishedTimetableRow, teacher: string, rows: PublishedTimetableRow[]) {
  if (isCourse(row)) return teacherKey(row) === teacher;
  return row.kind === "blocked" && rows.some((item) => isCourse(item) && teacherKey(item) === teacher && item.classLabels?.some((label) => row.classLabels?.includes(label)));
}
const uniqueChoices = (choices: Choice[]) => [...new Map(choices.map((choice) => [choice.value, choice])).values()]
  .sort((a, b) => a.label.localeCompare(b.label, "fr"));

export function publishedTimetableChoices(rows: PublishedTimetableRow[]): Record<PublishedTimetableFilterType, Choice[]> {
  return {
    class: uniqueChoices(rows.filter((row) => row.kind !== "blocked").map((row) => ({ value: classKey(row), label: row.classLabel }))),
    teacher: uniqueChoices(rows.filter(isCourse).map((row) => ({ value: teacherKey(row), label: row.teacherDisplayName }))),
    day: [...new Set(rows.map((row) => row.dayOfWeek).filter((day) => day !== "unknown"))]
      .map((day) => ({ value: day, label: studyDayLabel(day as Exclude<PublishedTimetableRow["dayOfWeek"], "unknown">) })),
  };
}

export function filterPublishedTimetable(rows: PublishedTimetableRow[], filters: PublishedTimetableFilters) {
  const choices = publishedTimetableChoices(rows);
  const type: PublishedTimetableFilterType = ["class", "teacher", "day"].includes(filters.type) ? filters.type : "class";
  const value = choices[type].some((choice) => choice.value === filters.value) ? filters.value : "";
  return {
    filters: { type, value },
    rows: rows.filter((row) => !value || (type === "class" ? concernsClass(row, value) : type === "teacher" ? concernsTeacher(row, value, rows) : row.dayOfWeek === value)),
    choices,
  };
}

export function publishedTimetableFilterLabel(filters: PublishedTimetableFilters, rows: PublishedTimetableRow[]) {
  if (!filters.value) return "Tous les cours";
  const selected = publishedTimetableChoices(rows)[filters.type]?.find((choice) => choice.value === filters.value);
  const prefix = { class: "Classe", teacher: "Enseignant", day: "Jour" }[filters.type];
  return selected ? `${prefix} : ${selected.label}` : "Tous les cours";
}

export async function exportPublishedTimetablePdf(input: { school: School; year: SchoolYear; rows: PublishedTimetableRow[]; filters: PublishedTimetableFilters }) {
  const table = pdfTable<PublishedTimetableRow>([
    { header: "Jour", render: (row) => row.dayOfWeek === "unknown" ? "Jour indisponible" : studyDayLabel(row.dayOfWeek) },
    { header: "Période", render: (row) => row.periodLabel },
    { header: "Classe", render: (row) => row.classLabel },
    { header: "Cours", render: (row) => row.kind === "blocked" ? `${row.subjectLabel} (heure réservée)` : row.subjectLabel },
    { header: "Enseignant", render: (row) => row.teacherDisplayName || "—" },
  ], input.rows, "Aucun cours pour ces filtres.", { rowClass: (row) => pdfHourClass(row.kind) });
  await renderAcadPdfPreview({ vectorText: true, filename: `horaire-publie-${input.year.name}.pdf`, title: "Horaire publié", school: input.school,
    year: input.year, subtitle: publishedTimetableFilterLabel(input.filters, input.rows), sections: [pdfSection("Cours filtrés", table)], orientation: "landscape" });
}
