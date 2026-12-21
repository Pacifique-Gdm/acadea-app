// Lecture des fichiers Excel de l'import des élèves (conditions de Pacifique du 20/12/2026) :
// vrais fichiers (Excel, Google Sheets, LibreOffice), dates exactes, accents, fichiers trop gros / abîmés / piégés refusés.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { importTemplateBytes, readImportFile, readXlsxBytes, refusedRowsBytes, TOO_BIG_MESSAGE, UNREADABLE_FILE_MESSAGE } from "./studentExcelFile";
import { analyseImportRows, schoolPlacementChoices } from "../utils/studentExcelImport";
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
const choices = schoolPlacementChoices({ classChoices: ["Maternelle 3", "1ère Primaire", "1ère Humanité"], classes, options, schoolId: "s1", schoolYearId: "y1" });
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
    expect(result.rows[0]).toMatchObject({ phone: "243810000101", choice: { className: "1ère Primaire", subClassId: "p1a" } });
    expect(result.rows[2].choice).toMatchObject({ className: "1ère Humanité", option: "Scientifique" });
  });

  it("classeur neuf en calendrier 1904 (ancien Excel sur Mac) : 14/02/2019 reste le 14/02/2019", async () => {
    const read = await readXlsxBytes(fixture("excel-classeur-1904.xlsx"));
    expect(read.date1904).toBe(true);
    expect(analyse(read).rows[0]).toMatchObject({ state: "ready", birthDate: "2019-02-14", birthDisplay: "14/02/2019" });
  });
});

// Fichiers faits par Pacifique dans Google Sheets et LibreOffice (téléchargés en .xlsx), même contenu que le modèle rempli.
describe.each(["google-sheets", "libreoffice"])("vrais fichiers %s", (source) => {
  const files = existsSync(FIXTURES) ? readdirSync(FIXTURES).filter((name) => name.startsWith(source) && name.endsWith(".xlsx")) : [];
  it.skipIf(!files.length)("lus sans erreur, dates exactes, accents gardés", async () => {
    for (const name of files) {
      const result = analyse(await readXlsxBytes(fixture(name)));
      expect(result.error, name).toBeUndefined();
      expect(result.rows.find((row) => row.prenom === "Joseph")?.birthDate, name).toBe("2019-02-14");
      expect(result.rows.some((row) => row.prenom === "Grâce"), name).toBe(true);
      expect(result.rows.some((row) => row.nom === "Kanku-Mbala" && row.prenom === "Bénédicte"), name).toBe(true);
    }
  });
});

describe("modèle et lignes refusées fabriqués par Acadéa", () => {
  it("le modèle se relit : titres, feuille des classes, listes à choisir, caractères spéciaux protégés", async () => {
    const bytes = importTemplateBytes({ choices, options, schoolName: "C.S. « Grâce » & Fils <test>" });
    const read = await readXlsxBytes(bytes);
    expect(read.rows[0]).toEqual(["Nom", "Post-nom", "Prénom", "Sexe (M/F)", "Date de naissance (jj/mm/aaaa)", "Classe", "Option (Humanités)", "Sous-classe", "Téléphone"]);
    expect(read.date1904).toBe(false);
  });

  it("les lignes refusées se relisent avec la raison à côté", async () => {
    const read = await readXlsxBytes(refusedRowsBytes([{ line: 6, state: "refused", nom: "Mukendi", postnom: "Kasongo", prenom: "Bénédicte", sexe: "", birthDisplay: "05/04/2017", birthDate: "", fileClass: "3ème Primaire", phone: "", message: "Case vide : Sexe." }]));
    expect(read.rows[1]).toEqual(["Mukendi", "Kasongo", "Bénédicte", undefined, "05/04/2017", "3ème Primaire", undefined, undefined, undefined, "Ligne 6 : Case vide : Sexe."]);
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
    const bytes = refusedRowsBytes([{ line: 3, state: "refused", nom: "=1+1", postnom: "@moi", prenom: "-x", sexe: "M", birthDisplay: "01/01/2015", birthDate: "", fileClass: "+3", phone: "+243 810 000 101", message: "Case vide : Classe." }]);
    const files = unzipSync(bytes);
    const sheet = strFromU8(files["xl/worksheets/sheet1.xml"]);
    expect(sheet).not.toMatch(/<f[ >]/);
    expect(sheet).toContain('<c r="A2" t="inlineStr" s="3"><is><t xml:space="preserve">=1+1</t></is></c>');
    expect(sheet).toContain('<c r="B2" t="inlineStr" s="3">');
    expect(sheet).toContain('<c r="C2" t="inlineStr" s="3">');
    expect(strFromU8(files["xl/styles.xml"])).toContain('<xf numFmtId="49" applyNumberFormat="1" quotePrefix="1"/></cellXfs>');
    expect((await readXlsxBytes(bytes)).rows[1].slice(0, 3)).toEqual(["=1+1", "@moi", "-x"]);
  });
});

