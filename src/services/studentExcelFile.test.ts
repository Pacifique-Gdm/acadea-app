// Lecture des fichiers Excel de l'import des élèves (conditions de Pacifique des 20 et 21/12/2026) :
// VRAIS fichiers (Microsoft Excel 16, LibreOffice 26.8.3) et IMITATION du format Google Sheets (aucun vrai fichier),
// dates exactes, accents, fichiers trop gros / abîmés / piégés refusés, jamais de mauvaises données en silence.
import { readFileSync } from "node:fs";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { CLASSES_SHEET_NOTE, GUIDE_SENTENCES, GUIDE_SHEET_NAME, importTemplateBytes, readImportFile, readXlsxBytes, refusedRowsBytes, TOO_BIG_MESSAGE, UNREADABLE_FILE_MESSAGE } from "./studentExcelFile";
import { analyseImportRows, EXAMPLE_ROW_NAME, IMPORT_HEADERS, schoolPlacementChoices } from "../utils/studentExcelImport";
import type { SchoolClassRecord } from "../types";

const FIXTURES = "src/utils/__fixtures__/import-excel";
const fixture = (name: string) => new Uint8Array(readFileSync(`${FIXTURES}/${name}`));
const scope = { schoolId: "s1", schoolYearId: "y1", active: true };
const classes = [
  { id: "p1", name: "1ère Primaire", ...scope },
  { id: "p1a", name: "1ère Primaire A", parentClassId: "p1", subClassLabel: "A", ...scope },
  { id: "p1b", name: "1ère Primaire B", parentClassId: "p1", subClassLabel: "B", ...scope },
] as SchoolClassRecord[];
const options = ["Scientifique", "Commerciale"];
const choices = schoolPlacementChoices({ classChoices: ["Maternelle 3", "1ère Primaire", "3ème Primaire", "1ère Humanité"], classes, options, schoolId: "s1", schoolYearId: "y1" });
const analyse = (read: { rows: unknown[][]; date1904: boolean }) => analyseImportRows({ sheetRows: read.rows as never, date1904: read.date1904, choices, options, existingStudents: [], allowedSections: [] });

describe("vrais fichiers enregistrés par Excel (Microsoft Excel 16)", () => {
  it("modèle Acadéa rempli dans Excel : date en texte et dates rangées comme des nombres, sans un jour de décalage", async () => {
    const result = analyse(await readXlsxBytes(fixture("excel-modele-rempli.xlsx")));
    expect(result.error).toBeUndefined();
    expect(result.rows.map((row) => [row.line, row.state, row.nom, row.postnom, row.prenom, row.birthDisplay, row.birthDate])).toEqual([
      [2, "ready", "Mbala", "Kanku", "Joseph", "14/02/2019", "2019-02-14"],
      [3, "ready", "Ilunga", "Mwamba", "Grâce", "03/09/2018", "2018-09-03"],
      [4, "ready", "Kanku-Mbala", "Ngalula", "Bénédicte", "21/06/2010", "2010-06-21"],
    ]);
    expect(result.rows[0]).toMatchObject({ choice: { className: "1ère Primaire", subClassId: "p1a" } });
    // Ce fichier vient de l'ancien modèle, qui avait une colonne Téléphone (remplie) : elle est ignorée, jamais lue.
    expect(result.phoneColumnIgnored).toBe(true);
    expect(result.rows.every((row) => !("phone" in row))).toBe(true);
    expect(result.rows[2].choice).toMatchObject({ className: "1ère Humanité", option: "Scientifique" });
  });

  it("classeur neuf en calendrier 1904 (ancien Excel sur Mac) : 14/02/2019 reste le 14/02/2019", async () => {
    const read = await readXlsxBytes(fixture("excel-classeur-1904.xlsx"));
    expect(read.date1904).toBe(true);
    expect(analyse(read).rows[0]).toMatchObject({ state: "ready", birthDate: "2019-02-14", birthDisplay: "14/02/2019" });
  });
});

