// « Exporter pour le terminal » (demande de Pacifique, 22/12/2026) : fichier Excel que le logiciel HikVision
// (iVMS-4200) accepte à l'import des personnes, pour ne pas taper les élèves un par un sur le terminal.
// Disposition EXACTE du modèle HikVision « Person Information Template.xlsx » : une feuille « Sheet1 », lignes 1 à 9 =
// les règles du modèle (texte recopié tel quel, tabulation de début comprise), ligne 10 = les titres, puis une
// personne par ligne à partir de la ligne 11. Le fichier est fabriqué sur l'appareil ; rien n'est gardé sur le serveur.
// Aucune donnée inventée : une personne sans matricule, sans sexe clair ou au nom trop long va dans le compte rendu
// (élèves : sexe toujours présent depuis « Sexe obligatoire », 23/12/2026 ; « Masculin » par défaut s'il manquait).
import type { SchoolClassRecord, SchoolSection, Student } from "../types";
import { formatOperationalStudentClassName } from "../services/schoolSubclasses";
import { getStudentSection } from "./studentClasses";
import { studentsToPlace } from "./studentPlacement.js";

export const TERMINAL_SHEET_NAME = "Sheet1";

/** Lignes 1 à 9 du modèle HikVision, recopiées telles quelles (fautes d'origine comprises : « Seperate »). */
export const TERMINAL_RULE_LINES = [
  "\tRule:",
  "\t1.The items with asterisk are required.",
  "\t2.Gender 1:Male 2:Female",
  "\t3.Date Format:YYYY/MM/DD",
  "\t4.Seperate the card numbers with semicolon.",
  "\t5.If the card number is started with 0, add ' before 0. For example, '012345.",
  "\t6.Separate the organization hierarchies with /.",
  "\t7.Format of Room No.:Take room 1 as an example, the room No. should be 1 or 1-1-1-1 (Project-Building-Unit-Room No.).",
  "\t8.You can add up to 5 custom columns after the last column. No more can be added once the client limit is reached.",
] as const;

/** Ligne 10 : les 11 titres, dans l'ordre et avec les noms exacts du modèle. */
export const TERMINAL_HEADERS = [
  "*Person ID", "*Organization", "*Person Name", "*Gender", "Contact", "Email", "Effective Time", "Expiry Time", "Card No.", "Room No.", "Floor No.",
] as const;

export const TERMINAL_HEADER_ROW = 10;
export const MAX_NAME_LENGTH = 64;
/** Longueur la plus grande d'un numéro de personne accepté par le terminal. */
export const MAX_PERSON_ID_LENGTH = 32;
/** Au-delà, un avertissement : le terminal retient environ 3 000 empreintes (environ 1 500 personnes à 2 doigts). */
export const LARGE_EXPORT_COUNT = 1000;
export const LARGE_EXPORT_MESSAGE = "Plus de 1 000 personnes dans ce fichier. Un terminal retient environ 3 000 empreintes, soit environ 1 500 personnes à 2 doigts : une grande école devra prévoir plusieurs terminaux.";

export type TerminalRow = { personId: string; organization: string; name: string; gender: "1" | "2" };
export type TerminalLeftOut = { name: string; missing: string };
export type TerminalExport = { rows: TerminalRow[]; leftOut: TerminalLeftOut[]; toPlace: number };

/** Matricule → numéro de personne : sans tirets ni espaces, en majuscules (ACD-27-0152 → ACD270152). null si illisible. */
export function terminalPersonId(matricule: string | null | undefined) {
  const value = String(matricule ?? "").replace(/[-\s]/g, "").toUpperCase();
  // Jamais un simple numéro (« 1 ») : le matricule complet, lettres et chiffres seulement.
  if (!value || !/^[A-Z0-9]+$/.test(value) || !/[A-Z]/.test(value) || value.length > MAX_PERSON_ID_LENGTH) return null;
  return value;
}

/** Sexe : 1 = garçon, 2 = fille ; seulement s'il est clairement masculin ou féminin dans la fiche. */
export function terminalGender(value: string | null | undefined): "1" | "2" | null {
  const text = String(value ?? "").trim().toUpperCase();
  return text === "M" ? "1" : text === "F" ? "2" : null;
}

