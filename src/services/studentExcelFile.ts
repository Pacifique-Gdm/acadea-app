// Lecture et fabrication des fichiers Excel (.xlsx) de l'import des élèves (variante B, 20/12/2026).
// Bibliothèque : fflate (compression zip seulement, sans dépendance). Le contenu Excel (XML) est lu et écrit ici,
// sans exécuter aucune formule ni macro du fichier : seules les valeurs des cases sont lues.
import { strFromU8, strToU8, unzip, zipSync } from "fflate";
import { CLASSES_SHEET_NAME, EXAMPLE_ROW_NAME, IMPORT_HEADERS, IMPORT_SHEET_NAME, type CellValue, type ImportRow, type PlacementChoice } from "../utils/studentExcelImport";

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_UNZIPPED_BYTES = 30 * 1024 * 1024;
const MAX_PART_BYTES = 25 * 1024 * 1024;
const MAX_RATIO = 200;
const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const MAX_ROWS = 2000;
const MAX_COLUMNS = 30;

// Lecture XML simple (sans DOMParser, pour marcher aussi dans les tests) : balises avec ou sans préfixe (« x:row »).
const P = "(?:[A-Za-z]\\w*:)?";
const decode = (value: string) => value.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, (_, entity: string) =>
  entity === "lt" ? "<" : entity === "gt" ? ">" : entity === "amp" ? "&" : entity === "quot" ? '"' : entity === "apos" ? "'"
    : String.fromCodePoint(entity.startsWith("#x") ? parseInt(entity.slice(2), 16) : Number(entity.slice(1))));