describe("modèle téléchargé : un .xlsx complet et valide", () => {
  const files = unzipSync(importTemplateBytes({ choices, options, schoolName: "C.S. Grâce" }));
  const read = (path: string) => strFromU8(files[path]);
  it("toutes les parties obligatoires sont là et déclarées (types de contenu, liens, classeur, styles, feuilles)", () => {
    expect(Object.keys(files).sort()).toEqual(["[Content_Types].xml", "_rels/.rels", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/workbook.xml",
      "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml", "xl/worksheets/sheet3.xml"]);
    const types = read("[Content_Types].xml");
    expect(types).toContain('<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>');
    for (const part of ["/xl/workbook.xml", "/xl/styles.xml", "/xl/worksheets/sheet1.xml", "/xl/worksheets/sheet2.xml", "/xl/worksheets/sheet3.xml"]) expect(types).toContain(`PartName="${part}"`);
    expect(read("_rels/.rels")).toContain('Target="xl/workbook.xml"');
    const rels = read("xl/_rels/workbook.xml.rels");
    for (const target of ["worksheets/sheet1.xml", "worksheets/sheet2.xml", "worksheets/sheet3.xml", "styles.xml"]) expect(rels).toContain(`Target="${target}"`);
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
    expect(read("xl/styles.xml")).toMatch(/<fonts count="2">[\s\S]*<fills count="3">[\s\S]*<borders count="1">[\s\S]*<cellStyleXfs count="1">[\s\S]*<cellXfs count="4">/);
  });
  it("textes rangés directement dans les cases (sans partage de chaînes) : permis par le format et lu partout", () => {
    expect(files["xl/sharedStrings.xml"]).toBeUndefined();
    expect(read("xl/worksheets/sheet1.xml")).toContain('t="inlineStr"');
    expect(read("xl/worksheets/sheet1.xml")).not.toContain('t="s"');
  });
  it("feuilles : « Élèves » visible en premier, listes cachées, colonne date au format texte", () => {
    expect(read("xl/workbook.xml")).toMatch(/<sheet name="Élèves" sheetId="1" r:id="rId1"\/><sheet name="Classes de l&apos;école" sheetId="2" r:id="rId2"\/><sheet name="listes" sheetId="3" state="hidden" r:id="rId3"\/>/);
    expect(read("xl/worksheets/sheet1.xml")).toContain('<col min="5" max="5" width="20" customWidth="1" style="2"/>');
  });
});