describe("modèle et lignes refusées fabriqués par Acadéa", () => {
  it("le modèle se relit : titres, feuille des classes, listes à choisir, caractères spéciaux protégés", async () => {
    const bytes = importTemplateBytes({ choices, options, schoolName: "C.S. « Grâce » & Fils <test>" });
    const read = await readXlsxBytes(bytes);
    // Aucune colonne Téléphone dans le modèle (décision de Pacifique, 21/12/2026).
    // 22/12/2026 (accord de Pacifique) : titres plus clairs.
    expect(read.rows[0]).toEqual(["Nom", "Post-nom", "Prénom", "Sexe (M ou F)", "Date de naissance (jj/mm/aaaa)", "Classe", "Option (Humanités seulement)", "Sous-classe (si la classe en a une)"]);
    expect(read.date1904).toBe(false);
    expect(read.rows[0].some((title) => /t[ée]l[ée]phone|gsm/i.test(String(title)))).toBe(false);
  });

  it("la ligne d'exemple grise « EXEMPLE » du modèle n'est JAMAIS importée comme un élève", async () => {
    const read = await readXlsxBytes(importTemplateBytes({ choices, options, schoolName: "C.S. Grâce" }));
    expect(read.rows[1][0]).toBe(EXAMPLE_ROW_NAME);
    expect(read.rows[1].slice(1, 6)).toEqual(["MUTOMBO", "Grâce", "F", "14/03/2015", "Maternelle 3"]);
    // Modèle tel quel : aucun élève, l'exemple est ignoré et le dit.
    const empty = analyse(read);
    expect(empty.error).toBe("Le fichier ne contient aucun élève : remplissez une ligne par élève sous les titres.");
    expect(empty.exampleRowIgnored).toBe(true);
    // Modèle rempli SANS effacer l'exemple : seuls les vrais élèves sont lus ; numéros de ligne Excel gardés.
    const filled = analyse({ ...read, rows: [...read.rows, ["Mbala", "Kanku", "Joseph", "M", "14/02/2019", "3ème Primaire", "", ""], ["exemple", "", "", "M", "01/01/2015", "3ème Primaire", "", ""]] });
    expect(filled.rows.map((row) => [row.line, row.nom, row.state])).toEqual([[3, "Mbala", "ready"]]);
    expect(filled.exampleRowIgnored).toBe(true);
  });

  it("date en texte jj/mm/aaaa dans le modèle, et vraies dates Excel (nombres, calendriers 1900 et 1904) toujours acceptées", async () => {
    const read = await readXlsxBytes(importTemplateBytes({ choices, options, schoolName: "C.S. Grâce" }));
    const rows = [...read.rows, ["Mbala", "", "", "M", "14/03/2015", "3ème Primaire", "", ""], ["Ilunga", "", "", "F", 42077, "3ème Primaire", "", ""], ["Tshala", "", "", "F", 42076.99999999, "3ème Primaire", "", ""]];
    expect(analyse({ rows, date1904: false }).rows.map((row) => row.birthDate)).toEqual(["2015-03-14", "2015-03-14", "2015-03-14"]);
    // Ancien Excel sur Mac (calendrier 1904) : le même jour est rangé 1462 jours plus tôt.
    expect(analyse({ rows: [read.rows[0], ["Ilunga", "", "", "F", 42077 - 1462, "3ème Primaire", "", ""]], date1904: true }).rows[0].birthDate).toBe("2015-03-14");
  });

  it("feuilles « Mode d'emploi » (5 à 6 phrases courtes, en français) et « Classes de l'école » (phrase sur « Élèves à placer »)", async () => {
    const bytes = importTemplateBytes({ choices, options, schoolName: "C.S. Grâce" });
    const guide = await readXlsxBytes(bytes, GUIDE_SHEET_NAME);
    expect(guide.rows[0]).toEqual(["Importer les élèves dans Acadéa · C.S. Grâce"]);
    const sentences = guide.rows.slice(1).flat().filter(Boolean);
    expect(sentences).toEqual([...GUIDE_SENTENCES]);
    expect(sentences.length).toBeGreaterThanOrEqual(5);
    expect(sentences.length).toBeLessThanOrEqual(6);
    for (const sentence of sentences) expect(String(sentence).length).toBeLessThanOrEqual(140);
    const all = sentences.join(" ");
    for (const point of ["une ligne par élève", "Ne changez pas les titres", "aucun numéro de téléphone", "« Élèves à placer »", "14/03/2015", "« EXEMPLE »"]) expect(all).toContain(point);
    const classesSheet = await readXlsxBytes(bytes, "Classes de l'école");
    expect(classesSheet.rows.flat()).toContain(CLASSES_SHEET_NOTE);
    expect(CLASSES_SHEET_NOTE).toBe("Si la classe n'est pas dans cette liste, l'élève va dans « Élèves à placer ».");
    expect(classesSheet.rows.flat().join(" ")).not.toMatch(/refusé/);
  });

  it("les lignes refusées se relisent avec la raison à côté", async () => {
    const read = await readXlsxBytes(refusedRowsBytes([{ line: 6, state: "refused", nom: "Mukendi", postnom: "Kasongo", prenom: "Bénédicte", sexe: "", birthDisplay: "05/04/2017", birthDate: "", fileClass: "3ème Primaire", message: "Case vide : Sexe." }]));
    expect(read.rows[0]).toEqual([...IMPORT_HEADERS, "Raison du refus (ligne d'origine)"]);
    expect(read.rows[1]).toEqual(["Mukendi", "Kasongo", "Bénédicte", undefined, "05/04/2017", "3ème Primaire", undefined, undefined, "Ligne 6 : Case vide : Sexe."]);
  });
});