/** La barre « / » sépare les niveaux d'organisation dans HikVision : elle est remplacée dans un nom d'école ou de classe. */
const organizationPart = (value: string) => value.replace(/\//g, "-").replace(/\s+/g, " ").trim();
export const terminalOrganization = (schoolName: string, group: string) => `${organizationPart(schoolName)}/${organizationPart(group)}`;

const joinName = (...parts: (string | null | undefined)[]) => parts.map((part) => String(part ?? "").trim()).filter(Boolean).join(" ");

/** Une personne : soit une ligne du fichier, soit une entrée du compte rendu (nom + ce qui manque). */
function personRow(input: { name: string; matricule: string | null | undefined; gender: string | null | undefined; organization: string }): TerminalRow | TerminalLeftOut {
  const personId = terminalPersonId(input.matricule);
  const gender = terminalGender(input.gender);
  const missing = [
    !personId ? (String(input.matricule ?? "").trim() ? "matricule illisible" : "matricule manquant") : "",
    !gender ? "sexe manquant" : "",
    !input.name ? "nom manquant" : input.name.length > MAX_NAME_LENGTH ? `nom trop long (${input.name.length} caractères, ${MAX_NAME_LENGTH} au plus)` : "",
  ].filter(Boolean);
  if (missing.length || !personId || !gender) return { name: input.name || "Sans nom", missing: missing.join(", ") };
  return { personId, organization: input.organization, name: input.name, gender };
}

function split(results: (TerminalRow | TerminalLeftOut)[], toPlace = 0): TerminalExport {
  const rows = results.filter((item): item is TerminalRow => "personId" in item);
  const leftOut = results.filter((item): item is TerminalLeftOut => "missing" in item);
  // Deux personnes avec le même numéro : le terminal n'en garderait qu'une. Les deux vont dans le compte rendu.
  const counts = new Map<string, number>();
  rows.forEach((row) => counts.set(row.personId, (counts.get(row.personId) ?? 0) + 1));
  const doubled = rows.filter((row) => (counts.get(row.personId) ?? 0) > 1);
  return {
    rows: rows.filter((row) => (counts.get(row.personId) ?? 0) === 1),
    leftOut: [...leftOut, ...doubled.map((row) => ({ name: row.name, missing: `matricule en double (${row.personId})` }))],
    toPlace,
  };
}

/** Choix de l'onglet : toute l'école, une section, une classe (libellé de l'écran) ou le personnel. */
export type TerminalChoice = { kind: "school" } | { kind: "section"; section: SchoolSection } | { kind: "class"; label: string } | { kind: "personnel" };

const activeStudent = (student: Student, schoolId: string, schoolYearId: string) =>
  student.schoolId === schoolId && student.schoolYearId === schoolYearId
  && String(student.status ?? "ACTIVE").toUpperCase() === "ACTIVE" && !(student as { deletedAt?: unknown }).deletedAt && !(student as { archivedAt?: unknown }).archivedAt;

/** Libellé de la classe comme à l'écran (« 4ème Mécanique », « 1ère année primaire A »). */
export const terminalClassLabel = (student: Student, classes: readonly SchoolClassRecord[]) => formatOperationalStudentClassName(student, classes);

/** Élèves : les élèves à placer (sans classe, sans sous-classe ou sans option) sont exclus et comptés à part. */
export function studentTerminalExport(input: { schoolId: string; schoolYearId: string; schoolName: string; students: readonly Student[]; classes: readonly SchoolClassRecord[]; choice: Exclude<TerminalChoice, { kind: "personnel" }> }): TerminalExport {
  const { schoolId, schoolYearId, schoolName, classes, choice } = input;
  const active = input.students.filter((student) => activeStudent(student, schoolId, schoolYearId));
  const toPlaceIds = new Set(studentsToPlace(classes, active, schoolId, schoolYearId).flatMap((group: { students: Student[] }) => group.students.map((student) => student.id)));
  const inChoice = (student: Student) => choice.kind === "school" ? true
    : choice.kind === "section" ? getStudentSection(student) === choice.section
      : terminalClassLabel(student, classes) === choice.label;
  const chosen = active.filter((student) => student.className && inChoice(student));
  const toPlace = active.filter((student) => toPlaceIds.has(student.id) && (choice.kind === "school" || (choice.kind === "section" && getStudentSection(student) === choice.section) || (choice.kind === "class" && student.className && inChoice(student))));
  return split(chosen.filter((student) => !toPlaceIds.has(student.id)).map((student) => personRow({
    name: joinName(student.nom, student.postnom, student.prenom),
    matricule: student.matricule,
    // 23/12/2026 (Pacifique, « Sexe obligatoire ») : un élève a toujours un sexe (Masculin par défaut s'il manquait,
    // avec la marque « sexe à vérifier ») : plus aucun élève signalé « sexe manquant » dans le compte rendu.
    gender: terminalGender(student.sexe) ? student.sexe : "M",
    organization: terminalOrganization(schoolName, terminalClassLabel(student, classes)),
  })), toPlace.length);
}

/** Personnel (enseignants et administratifs) : numéro PER… donné par le serveur (matricule sans tirets). */
export function staffTerminalExport(input: { schoolName: string; people: readonly { personType: string; name: string; gender?: string | null; terminalNumber: string | null }[] }): TerminalExport {
  return split(input.people.filter((person) => person.personType === "teacher" || person.personType === "staff").map((person) => personRow({
    name: joinName(person.name),
    matricule: person.terminalNumber,
    gender: person.gender,
    organization: terminalOrganization(input.schoolName, "Personnel"),
  })));
}

/** Choix proposés : toute l'école, chaque section présente, chaque classe (libellé de l'écran), le personnel. */
export function terminalChoices(input: { schoolId: string; schoolYearId: string; students: readonly Student[]; classes: readonly SchoolClassRecord[] }) {
  const active = input.students.filter((student) => activeStudent(student, input.schoolId, input.schoolYearId) && student.className);
  const sections = [...new Set(active.map((student) => getStudentSection(student)))].sort((a, b) => a.localeCompare(b, "fr"));
  const labels = [...new Set(active.map((student) => terminalClassLabel(student, input.classes)))].sort((a, b) => a.localeCompare(b, "fr", { numeric: true }));
  return { sections, labels };
}

/** Feuille complète : lignes 1 à 9 (règles), ligne 10 (titres), puis une personne par ligne. Contact, E-mail, dates,
 * Card No., Room No. et Floor No. restent TOUJOURS vides (aucun téléphone, aucun e-mail). */
export function terminalSheetRows(rows: readonly TerminalRow[]): string[][] {
  return [
    ...TERMINAL_RULE_LINES.map((line) => [line]),
    [...TERMINAL_HEADERS],
    ...rows.map((row) => [row.personId, row.organization, row.name, row.gender, "", "", "", "", "", "", ""]),
  ];
}
