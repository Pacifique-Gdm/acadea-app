// Import Excel des élèves, variante B (maquette validée par Pacifique le 19/12/2026).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { SchoolClassRecord, Student } from "../types";
import { analyseImportRows, IMPORT_HEADERS, IMPORT_SEX_DEFAULT_NOTE, parseBirthDate, PHONE_IGNORED_MESSAGE, schoolPlacementChoices, type CellValue } from "./studentExcelImport";
import { studentsToPlace } from "./studentPlacement.js";
import { feeAppliesToStudent } from "./feeTargets";
import { feeAppliesToStudent as statsFeeAppliesToStudent } from "./stats";

const scope = { schoolId: "s1", schoolYearId: "y1", active: true };
const classes = [
  { id: "p1", name: "1ère Primaire", ...scope },
  { id: "p1a", name: "1ère Primaire A", parentClassId: "p1", subClassLabel: "A", ...scope },
  { id: "p1b", name: "1ère Primaire B", parentClassId: "p1", subClassLabel: "B", ...scope },
  { id: "p3", name: "3ème Primaire", ...scope },
  { id: "h1", name: "1ère Humanité", ...scope },
] as SchoolClassRecord[];
const options = ["Scientifique", "Commerciale", "Pédagogie"];
const choices = schoolPlacementChoices({ classChoices: ["Maternelle 3", "1ère Primaire", "2ème Primaire", "3ème Primaire", "4ème Primaire", "1ère Humanité", "2ème Humanité"], classes, options, schoolId: "s1", schoolYearId: "y1" });
const header = [...IMPORT_HEADERS] as CellValue[];
const existing = [{ nom: "Mwamba", postnom: "Ilunga", prenom: "Jean", matricule: "ACD-26-0012", status: "ACTIVE" }] as Student[];
const analyse = (rows: CellValue[][], allowedSections: Student["section"][] = []) => analyseImportRows({ sheetRows: [header, ...rows], choices, options, existingStudents: existing, allowedSections: allowedSections as never });

