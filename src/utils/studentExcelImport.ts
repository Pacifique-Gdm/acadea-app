// Import Excel des élèves (variante B, maquette validée par Pacifique le 19/12/2026).
// Module sans Firebase ni bibliothèque Excel : il reçoit les lignes déjà lues et dit, ligne par ligne,
// « Prête », « À placer » ou « À corriger ». Rien n'est enregistré ici.
// - Classe : seulement une classe officielle de l'école (CLASSES), avec son option en Humanités et sa sous-classe.
// - Classe inconnue : l'élève sera créé SANS classe, dans « Élèves à placer » ; la classe du fichier reste visible.
// - Deux fois le même élève dans le fichier : la première ligne est gardée, la suivante refusée (avec les deux numéros).
import type { SchoolClassRecord, SchoolSection, Student } from "../types";
import { CLASSES, getClassSection } from "./studentYearTransition.js";
import { classSectionFromName } from "./classSection.js";
import { officialClassPlacementError, placementParentClass, placementSubclasses } from "./studentPlacement.js";

/** « A », « A ou B », « A, B ou C ». */
const orList = (values: readonly string[]) => (values.length <= 1 ? values.join("") : `${values.slice(0, -1).join(", ")} ou ${values.at(-1)}`);
const OFFICIAL: readonly string[] = CLASSES;
import { studentIdentityKey } from "./studentSearch.js";
import { canonicalSchoolOption } from "./schoolOptions";

/** Option comparée par son nom officiel (« Scientifique » = « Sciences »), sans accents ni majuscules. */
const optionKey = (value: string) => plainText(canonicalSchoolOption(value));

export const IMPORT_SHEET_NAME = "Élèves";
export const CLASSES_SHEET_NAME = "Classes de l'école";
export const IMPORT_MAX_ROWS = 500;
const RESERVED_NAMES = new Set(["__proto__", "constructor", "prototype"]);
// 21/12/2026 (décision de Pacifique) : AUCUN téléphone dans l'import. Le numéro des parents sert de mot de passe
// temporaire : il ne doit pas circuler dans un fichier Excel. Une colonne « Téléphone » d'un fichier d'école est ignorée.
// 22/12/2026 (accord de Pacifique) : titres plus clairs. L'import ne lit que le début du titre (« Sexe », « Option »,
// « Sous »…) : les fichiers remplis avec les anciens titres (« Sexe (M/F) », « Option (Humanités) », « Sous-classe ») restent acceptés.
export const IMPORT_HEADERS = ["Nom", "Post-nom", "Prénom", "Sexe (M ou F)", "Date de naissance (jj/mm/aaaa)", "Classe", "Option (Humanités seulement)", "Sous-classe (si la classe en a une)"] as const;
/** Nom de la ligne d'exemple grise du modèle : une ligne dont le Nom est « EXEMPLE » n'est JAMAIS importée (accord de Pacifique, 22/12/2026). */
export const EXAMPLE_ROW_NAME = "EXEMPLE";
export const EXAMPLE_IGNORED_MESSAGE = "La ligne d'exemple « EXEMPLE » est ignorée.";
/** La ligne des titres est cherchée dans ces premières lignes (titre de l'école au-dessus, ligne vide…). */
export const HEADER_SEARCH_ROWS = 5;
export const PHONE_IGNORED_MESSAGE = "La colonne Téléphone est ignorée.";

type Field = "nom" | "postnom" | "prenom" | "sexe" | "birthDate" | "className" | "option" | "subClass";
type HeaderKind = Field | "phone";
const FIELD_LABELS: Record<Field, string> = { nom: "Nom", postnom: "Post-nom", prenom: "Prénom", sexe: "Sexe", birthDate: "Date de naissance", className: "Classe", option: "Option", subClass: "Sous-classe" };
/** Colonnes obligatoires : sans elles, rien n'est lu (jamais un élève enregistré avec une case prise dans une autre colonne). */
const REQUIRED_COLUMNS: readonly Field[] = ["nom", "postnom", "prenom", "sexe", "birthDate", "className"];

const text = (value: unknown) => (value === null || value === undefined ? "" : String(value)).replace(/\s+/g, " ").trim();
const plain = (value: unknown) => text(value).normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase();
const plainText = (value: string) => plain(value);