// IMITATIONS (pas de vrais fichiers) : XML écrit comme le font Google Sheets et LibreOffice Calc à l'export .xlsx
// (chaînes partagées, nombres « 43346.0 », « t="n" », date1904="false", texte enrichi, préfixes « x: »).
// À remplacer par de vrais fichiers google-sheets*.xlsx / libreoffice*.xlsx dès que Pacifique les fournit (test plus haut).
describe.each([
  { source: "Google Sheets (imité)", files: {
    "xl/workbook.xml": '<?xml version="1.0" ?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><workbookPr/><sheets><sheet state="visible" name="Élèves" sheetId="1" r:id="rId4"/><sheet state="visible" name="Classes de l\'école" sheetId="2" r:id="rId5"/></sheets><definedNames/><calcPr/></workbook>',
    "xl/_rels/workbook.xml.rels": '<?xml version="1.0" ?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/></Relationships>',
    "xl/sharedStrings.xml": '<?xml version="1.0" ?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="20" uniqueCount="20"><si><t>Nom</t></si><si><t>Post-nom</t></si><si><t>Prénom</t></si><si><t>Sexe (M/F)</t></si><si><t>Date de naissance (jj/mm/aaaa)</t></si><si><t>Classe</t></si><si><t>Option (Humanités)</t></si><si><t>Sous-classe</t></si><si><t>Téléphone</t></si><si><t>Mbala</t></si><si><t>Kanku</t></si><si><t>Joseph</t></si><si><t>M</t></si><si><t>1ère Primaire</t></si><si><t>A</t></si><si><t>Ilunga</t></si><si><t>Mwamba</t></si><si><t>Grâce</t></si><si><t>F</t></si><si><t>03/09/2018</t></si><si><t>Kanku-Mbala</t></si><si><t>Ngalula</t></si><si><t>Bénédicte</t></si><si><t>1ère Humanité</t></si><si><t>Scientifique</t></si></sst>',
    "xl/worksheets/sheet1.xml": '<?xml version="1.0" ?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><outlinePr summaryBelow="0" summaryRight="0"/></sheetPr><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr customHeight="1" defaultColWidth="12.63" defaultRowHeight="15.75"/><sheetData>'
      + '<row r="1"><c r="A1" s="1" t="s"><v>0</v></c><c r="B1" s="1" t="s"><v>1</v></c><c r="C1" s="1" t="s"><v>2</v></c><c r="D1" s="1" t="s"><v>3</v></c><c r="E1" s="1" t="s"><v>4</v></c><c r="F1" s="1" t="s"><v>5</v></c><c r="G1" s="1" t="s"><v>6</v></c><c r="H1" s="1" t="s"><v>7</v></c><c r="I1" s="1" t="s"><v>8</v></c></row>'
      + '<row r="2"><c r="A2" s="2" t="s"><v>9</v></c><c r="B2" s="2" t="s"><v>10</v></c><c r="C2" s="2" t="s"><v>11</v></c><c r="D2" s="2" t="s"><v>12</v></c><c r="E2" s="3"><v>43510.0</v></c><c r="F2" s="2" t="s"><v>13</v></c><c r="H2" s="2" t="s"><v>14</v></c><c r="I2" s="2"><v>2.43810000101E11</v></c></row>'
      + '<row r="3"><c r="A3" s="2" t="s"><v>15</v></c><c r="B3" s="2" t="s"><v>16</v></c><c r="C3" s="2" t="s"><v>17</v></c><c r="D3" s="2" t="s"><v>18</v></c><c r="E3" s="2" t="s"><v>19</v></c><c r="F3" s="2" t="s"><v>13</v></c><c r="H3" s="2" t="s"><v>14</v></c></row>'
      + '<row r="4"><c r="A4" s="2" t="s"><v>20</v></c><c r="B4" s="2" t="s"><v>21</v></c><c r="C4" s="2" t="s"><v>22</v></c><c r="D4" s="2" t="s"><v>18</v></c><c r="E4" s="3"><v>40350.0</v></c><c r="F4" s="2" t="s"><v>23</v></c><c r="G4" s="2" t="s"><v>24</v></c></row>'
      + '</sheetData><drawing r:id="rId1"/></worksheet>',
    "xl/worksheets/sheet2.xml": '<?xml version="1.0" ?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData/></worksheet>',
  } },
  { source: "LibreOffice Calc (imité)", files: {
    "xl/workbook.xml": '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<x:workbook xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><x:fileVersion appName="Calc"/><x:workbookPr backupFile="false" showObjects="all" date1904="false"/><x:workbookProtection/><x:bookViews><x:workbookView showHorizontalScroll="true" activeTab="0"/></x:bookViews><x:sheets><x:sheet name="Élèves" sheetId="1" state="visible" r:id="rId2"/></x:sheets><x:calcPr iterateCount="100" refMode="A1"/></x:workbook>',
    "xl/_rels/workbook.xml.rels": '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>',
    "xl/sharedStrings.xml": '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<x:sst xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="22" uniqueCount="19"><x:si><x:t xml:space="preserve">Nom</x:t></x:si><x:si><x:t xml:space="preserve">Post-nom</x:t></x:si><x:si><x:t xml:space="preserve">Prénom</x:t></x:si><x:si><x:t xml:space="preserve">Sexe (M/F)</x:t></x:si><x:si><x:t xml:space="preserve">Date de naissance (jj/mm/aaaa)</x:t></x:si><x:si><x:t xml:space="preserve">Classe</x:t></x:si><x:si><x:t xml:space="preserve">Option (Humanités)</x:t></x:si><x:si><x:t xml:space="preserve">Sous-classe</x:t></x:si><x:si><x:t xml:space="preserve">Téléphone</x:t></x:si><x:si><x:t xml:space="preserve">Mbala</x:t></x:si><x:si><x:t xml:space="preserve">Kanku</x:t></x:si><x:si><x:t xml:space="preserve">Joseph</x:t></x:si><x:si><x:t xml:space="preserve">M</x:t></x:si><x:si><x:t xml:space="preserve">1ère Primaire</x:t></x:si><x:si><x:t xml:space="preserve">A</x:t></x:si><x:si><x:t xml:space="preserve">Ilunga</x:t></x:si><x:si><x:t xml:space="preserve">Mwamba</x:t></x:si><x:si><x:r><x:rPr><x:b val="true"/><x:sz val="10"/><x:rFont val="Arial"/></x:rPr><x:t xml:space="preserve">Gr</x:t></x:r><x:r><x:t xml:space="preserve">âce</x:t></x:r></x:si><x:si><x:t xml:space="preserve">F</x:t></x:si><x:si><x:t xml:space="preserve">Kanku-Mbala</x:t></x:si><x:si><x:t xml:space="preserve">Ngalula</x:t></x:si><x:si><x:t xml:space="preserve">B&#233;n&#xE9;dicte</x:t></x:si><x:si><x:t xml:space="preserve">1ère Humanité</x:t></x:si><x:si><x:t xml:space="preserve">Scientifique</x:t></x:si></x:sst>',
    "xl/worksheets/sheet1.xml": '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:sheetPr filterMode="false"><x:pageSetUpPr fitToPage="false"/></x:sheetPr><x:dimension ref="A1:I4"/><x:sheetData>'
      + '<x:row r="1" customFormat="false" ht="12.8" hidden="false" customHeight="false" outlineLevel="0" collapsed="false"><x:c r="A1" s="0" t="s"><x:v>0</x:v></x:c><x:c r="B1" s="0" t="s"><x:v>1</x:v></x:c><x:c r="C1" s="0" t="s"><x:v>2</x:v></x:c><x:c r="D1" s="0" t="s"><x:v>3</x:v></x:c><x:c r="E1" s="0" t="s"><x:v>4</x:v></x:c><x:c r="F1" s="0" t="s"><x:v>5</x:v></x:c><x:c r="G1" s="0" t="s"><x:v>6</x:v></x:c><x:c r="H1" s="0" t="s"><x:v>7</x:v></x:c><x:c r="I1" s="0" t="s"><x:v>8</x:v></x:c></x:row>'
      + '<x:row r="2" customFormat="false" ht="12.8" hidden="false" customHeight="false" outlineLevel="0" collapsed="false"><x:c r="A2" s="0" t="s"><x:v>9</x:v></x:c><x:c r="B2" s="0" t="s"><x:v>10</x:v></x:c><x:c r="C2" s="0" t="s"><x:v>11</x:v></x:c><x:c r="D2" s="0" t="s"><x:v>12</x:v></x:c><x:c r="E2" s="1" t="n"><x:v>43510</x:v></x:c><x:c r="F2" s="0" t="s"><x:v>13</x:v></x:c><x:c r="G2" s="0"/><x:c r="H2" s="0" t="s"><x:v>14</x:v></x:c><x:c r="I2" s="0" t="n"><x:v>243810000101</x:v></x:c></x:row>'
      + '<x:row r="3" customFormat="false" ht="12.8" hidden="false" customHeight="false" outlineLevel="0" collapsed="false"><x:c r="A3" s="0" t="s"><x:v>15</x:v></x:c><x:c r="B3" s="0" t="s"><x:v>16</x:v></x:c><x:c r="C3" s="0" t="s"><x:v>17</x:v></x:c><x:c r="D3" s="0" t="s"><x:v>18</x:v></x:c><x:c r="E3" s="1" t="n"><x:v>43346.4999999884</x:v></x:c><x:c r="F3" s="0" t="s"><x:v>13</x:v></x:c><x:c r="H3" s="0" t="s"><x:v>14</x:v></x:c></x:row>'
      + '<x:row r="4" customFormat="false" ht="12.8" hidden="false" customHeight="false" outlineLevel="0" collapsed="false"><x:c r="A4" s="0" t="s"><x:v>19</x:v></x:c><x:c r="B4" s="0" t="s"><x:v>20</x:v></x:c><x:c r="C4" s="0" t="s"><x:v>21</x:v></x:c><x:c r="D4" s="0" t="s"><x:v>18</x:v></x:c><x:c r="E4" s="0" t="str"><x:f>DATE(2010;6;21)</x:f><x:v>21/06/2010</x:v></x:c><x:c r="F4" s="0" t="s"><x:v>22</x:v></x:c><x:c r="G4" s="0" t="s"><x:v>23</x:v></x:c></x:row>'
      + '</x:sheetData></x:worksheet>',
  } },
])("fichier au format $source", ({ files }) => {
  it("lu sans erreur : dates exactes (nombre ou texte), accents et tirets gardés, téléphone en nombre lu en entier", async () => {
    const bytes = zipSync(Object.fromEntries(Object.entries(files).map(([path, xml]) => [path, strToU8(xml)])));
    const read = await readXlsxBytes(bytes);
    expect(read.date1904).toBe(false);
    const result = analyse(read);
    expect(result.error).toBeUndefined();
    expect(result.rows.map((row) => [row.line, row.state, row.nom, row.prenom, row.birthDate])).toEqual([
      [2, "ready", "Mbala", "Joseph", "2019-02-14"],
      [3, "ready", "Ilunga", "Grâce", "2018-09-03"],
      [4, "ready", "Kanku-Mbala", "Bénédicte", "2010-06-21"],
    ]);
    expect(result.rows[0].phone).toBe("243810000101");
    expect(result.rows[2].choice).toMatchObject({ className: "1ère Humanité", option: "Scientifique" });
  });
});
