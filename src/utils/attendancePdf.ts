// Les deux fiches de présence en PDF (demande de Pacifique, 22/12/2026, lot « Directeur de discipline ») :
// « Fiche de présence du personnel » et « Fiche hebdomadaire de présence ».
// Fichier propre à ces deux fiches : la fonction commune des tableaux (pdfTable, src/utils/pdf.ts) n'est pas touchée,
// le style plus lisible (lignes visibles, colonne N° au minimum, en-tête compact) est ajouté ici, seulement pour elles.
import type { AttendanceRecord, AttendanceStatus, Student } from "../types";
import { sexLabel } from "./sexLabel";
import { departuresText, type EarlyDeparture } from "../../api/_lib/earlyDeparture.js";
import type { BiometricPassageRow, StudentDayState } from "../services/provisioning";
import { dayArrival, outcomeLabel, personFunction, type DaySheetRow } from "../modules/biometrics/presenceDesk";
import { hourText } from "./schoolTime.js";
import { escapePdfHtml, pdfInfoGrid, pdfSection, pdfTable, type PdfTableColumn } from "./pdf";

export const PRESENCE_PDF_CLASS = "presence-pdf";

// Rouge (demande de Pacifique, 22/12/2026) : arrivée en retard (lettre R gardée pour le noir et blanc), « Absent »
// et « En retard ». Le texte reste du vrai texte : deux caractères invisibles entourent la partie rouge dans la case,
// puis deviennent une balise après la fabrication du tableau (pdfTable n'est pas touché).
const RED_OPEN = "\uE000";
const RED_CLOSE = "\uE001";
// Totaux en gras : même moyen que le rouge.
const BOLD_OPEN = "\uE002";
const BOLD_CLOSE = "\uE003";
/**
 * Règle de Pacifique (30/12/2026) : le motif d'une absence ou d'un départ anticipé n'est jamais dans un PDF ; il reste à l'écran.
 * Seule l'heure est acceptée ici : le motif n'arrive même pas jusqu'au texte du PDF.
 */
export type PdfDeparture = Pick<EarlyDeparture, "time">;
const departurePdfText = (departures: readonly PdfDeparture[] | null | undefined) => departuresText((departures ?? []).map(({ time }) => ({ time, reason: null })));
/** Repère des lignes de totaux du PDF. */
export const TOTAL_CLASS = "presence-pdf-total";
export const redText = (text: string) => `${RED_OPEN}${text}${RED_CLOSE}`;
export const RED_CLASS = "presence-pdf-rouge";
/** Départ anticipé (26/12/2026) : sur sa propre ligne sous l'arrivée, avec retour à la ligne permis dans la colonne d'un jour. */
const LEFT_OPEN = "\uE004";
const LEFT_CLOSE = "\uE005";
export function applyRedText(html: string) {
  return html.replaceAll(RED_OPEN, `<span class="${RED_CLASS}">`).replaceAll(RED_CLOSE, "</span>")
    .replaceAll(LEFT_OPEN, `<span class="presence-pdf-depart">`).replaceAll(LEFT_CLOSE, "</span>")
    .replaceAll(BOLD_OPEN, `<strong class="${TOTAL_CLASS}">`).replaceAll(BOLD_CLOSE, "</strong>");
}
/** Texte de la case sans les marques du rouge (pour les tests et la lecture). */
export const plainCellText = (text: string) => text.replace(/[\uE000-\uE005]/g, "");

/**
 * Titre de classe jamais seul en bas d'une page : le cadre du titre réserve, sans rien décaler, la place de
 * l'en-tête du tableau et de sa première ligne. S'il ne tient pas en entier sur la page, la mise en page commune
 * (cadres « pdf-keep-together ») le passe à la page suivante, avec son tableau.
 */
