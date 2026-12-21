// Fabrique les sources .fods (données fictives) des vrais fichiers LibreOffice 26.8.3 de l'import des élèves.
// Conversion ensuite par LibreOffice lui-même (voir LISEZMOI.txt). Aucune colonne Téléphone, sauf dans le fichier
// venu d'un CSV (libreoffice-26.8.3-depuis-csv-telephone-nombre.xlsx), fait pour prouver que la colonne est ignorée.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const here = (name) => fileURLToPath(new URL(name, import.meta.url));
const esc = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const cell = (v) => v === null || v === undefined || v === "" ? "<table:table-cell/>"
  : typeof v === "object" && v.d ? `<table:table-cell table:style-name="date" office:value-type="date" office:date-value="${v.d}"><text:p>${v.d}</text:p></table:table-cell>`
  : typeof v === "number" ? `<table:table-cell office:value-type="float" office:value="${v}"><text:p>${v}</text:p></table:table-cell>`
  : `<table:table-cell office:value-type="string"><text:p>${esc(v)}</text:p></table:table-cell>`;
const table = (name, rows) => `<table:table table:name="${esc(name)}">${rows.map((r) => `<table:table-row>${(r.length ? r : [""]).map(cell).join("")}</table:table-row>`).join("")}</table:table>`;
function fods(sheets, { date1904 = false } = {}) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<office:document xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:number="urn:oasis:names:tc:opendocument:xmlns:datastyle:1.0" office:version="1.3" office:mimetype="application/vnd.oasis.opendocument.spreadsheet">
<office:automatic-styles><number:date-style style:name="jjmmaaaa"><number:day number:style="long"/><number:text>/</number:text><number:month number:style="long"/><number:text>/</number:text><number:year number:style="long"/></number:date-style><style:style style:name="date" style:family="table-cell" style:data-style-name="jjmmaaaa"/></office:automatic-styles>
<office:body><office:spreadsheet>${date1904 ? '<table:calculation-settings><table:null-date table:date-value="1904-01-01"/></table:calculation-settings>' : ""}${sheets.map(([name, rows]) => table(name, rows)).join("")}</office:spreadsheet></office:body></office:document>`;
}
const H = ["Nom", "Post-nom", "Prénom", "Sexe (M/F)", "Date de naissance (jj/mm/aaaa)", "Classe", "Option (Humanités)", "Sous-classe"];
const files = {
  "libreoffice-26.8.3-accents-dates-texte-formule": fods([["Élèves", [H,
    ["Mbala", "Kanku", "Joseph", "M", { d: "2019-02-14" }, "1ère Primaire", "", "A"],
    ["Ilunga-Mwamba", "Kasongo", "Grâce", "F", "03/09/2018", "3ème Primaire"],
    [],
    ['=HYPERLINK("http://exemple.invalid")', "-Ngoy", "@Sarah", "F", { d: "2010-06-21" }, "1ère Humanité", "Scientifique"],
    ["+Nsimba", "Lukusa", "Esther", "F", { d: "2009-11-11" }, "1ère Sciences"],
    ["Kanku", "Ngalula", "Bénédicte", "F", { d: "2016-12-31" }, "Maternelle 3"],
    ["Mukendi", "Kasongo", "Patrick", "", "05/04/2017", "3ème Primaire"],
  ]]]),
  "libreoffice-26.8.3-titres-decales-plusieurs-feuilles": fods([
    ["Notes", [["Feuille sans rapport", "x"], ["Nom", "Classe"], ["Personne", "Aucune"]]],
    ["Élèves", [["C.S. Exemple — liste des élèves 2026-2027"], [], H,
      ["Mbala", "Kanku", "Joseph", "M", { d: "2019-02-14" }, "1ère Primaire", "", "B"],
      ["Lumbu", "Ngoy", "Sarah", "F", "01/01/2017", "3ème Primaire"]]],
  ]),
  "libreoffice-26.8.3-calendrier-1904": fods([["Élèves", [H, ["Mbala", "Kanku", "Joseph", "M", { d: "2019-02-14" }, "1ère Primaire", "", "A"]]]], { date1904: true }),
  "libreoffice-26.8.3-plusieurs-feuilles-sans-eleves": fods([["Feuille1", [H, ["Mbala", "Kanku", "Joseph", "M", { d: "2019-02-14" }, "1ère Primaire", "", "A"]]], ["Feuille2", [["autre"]]]]),
  "libreoffice-26.8.3-colonnes-decalees": fods([["Élèves", [H,
    ["", "Mbala", "Kanku", "Joseph", "M", { d: "2019-02-14" }, "1ère Primaire"],
    ["Ilunga", "Mwamba", "Grâce", { d: "2018-09-03" }, "F", "3ème Primaire"],
    ["Kabeya", "Tshibangu", "Daniel", "M", "1ère Primaire", { d: "2010-06-21" }],
    ["Tshala", "Kabongo", { d: "2017-01-01" }, "F", "01/01/2017", "3ème Primaire"],
  ]]]),
  "libreoffice-26.8.3-colonne-en-double": fods([["Élèves", [[...H, "Nom"], ["Mbala", "Kanku", "Joseph", "M", { d: "2019-02-14" }, "1ère Primaire", "", "A", "Autre"]]]]),
};
for (const [name, xml] of Object.entries(files)) writeFileSync(here(`${name}.fods`), xml);
console.log(Object.keys(files).join("\n"));
