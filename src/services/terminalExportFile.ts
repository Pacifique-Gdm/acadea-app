// Fichier « Exporter pour le terminal » (HikVision iVMS-4200) : fabriqué sur l'appareil, jamais gardé sur le serveur.
// Même outil que le modèle Excel de l'import des élèves (fflate). Toutes les cases sont du texte (jamais un nombre).
import { buildXlsx, downloadXlsx } from "./studentExcelFile";
import { TERMINAL_HEADERS, TERMINAL_HEADER_ROW, TERMINAL_SHEET_NAME, terminalSheetRows, type TerminalRow } from "../utils/terminalExport";

const WIDTHS = [16, 38, 34, 9, 12, 12, 14, 14, 12, 10, 10];

export function terminalExportBytes(rows: readonly TerminalRow[]) {
  return buildXlsx([{ name: TERMINAL_SHEET_NAME, rows: terminalSheetRows(rows), widths: WIDTHS, headerRow: TERMINAL_HEADER_ROW - 1, textColumns: TERMINAL_HEADERS.map((_, index) => index) }]);
}

/** Nom du fichier : « terminal-<choix>-AAAA-MM-JJ.xlsx », sans accents ni caractères gênants. */
export function terminalExportFileName(choiceLabel: string, date = new Date()) {
  const slug = choiceLabel.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "export";
  const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  return `terminal-${slug}-${day}.xlsx`;
}

export function downloadTerminalExport(rows: readonly TerminalRow[], choiceLabel: string) {
  downloadXlsx(terminalExportBytes(rows), terminalExportFileName(choiceLabel));
}
