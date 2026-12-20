// Lecture des fichiers Excel de l'import des élèves (conditions de Pacifique du 20/12/2026) :
// vrais fichiers (Excel, Google Sheets, LibreOffice), dates exactes, accents, fichiers trop gros / abîmés / piégés refusés.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { strToU8, zipSync } from "fflate";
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
    expect(bomb.length).toBeLessThan(5 * 1024 * 1024);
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
