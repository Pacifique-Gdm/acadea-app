// Les deux fiches de présence en PDF (demande de Pacifique, 22/12/2026, lot « Directeur de discipline ») :
// « Fiche de présence du personnel » et « Fiche hebdomadaire de présence ».
// Fichier propre à ces deux fiches : la fonction commune des tableaux (pdfTable, src/utils/pdf.ts) n'est pas touchée,
// le style plus lisible (lignes visibles, colonne N° au minimum, en-tête compact) est ajouté ici, seulement pour elles.
import type { AttendanceRecord, AttendanceStatus } from "../types";
import type { BiometricPassageRow } from "../services/provisioning";
import { arrivalDeparture, arrivalDepartureText, outcomeLabel, personFunction, type DaySheetRow } from "../modules/biometrics/presenceDesk";
import { hourText } from "./schoolTime.js";
import { pdfInfoGrid, pdfSection, pdfTable } from "./pdf";

export const PRESENCE_PDF_CLASS = "presence-pdf";

/** Lignes bien visibles : bordures et fond des lignes paires plus foncés ; colonne N° réduite au minimum. */
export const presencePdfStyles = `<style>
  .acadea-pdf .presence-pdf table { margin-top: 4px; }
  .acadea-pdf .presence-pdf th { border: 1px solid #334155; padding: 4px 5px; }
  .acadea-pdf .presence-pdf td { border: 1px solid #94a3b8; padding: 4px 5px; color: #0f172a; }
  .acadea-pdf .presence-pdf tbody tr:nth-child(even) td { background: #e2e8f0; }
  .acadea-pdf .presence-pdf th:first-child, .acadea-pdf .presence-pdf td:first-child { width: 1%; padding-left: 3px; padding-right: 3px; white-space: nowrap; }
  .acadea-pdf .presence-pdf td.align-center, .acadea-pdf .presence-pdf td.align-center * { white-space: nowrap; }
  .acadea-pdf .presence-pdf .info-grid { gap: 6px; margin: 2px 0 4px; }
  .acadea-pdf .presence-pdf .info-box { min-height: 0; padding: 5px 8px; }
  .acadea-pdf .presence-pdf .presence-pdf-note { margin: 3px 0 0; color: #334155; font-size: 9.5px; }
  .acadea-pdf .presence-pdf.pdf-section { margin-bottom: 10px; }
  .acadea-pdf .presence-pdf.pdf-section h2 { margin-bottom: 4px; }
</style>`;

// ---------------------------------------------------------------------------
// Fiche de présence du personnel (point C).
// ---------------------------------------------------------------------------
export const staffPdfHeaders = ["N°", "Nom", "Fonction", "Numéro terminal", "Arrivée", "Départ", "Statut"] as const;

export function staffAttendancePdfSection(tiles: { label: string; value: number | string }[], rows: DaySheetRow[]) {
  return pdfSection("Liste du jour", [
    presencePdfStyles,
    pdfInfoGrid(tiles.map((tile) => ({ label: tile.label, value: String(tile.value) }))),
    pdfTable([
      { header: "N°", render: (_row: DaySheetRow, index) => index + 1, align: "center" },
      { header: "Nom", render: (row: DaySheetRow) => row.person.name },
      { header: "Fonction", render: (row: DaySheetRow) => personFunction(row.person) },
      { header: "Numéro terminal", render: (row: DaySheetRow) => row.person.terminalNumber ?? "—" },
      { header: "Arrivée", render: (row: DaySheetRow) => row.time ? `${hourText(row.time)}${row.state === "to_check" ? "\u00a0?" : ""}` : "—", align: "center" },
      { header: "Départ", render: (row: DaySheetRow) => row.departure ? hourText(row.departure) : "—", align: "center" },
      { header: "Statut", render: (row: DaySheetRow) => outcomeLabel(row.state, row.person.gender) },
    ], rows, "Aucun membre du personnel pour cette sélection.", { fitContent: true }),
  ].join(""), { className: PRESENCE_PDF_CLASS });
}

// ---------------------------------------------------------------------------
// Fiche hebdomadaire de présence des élèves (point D).
// ---------------------------------------------------------------------------
export const attendanceStatusLabels: Record<AttendanceStatus, string> = {
  present: "Présent",
  absent: "Absent",
  late: "Retard",
  excused: "Excusé",
};

export const passageKey = (studentId: string, date: string) => `${studentId}__${date}`;

/** Passages des élèves regroupés par élève et par jour. */
export function groupStudentPassages(passages: BiometricPassageRow[]) {
  const grouped = new Map<string, BiometricPassageRow[]>();
  for (const passage of passages) {
    if (passage.personType !== "student" || !passage.personId) continue;
    const key = passageKey(passage.personId, passage.localDate);
    grouped.set(key, [...(grouped.get(key) ?? []), passage]);
  }
  return grouped;
}

/**
 * Case d'un jour : « 07 h 55 / 15 h 30 » (arrivée / départ) ; « 07 h 55 R / 15 h 30 » si l'arrivée est en retard ;
 * « 07 h 55 / — » sans départ. Une présence saisie à la main garde son libellé (Présent, Absent, Excusé…), avec « (M) ».
 * Sans passage lisible, le libellé de la présence enregistrée ; sinon « — ».
 */
export function weeklyCellText(record: AttendanceRecord | undefined, passages: BiometricPassageRow[] | undefined) {
  if (record && record.source === "manual") return `${attendanceStatusLabels[record.status]} (M)`;
  const { arrival, departure } = arrivalDeparture(passages ?? []);
  if (arrival) {
    const text = arrivalDepartureText(arrival.time, departure?.time ?? null);
    return arrival.state === "late" ? text.replace(" / ", "\u00a0R / ") : text;
  }
  return record ? attendanceStatusLabels[record.status] : "—";
}

export const weeklyLegend = "Chaque jour : arrivée / départ. R = arrivée en retard ; « — » = aucun départ ; (M) = présence saisie à la main.";

type WeeklyGroup<S> = { className: string; option: string; students: S[] };

export function weeklyAttendancePdfSections<S extends { id: string }>(options: {
  groups: WeeklyGroup<S>[];
  days: { key: string; label: string }[];
  studentName: (student: S) => string;
  records: Map<string, AttendanceRecord>;
  passages: Map<string, BiometricPassageRow[]>;
}) {
  const { groups, days, studentName, records, passages } = options;
  return groups.map((group, index) =>
    pdfSection(
      `${group.className}${group.option !== "—" ? ` - ${group.option}` : ""} · ${group.students.length} élève${group.students.length > 1 ? "s" : ""}`,
      [
        index === 0 ? presencePdfStyles : "",
        pdfTable(
          [
            { header: "N°", render: (_student: S, studentIndex: number) => studentIndex + 1, align: "center" as const },
            { header: "Nom et post-nom", render: (student: S) => studentName(student) },
            ...days.map((day) => ({
              header: day.label,
              render: (student: S) => weeklyCellText(records.get(passageKey(student.id, day.key)), passages.get(passageKey(student.id, day.key))),
              align: "center" as const,
            })),
          ],
          group.students,
          "Aucun élève pour cette sélection.", { fitContent: true }),
        index === groups.length - 1 ? `<p class="presence-pdf-note">${weeklyLegend}</p>` : "",
      ].join(""),
      { className: PRESENCE_PDF_CLASS },
    ),
  );
}