/** Une case lue dans le fichier : texte, nombre, date, ou objet de cellule (texte riche, formule, lien). */
export type CellValue = string | number | boolean | Date | null | undefined | { text?: unknown; result?: unknown; richText?: { text: string }[] };

function cellText(value: CellValue): string {
  if (value instanceof Date) return value.toISOString();
  if (value && typeof value === "object") {
    if (Array.isArray(value.richText)) return value.richText.map((part) => part.text).join("");
    if ("result" in value && value.result !== undefined) return cellText(value.result as CellValue);
    if ("text" in value) return text(value.text);
    return "";
  }
  return text(value);
}

function headerField(value: CellValue): HeaderKind | undefined {
  const header = plain(cellText(value));
  if (!header) return undefined;
  if (header.startsWith("post")) return "postnom";
  if (header.startsWith("prenom")) return "prenom";
  if (header.startsWith("nom") && !header.includes("parent")) return "nom";
  if (header.startsWith("sexe")) return "sexe";
  if (header.startsWith("date")) return "birthDate";
  if (header.startsWith("sous")) return "subClass";
  if (header.startsWith("classe")) return "className";
  if (header.startsWith("option")) return "option";
  // Téléphone (« Tél », « Tel », « Phone », « GSM ») : reconnu seulement pour être ignoré.
  if (/^(tel|phone|gsm)/.test(header)) return "phone";
  return undefined;
}

/** Date de naissance : objet Date d'Excel, nombre de jours Excel, ou texte jj/mm/aaaa. ISO aaaa-mm-jj, ou un message. */
export function parseBirthDate(value: CellValue, date1904 = false): { iso: string; display: string } | { error: string; display: string } {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const iso = `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, "0")}-${String(value.getUTCDate()).padStart(2, "0")}`;
    return checkedDate(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)), Number(iso.slice(8, 10)));
  }
  if (typeof value === "number" && Number.isFinite(value) && value > 0 && value < 80000) {
    // Excel range une date comme un nombre de jours : depuis le 30/12/1899 (calendrier 1900, le plus courant)
    // ou depuis le 01/01/1904 (ancien Excel sur Mac). Calcul en temps universel : jamais un jour de décalage.
    // Petite marge (moins d'une seconde) : « 43345.99999999 » (arrondi d'un logiciel) reste le 03/09/2018, pas la veille.
    const date = new Date((date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30)) + Math.floor(value + 1e-5) * 86_400_000);
    return checkedDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
  }
  const raw = cellText(value);
  const match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(raw);
  if (match) return checkedDate(Number(match[3]), Number(match[2]), Number(match[1]));
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (iso) return checkedDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  return { error: "Date de naissance illisible : écrivez jj/mm/aaaa.", display: raw };
}

