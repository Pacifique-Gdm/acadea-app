// « Exporter pour le terminal » (22/12/2026) : fichier HikVision (iVMS-4200), disposition exacte du modèle.
import { existsSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import type { SchoolClassRecord, Student } from "../types";
import { readXlsxBytes } from "../services/studentExcelFile";
import { terminalExportBytes, terminalExportFileName } from "../services/terminalExportFile";
import { TerminalExportPanel } from "../modules/biometrics/TerminalExportPanel";
import {
  LARGE_EXPORT_MESSAGE, MAX_NAME_LENGTH, TERMINAL_HEADERS, TERMINAL_RULE_LINES, staffTerminalExport, studentTerminalExport, terminalChoices,
  terminalGender, terminalPersonId,
} from "./terminalExport";

// Vrai modèle HikVision, rangé sur le PC de Pacifique (jamais copié dans le dépôt) : lu seulement s'il existe.
const MODEL = "C:/Users/Pacifique BILOMBI/Documents/Acadea-Sync/docs/Person Information Template.xlsx";

const base = { schoolId: "ecole", schoolYearId: "annee", status: "ACTIVE", birthDate: "2015-01-01", address: "", phone: "+243 900 000 000", fingerprintStatus: "none", fingerprintUpdatedAt: null, cardStatus: "none", cardUid: null, cardUpdatedAt: null };
const pupil = (id: string, extra: Partial<Student>) => ({ ...base, id, matricule: `ACD-27-${id.padStart(4, "0")}`, nom: "Kabeya", postnom: "Mutombo", prenom: "Béatrice", sexe: "F", className: "1ère année primaire", section: "Primaire", ...extra }) as Student;
const classes: SchoolClassRecord[] = [
  { id: "p1", schoolId: "ecole", schoolYearId: "annee", name: "1ère année primaire", section: "Primaire", active: true },
  { id: "h4", schoolId: "ecole", schoolYearId: "annee", name: "4ème Humanité", section: "Secondaire", active: true },
] as SchoolClassRecord[];
const students = [
  pupil("152", {}),
  pupil("153", { nom: "Ilunga", prenom: "Jean", sexe: "M" }),
  pupil("154", { nom: "Mwamba", className: "4ème Humanité", section: "Secondaire", option: "Mécanique" as Student["option"], sexe: "M" }),
  pupil("155", { nom: "Sans", prenom: "Sexe", sexe: "" as Student["sexe"] }),
  pupil("156", { nom: "Sans", prenom: "Matricule", matricule: "" }),
  pupil("157", { nom: "N".repeat(70) }),
  pupil("158", { nom: "Archivé", status: "TRANSFERRED" }),
  pupil("159", { nom: "Autre école", schoolId: "autre" }),
];
const input = { schoolId: "ecole", schoolYearId: "annee", schoolName: "Complexe Scolaire Essai", students, classes };

async function sheetRows(bytes: Uint8Array) {
  return (await readXlsxBytes(bytes, "Sheet1")).rows.map((row) => Array.from(row, (cell) => cell ?? ""));
}

describe("fichier pour le terminal : disposition exacte du modèle HikVision", () => {
  it("une seule feuille « Sheet1 » ; lignes 1 à 9 = les règles ; ligne 10 = les 11 titres exacts ; une personne par ligne dès la ligne 11", async () => {
    const { rows } = studentTerminalExport({ ...input, choice: { kind: "school" } });
    const bytes = terminalExportBytes(rows);
    const files = unzipSync(bytes);
    const workbook = strFromU8(files["xl/workbook.xml"]);
    expect([...workbook.matchAll(/<sheet name="([^"]+)"/g)].map((match) => match[1])).toEqual(["Sheet1"]);
    const sheet = await sheetRows(bytes);
    expect(sheet.slice(0, 9).map((row) => row[0])).toEqual([...TERMINAL_RULE_LINES]);
    expect(sheet.slice(0, 9).every((row) => row.length === 1)).toBe(true);
    expect(sheet[9]).toEqual(["*Person ID", "*Organization", "*Person Name", "*Gender", "Contact", "Email", "Effective Time", "Expiry Time", "Card No.", "Room No.", "Floor No."]);
    expect(TERMINAL_HEADERS).toHaveLength(11);
    expect(sheet.slice(10)).toEqual([
      ["ACD270152", "Complexe Scolaire Essai/1ère année primaire", "Kabeya Mutombo Béatrice", "2"],
      ["ACD270153", "Complexe Scolaire Essai/1ère année primaire", "Ilunga Mutombo Jean", "1"],
      ["ACD270154", "Complexe Scolaire Essai/4ème Mécanique", "Mwamba Mutombo Béatrice", "1"],
      // 23/12/2026 (Pacifique, « Sexe obligatoire ») : ancienne fiche sans sexe : « Masculin » (1), plus jamais écartée.
      ["ACD270155", "Complexe Scolaire Essai/1ère année primaire", "Sans Mutombo Sexe", "1"],
    ]);
    // Matricules et sexe en TEXTE (jamais un nombre) ; Contact, Email, dates, Card No., Room No., Floor No. vides.
    const xml = strFromU8(files["xl/worksheets/sheet1.xml"]);
    expect(xml).toContain('<c r="A11" t="inlineStr"><is><t xml:space="preserve">ACD270152</t></is></c>');
    expect(xml).toContain('<c r="D11" t="inlineStr"><is><t xml:space="preserve">2</t></is></c>');
    expect(xml).not.toMatch(/<c r="[E-K]1[1-9]"/);
    expect(xml).not.toContain("+243");
    // Ligne des titres (10) figée et en gras, comme un vrai en-tête.
    expect(xml).toContain('<pane ySplit="10" topLeftCell="A11"');
    expect(xml).toContain('<row r="10" ht="30" customHeight="1">');
  });

  it.skipIf(!existsSync(MODEL))("même disposition que le vrai modèle « Person Information Template.xlsx » (lu sans être modifié)", async () => {
    const model = new Uint8Array(readFileSync(MODEL));
    const before = model.slice();
    const modelRows = await sheetRows(model);
    const modelWorkbook = strFromU8(unzipSync(model)["xl/workbook.xml"]);
    const ours = terminalExportBytes(studentTerminalExport({ ...input, choice: { kind: "school" } }).rows);
    const ourRows = await sheetRows(ours);
    expect([...strFromU8(unzipSync(ours)["xl/workbook.xml"]).matchAll(/<sheet name="([^"]+)"/g)].map((match) => match[1]))
      .toEqual([...modelWorkbook.matchAll(/<sheet name="([^"]+)"/g)].map((match) => match[1]));
    expect(modelRows).toHaveLength(10);
    expect(ourRows.slice(0, 10)).toEqual(modelRows);
    expect(model).toEqual(before);
  });
});

describe("ce qui va dans le fichier, et le compte rendu", () => {
  it("numéro : matricule sans tirets, en majuscules ; jamais un simple numéro ; sexe seulement M ou F", () => {
    expect(terminalPersonId("ACD-27-0152")).toBe("ACD270152");
    expect(terminalPersonId("per-000001")).toBe("PER000001");
    expect(terminalPersonId("1")).toBeNull();
    expect(terminalPersonId("")).toBeNull();
    expect(terminalPersonId("ACD/27")).toBeNull();
    expect([terminalGender("M"), terminalGender("F"), terminalGender("Autre"), terminalGender(undefined)]).toEqual(["1", "2", null, null]);
  });

  it("sans matricule ou nom trop long : jamais inventé, dans le compte rendu (nom + ce qui manque)", () => {
    const { rows, leftOut } = studentTerminalExport({ ...input, choice: { kind: "school" } });
    // 23/12/2026 (Pacifique, « Sexe obligatoire ») : un élève a toujours un sexe ; une ancienne fiche sans sexe sort
    // « Masculin » (1) et n'est plus signalée « sexe manquant ».
    expect(rows.find((row) => row.name === "Sans Mutombo Sexe")?.gender).toBe("1");
    expect(leftOut.some((item) => item.missing === "sexe manquant")).toBe(false);
    expect(leftOut).toEqual([
      { name: "Sans Mutombo Matricule", missing: "matricule manquant" },
      { name: `${"N".repeat(70)} Mutombo Béatrice`, missing: `nom trop long (${70 + 17} caractères, ${MAX_NAME_LENGTH} au plus)` },
    ]);
  });

  it("élèves à placer exclus et comptés ; élèves archivés ou d'une autre école jamais lus", () => {
    const toPlace = pupil("160", { nom: "À placer", className: "" as Student["className"], toPlace: true } as Partial<Student>);
    const result = studentTerminalExport({ ...input, students: [...students, toPlace], choice: { kind: "school" } });
    expect(result.toPlace).toBe(1);
    expect(result.rows.map((row) => row.name).join(" ")).not.toMatch(/Archivé|Autre école|À placer/);
  });

  it("choix : une section, une classe (libellé de l'écran), le personnel", () => {
    expect(terminalChoices(input)).toEqual({ sections: ["Primaire", "Secondaire"], labels: ["1ère année primaire", "4ème Mécanique"] });
    expect(studentTerminalExport({ ...input, choice: { kind: "section", section: "Secondaire" } }).rows.map((row) => row.personId)).toEqual(["ACD270154"]);
    expect(studentTerminalExport({ ...input, choice: { kind: "class", label: "4ème Mécanique" } }).rows.map((row) => row.organization)).toEqual(["Complexe Scolaire Essai/4ème Mécanique"]);
    const staff = staffTerminalExport({ schoolName: "Complexe Scolaire Essai", people: [
      { personType: "teacher", name: "Enseignant Fictif", gender: "M", terminalNumber: "PER000001" },
      { personType: "staff", name: "Secrétaire Fictive", gender: "F", terminalNumber: "PER000002" },
      { personType: "staff", name: "Sans Numéro", gender: "F", terminalNumber: null },
      { personType: "student", name: "Élève", gender: "F", terminalNumber: "ACD270001" },
    ] });
    expect(staff.rows).toEqual([
      { personId: "PER000001", organization: "Complexe Scolaire Essai/Personnel", name: "Enseignant Fictif", gender: "1" },
      { personId: "PER000002", organization: "Complexe Scolaire Essai/Personnel", name: "Secrétaire Fictive", gender: "2" },
    ]);
    expect(staff.leftOut).toEqual([{ name: "Sans Numéro", missing: "matricule manquant" }]);
  });

  it("matricule en double : aucune des deux personnes dans le fichier ; « / » d'un nom d'école remplacé", () => {
    const twins = [pupil("200", {}), pupil("201", { matricule: "ACD-27-0200" })];
    const result = studentTerminalExport({ ...input, schoolName: "École A/B", students: twins, choice: { kind: "school" } });
    expect(result.rows).toEqual([]);
    expect(result.leftOut.map((item) => item.missing)).toEqual(["matricule en double (ACD270200)", "matricule en double (ACD270200)"]);
    expect(studentTerminalExport({ ...input, schoolName: "École A/B", choice: { kind: "school" } }).rows[0].organization).toBe("École A-B/1ère année primaire");
  });

  it("avertissement au-delà de 1 000 personnes ; nom du fichier sans accents", () => {
    expect(LARGE_EXPORT_MESSAGE).toContain("3 000 empreintes");
    expect(LARGE_EXPORT_MESSAGE).toContain("1 500 personnes à 2 doigts");
    expect(terminalExportFileName("Toute l'école", new Date(2026, 11, 22))).toBe("terminal-toute-l-ecole-2026-12-22.xlsx");
  });
});

describe("onglet « Préparer le terminal » : Administrateur et Secrétaire seulement", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

  it("l'onglet n'existe que si le menu le donne ; seuls les menus de l'Administrateur et du Secrétaire le donnent", () => {
    const desk = read("../modules/biometrics/PresenceDeskPage.tsx");
    expect(desk).toContain('...(terminalExport ? [{ key: "export" as const, title: "Préparer le terminal"');
    const admin = read("../modules/menu/MenuModule.tsx");
    expect(admin).toContain('const canReadAdmin = user.role === "school_admin";');
    expect(admin).toContain('if (sectionId === "biometrics" && canReadAdmin) return <PresenceDeskPage schoolId={school.id} scope="personnel" terminalExport={');
    expect(admin.match(/terminalExport=/g)).toHaveLength(1);
    const secretary = read("../modules/secretary/SecretaryMenuModule.tsx");
    expect(secretary).toContain('terminalExport={user.role === "secretary" ? {');
    // Directeur de discipline, caissière, enseignants, parents, autres portails : jamais l'onglet.
    for (const path of ["../modules/discipline/DisciplinePortal.tsx", "../App.tsx"]) expect(read(path)).not.toContain("terminalExport");
  });

  it("contenu : le choix, le bouton « Exporter pour le terminal », en pleine largeur", () => {
    const html = renderToStaticMarkup(createElement(TerminalExportPanel, { ...input, people: [], initialClasses: classes }));
    expect(html).toContain("Préparer le terminal");
    expect(html).toContain("Exporter pour le terminal");
    for (const choice of ["Toute l&#x27;école (élèves)", "Section Primaire", "Section Secondaire", "1ère année primaire", "4ème Mécanique", "Le personnel"]) expect(html).toContain(choice);
    expect(html).toMatch(/class="primary-button min-w-0 w-full/);
  });
});