describe("lecture du fichier et contrôle ligne par ligne", () => {
  const result = analyse([
    ["Mbala", "Kanku", "Joseph", "M", "14/02/2019", "1ère Primaire", "", "A"],
    ["Ilunga", "Mwamba", "Grâce", "f", new Date(Date.UTC(2018, 8, 3)), "2ème primaire", "", "", ""],
    ["Kabeya", "Tshibangu", "Daniel", "M", "21/06/2010", "1ère Humanité", "Scientifique", "", ""],
    ["Nsimba", "Lukusa", "Esther", "F", "11/11/2009", "1ère Sciences", "", "", ""],
    ["Mukendi", "Kasongo", "Patrick", "", "05/04/2017", "3ème Primaire", "", "", ""],
    ["Lumbu", "Ngoy", "Sarah", "F", "30/08/2008", "2ème Humanité", "", "", ""],
    ["Kalala", "Mbuyi", "David", "M", "17/01/2019", "1ère Primaire", "", "", ""],
    ["Kabeya", "Tshibangu", "Daniel", "M", "21/06/2010", "1ère Humanité Scientifique", "", "", ""],
    ["Tshala", "Kabongo", "Ruth", "F", "31/02/2017", "3ème Primaire", "", "", ""],
    ["Mwamba", "Ilunga", "Jean", "M", "12/05/2016", "4ème Primaire", "", "", ""],
    [null, "", "", "", "", "", "", "", ""],
    ["Kanku", "Mbala", "Marie", "F", 44384, "Maternelle 3", "", "", ""],
  ]);
  const line = (n: number) => result.rows.find((row) => row.line === n)!;

  it("compte prêts, à placer et à corriger (lignes vides ignorées, numéros de ligne Excel)", () => {
    // 23/12/2026 (Pacifique, « Sexe obligatoire ») : la ligne 6 (Sexe vide) n'est plus refusée : prête, Masculin à vérifier.
    expect([result.ready, result.toPlace, result.refused]).toEqual([5, 1, 5]);
    expect(result.rows.map((row) => row.line)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13]);
  });

  it("ligne prête : classe officielle, option, sous-classe, date et sexe lus", () => {
    expect(line(2)).toMatchObject({ state: "ready", birthDate: "2019-02-14", fileClass: "1ère Primaire A", choice: { className: "1ère Primaire", subClassId: "p1a" } });
    expect(line(3)).toMatchObject({ state: "ready", sexe: "F", birthDate: "2018-09-03", choice: { className: "2ème Primaire" } });
    expect(line(4)).toMatchObject({ state: "ready", choice: { className: "1ère Humanité", option: "Scientifique" } });
    expect(line(13)).toMatchObject({ state: "ready", birthDate: "2021-07-07" });
  });

  it("classe inconnue : élève à placer, sans classe, la classe du fichier reste visible", () => {
    expect(line(5)).toMatchObject({ state: "to-place", fileClass: "1ère Sciences", section: "Secondaire" });
    expect(line(5).choice).toBeUndefined();
    expect(line(5).message).toBe("Classe inconnue : « 1ère Sciences » n'existe pas. L'élève sera créé dans « Élèves à placer », sans classe : placez-le ensuite.");
  });

  it("Sexe vide (23/12/2026) : « Masculin » par défaut, marque « sexe à vérifier » et mention dans le rapport", () => {
    expect(line(6)).toMatchObject({ state: "ready", sexe: "M", sexToVerify: true, message: IMPORT_SEX_DEFAULT_NOTE });
    expect(line(2).sexToVerify).toBeUndefined();
    const other = analyse([["Kasa", "Mbo", "Lea", "X", "05/04/2017", "3ème Primaire", "", "", ""]]);
    expect(other.rows[0]).toMatchObject({ state: "refused" });
    expect(other.rows[0].sexToVerify).toBeUndefined();
    // Les autres cases obligatoires restent obligatoires.
    const emptyBirth = analyse([["Kasa", "Mbo", "Lea", "", "", "3ème Primaire", "", "", ""]]);
    expect(emptyBirth.rows[0]).toMatchObject({ state: "refused" });
    expect(emptyBirth.rows[0].message).toMatch(/^Case vide : /);
  });

  it("refus : case vide, option et sous-classe manquantes, date impossible, élève déjà existant", () => {
    expect(line(7).message).toBe("Option manquante : choisissez Scientifique, Commerciale ou Pédagogie.");
    expect(line(8).message).toBe("Sous-classe manquante : A ou B.");
    expect(line(10).message).toBe("Date de naissance illisible : le 31/02 n'existe pas.");
    expect(line(11).message).toBe("Élève déjà existant : même nom, post-nom et prénom (ACD-26-0012).");
  });

  it("doublon dans le fichier : la première ligne est gardée, la suivante refusée avec les deux numéros", () => {
    expect(line(4).state).toBe("ready");
    expect(line(9)).toMatchObject({ state: "refused", message: "Deux fois dans le fichier (lignes 4 et 9) : seule la ligne 4 est gardée." });
  });
});

