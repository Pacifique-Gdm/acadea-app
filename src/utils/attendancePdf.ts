// Les deux fiches de présence en PDF (demande de Pacifique, 22/12/2026, lot « Directeur de discipline ») :
// « Fiche de présence du personnel » et « Fiche hebdomadaire de présence ».
// Fichier propre à ces deux fiches : la fonction commune des tableaux (pdfTable, src/utils/pdf.ts) n'est pas touchée,
// le style plus lisible (lignes visibles, colonne N° au minimum, en-tête compact) est ajouté ici, seulement pour elles.
import type { AttendanceRecord, AttendanceStatus, Student } from "../types";
import { sexLabel } from "./sexLabel";
import { departuresText, type EarlyDeparture } from "../../api/_lib/earlyDeparture.js";
import type { BiometricPassageRow, StaffPresenceState } from "../services/provisioning";
import { dayArrival, outcomeLabel, personFunction, type DaySheetRow } from "../modules/biometrics/presenceDesk";
import { hourText } from "./schoolTime.js";
import { escapePdfHtml, pdfInfoGrid, pdfSection, pdfTable } from "./pdf";

export const PRESENCE_PDF_CLASS = "presence-pdf";

// Rouge (demande de Pacifique, 22/12/2026) : arrivée en retard (lettre R gardée pour le noir et blanc), « Absent »
// et « En retard ». Le texte reste du vrai texte : deux caractères invisibles entourent la partie rouge dans la case,
// puis deviennent une balise après la fabrication du tableau (pdfTable n'est pas touché).
const RED_OPEN = "\uE000";
const RED_CLOSE = "\uE001";
export const redText = (text: string) => `${RED_OPEN}${text}${RED_CLOSE}`;
export const RED_CLASS = "presence-pdf-rouge";
/** Départ anticipé (26/12/2026) : sur sa propre ligne sous l'arrivée, avec retour à la ligne permis dans la colonne d'un jour. */
const LEFT_OPEN = "\uE002";
const LEFT_CLOSE = "\uE003";
export function applyRedText(html: string) {
  return html.replaceAll(RED_OPEN, `<span class="${RED_CLASS}">`).replaceAll(RED_CLOSE, "</span>")
    .replaceAll(LEFT_OPEN, `<span class="presence-pdf-depart">`).replaceAll(LEFT_CLOSE, "</span>");
}
/** Texte de la case sans les marques du rouge (pour les tests et la lecture). */
export const plainCellText = (text: string) => text.replace(/[\uE000-\uE003]/g, "");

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
  const label = `${outcomeLabel(row.state, row.person.gender)}${row.manual ? ` (manuelle : ${row.manual.reason})` : ""}`;
  // D8.4 (26/12/2026) : le départ s'ajoute à l'état, heure et motif.
  return `${row.state === "late" || row.state === "absent" ? redText(label) : label}${row.departures?.length ? ` · ${departuresText(row.departures, row.person.gender)}` : ""}`;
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

/** État d'un élève un jour donné, calculé par le serveur (règles définitives des présences, 25/12/2026). */
export type StudentDayState = StaffPresenceState["state"];

/** Pendant une pause de sa section, une absence ou un retard ne compte pas : l'élève venu quand même reste « Présent ». */
export function recordInPause(record: AttendanceRecord | undefined, state: StudentDayState | undefined) {
  if (!record || state !== "paused") return record;
  return record.status === "late" ? { ...record, status: "present" as const } : record.status === "present" ? record : undefined;
}

/** Règle unique (PDF de la semaine ET écran Présence) : texte d'un jour sans présence enregistrée ; « — » = jour à venir ou sans cours. */
export function emptyDayLabel(state: StudentDayState | undefined) {
  return state && ["absent", "to_verify", "not_arrived", "waiting", "unknown_hours", "not_counted", "paused"].includes(state) ? outcomeLabel(state) : "—";
}

/** Mot d'une présence enregistrée, accordé pour une fille : « Présente », « Absente », « Excusée » ; sexe inconnu : au masculin (26/12/2026). */
export const weekStatusLabel = (status: AttendanceStatus, gender?: string | null) => `${attendanceStatusLabels[status]}${gender === "F" && status !== "late" ? "e" : ""}`;

const redStatus = (status: AttendanceStatus, text: string) => status === "absent" || status === "late" ? redText(text) : text;

/**
 * Case d'un jour : l'heure d'arrivée seule (« 07 h 55 ») ; « 07 h 55 R » en rouge si l'arrivée est en retard. Un départ
 * anticipé s'ajoute à part (weeklyAttendancePdfSections, departuresOf). Une présence saisie à la main garde son libellé (Présent, Absent, Excusé…), avec « (M) ».
 * Sans passage lisible, le libellé de la présence enregistrée (rouge si Absent ou Retard). Sans rien du tout : l'état du
 * serveur (« Absent » en rouge seulement à l'heure du verdict), sinon « — ».
 */
export function weeklyCellText(saved: AttendanceRecord | undefined, passages: BiometricPassageRow[] | undefined, state?: StudentDayState, gender?: string | null) {
  const record = recordInPause(saved, state);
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
type WeeklyGroup<S> = { className: string; option: string; students: S[]; subclasses?: Map<string, string> };

export function weeklyAttendancePdfSections<S extends { id: string; sexe?: Student["sexe"] }>(options: {
  groups: WeeklyGroup<S>[];
  days: { key: string; label: string }[];
  /** État de l'élève ce jour-là, donné par le serveur. */
  stateOf?: (studentId: string, date: string) => StudentDayState | undefined;
  studentName: (student: S) => string;
  records: Map<string, AttendanceRecord>;
  passages: Map<string, BiometricPassageRow[]>;
  /** D8.3 (26/12/2026) : départs anticipés de l'élève ce jour-là, écrits sous son arrivée. */
  departuresOf?: (studentId: string, date: string) => readonly EarlyDeparture[] | undefined;
  legend?: string;
}) {
  const { groups, days, studentName, records, passages, stateOf, departuresOf, legend = weeklyLegend } = options;
  return groups.map((group, index) =>
    presenceSection(
      `${group.className}${group.option !== "—" ? ` - ${group.option}` : ""} · ${group.students.length} élève${group.students.length > 1 ? "s" : ""}`,
      [
        index === 0 ? presencePdfStyles : "",
        pdfTable(
          [
            { header: "N°", render: (_student: S, studentIndex: number) => studentIndex + 1, align: "center" as const },
            { header: "Nom et post-nom", render: (student: S) => studentName(student) },
            // 24/12/2026 (Pacifique) : « Sexe » à côté du nom, écrit comme dans la liste des élèves.
            { header: "Sexe", render: (student: S) => sexLabel(student.sexe) || "-", align: "center" as const },
            ...(group.subclasses ? [{ header: "Sous-classe", render: (student: S) => group.subclasses?.get(student.id) ?? "—", align: "center" as const }] : []),
            ...days.map((day) => ({
              header: day.label,
              render: (student: S) => {
                const left = departuresText(departuresOf?.(student.id, day.key), student.sexe);
                return `${weeklyCellText(records.get(passageKey(student.id, day.key)), passages.get(passageKey(student.id, day.key)), stateOf?.(student.id, day.key), student.sexe)}${left ? `${LEFT_OPEN}${left}${LEFT_CLOSE}` : ""}`;
              },
              align: "center" as const,
            })),
          ],
          group.students,
          "Aucun élève pour cette sélection.", { fitContent: true }),
        index === groups.length - 1 ? `<p class="presence-pdf-note">${legend}</p>` : "",
      ].map(applyRedText).join(""),
    ),
  );
}