function checkedDate(year: number, month: number, day: number) {
  const display = `${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}/${year}`;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (month < 1 || month > 12 || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return { error: `Date de naissance illisible : le ${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")} n'existe pas.`, display };
  }
  const thisYear = new Date().getUTCFullYear();
  if (year < 1950 || year > thisYear) return { error: `Date de naissance illisible : l'année ${year} n'est pas possible.`, display };
  return { iso: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`, display };
}

/** Une classe où l'école peut placer un élève (ligne de la feuille « Classes de l'école »). */
export type PlacementChoice = { className: string; option: string; subClassLabel: string; subClassId: string; section: SchoolSection };

/** Les vraies classes de l'école : classe officielle, option (Humanités) et sous-classe quand la classe en a. */
export function schoolPlacementChoices({ classChoices, classes, options, schoolId, schoolYearId }: {
  classChoices: readonly string[]; classes: readonly SchoolClassRecord[]; options: readonly string[]; schoolId: string; schoolYearId: string;
}): PlacementChoice[] {
  const rows: PlacementChoice[] = [];
  for (const className of classChoices) {
    if (!OFFICIAL.includes(className)) continue;
    const section = getClassSection(className as never) as SchoolSection;
    const probe = { schoolId, schoolYearId, className };
    const parent = placementParentClass(classes, probe);
    const variants = className.includes("Humanité") ? options.map((option) => option) : [""];
    for (const option of variants) {
      const subclasses = placementSubclasses(classes, parent, { ...probe, option }) as SchoolClassRecord[];
      if (subclasses.length) for (const sub of subclasses) rows.push({ className, option, subClassLabel: text(sub.subClassLabel), subClassId: sub.id, section });
      else rows.push({ className, option, subClassLabel: "", subClassId: "", section });
    }
  }
  return rows;
}

export type ImportRowState = "ready" | "to-place" | "refused";
export type ImportRow = {
  line: number;
  state: ImportRowState;
  nom: string; postnom: string; prenom: string;
  sexe: string; birthDisplay: string; birthDate: string;
  /** Classe telle qu'écrite dans le fichier (avec l'option en Humanités). */
  fileClass: string;
  message: string;
  /** Classe retenue (ligne prête) ; absente pour un élève à placer ou refusé. */
  choice?: PlacementChoice;
  /** Section d'un élève à placer (devinée d'après la classe du fichier). */
  section?: SchoolSection;
  /** 23/12/2026 (« Sexe obligatoire ») : case Sexe vide, « Masculin » mis par défaut : sexe à vérifier par l'école. */
  sexToVerify?: boolean;
};

/** Mention du rapport d'import pour une ligne sans sexe. */
export const IMPORT_SEX_DEFAULT_NOTE = "Sexe vide : « Masculin » mis par défaut, sexe à vérifier.";

export type ImportAnalysis = { rows: ImportRow[]; ready: number; toPlace: number; refused: number; error?: string;
  /** Une colonne Téléphone était dans le fichier : elle n'a pas été lue. */
  phoneColumnIgnored?: boolean;
  /** La ligne d'exemple « EXEMPLE » du modèle était encore là : elle n'a pas été lue. */
  exampleRowIgnored?: boolean;
  /** Numéro de ligne Excel des titres (1 pour le modèle). */
  headerLine?: number };
const NO_ROWS = { rows: [], ready: 0, toPlace: 0, refused: 0 };

const fullNameOf = (row: Pick<ImportRow, "nom" | "postnom" | "prenom">) => [row.nom, row.postnom, row.prenom].filter(Boolean).join(" ");

/** Lit les lignes de la feuille « Élèves » (première ligne = titres) et les contrôle toutes. */
export function analyseImportRows({ sheetRows, choices, options, existingStudents, allowedSections, date1904 = false }: {
  sheetRows: CellValue[][];
  /** Calendrier des dates du fichier (ancien Excel sur Mac). */
  date1904?: boolean;
  choices: readonly PlacementChoice[];
  options: readonly string[];
  existingStudents: readonly Pick<Student, "nom" | "postnom" | "prenom" | "matricule" | "status">[];
  /** Sections permises au compte (vide = toute l'école). */
  allowedSections: readonly SchoolSection[];
}): ImportAnalysis {
  // Ligne des titres : la première des ${HEADER_SEARCH_ROWS} premières lignes qui contient au moins Nom, Sexe, Date et Classe
  // (un titre d'école peut être au-dessus). Les numéros de ligne affichés restent ceux d'Excel.
  const headerIndex = sheetRows.slice(0, HEADER_SEARCH_ROWS).findIndex((cells) => {
    const kinds = (cells ?? []).map(headerField);
    return (["nom", "sexe", "birthDate", "className"] as Field[]).every((field) => kinds.includes(field));
  });
  if (headerIndex < 0) {
    return { ...NO_ROWS, error: `Ce fichier n'est pas le modèle Acadéa : les titres Nom, Post-nom, Prénom, Sexe, Date de naissance et Classe doivent être sur une des ${HEADER_SEARCH_ROWS} premières lignes de la feuille « ${IMPORT_SHEET_NAME} ». Téléchargez le modèle.` };
  }
  const header = (sheetRows[headerIndex] ?? []).map(headerField);
  const twice = (Object.keys(FIELD_LABELS) as Field[]).find((field) => header.indexOf(field) !== header.lastIndexOf(field));
  if (twice) return { ...NO_ROWS, error: `La colonne « ${FIELD_LABELS[twice]} » apparaît deux fois sur la ligne des titres (ligne ${headerIndex + 1}) : gardez-en une seule, puis réessayez.` };
  const missing = REQUIRED_COLUMNS.filter((field) => !header.includes(field));
  if (missing.length) return { ...NO_ROWS, error: `Colonne manquante sur la ligne des titres (ligne ${headerIndex + 1}) : ${missing.map((field) => FIELD_LABELS[field]).join(", ")}. Téléchargez le modèle.` };
  const phoneColumnIgnored = header.includes("phone");
  const column = (field: Field) => header.indexOf(field);
  // Seules les colonnes reconnues sont lues : le téléphone et les colonnes inconnues ne le sont jamais.
  const known = new Set(REQUIRED_COLUMNS.concat(["option", "subClass"]).map(column).filter((index) => index >= 0));
  const filled = sheetRows.slice(headerIndex + 1).map((cells, index) => ({ cells: cells ?? [], line: headerIndex + index + 2 }))
    .filter(({ cells }) => cells.some((cell, index) => known.has(index) && cellText(cell as CellValue) !== ""));
  // Ligne d'exemple du modèle (Nom « EXEMPLE », majuscules et accents sans importance) : jamais un élève.
  const isExample = ({ cells }: { cells: CellValue[] }) => plain(cellText(cells[column("nom")] as CellValue)) === plain(EXAMPLE_ROW_NAME);
  const exampleRowIgnored = filled.some(isExample);
  const body = filled.filter((row) => !isExample(row));
  if (!body.length) return { ...NO_ROWS, phoneColumnIgnored, exampleRowIgnored, headerLine: headerIndex + 1, error: "Le fichier ne contient aucun élève : remplissez une ligne par élève sous les titres." };
  if (body.length > IMPORT_MAX_ROWS) return { ...NO_ROWS, error: `Trop de lignes (${body.length}) : ${IMPORT_MAX_ROWS} élèves au plus par fichier. Coupez le fichier en plusieurs.` };

  const existing = new Map<string, string>();
  for (const student of existingStudents) if (String(student.status ?? "ACTIVE").toUpperCase() === "ACTIVE") existing.set(studentIdentityKey(student), student.matricule || "sans matricule");
  const kept = new Map<string, number>();
  const rows: ImportRow[] = [];
  for (const { cells, line } of body) {
    const get = (field: Field) => { const index = column(field); return index < 0 ? "" : cellText(cells[index] as CellValue); };
    const nom = get("nom"), postnom = get("postnom"), prenom = get("prenom");
    const sexeRaw = get("sexe").toLocaleUpperCase();
    const rawClass = get("className"), rawOption = get("option"), rawSub = get("subClass");
    const birthCell = column("birthDate") < 0 ? "" : cells[column("birthDate")] as CellValue;
    const birth = cellText(birthCell) ? parseBirthDate(birthCell, date1904) : { error: "", display: "" };
    const row: ImportRow = {
      line, state: "ready", nom, postnom, prenom,
      sexe: ["M", "F"].includes(sexeRaw) ? sexeRaw : sexeRaw.startsWith("G") ? "M" : sexeRaw,
      birthDisplay: birth.display, birthDate: "iso" in birth ? birth.iso : "",
      fileClass: [rawClass, rawOption && !plain(rawClass).includes(plain(rawOption)) ? rawOption : ""].filter(Boolean).join(" "),
      message: "",
    };
    rows.push(row);
    const refuse = (message: string) => { row.state = "refused"; row.message = message; };
    // 23/12/2026 (Pacifique, « Sexe obligatoire ») : une case Sexe vide ne refuse plus la ligne : « Masculin » par
    // défaut, avec la marque « sexe à vérifier » (rapport d'import, fiche de l'élève, message de l'Administrateur).
    if (!sexeRaw) { row.sexe = "M"; row.sexToVerify = true; }
    const empty = (["nom", "birthDate", "className"] as Field[]).filter((field) => !(field === "nom" ? nom : field === "birthDate" ? cellText(birthCell) : rawClass));
    if (empty.length) { refuse(`Case vide : ${empty.map((field) => FIELD_LABELS[field]).join(", ")}.`); continue; }
    if (!["M", "F"].includes(row.sexe)) { refuse("Sexe : écrivez M ou F."); continue; }
    if ("error" in birth && birth.error) { refuse(birth.error); continue; }
    // Noms réservés du langage (« __proto__ », « constructor », « prototype »), aussi refusés par le serveur : refusés, jamais utilisés comme nom ni comme clé.
    const reserved = [nom, postnom, prenom, rawClass, rawOption, rawSub].find((value) => RESERVED_NAMES.has(plain(value)));
    if (reserved !== undefined) { refuse(`Texte interdit : « ${reserved} » ne peut pas être utilisé. Corrigez la case.`); continue; }
    // Nom avec des chiffres ou une erreur Excel (#N/A…) : souvent une colonne décalée ; jamais enregistré en silence.
    const odd = [nom, postnom, prenom].find((value) => /\d/.test(value) || value.startsWith("#"));
    if (odd !== undefined) { refuse(`Nom, post-nom ou prénom illisible (« ${odd} ») : vérifiez que chaque colonne est à sa place.`); continue; }
    if ([nom, postnom, prenom].some((value) => value.length > 120)) { refuse("Texte trop long (120 caractères au plus par case)."); continue; }

    // Classe : nom officiel exact (sans tenir compte des accents ni des majuscules) ; « 1ère Humanité Scientifique »
    // dans la seule case Classe est aussi compris (classe + option).
    let className = CLASSES.find((item) => plain(item) === plain(rawClass)) ?? "";
    let optionText = rawOption;
    if (!className) {
      const prefix = CLASSES.find((item) => item.includes("Humanité") && plain(rawClass).startsWith(`${plain(item)} `));
      const rest = prefix ? text(rawClass).slice(prefix.length).trim() : "";
      if (prefix && options.some((option) => optionKey(option) === optionKey(rest)) && (!rawOption || optionKey(rawOption) === optionKey(rest))) { className = prefix; optionText = rest; }
    }
    const schoolChoices = className ? choices.filter((item) => item.className === className) : [];
    if (!className || !schoolChoices.length || officialClassPlacementError({ className })) {
      const section = classSectionFromName(rawClass) as SchoolSection | undefined
        ?? (allowedSections.length === 1 ? allowedSections[0] : undefined);
      if (!section) { refuse(`Classe inconnue : « ${row.fileClass} » n'existe pas et sa section ne se devine pas. Écrivez une classe de la feuille « ${CLASSES_SHEET_NAME} ».`); continue; }
      if (allowedSections.length && !allowedSections.includes(section)) { refuse(`Classe « ${row.fileClass} » hors de vos sections.`); continue; }
      row.state = "to-place"; row.section = section;
      row.message = `Classe inconnue : « ${row.fileClass} » n'existe pas. L'élève sera créé dans « Élèves à placer », sans classe : placez-le ensuite.`;
    } else {
      if (allowedSections.length && !allowedSections.includes(schoolChoices[0].section)) { refuse(`Classe « ${className} » hors de vos sections.`); continue; }
      let candidates = schoolChoices;
      if (className.includes("Humanité")) {
        const optionNames = [...new Set(schoolChoices.map((item) => item.option))];
        if (!text(optionText)) { refuse(`Option manquante : choisissez ${orList(optionNames)}.`); continue; }
        candidates = schoolChoices.filter((item) => optionKey(item.option) === optionKey(optionText));
        if (!candidates.length) { refuse(`Option inconnue « ${optionText} » : choisissez ${orList(optionNames)}.`); continue; }
      }
      const letters = candidates.filter((item) => item.subClassLabel);
      let choice = candidates[0];
      if (letters.length) {
        const label = orList(letters.map((item) => item.subClassLabel));
        if (!rawSub) { refuse(`Sous-classe manquante : ${label}.`); continue; }
        const found = letters.find((item) => plain(item.subClassLabel) === plain(rawSub));
        if (!found) { refuse(`Sous-classe inconnue « ${rawSub} » : ${label}.`); continue; }
        choice = found;
      } else if (rawSub) { refuse(`Sous-classe « ${rawSub} » : cette classe n'a pas de sous-classe. Videz la case.`); continue; }
      row.choice = choice;
      row.fileClass = [choice.className, choice.option, choice.subClassLabel].filter(Boolean).join(" ");
    }
    const key = studentIdentityKey(row);
    const first = kept.get(key);
    if (first !== undefined) { refuse(`Deux fois dans le fichier (lignes ${first} et ${line}) : seule la ligne ${first} est gardée.`); continue; }
    const matricule = existing.get(key);
    if (matricule) { refuse(`Élève déjà existant : même nom, post-nom et prénom (${matricule}).`); continue; }
    kept.set(key, line);
    if (row.sexToVerify) row.message = [row.message, IMPORT_SEX_DEFAULT_NOTE].filter(Boolean).join(" ");
  }
  return {
    rows, phoneColumnIgnored, exampleRowIgnored, headerLine: headerIndex + 1,
    ready: rows.filter((row) => row.state === "ready").length,
    toPlace: rows.filter((row) => row.state === "to-place").length,
    refused: rows.filter((row) => row.state === "refused").length,
  };
}

export { fullNameOf as importRowFullName };