const attributes = (raw: string) => Object.fromEntries([...raw.matchAll(/([\w:]+)="([^"]*)"/g)].map((match) => [match[1], decode(match[2])]));
const elements = (xml: string, tag: string) => [...xml.matchAll(new RegExp(`<${P}${tag}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${P}${tag}>)`, "g"))]
  .map((match) => ({ attrs: attributes(match[1] ?? ""), body: match[2] ?? "" }));
const textOf = (xml: string) => elements(xml, "t").map((item) => decode(item.body)).join("");

/** Colonne « C » de « C12 » → 2 (à partir de 0). */
function columnIndex(reference: string) {
  const letters = /^[A-Z]+/.exec(reference)?.[0] ?? "A";
  return [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;
}

const WANTED = /^(xl\/workbook\.xml|xl\/_rels\/workbook\.xml\.rels|xl\/sharedStrings\.xml|xl\/worksheets\/[^/]+\.xml)$/;
const plainName = (value: string) => value.normalize("NFC").trim();

/** Message unique (en français) pour tout fichier trop gros, abîmé ou piégé. */
export const UNREADABLE_FILE_MESSAGE = "Fichier illisible : ouvrez-le dans Excel, Google Sheets ou LibreOffice, enregistrez-le en .xlsx, puis réessayez.";
export const TOO_BIG_MESSAGE = "Fichier trop gros : 2 Mo au plus, 500 élèves au plus par fichier.";

class TooBig extends Error {}
/** Problème du fichier expliqué à l'école (message en français montré tel quel). */
export class ImportFileError extends Error {}

/** Décompression hors du fil principal (fflate utilise un « worker » quand il le peut) : le téléphone ne se fige pas.
 * Archive qui « gonfle » (taille annoncée énorme, ou rapport de compression anormal) : refusée AVANT de décompresser. */
function unzipXlsx(bytes: Uint8Array): Promise<Record<string, Uint8Array>> {
  return new Promise((resolve, reject) => {
    let total = 0;
    try {
      unzip(bytes, { filter: (file) => {
        if (!WANTED.test(file.name)) return false;
        total += file.originalSize;
        if (file.originalSize > MAX_PART_BYTES || total > MAX_UNZIPPED_BYTES
          || (file.originalSize > 1024 * 1024 && file.originalSize > file.size * MAX_RATIO)) throw new TooBig();
        return true;
      } }, (error, files) => {
        if (error || !files) { reject(error ?? new Error("zip")); return; }
        // Contrôle après coup : les tailles réelles, pas seulement celles annoncées.
        if (Object.values(files).reduce((sum, file) => sum + file.length, 0) > MAX_UNZIPPED_BYTES) { reject(new TooBig()); return; }
        resolve(files);
      });
    } catch (cause) { reject(cause); }
  });
}

export type XlsxRows = { rows: CellValue[][]; date1904: boolean };

/** Lit un .xlsx : lignes de la feuille « Élèves » (ou de la première feuille), et le calendrier des dates (1900 ou 1904, Mac). */
export async function readXlsxBytes(bytes: Uint8Array, sheetName: string = IMPORT_SHEET_NAME): Promise<XlsxRows> {
  const files = await unzipXlsx(bytes);
  const read = (path: string) => (files[path] ? strFromU8(files[path]) : "");
  const workbookXml = read("xl/workbook.xml");
  const date1904 = elements(workbookXml, "workbookPr").some((item) => ["1", "true"].includes(item.attrs.date1904 ?? ""));
  const sheets = elements(workbookXml, "sheet");
  // Feuille « Élèves » où qu'elle soit ; sinon la seule feuille visible. Plusieurs feuilles et aucune « Élèves » : refus clair
  // (jamais une autre feuille lue à sa place en silence).
  const visible = sheets.filter((sheet) => !["hidden", "veryHidden"].includes(sheet.attrs.state ?? ""));
  const chosen = sheets.find((sheet) => plainName(sheet.attrs.name ?? "") === plainName(sheetName)) ?? (visible.length === 1 ? visible[0] : undefined);
  if (!chosen && visible.length > 1) throw new ImportFileError(`Le fichier a plusieurs feuilles (${visible.map((sheet) => `« ${plainName(sheet.attrs.name ?? "")} »`).join(", ")}) et aucune ne s'appelle « ${sheetName} » : renommez la feuille des élèves « ${sheetName} », puis réessayez.`);
  if (!chosen) throw new Error("feuille");
  const relationId = chosen.attrs["r:id"] ?? Object.entries(chosen.attrs).find(([key]) => key.endsWith(":id"))?.[1] ?? "";
  const relation = elements(read("xl/_rels/workbook.xml.rels"), "Relationship").find((item) => item.attrs.Id === relationId);
  const target = (relation?.attrs.Target ?? "").replace(/^\/?xl\//, "").replace(/^\//, "");
  const sheetXml = read(`xl/${target}`);
  if (!sheetXml) throw new Error("feuille");
  // Texte phonétique (rPh) jamais lu : seulement le texte affiché.
  const shared = elements(read("xl/sharedStrings.xml"), "si").map((item) => textOf(item.body.replace(/<(?:[A-Za-z]\w*:)?rPh\b[\s\S]*?<\/(?:[A-Za-z]\w*:)?rPh>/g, "")));
  const rows: CellValue[][] = [];
  let next = 0;
  for (const row of elements(sheetXml, "row")) {
    // Numéro de ligne absent (permis par le format) : la ligne qui suit la précédente.
    const index = row.attrs.r ? Number(row.attrs.r) - 1 : next;
    next = index + 1;
    if (!Number.isInteger(index) || index < 0) continue;
    if (index >= MAX_ROWS) throw new TooBig();
    const cells: CellValue[] = [];
    let column = 0;
    for (const cell of elements(row.body, "c")) {
      column = cell.attrs.r ? columnIndex(cell.attrs.r) : column;
      const current = column;
      column += 1;
      if (current < 0 || current >= MAX_COLUMNS) continue;
      const type = cell.attrs.t;
      const value = decode(elements(cell.body, "v")[0]?.body ?? "");
      cells[current] = type === "s" ? shared[Number(value)] ?? ""
        : type === "inlineStr" ? textOf(cell.body.replace(/<(?:[A-Za-z]\w*:)?rPh\b[\s\S]*?<\/(?:[A-Za-z]\w*:)?rPh>/g, ""))
        : type === "str" || type === "e" ? value
        : type === "b" ? value === "1"
        : type === "d" ? value.slice(0, 10)
        : value === "" ? "" : Number(value);
    }
    rows[index] = cells;
  }
  return { rows: Array.from(rows, (row) => row ?? []), date1904 };
}

/** Lignes de la feuille « Élèves » du fichier choisi, cases vides comprises. */
export async function readImportFile(file: File): Promise<XlsxRows> {
  if (!/\.xlsx$/i.test(file.name)) throw new Error("Choisissez un fichier Excel (.xlsx), par exemple le modèle Acadéa.");
  if (file.size > MAX_FILE_BYTES) throw new Error(TOO_BIG_MESSAGE);
  try {
    return await readXlsxBytes(new Uint8Array(await file.arrayBuffer()));
  } catch (cause) {
    throw new Error(cause instanceof TooBig ? TOO_BIG_MESSAGE : cause instanceof ImportFileError ? cause.message : UNREADABLE_FILE_MESSAGE);
  }
}

const escapeXml = (value: string) => value.replace(/[<>&"']/g, (character) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[character] ?? character)
  // Caractères interdits en XML (codes de contrôle) retirés.
  .split("").filter((character) => { const code = character.charCodeAt(0); return code >= 32 || code === 9 || code === 10 || code === 13; }).join("");
const columnName = (index: number) => { let name = ""; for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) name = String.fromCharCode(65 + ((value - 1) % 26)) + name; return name; };

/** Texte qui commence par = + - @ : écrit comme texte (case « texte » + apostrophe cachée), jamais comme une formule,
 * même si la personne retouche la case dans Excel, Google Sheets ou LibreOffice. */
const FORMULA_LIKE = /^[=+\-@]/;

/** Styles des cases (numéros de « cellXfs » dans styles.xml). */
const STYLE = { header: 1, text: 2, formulaText: 3, example: 4, title: 5, sentence: 6 } as const;

type Sheet = { name: string; rows: string[][]; widths: number[]; hidden?: boolean; validations?: { range: string; formula: string }[]; textColumns?: number[];
  /** Titres (gras, colorés, figés en haut). Vrai par défaut pour une feuille visible. */
  header?: boolean;
  /** Ligne des titres (à partir de 0) : 0 par défaut (fichiers de l'import des élèves). */
  headerRow?: number;
  /** Style imposé à toute une ligne (numéro de ligne à partir de 0). */
  rowStyles?: Record<number, number> };

function sheetXml(sheet: Sheet) {
  const header = !sheet.hidden && sheet.header !== false;
  const headerRow = sheet.headerRow ?? 0;
  const cols = sheet.widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"${sheet.textColumns?.includes(index) ? ` style="${STYLE.text}"` : ""}/>`).join("");
  const styleOf = (rowIndex: number, value: string) => sheet.rowStyles?.[rowIndex] ?? (rowIndex === headerRow && header ? STYLE.header : FORMULA_LIKE.test(value) ? STYLE.formulaText : 0);
  const rows = sheet.rows.map((cells, rowIndex) => `<row r="${rowIndex + 1}"${rowIndex === headerRow && header ? ' ht="30" customHeight="1"' : sheet.rowStyles?.[rowIndex] === STYLE.title ? ' ht="24" customHeight="1"' : ""}>${cells.map((value, column) => {
    // Case vide d'une ligne à style imposé (ligne d'exemple) : grisée aussi, sans texte.
    if (value === "") return sheet.rowStyles?.[rowIndex] ? `<c r="${columnName(column)}${rowIndex + 1}" s="${sheet.rowStyles[rowIndex]}"/>` : "";
    const style = styleOf(rowIndex, value);
    return `<c r="${columnName(column)}${rowIndex + 1}" t="inlineStr"${style ? ` s="${style}"` : ""}><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
  }).join("")}</row>`).join("");
  const validations = sheet.validations?.length
    ? `<dataValidations count="${sheet.validations.length}">${sheet.validations.map((item) => `<dataValidation type="list" allowBlank="1" showErrorMessage="0" sqref="${item.range}"><formula1>${escapeXml(item.formula)}</formula1></dataValidation>`).join("")}</dataValidations>` : "";
  const pane = header ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${headerRow + 1}" topLeftCell="A${headerRow + 2}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` : "";
  // Impression (feuilles visibles) : paysage, A4, toute la largeur sur une page (jamais une colonne coupée sur une autre page).
  const fit = sheet.hidden ? "" : '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>';
  const print = sheet.hidden ? "" : '<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${fit}${pane}<cols>${cols}</cols><sheetData>${rows}</sheetData>${validations}${print}</worksheet>`;
}

// Polices : 0 normale ; 1 titres (gras, blanc) ; 2 exemple (italique, gris) ; 3 titre du mode d'emploi (gras, 14, bleu nuit) ; 4 phrases (12).
// Fonds : 2 bleu nuit (titres) ; 3 gris très clair (ligne d'exemple).
// Cases : 1 titres ; 2 texte ; 3 texte qui commence par = + - @ ; 4 ligne d'exemple (texte, gris) ; 5 titre ; 6 phrase.
const STYLES_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
  + '<fonts count="5"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>'
  + '<font><i/><sz val="11"/><color rgb="FF8A94A6"/><name val="Calibri"/></font><font><b/><sz val="14"/><color rgb="FF14213D"/><name val="Calibri"/></font>'
  + '<font><sz val="12"/><name val="Calibri"/></font></fonts>'
  + '<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
  + '<fill><patternFill patternType="solid"><fgColor rgb="FF14213D"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF2F4F7"/></patternFill></fill></fills>'
  + '<borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="7"><xf/>'
  + '<xf fontId="1" fillId="2" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>'
  + '<xf numFmtId="49" applyNumberFormat="1"/><xf numFmtId="49" applyNumberFormat="1" quotePrefix="1"/>'
  + '<xf numFmtId="49" fontId="2" fillId="3" applyNumberFormat="1" applyFont="1" applyFill="1"/>'
  + '<xf fontId="3" applyFont="1"/><xf fontId="4" applyFont="1"/></cellXfs></styleSheet>';

/** Fabrique un .xlsx (octets) : titres en gras sur fond foncé, colonnes « texte », listes à choisir, ligne d'exemple grise. */
export function buildXlsx(sheets: Sheet[]): Uint8Array {
  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`),
    "_rels/.rels": strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
    "xl/workbook.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((sheet, index) => `<sheet name="${escapeXml(sheet.name)}" sheetId="${index + 1}"${sheet.hidden ? ' state="hidden"' : ""} r:id="rId${index + 1}"/>`).join("")}</sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    "xl/styles.xml": strToU8(STYLES_XML),
  };
  sheets.forEach((sheet, index) => { files[`xl/worksheets/sheet${index + 1}.xml`] = strToU8(sheetXml(sheet)); });
  return zipSync(files, { level: 6 });
}

export function downloadXlsx(bytes: Uint8Array, fileName: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: XLSX_TYPE }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const STUDENT_WIDTHS = [18, 18, 18, 14, 20, 22, 20, 20];
export const GUIDE_SHEET_NAME = "Mode d'emploi";

/** Les phrases de la feuille « Mode d'emploi » (accord de Pacifique, 22/12/2026). */
export const GUIDE_SENTENCES = [
  `Remplissez la feuille « ${IMPORT_SHEET_NAME} » : une ligne par élève.`,
  "Nom, Sexe, Date de naissance et Classe sont obligatoires. Écrivez la date ainsi : 14/03/2015.",
  "Ne changez pas les titres de la première ligne et ne renommez pas les feuilles.",
  "N'écrivez aucun numéro de téléphone : Acadéa ne le lit pas.",
  `Choisissez la classe dans la liste. Si la classe n'est pas dans la feuille « ${CLASSES_SHEET_NAME} », l'élève va dans « Élèves à placer ».`,
  `La ligne grise « ${EXAMPLE_ROW_NAME} » n'est jamais importée : effacez-la ou laissez-la.`,
] as const;
export const CLASSES_SHEET_NOTE = "Si la classe n'est pas dans cette liste, l'élève va dans « Élèves à placer ».";

/** Ligne d'exemple (grise) : une vraie classe de l'école, pour montrer comment remplir. Jamais importée (Nom « EXEMPLE »). */
function exampleRow(choices: readonly PlacementChoice[]) {
  const choice = choices.find((item) => !item.option && !item.subClassLabel) ?? choices[0];
  return [EXAMPLE_ROW_NAME, "MUTOMBO", "Grâce", "F", "14/03/2015", choice?.className ?? "1ère Primaire", choice?.option ?? "", choice?.subClassLabel ?? ""];
}

/** Modèle Acadéa : « Mode d'emploi », « Élèves » (titres, ligne d'exemple, listes à choisir), « Classes de l'école », listes cachées. */
export function importTemplateBytes({ choices, options, schoolName }: { choices: readonly PlacementChoice[]; options: readonly string[]; schoolName: string }) {
  const classNames = [...new Set(choices.map((item) => item.className))];
  const letters = [...new Set(choices.map((item) => item.subClassLabel).filter(Boolean))];
  const longest = Math.max(classNames.length, options.length, letters.length, 2);
  const lists = Array.from({ length: longest }, (_, index) => [classNames[index] ?? "", options[index] ?? "", letters[index] ?? "", ["M", "F"][index] ?? ""]);
  const list = (column: string, count: number) => `listes!$${column}$1:$${column}$${count}`;
  const validations = [
    { range: "D2:D501", formula: list("D", 2) },
    ...(classNames.length ? [{ range: "F2:F501", formula: list("A", classNames.length) }] : []),
    ...(options.length ? [{ range: "G2:G501", formula: list("B", options.length) }] : []),
    ...(letters.length ? [{ range: "H2:H501", formula: list("C", letters.length) }] : []),
  ];
  return buildXlsx([
    { name: GUIDE_SHEET_NAME, header: false, widths: [130], rows: [[`Importer les élèves dans Acadéa · ${schoolName}`], [], ...GUIDE_SENTENCES.map((sentence) => [sentence])],
      rowStyles: { 0: STYLE.title, ...Object.fromEntries(GUIDE_SENTENCES.map((_, index) => [index + 2, STYLE.sentence])) } },
    { name: IMPORT_SHEET_NAME, rows: [[...IMPORT_HEADERS], exampleRow(choices)], widths: STUDENT_WIDTHS, validations, textColumns: [4], rowStyles: { 1: STYLE.example } },
    { name: CLASSES_SHEET_NAME, rows: [["Classe", "Option", "Sous-classe"], ...choices.map((item) => [item.className, item.option || "—", item.subClassLabel || "—"]), [],
      [CLASSES_SHEET_NOTE]], widths: [22, 18, 13] },
    { name: "listes", rows: lists, widths: [22, 18, 10, 6], hidden: true },
  ]);
}

export async function downloadImportTemplate(input: { choices: readonly PlacementChoice[]; options: readonly string[]; schoolName: string }) {
  downloadXlsx(importTemplateBytes(input), "modele-eleves-acadea.xlsx");
}

/** Lignes refusées, avec la raison à côté : à corriger puis à importer de nouveau. */
export function refusedRowsBytes(rows: readonly ImportRow[]) {
  return buildXlsx([{ name: IMPORT_SHEET_NAME, widths: [...STUDENT_WIDTHS, 60], textColumns: [4],
    rows: [[...IMPORT_HEADERS, "Raison du refus (ligne d'origine)"], ...rows.map((row) => [row.nom, row.postnom, row.prenom, row.sexe, row.birthDisplay, row.fileClass, "", "", `Ligne ${row.line} : ${row.message}`])] }]);
}

export async function downloadRefusedRows(rows: readonly ImportRow[]) {
  downloadXlsx(refusedRowsBytes(rows), "eleves-lignes-refusees.xlsx");
}