export const TITLE_KEEP_WITH_TABLE_PX = 84;
function presenceSection(title: string, bodyHtml: string) {
  return `
    <section class="pdf-section ${PRESENCE_PDF_CLASS}">
      <div class="pdf-keep-together presence-pdf-title" style="padding-bottom:${TITLE_KEEP_WITH_TABLE_PX}px;margin-bottom:-${TITLE_KEEP_WITH_TABLE_PX}px"><h2>${escapePdfHtml(title)}</h2></div>
      ${bodyHtml}
    </section>
  `;
}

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
  .acadea-pdf .presence-pdf td .cell-inner:has(.presence-pdf-depart) { flex-direction: column; justify-content: center; }
  .acadea-pdf .presence-pdf td .presence-pdf-depart { display: block; white-space: normal; font-size: 0.9em; }
  .acadea-pdf .presence-pdf .presence-pdf-rouge { color: #b91c1c; font-weight: 700; }
</style>`;

// ---------------------------------------------------------------------------
// Fiche de présence du personnel (point C).
// ---------------------------------------------------------------------------
export const staffPdfHeaders = ["N°", "Nom", "Fonction", "Numéro terminal", "Arrivée", "Statut"] as const;

export function staffAttendancePdfSection(tiles: { label: string; value: number | string }[], rows: DaySheetRow[]) {
  return pdfSection("Liste du jour", [
    presencePdfStyles,
    pdfInfoGrid(tiles.map((tile) => ({ label: tile.label, value: String(tile.value) }))),
    pdfTable([
      { header: "N°", render: (_row: DaySheetRow, index) => index + 1, align: "center" },
      { header: "Nom", render: (row: DaySheetRow) => row.person.name },
      { header: "Fonction", render: (row: DaySheetRow) => personFunction(row.person) },
      { header: "Numéro terminal", render: (row: DaySheetRow) => row.person.terminalNumber ?? "—" },
      { header: "Arrivée", render: (row: DaySheetRow) => staffArrivalText(row), align: "center" },
      { header: "Statut", render: (row: DaySheetRow) => staffStatusText(row) },
    ], rows, "Aucun membre du personnel pour cette sélection.", { fitContent: true }),
    `<p class="presence-pdf-note">${staffLegend}</p>`,
  ].map(applyRedText).join(""), { className: PRESENCE_PDF_CLASS });
}

export const staffLegend = "Arrivée en rouge avec R = arrivée en retard ; « ? » = heure à vérifier ; « — » = aucun passage. Une présence manuelle n'a ni heure ni retard.";

/** Arrivée : « 07 h 48 R » en rouge si en retard ; « 07 h 12 ? » si l'heure est à vérifier. */
export function staffArrivalText(row: Pick<DaySheetRow, "time" | "state">) {
  if (!row.time) return "—";
  if (row.state === "late") return redText(`${hourText(row.time)}\u00a0R`);
  return `${hourText(row.time)}${row.state === "to_check" ? "\u00a0?" : ""}`;
}

/** Statut : « En retard » et « Absent(e) » en rouge. */
export function staffStatusText(row: Pick<DaySheetRow, "state" | "person" | "manual" | "departures">) {
  // « Présent » noté à la main garde sa raison (oubli de pointer) ; « Absent » noté à la main : jamais son motif.
  const label = `${outcomeLabel(row.state, row.person.gender)}${row.manual ? (row.state === "absent" ? " (manuelle)" : ` (manuelle : ${row.manual.reason})`) : ""}`;
  // D8.4 (26/12/2026) : le départ s'ajoute à l'état, l'heure seulement.
  return `${row.state === "late" || row.state === "absent" ? redText(label) : label}${row.departures?.length ? ` · ${departurePdfText(row.departures)}` : ""}`;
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

export type { StudentDayState };

/** Pendant une pause de sa section, une absence ou un retard ne compte pas : l'élève venu quand même reste « Présent ». */
export function recordInPause(record: AttendanceRecord | undefined, state: StudentDayState | undefined) {
  if (!record || state !== "paused") return record;
  return record.status === "late" ? { ...record, status: "present" as const } : record.status === "present" ? record : undefined;
}

/** Règle unique (PDF de la semaine ET écran Présence) : texte d'un jour sans présence enregistrée ; « — » = jour à venir ou sans cours. */
export function emptyDayLabel(state: StudentDayState | undefined) {
  return state && ["absent", "to_verify", "not_arrived", "waiting", "unknown_hours", "not_counted", "paused", "justified"].includes(state) ? outcomeLabel(state) : "—";
}

/** Mot d'une présence enregistrée, accordé pour une fille : « Présente », « Absente », « Excusée » ; sexe inconnu : au masculin (26/12/2026). */
export const weekStatusLabel = (status: AttendanceStatus, gender?: string | null) => `${attendanceStatusLabels[status]}${gender === "F" && status !== "late" ? "e" : ""}`;

/** Absence validée par l'école (29/12/2026) : elle remplace « Absent(e) », même noté à la main, jamais une présence. Le motif n'est pas connu ici. */
export const isJustified = (record: AttendanceRecord | undefined, state: StudentDayState | undefined) => state === "justified" && (!record || record.status === "absent");

export type DayTotals = { present: number; absent: number; justified: number };
export const JUSTIFIED_NOTE = "Une absence justifiée est comptée à part : elle n'est ni une absence, ni une sanction.";
export const TOTAL_ROWS: { key: keyof DayTotals; label: string }[] = [{ key: "present", label: "Présences" }, { key: "absent", label: "Absences" }, { key: "justified", label: "Absences justifiées" }];
/** Totaux d'une classe, jour par jour, d'après ce qui est affiché. « Excusé » compte avec les absences justifiées ; null = rien ce jour-là. */
export function dayTotals(students: { id: string }[], day: string, recordOf: (id: string, day: string) => AttendanceRecord | undefined, stateOf?: (id: string, day: string) => StudentDayState | undefined): DayTotals | null {
  const totals: DayTotals = { present: 0, absent: 0, justified: 0 };
  for (const { id } of students) {
    const state = stateOf?.(id, day), record = recordInPause(recordOf(id, day), state);
    if (isJustified(record, state) || record?.status === "excused") totals.justified += 1;
    else if (record ? record.status === "absent" : state === "absent") totals.absent += 1;
    else if (record) totals.present += 1;
  }
  return totals.present + totals.absent + totals.justified ? totals : null;
}
export const weekTotals = (days: (DayTotals | null)[]) => days.reduce<DayTotals>((sum, day) => ({ present: sum.present + (day?.present ?? 0), absent: sum.absent + (day?.absent ?? 0), justified: sum.justified + (day?.justified ?? 0) }), { present: 0, absent: 0, justified: 0 });

const redStatus = (status: AttendanceStatus, text: string) => status === "absent" || status === "late" ? redText(text) : text;

/**
 * Case d'un jour : l'heure d'arrivée seule (« 07 h 55 ») ; « 07 h 55 R » en rouge si l'arrivée est en retard. Un départ
 * anticipé s'ajoute à part (weeklyAttendancePdfSections, departuresOf). Une présence saisie à la main garde son libellé (Présent, Absent, Excusé…), avec « (M) ».
 * Sans passage lisible, le libellé de la présence enregistrée (rouge si Absent ou Retard). Sans rien du tout : l'état du
 * serveur (« Absent » en rouge seulement à l'heure du verdict), sinon « — ».
 */
export function weeklyCellText(saved: AttendanceRecord | undefined, passages: BiometricPassageRow[] | undefined, state?: StudentDayState, gender?: string | null) {
  const record = recordInPause(saved, state);
  if (isJustified(record, state)) return outcomeLabel("justified");
  if (record && record.source === "manual") return redStatus(record.status, `${weekStatusLabel(record.status, gender)} (M)`);
  const arrival = dayArrival(passages ?? []);
  if (arrival) return arrival.state === "late" && state !== "paused" ? redText(`${hourText(arrival.time)}\u00a0R`) : hourText(arrival.time);
  if (record) return redStatus(record.status, weekStatusLabel(record.status, gender));
  return state === "absent" ? redText(outcomeLabel("absent", gender)) : emptyDayLabel(state);
}

export const weeklyLegend = "Chaque jour : heure d'arrivée. En rouge avec R = arrivée en retard ; « Absent » en rouge = ni passage ni présence manuelle 40 minutes avant la fin des cours ; « En attente » = données du terminal attendues ; « À vérifier » = terminal en panne ou sans passage, présence manuelle à faire ; « — » = jour à venir ou sans cours ; (M) = présence saisie à la main.";

/** 24/12/2026 : semaine sans aucun jour où les absences comptent (école sans terminal connecté, ou avant le premier envoi). */
export const weeklyLegendWithoutAbsence = "« Retard » en rouge ; « — » = aucune présence enregistrée ; (M) = présence saisie à la main.";

/** subclasses : sous-classe de chaque élève, seulement si la carte en mélange (mixedSubclassLabels). */
type TotalRow = { total: keyof DayTotals; label: string };
type WeeklyGroup<S> = { className: string; option: string; students: S[]; subclasses?: Map<string, string> };

export function weeklyAttendancePdfSections<S extends { id: string; sexe?: Student["sexe"] }>(options: {
  groups: WeeklyGroup<S>[];
  days: { key: string; label: string }[];
  /** État de l'élève ce jour-là, donné par le serveur. */
  stateOf?: (studentId: string, date: string) => StudentDayState | undefined;
  studentName: (student: S) => string;
  records: Map<string, AttendanceRecord>;
  passages: Map<string, BiometricPassageRow[]>;
  /** D8.3 (26/12/2026) : départs anticipés de l'élève ce jour-là, écrits sous son arrivée, sans motif. */
  departuresOf?: (studentId: string, date: string) => readonly PdfDeparture[] | undefined;
  legend?: string;
}) {
  const { groups, days, studentName, records, passages, stateOf, departuresOf, legend = weeklyLegend } = options;
  const bold = (text: string | number) => `${BOLD_OPEN}${text}${BOLD_CLOSE}`;
  return groups.map((group, index) => {
    // Un passage lu au terminal compte comme une présence, même si sa fiche n'est pas encore écrite.
    const recordOf = (id: string, day: string) => records.get(passageKey(id, day)) ?? (dayArrival(passages.get(passageKey(id, day)) ?? []) ? { status: "present" } as AttendanceRecord : undefined);
    const totals = days.map((day) => dayTotals(group.students, day.key, recordOf, stateOf)), week = weekTotals(totals);
    const cell = <T,>(row: S | TotalRow, pupil: (student: S) => T, total: (row: TotalRow) => T) => ("total" in row ? total(row) : pupil(row));
    return presenceSection(
      `${group.className}${group.option !== "—" ? ` - ${group.option}` : ""} · ${group.students.length} élève${group.students.length > 1 ? "s" : ""}`,
      [
        index === 0 ? presencePdfStyles : "",
        pdfTable(
          [
            { header: "N°", render: (row: S | TotalRow, studentIndex: number) => cell<string | number>(row, () => studentIndex + 1, () => ""), align: "center" as const },
            { header: "Nom et post-nom", render: (row: S | TotalRow) => cell(row, studentName, ({ label }) => bold(label)) },
            // 24/12/2026 (Pacifique) : « Sexe » à côté du nom, écrit comme dans la liste des élèves.
            { header: "Sexe", render: (row: S | TotalRow) => cell(row, (student) => sexLabel(student.sexe) || "-", () => ""), align: "center" as const },
            ...(group.subclasses ? [{ header: "Sous-classe", render: (row: S | TotalRow) => cell(row, (student) => group.subclasses?.get(student.id) ?? "—", () => ""), align: "center" as const }] : []),
            ...days.map((day, dayIndex) => ({
              header: day.label,
              render: (row: S | TotalRow) => cell(row, (student) => {
                const left = departurePdfText(departuresOf?.(student.id, day.key));
                return `${weeklyCellText(records.get(passageKey(student.id, day.key)), passages.get(passageKey(student.id, day.key)), stateOf?.(student.id, day.key), student.sexe)}${left ? `${LEFT_OPEN}${left}${LEFT_CLOSE}` : ""}`;
              }, ({ total }) => bold(totals[dayIndex]?.[total] ?? "—")),
              align: "center" as const,
            })),
          ] as PdfTableColumn<S | TotalRow>[],
          group.students.length ? [...group.students, ...TOTAL_ROWS.map(({ key, label }) => ({ total: key, label }))] : [],
          "Aucun élève pour cette sélection.", { fitContent: true }),
        group.students.length ? `<p class="presence-pdf-note">Total de la semaine : présences ${week.present} · absences ${week.absent} · absences justifiées ${week.justified}.${index === groups.length - 1 ? ` ${JUSTIFIED_NOTE}` : ""}</p>` : "",
        index === groups.length - 1 ? `<p class="presence-pdf-note">${legend}</p>` : "",
      ].map(applyRedText).join(""),
    );
  });
}