describe("garde-fous", () => {
  it("noms réservés « __proto__ » et « constructor » : ligne refusée, jamais utilisés comme clé", () => {
    const result = analyse([
      ["__proto__", "B", "C", "M", "01/01/2015", "3ème Primaire", "", "", ""],
      ["A", "Constructor", "C", "M", "01/01/2015", "3ème Primaire", "", "", ""],
      ["A", "B", "C", "M", "01/01/2015", "__PROTO__", "", "", ""],
      ["Mbala", "Kanku", "Ruth", "F", "01/01/2015", "3ème Primaire", "", "", ""],
    ]);
    expect(result.rows.map((row) => row.state)).toEqual(["refused", "refused", "refused", "ready"]);
    expect(result.rows[0].message).toBe("Texte interdit : « __proto__ » ne peut pas être utilisé. Corrigez la case.");
    expect(result.rows[1].message).toBe("Texte interdit : « Constructor » ne peut pas être utilisé. Corrigez la case.");
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
  it("texte qui commence par = + - @ : gardé comme texte, jamais calculé", () => {
    const result = analyse([["=Mbala", "@moi", "-Ruth", "F", "01/01/2015", "3ème Primaire", "", "", "+Kanku"]]);
    expect(result.rows[0]).toMatchObject({ state: "ready", nom: "=Mbala", postnom: "@moi", prenom: "-Ruth" });
  });
  it("nom avec des chiffres ou une erreur Excel (colonne décalée) : ligne refusée, jamais enregistrée", () => {
    const result = analyse([["=1+1", "B", "C", "F", "01/01/2015", "3ème Primaire"], ["A", "#N/A", "C", "F", "01/01/2015", "3ème Primaire"]]);
    expect(result.rows.map((row) => [row.state, row.message])).toEqual([
      ["refused", "Nom, post-nom ou prénom illisible (« =1+1 ») : vérifiez que chaque colonne est à sa place."],
      ["refused", "Nom, post-nom ou prénom illisible (« #N/A ») : vérifiez que chaque colonne est à sa place."],
    ]);
  });
});

describe("ligne des titres et colonnes (jamais de mauvaises données en silence)", () => {
  const student = ["Mbala", "Kanku", "Joseph", "M", "14/02/2019", "1ère Primaire", "", "A"] as CellValue[];
  const sheet = (rows: CellValue[][]) => analyseImportRows({ sheetRows: rows, choices, options, existingStudents: [], allowedSections: [] });
  it("titres sur la ligne 3 (titre de l'école au-dessus, ligne vide) : trouvés, numéros de ligne d'Excel gardés", () => {
    const result = sheet([["C.S. Exemple — liste 2026-2027"], [], header, student, [], ["Ilunga", "Mwamba", "Grâce", "F", "03/09/2018", "2ème Primaire"]]);
    expect(result.error).toBeUndefined();
    expect(result.headerLine).toBe(3);
    expect(result.rows.map((row) => [row.line, row.state])).toEqual([[4, "ready"], [6, "ready"]]);
  });
  it("titres plus bas que la ligne 5 : refus clair", () => {
    expect(sheet([[], [], [], [], [], header, student]).error).toBe("Ce fichier n'est pas le modèle Acadéa : les titres Nom, Post-nom, Prénom, Sexe, Date de naissance et Classe doivent être sur une des 5 premières lignes de la feuille « Élèves ». Téléchargez le modèle.");
  });
  it("colonne obligatoire absente (Post-nom, Prénom) : refus clair au lieu d'élèves sans prénom", () => {
    const withoutFirstNames = header.filter((title) => title !== "Prénom" && title !== "Post-nom");
    expect(sheet([withoutFirstNames, ["Mbala", "M", "14/02/2019", "1ère Primaire"]]).error).toBe("Colonne manquante sur la ligne des titres (ligne 1) : Post-nom, Prénom. Téléchargez le modèle.");
  });
  it("colonne en double : refus clair", () => {
    expect(sheet([[...header, "Classe"], student]).error).toBe("La colonne « Classe » apparaît deux fois sur la ligne des titres (ligne 1) : gardez-en une seule, puis réessayez.");
  });
  it("colonne Téléphone (« Téléphone », « Tel », « Phone », « GSM ») : ignorée, jamais lue, message affiché", () => {
    for (const title of ["Téléphone", "Tel. parent", "Phone", "GSM"]) {
      const result = sheet([[...header, title], [...student, "+243 810 000 101"], ["Ilunga", "Mwamba", "Grâce", "F", "03/09/2018", "2ème Primaire", "", "", "0810000102"]]);
      expect(result.phoneColumnIgnored, title).toBe(true);
      expect(result.rows.map((row) => row.state), title).toEqual(["ready", "ready"]);
      expect(JSON.stringify(result.rows), title).not.toMatch(/243|0810000102/);
      expect(result.rows.every((row) => !("phone" in row)), title).toBe(true);
    }
    expect(sheet([header, student]).phoneColumnIgnored).toBe(false);
    expect(PHONE_IGNORED_MESSAGE).toBe("La colonne Téléphone est ignorée.");
  });
  it("une ligne remplie seulement dans une colonne ignorée (téléphone, colonne inconnue) n'est pas un élève", () => {
    const result = sheet([[...header, "Téléphone", "Remarque"], student, ["", "", "", "", "", "", "", "", "0810000102", "x"]]);
    expect(result.rows.map((row) => row.line)).toEqual([2]);
  });
  it("modèle sans colonne Téléphone", () => {
    // 22/12/2026 (accord de Pacifique) : titres plus clairs ; les anciens titres restent lus.
    expect(IMPORT_HEADERS).toEqual(["Nom", "Post-nom", "Prénom", "Sexe (M ou F)", "Date de naissance (jj/mm/aaaa)", "Classe", "Option (Humanités seulement)", "Sous-classe (si la classe en a une)"]);
    const old = analyseImportRows({ sheetRows: [["Nom", "Post-nom", "Prénom", "Sexe (M/F)", "Date de naissance (jj/mm/aaaa)", "Classe", "Option (Humanités)", "Sous-classe"], ["Mbala", "Kanku", "Joseph", "M", "14/02/2019", "1ère Primaire", "", "A"]], choices, options, existingStudents: [], allowedSections: [] });
    expect(old.rows.map((row) => [row.nom, row.state, row.fileClass])).toEqual([["Mbala", "ready", "1ère Primaire A"]]);
  });
  it("fichier qui n'est pas le modèle, ou vide", () => {
    expect(analyseImportRows({ sheetRows: [["a", "b"], ["c", "d"]], choices, options, existingStudents: [], allowedSections: [] }).error).toMatch(/pas le modèle Acadéa/);
    expect(analyse([]).error).toMatch(/aucun élève/);
  });

  it("classe d'une autre section que celles du compte : refusée, jamais créée", () => {
    const result = analyse([["A", "B", "C", "M", "01/01/2015", "3ème Primaire", "", "", ""], ["D", "E", "F", "M", "01/01/2009", "1ère Sciences", "", "", ""]], ["Maternelle"]);
    expect(result.rows.map((row) => row.state)).toEqual(["refused", "refused"]);
  });

  it("classe inconnue dont la section ne se devine pas : à corriger", () => {
    expect(analyse([["A", "B", "C", "M", "01/01/2015", "Classe bleue", "", "", ""]]).rows[0]).toMatchObject({ state: "refused" });
  });

  it("dates : Excel, texte et dates impossibles", () => {
    expect(parseBirthDate("7/7/2021")).toMatchObject({ iso: "2021-07-07" });
    expect(parseBirthDate("2021-07-07")).toMatchObject({ iso: "2021-07-07" });
    expect(parseBirthDate("hier")).toHaveProperty("error");
    // Nombre Excel avec heure ou petit arrondi : toujours le bon jour (ni la veille, ni le lendemain).
    expect(parseBirthDate(43346)).toMatchObject({ iso: "2018-09-03" });
    expect(parseBirthDate(43345.99999999)).toMatchObject({ iso: "2018-09-03" });
    expect(parseBirthDate(43346.99)).toMatchObject({ iso: "2018-09-03" });
    expect(parseBirthDate(41884, true)).toMatchObject({ iso: "2018-09-03" });
    expect(parseBirthDate("03/09/2018")).toMatchObject({ iso: "2018-09-03" });
    expect(parseBirthDate("31/04/2015")).toMatchObject({ error: "Date de naissance illisible : le 31/04 n'existe pas." });
  });

  it("feuille « Classes de l'école » : seulement des classes officielles, avec option et sous-classe", () => {
    expect(choices.filter((item) => item.className === "1ère Primaire").map((item) => item.subClassLabel)).toEqual(["A", "B"]);
    expect(choices.filter((item) => item.className === "1ère Humanité").map((item) => item.option)).toEqual(options);
    expect(schoolPlacementChoices({ classChoices: ["1ère Sciences"], classes, options, schoolId: "s1", schoolYearId: "y1" })).toEqual([]);
  });
});

describe("élèves à placer et frais", () => {
  const toPlace = { id: "x", schoolId: "s1", schoolYearId: "y1", nom: "Nsimba", postnom: "", prenom: "", className: "", section: "Secondaire", importedClassLabel: "1ère Sciences", status: "ACTIVE", toPlace: true };
  it("un élève sans classe est dans « Élèves à placer » (groupe « Sans classe »)", () => {
    const groups = studentsToPlace(classes, [toPlace], "s1", "y1");
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ code: "no-class", section: "Secondaire" });
    expect(groups[0].students[0].id).toBe("x");
  });

  it("aucun frais tant qu'il n'est pas placé, même un frais de toute l'école", () => {
    const student = toPlace as unknown as Student;
    expect(feeAppliesToStudent({ className: undefined } as never, student)).toBe(false);
    expect(statsFeeAppliesToStudent({ className: "", schoolId: "s1" } as never, student)).toBe(false);
    expect(feeAppliesToStudent({ className: undefined } as never, { ...student, className: "3ème Primaire" })).toBe(true);
    expect(feeAppliesToStudent({ className: undefined } as never, { ...student, toPlace: undefined } as never)).toBe(true);
  });
});