describe("sécurité : fichier trop gros, abîmé ou piégé", () => {
  const asFile = (bytes: Uint8Array, name = "eleves.xlsx") => new File([bytes as BlobPart], name);

  it("fichier de plus de 5 Mo : refusé avant toute lecture", async () => {
    await expect(readImportFile(asFile(new Uint8Array(5 * 1024 * 1024 + 1)))).rejects.toThrow(TOO_BIG_MESSAGE);
  });

  it("archive qui « gonfle » (quelques Ko qui deviennent des dizaines de Mo) : refusée sans la décompresser", async () => {
    const bomb = zipSync({ "xl/workbook.xml": strToU8('<workbook><sheets><sheet name="Élèves" r:id="rId1"/></sheets></workbook>'),
      "xl/worksheets/sheet1.xml": new Uint8Array(40 * 1024 * 1024) }, { level: 9 });
    expect(bomb.length).toBeLessThan(2 * 1024 * 1024);
    const started = Date.now();
    await expect(readImportFile(asFile(bomb))).rejects.toThrow(TOO_BIG_MESSAGE);
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it("trop de lignes (plus de 2000) : refusé", async () => {
    const rows = Array.from({ length: 2100 }, (_, index) => `<row r="${index + 1}"><c r="A${index + 1}" t="inlineStr"><is><t>x</t></is></c></row>`).join("");
    const bytes = zipSync({ "xl/workbook.xml": strToU8('<workbook><sheets><sheet name="Élèves" r:id="rId1"/></sheets></workbook>'),
      "xl/_rels/workbook.xml.rels": strToU8('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'),
      "xl/worksheets/sheet1.xml": strToU8(`<worksheet><sheetData>${rows}</sheetData></worksheet>`) });
    await expect(readImportFile(asFile(bytes))).rejects.toThrow(TOO_BIG_MESSAGE);
  });

  it("fichier abîmé, coupé ou qui n'est pas un Excel : message clair en français", async () => {
    const real = fixture("excel-modele-rempli.xlsx");
    await expect(readImportFile(asFile(real.slice(0, Math.floor(real.length / 2))))).rejects.toThrow(UNREADABLE_FILE_MESSAGE);
    await expect(readImportFile(asFile(strToU8("ceci n'est pas un fichier Excel")))).rejects.toThrow(UNREADABLE_FILE_MESSAGE);
    await expect(readImportFile(asFile(zipSync({ "autre.txt": strToU8("x") })))).rejects.toThrow(UNREADABLE_FILE_MESSAGE);
    await expect(readImportFile(asFile(real, "eleves.xls"))).rejects.toThrow("Choisissez un fichier Excel (.xlsx)");
  });

  it("aucune formule exécutée : seule la valeur enregistrée est lue", async () => {
    const bytes = zipSync({ "xl/workbook.xml": strToU8('<workbook><sheets><sheet name="Élèves" r:id="rId1"/></sheets></workbook>'),
      "xl/_rels/workbook.xml.rels": strToU8('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'),
      "xl/worksheets/sheet1.xml": strToU8('<worksheet><sheetData><row r="1"><c r="A1" t="str"><f>HYPERLINK("http://exemple.invalid")</f><v>Nom</v></c></row></sheetData></worksheet>') });
    expect((await readXlsxBytes(bytes)).rows[0]).toEqual(["Nom"]);
  });
});

describe("sécurité : XML piégé", () => {
  const sheetFile = (sheetXml: string) => zipSync({ "xl/workbook.xml": strToU8('<workbook><sheets><sheet name="Élèves" r:id="rId1"/></sheets></workbook>'),
    "xl/_rels/workbook.xml.rels": strToU8('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'),
    "xl/worksheets/sheet1.xml": strToU8(sheetXml) });
  it("entités qui se multiplient (« milliard de rires ») : jamais développées, lecture immédiate", async () => {
    const entities = Array.from({ length: 10 }, (_, index) => `<!ENTITY e${index + 1} "${`&e${index};`.repeat(10)}">`).join("");
    const started = Date.now();
    const read = await readXlsxBytes(sheetFile(`<?xml version="1.0"?><!DOCTYPE w [<!ENTITY e0 "rire">${entities}]><worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>&e10;</t></is></c></row></sheetData></worksheet>`));
    expect(read.rows[0]).toEqual(["&e10;"]);
    expect(Date.now() - started).toBeLessThan(2000);
  });
  it("entité externe (fichier ou adresse) : jamais ouverte, le texte reste tel quel", async () => {
    const read = await readXlsxBytes(sheetFile('<?xml version="1.0"?><!DOCTYPE w [<!ENTITY x SYSTEM "file:///etc/passwd">]><worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>&x;</t></is></c></row></sheetData></worksheet>'));
    expect(read.rows[0]).toEqual(["&x;"]);
  });
  it("numéro de ligne ou de colonne énorme : refusé ou ignoré, sans créer un tableau géant", async () => {
    await expect(readImportFile(new File([sheetFile('<worksheet><sheetData><row r="99999999"><c r="A99999999" t="inlineStr"><is><t>x</t></is></c></row></sheetData></worksheet>') as BlobPart], "eleves.xlsx"))).rejects.toThrow(TOO_BIG_MESSAGE);
    expect((await readXlsxBytes(sheetFile('<worksheet><sheetData><row r="1"><c r="XFD1" t="inlineStr"><is><t>x</t></is></c></row></sheetData></worksheet>'))).rows[0]).toEqual([]);
  });
});

describe("texte qui commence par = + - @ : toujours du texte, jamais une formule", () => {
  it("lu tel quel dans le fichier (aucun calcul)", async () => {
    const bytes = zipSync({ "xl/workbook.xml": strToU8('<workbook><sheets><sheet name="Élèves" r:id="rId1"/></sheets></workbook>'),
      "xl/_rels/workbook.xml.rels": strToU8('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'),
      "xl/sharedStrings.xml": strToU8('<sst><si><t>=HYPERLINK("http://exemple.invalid";"x")</t></si><si><t>@SOMME(A1)</t></si></sst>'),
      "xl/worksheets/sheet1.xml": strToU8('<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="inlineStr"><is><t>-2+3</t></is></c><c r="D1" t="inlineStr"><is><t>+243 810 000 101</t></is></c></row></sheetData></worksheet>') });
    expect((await readXlsxBytes(bytes)).rows[0]).toEqual(['=HYPERLINK("http://exemple.invalid";"x")', "@SOMME(A1)", "-2+3", "+243 810 000 101"]);
  });
  it("lignes refusées : écrites comme texte protégé (style « texte » avec apostrophe cachée), sans aucune formule", async () => {
    const bytes = refusedRowsBytes([{ line: 3, state: "refused", nom: "=1+1", postnom: "@moi", prenom: "-x", sexe: "M", birthDisplay: "01/01/2015", birthDate: "", fileClass: "+3", message: "Case vide : Classe." }]);
    const files = unzipSync(bytes);
    const sheet = strFromU8(files["xl/worksheets/sheet1.xml"]);
    expect(sheet).not.toMatch(/<f[ >]/);
    expect(sheet).toContain('<c r="A2" t="inlineStr" s="3"><is><t xml:space="preserve">=1+1</t></is></c>');
    expect(sheet).toContain('<c r="B2" t="inlineStr" s="3">');
    expect(sheet).toContain('<c r="C2" t="inlineStr" s="3">');
    expect(strFromU8(files["xl/styles.xml"])).toContain('<xf numFmtId="49" applyNumberFormat="1" quotePrefix="1"/>');
    expect((await readXlsxBytes(bytes)).rows[1].slice(0, 3)).toEqual(["=1+1", "@moi", "-x"]);
  });
});

describe("modèle téléchargé : un .xlsx complet et valide", () => {
  const files = unzipSync(importTemplateBytes({ choices, options, schoolName: "C.S. Grâce" }));
  const read = (path: string) => strFromU8(files[path]);
  it("toutes les parties obligatoires sont là et déclarées (types de contenu, liens, classeur, styles, feuilles)", () => {
    expect(Object.keys(files).sort()).toEqual(["[Content_Types].xml", "_rels/.rels", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/workbook.xml",
      "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml", "xl/worksheets/sheet3.xml", "xl/worksheets/sheet4.xml"]);
    const types = read("[Content_Types].xml");
    expect(types).toContain('<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>');
    for (const part of ["/xl/workbook.xml", "/xl/styles.xml", "/xl/worksheets/sheet1.xml", "/xl/worksheets/sheet2.xml", "/xl/worksheets/sheet3.xml", "/xl/worksheets/sheet4.xml"]) expect(types).toContain(`PartName="${part}"`);
    expect(read("_rels/.rels")).toContain('Target="xl/workbook.xml"');
    const rels = read("xl/_rels/workbook.xml.rels");
    for (const target of ["worksheets/sheet1.xml", "worksheets/sheet2.xml", "worksheets/sheet3.xml", "worksheets/sheet4.xml", "styles.xml"]) expect(rels).toContain(`Target="${target}"`);
  });
  it("chaque partie est un XML bien formé, en UTF-8, avec le bon espace de noms", () => {
    for (const [path, bytes] of Object.entries(files)) {
      const xml = strFromU8(bytes);
      expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'), path).toBe(true);
      expect(xml, path).not.toMatch(/&(?!(lt|gt|amp|quot|apos);)/);
      // Chaque balise ouverte est fermée, dans l'ordre.
      const stack: string[] = [];
      for (const [, closing, name, selfClosing] of xml.replace(/<\?[^>]*\?>/, "").matchAll(/<(\/?)([\w:]+)[^>]*?(\/?)>/g)) {
        if (selfClosing) continue;
        if (closing) expect(stack.pop(), `${path} : </${name}>`).toBe(name); else stack.push(name);
      }
      expect(stack, path).toEqual([]);
    }
    expect(read("xl/workbook.xml")).toContain('xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"');
    expect(read("xl/styles.xml")).toMatch(/<fonts count="5">[\s\S]*<fills count="4">[\s\S]*<borders count="1">[\s\S]*<cellStyleXfs count="1">[\s\S]*<cellXfs count="7">/);
    // Chaque compte annoncé = le nombre réel d'éléments (sinon Excel signale un fichier abîmé).
    const styles = read("xl/styles.xml");
    for (const [list, item] of [["fonts", "font"], ["fills", "fill"], ["cellXfs", "xf"]] as const) {
      const body = new RegExp(`<${list} count="(\\d+)">([\\s\\S]*?)</${list}>`).exec(styles)!;
      expect(body[2].match(new RegExp(`<${item}[ />]`, "g"))?.length, list).toBe(Number(body[1]));
    }
  });
  it("textes rangés directement dans les cases (sans partage de chaînes) : permis par le format et lu partout", () => {
    expect(files["xl/sharedStrings.xml"]).toBeUndefined();
    expect(read("xl/worksheets/sheet1.xml")).toContain('t="inlineStr"');
    expect(read("xl/worksheets/sheet1.xml")).not.toContain('t="s"');
  });
  it("feuilles : « Mode d'emploi » en premier, puis « Élèves », « Classes de l'école », listes cachées ; colonne date au format texte", () => {
    // 22/12/2026 (accord de Pacifique) : feuille « Mode d'emploi » ajoutée en premier.
    expect(read("xl/workbook.xml")).toMatch(/<sheet name="Mode d&apos;emploi" sheetId="1" r:id="rId1"\/><sheet name="Élèves" sheetId="2" r:id="rId2"\/><sheet name="Classes de l&apos;école" sheetId="3" r:id="rId3"\/><sheet name="listes" sheetId="4" state="hidden" r:id="rId4"\/>/);
    const students = read("xl/worksheets/sheet2.xml");
    expect(students).toContain('<col min="5" max="5" width="20" customWidth="1" style="2"/>');
    // Titres figés en haut, ligne d'exemple grise (style 4 : texte, italique gris, fond gris clair) sur les 8 cases.
    expect(students).toContain('<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>');
    expect(students.match(/<c r="[A-H]2"[^>]* s="4"/g)).toHaveLength(8);
    // Listes à choisir : sexe et classe (et option, sous-classe).
    for (const range of ["D2:D501", "F2:F501", "G2:G501", "H2:H501"]) expect(students).toContain(`sqref="${range}"`);
    expect(read("xl/worksheets/sheet1.xml")).not.toContain("<pane");
  });
});

// IMITATION du format Google Sheets (PAS un vrai fichier : Pacifique ne peut pas en fournir). XML écrit à la main comme
// Google Sheets l'écrit à l'export .xlsx : chaînes partagées, nombres « 43510.0 », lignes vides absentes, cases absentes,
// feuille « Élèves » en deuxième, titre au-dessus des titres de colonnes. Calendrier 1900 et 1904.
function googleSheetsImitation(date1904: boolean) {
  const serial = (value: number) => `${date1904 ? value - 1462 : value}.0`;
  const strings = ["Liste des élèves 2026-2027", ...IMPORT_HEADERS, "Mbala", "Kanku", "Joseph", "M", "1ère Primaire", "A", "Ilunga-Mwamba", "Kasongo", "Grâce", "F",
    "03/09/2018", "3ème Primaire", "-Ngoy", "@Sarah", "=Bénédicte", "1ère Humanité", "Scientifique", "Ngalula", "Bénédicte", "1ère Sciences", "Feuille de notes"];
  const s = (text: string) => { const index = strings.indexOf(text); if (index < 0) throw new Error(text); return index; };
  const c = (ref: string, value: string | number) => typeof value === "number" ? `<c r="${ref}" s="3"><v>${serial(value)}</v></c>` : `<c r="${ref}" s="2" t="s"><v>${s(value)}</v></c>`;
  const row = (r: number, cells: [string, string | number][]) => `<row r="${r}">${cells.map(([col, value]) => c(`${col}${r}`, value)).join("")}</row>`;
  const sheet = '<?xml version="1.0" ?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><outlinePr summaryBelow="0" summaryRight="0"/></sheetPr><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr customHeight="1" defaultColWidth="12.63" defaultRowHeight="15.75"/><sheetData>'
    + row(1, [["A", "Liste des élèves 2026-2027"]])
    + row(2, IMPORT_HEADERS.map((header, index) => [String.fromCharCode(65 + index), header] as [string, string]))
    + row(3, [["A", "Mbala"], ["B", "Kanku"], ["C", "Joseph"], ["D", "M"], ["E", 43510], ["F", "1ère Primaire"], ["H", "A"]])
    + row(4, [["A", "Ilunga-Mwamba"], ["B", "Kasongo"], ["C", "Grâce"], ["D", "F"], ["E", "03/09/2018"], ["F", "3ème Primaire"]])
    + row(6, [["A", "-Ngoy"], ["B", "@Sarah"], ["C", "=Bénédicte"], ["D", "F"], ["E", 40350], ["F", "1ère Humanité"], ["G", "Scientifique"]])
    + row(7, [["A", "Kanku"], ["B", "Ngalula"], ["C", "Bénédicte"], ["D", "F"], ["E", 42735], ["F", "1ère Sciences"]])
    + '</sheetData><drawing r:id="rId1"/></worksheet>';
  return zipSync({
    "xl/workbook.xml": strToU8(`<?xml version="1.0" ?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><workbookPr${date1904 ? ' date1904="1"' : ""}/><sheets><sheet state="visible" name="Notes" sheetId="1" r:id="rId4"/><sheet state="visible" name="Élèves" sheetId="2" r:id="rId5"/></sheets><definedNames/><calcPr/></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8('<?xml version="1.0" ?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/></Relationships>'),
    "xl/sharedStrings.xml": strToU8(`<?xml version="1.0" ?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.length}" uniqueCount="${strings.length}">${strings.map((text) => `<si><t>${text.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</t></si>`).join("")}</sst>`),
    "xl/worksheets/sheet1.xml": strToU8(`<?xml version="1.0" ?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>${s("Feuille de notes")}</v></c></row></sheetData></worksheet>`),
    "xl/worksheets/sheet2.xml": strToU8(sheet),
  });
}

describe.each([false, true])("IMITATION du format Google Sheets (pas un vrai fichier), calendrier 1904 : %s", (date1904) => {
  it("feuille « Élèves » trouvée en deuxième, titres en ligne 2, ligne vide absente, cases absentes, numéros de ligne d'Excel", async () => {
    const read = await readXlsxBytes(googleSheetsImitation(date1904));
    expect(read.date1904).toBe(date1904);
    const result = analyse(read);
    expect(result.error).toBeUndefined();
    expect(result.headerLine).toBe(2);
    expect(result.rows.map((row) => [row.line, row.state, row.nom, row.postnom, row.prenom, row.birthDate])).toEqual([
      [3, "ready", "Mbala", "Kanku", "Joseph", "2019-02-14"],
      [4, "ready", "Ilunga-Mwamba", "Kasongo", "Grâce", "2018-09-03"],
      [6, "ready", "-Ngoy", "@Sarah", "=Bénédicte", "2010-06-21"],
      [7, "to-place", "Kanku", "Ngalula", "Bénédicte", "2016-12-31"],
    ]);
    expect(result.rows[0].choice).toMatchObject({ className: "1ère Primaire", subClassId: "p1a" });
    expect(result.rows[2].choice).toMatchObject({ className: "1ère Humanité", option: "Scientifique" });
  });
});

// VRAIS fichiers enregistrés par LibreOffice 26.8.3.1 (sources et commandes : __fixtures__/import-excel/sources/LISEZMOI.txt).
describe("vrai fichier LibreOffice 26.8.3", () => {
  const read = async (name: string) => readXlsxBytes(fixture(`libreoffice-26.8.3-${name}.xlsx`));
  const asFile = (name: string) => new File([fixture(`libreoffice-26.8.3-${name}.xlsx`) as BlobPart], `${name}.xlsx`);

  it("accents, tirets, ligne vide, texte = + - @, dates en nombre et en texte, classe inconnue, case vide", async () => {
    const file = await read("accents-dates-texte-formule");
    expect(file.date1904).toBe(false);
    const result = analyse(file);
    expect(result.error).toBeUndefined();
    expect(result.rows.map((row) => [row.line, row.state, row.nom, row.postnom, row.prenom, row.birthDate, row.message])).toEqual([
      [2, "ready", "Mbala", "Kanku", "Joseph", "2019-02-14", ""],
      [3, "ready", "Ilunga-Mwamba", "Kasongo", "Grâce", "2018-09-03", ""],
      [5, "ready", '=HYPERLINK("http://exemple.invalid")', "-Ngoy", "@Sarah", "2010-06-21", ""],
      [6, "to-place", "+Nsimba", "Lukusa", "Esther", "2009-11-11", "Classe inconnue : « 1ère Sciences » n'existe pas. L'élève sera créé dans « Élèves à placer », sans classe : placez-le ensuite."],
      [7, "ready", "Kanku", "Ngalula", "Bénédicte", "2016-12-31", ""],
      [8, "ready", "Mukendi", "Kasongo", "Patrick", "2017-04-05", "Sexe vide : « Masculin » mis par défaut, sexe à vérifier."],
    ]);
    expect(result.rows[0].choice).toMatchObject({ className: "1ère Primaire", subClassId: "p1a" });
    expect(result.rows[2].choice).toMatchObject({ className: "1ère Humanité", option: "Scientifique" });
    expect(result.phoneColumnIgnored).toBe(false);
  });

  it("titre au-dessus, ligne vide, titres en ligne 3, feuille « Élèves » après une autre feuille : numéros de ligne d'Excel", async () => {
    const result = analyse(await read("titres-decales-plusieurs-feuilles"));
    expect(result.error).toBeUndefined();
    expect(result.headerLine).toBe(3);
    expect(result.rows.map((row) => [row.line, row.state, row.nom, row.birthDate])).toEqual([[4, "ready", "Mbala", "2019-02-14"], [5, "ready", "Lumbu", "2017-01-01"]]);
    expect(result.rows[0].choice).toMatchObject({ subClassId: "p1b" });
  });

  it("calendrier 1904 : 14/02/2019 reste le 14/02/2019", async () => {
    const file = await read("calendrier-1904");
    expect(file.date1904).toBe(true);
    expect(analyse(file).rows[0]).toMatchObject({ state: "ready", birthDate: "2019-02-14" });
  });

  it("plusieurs feuilles et aucune « Élèves » : refus clair, aucune feuille lue à sa place", async () => {
    await expect(readImportFile(asFile("plusieurs-feuilles-sans-eleves"))).rejects.toThrow("Le fichier a plusieurs feuilles (« Feuille1 », « Feuille2 ») et aucune ne s'appelle « Élèves » : renommez la feuille des élèves « Élèves », puis réessayez.");
  });

  it("colonnes décalées (date dans Sexe, classe dans Date, date dans Prénom, Nom vide) : toutes les lignes refusées, aucune enregistrée", async () => {
    const result = analyse(await read("colonnes-decalees"));
    expect(result.rows.map((row) => [row.line, row.state])).toEqual([[2, "refused"], [3, "refused"], [4, "refused"], [5, "refused"]]);
    expect(result.rows.map((row) => row.message)).toEqual([
      "Case vide : Nom.",
      "Sexe : écrivez M ou F.",
      "Date de naissance illisible : écrivez jj/mm/aaaa.",
      "Nom, post-nom ou prénom illisible (« 42736 ») : vérifiez que chaque colonne est à sa place.",
    ]);
  });

  it("colonne « Nom » en double : fichier refusé avec un message clair", async () => {
    expect(analyse(await read("colonne-en-double")).error).toBe("La colonne « Nom » apparaît deux fois sur la ligne des titres (ligne 1) : gardez-en une seule, puis réessayez.");
  });

  it("fichier venu d'un CSV avec une colonne Téléphone : colonne ignorée, jamais lue ; 29/02/2016 gardé, 31/02/2017 refusé", async () => {
    const result = analyse(await read("depuis-csv-telephone-nombre"));
    expect(result.error).toBeUndefined();
    expect(result.phoneColumnIgnored).toBe(true);
    expect(result.rows.map((row) => [row.line, row.state, row.nom, row.birthDate])).toEqual([[2, "ready", "Mbala", "2019-02-14"], [3, "ready", "Ilunga", "2016-02-29"], [4, "refused", "Tshala", ""]]);
    expect(result.rows[2].message).toBe("Date de naissance illisible : le 31/02 n'existe pas.");
    expect(result.rows.every((row) => !("phone" in row))).toBe(true);
    expect(JSON.stringify(result.rows)).not.toMatch(/243|810 000/);
  });

  it("modèle du 22/12/2026 (Mode d'emploi, ligne EXEMPLE) ouvert par LibreOffice, enregistré en .ods puis en .xlsx : relu sans perte, exemple jamais importé", async () => {
    const bytes = fixture("libreoffice-26.8.3-modele-acadea-2026-12-22-reenregistre.xlsx");
    const file = await readXlsxBytes(bytes);
    expect(file.rows[0]).toEqual([...IMPORT_HEADERS]);
    expect(file.rows[1]).toEqual([EXAMPLE_ROW_NAME, "MUTOMBO", "Grâce", "F", "14/03/2015", "Maternelle 3", "", ""]);
    const alone = analyse(file);
    expect(alone.error).toBe("Le fichier ne contient aucun élève : remplissez une ligne par élève sous les titres.");
    expect(alone.exampleRowIgnored).toBe(true);
    const filled = analyse({ ...file, rows: [...file.rows, ["Mbala", "Kanku", "Joseph", "M", "14/02/2019", "1ère Primaire", "", "A"]] });
    expect(filled.rows.map((row) => [row.line, row.nom, row.state, row.fileClass])).toEqual([[3, "Mbala", "ready", "1ère Primaire A"]]);
    expect((await readXlsxBytes(bytes, GUIDE_SHEET_NAME)).rows.flat().filter(Boolean).slice(1)).toEqual([...GUIDE_SENTENCES]);
    expect((await readXlsxBytes(bytes, "Classes de l'école")).rows.at(-1)).toEqual([CLASSES_SHEET_NOTE]);
    const validations = Object.entries(unzipSync(bytes)).filter(([path]) => path.startsWith("xl/worksheets/")).map(([, part]) => strFromU8(part)).join("");
    for (const range of ["D2:D501", "F2:F501", "G2:G501", "H2:H501"]) expect(validations).toMatch(new RegExp(`<(?:x:)?dataValidation [^>]*type="list"[^>]*sqref="${range}"|<(?:x:)?dataValidation [^>]*sqref="${range}"[^>]*type="list"`));
  });

  it("modèle Acadéa ouvert par LibreOffice, enregistré en .ods puis en .xlsx : titres, feuille des classes et listes à choisir intacts", async () => {
    const bytes = fixture("libreoffice-26.8.3-modele-acadea-reenregistre.xlsx");
    const file = await readXlsxBytes(bytes);
    // Modèle d'avant le 22/12/2026 (anciens titres) : toujours lu.
    expect(file.rows[0]).toEqual(["Nom", "Post-nom", "Prénom", "Sexe (M/F)", "Date de naissance (jj/mm/aaaa)", "Classe", "Option (Humanités)", "Sous-classe"]);
    expect(analyse(file).error).toBe("Le fichier ne contient aucun élève : remplissez une ligne par élève sous les titres.");
    const classesSheet = await readXlsxBytes(bytes, "Classes de l'école");
    expect(classesSheet.rows.slice(0, 4)).toEqual([["Classe", "Option", "Sous-classe"], ["Maternelle 3", "—", "—"], ["1ère Primaire", "—", "A"], ["1ère Primaire", "—", "B"]]);
    const parts = unzipSync(bytes);
    const workbook = strFromU8(parts["xl/workbook.xml"]);
    expect(workbook).toMatch(/name="listes"[^>]*state="hidden"|state="hidden"[^>]*name="listes"/);
    // Listes à choisir (sexe, classe, option, sous-classe) gardées par LibreOffice sur la feuille « Élèves ».
    const validations = Object.entries(parts).filter(([path]) => path.startsWith("xl/worksheets/")).map(([, part]) => strFromU8(part)).join("");
    for (const range of ["D2:D501", "F2:F501", "G2:G501", "H2:H501"]) expect(validations).toMatch(new RegExp(`<(?:x:)?dataValidation [^>]*type="list"[^>]*sqref="${range}"|<(?:x:)?dataValidation [^>]*sqref="${range}"[^>]*type="list"`));
  });
});