describe("écran Élèves : « Inscrire un élève » seul ; « Importer les élèves » dans le Menu", () => {
  const module = readFileSync("src/modules/students/StudentsModule.tsx", "utf8");
  it("« Inscrire un élève » seul à sa place ; l'import est passé dans le Menu, pour les mêmes personnes", () => {
    // 23/12/2026 (accord de Pacifique) : remplace « Inscrire un élève » | « Importer les élèves » (20/12/2026). Le bouton
    // « Importer les élèves » va dans le Menu, famille « Personnes », juste après « Élèves à placer ».
    const start = module.lastIndexOf("<div", module.indexOf("data-inscrire>"));
    const block = module.slice(start, module.indexOf("</div>", start));
    expect(block).toMatch(/className="primary-button[^"]*"/);
    expect(block).toMatch(/\/> Inscrire un élève\s*<\/button>/);
    expect(block).not.toContain("Importer");
    expect(module).toMatch(/studentCapabilities\.canCreate && \(\s*\/\/[^\n]*\n[^\n]*\n\s*<div className="grid min-w-0 grid-cols-1" data-inscrire>/);
    expect(module).not.toMatch(/aria-label="Importer les élèves"|\/> Importer les élèves/);
    expect(module).not.toContain("ImportStudentsDrawer");
    expect(module).not.toContain("Ajouter un élève");
  });

  it("compte rendu : aucun frais tant qu'ils ne sont pas placés, et le nombre d'élèves à placer", () => {
    const drawer = readFileSync("src/components/students/ImportStudentsDrawer.tsx", "utf8");
    expect(drawer).toContain("ils ne doivent aucun frais tant qu'ils ne sont pas placés");
    expect(drawer).toContain("{`Ouvrir «\\u00a0Élèves\\u00a0à\\u00a0placer\\u00a0»\\u00a0(${toPlace})`}");
  });
  it("aucun téléphone envoyé au serveur par l'import ; « La colonne Téléphone est ignorée. » dans l'aperçu", () => {
    const drawer = readFileSync("src/components/students/ImportStudentsDrawer.tsx", "utf8");
    expect(drawer).toMatch(/address: "",\s*\/\/[^\n]*\n\s*phone: "",/);
    expect(drawer).not.toMatch(/row\.phone|\.phone\b/);
    expect(drawer).toContain("{analysis.phoneColumnIgnored && <p");
    expect(drawer).toContain("{PHONE_IGNORED_MESSAGE}</p>}");
  });
});
