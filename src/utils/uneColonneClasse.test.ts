import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildSecretaryStatistics } from "../modules/secretary/secretaryStatistics";
import type { HistoricalDebt } from "../services/financialTransactions";
import type { SchoolClass, SchoolClassRecord, Student } from "../types";
import { schoolClassOptionKey, schoolClassRecordId } from "../services/schoolSubclasses";
import { controlArrearsPdfSections } from "./controlArrearsPdf";
import { controlPaymentsPdfSections } from "./controlPaymentsPdf";
import { medicalRecordPdfSections } from "../modules/secretary/medicalRecordPdf";
import { formatCurrencyMoney } from "./currency";
import { overpaidMoney, remainingMoney, sumMoney } from "./money";
import { pdfSection, pdfTable, type PdfTableColumn } from "./pdf";
import { schoolOptionDisplayName } from "./schoolOptions";
import { savedClassLabel, sortByStudentClass, studentClassLabel } from "./studentClassLabel";

// Demande de Pacifique (30/12/2026) : une seule colonne « Classe », partout ; les montants ne bougent pas.
const school = { schoolOptionDisplayNames: { Sciences: "Sciences", "Commerciale et Gestion": "Commerciale et Gestion", "Coupe et Couture": "Coupe et Couture" } };
const LEVELS: SchoolClass[] = ["Maternelle 1", "5ème Primaire", "7ème CTEB", "8ème CTEB", "1ère Humanité", "2ème Humanité", "3ème Humanité"];
const OPTIONS = ["Sciences", "Commerciale et Gestion", "Coupe et Couture", undefined];
const parent = (name: SchoolClass) => schoolClassRecordId("ecole", "annee", name);
const classes: SchoolClassRecord[] = LEVELS.map((name) => ({ id: parent(name), schoolId: "ecole", schoolYearId: "annee", name, active: true }) as SchoolClassRecord);
for (const letter of ["A", "B"]) {
  classes.push({ id: `cteb-${letter}`, schoolId: "ecole", schoolYearId: "annee", name: `7ème CTEB ${letter}`, parentClassId: parent("7ème CTEB"), subClassLabel: letter, active: true } as SchoolClassRecord);
  classes.push({ id: `sciences-${letter}`, schoolId: "ecole", schoolYearId: "annee", name: `1ère Sciences ${letter}`, parentClassId: parent("1ère Humanité"), option: "Sciences", classOptionKey: schoolClassOptionKey(parent("1ère Humanité"), "Sciences"), subClassLabel: letter, active: true } as SchoolClassRecord);
}

/** 336 élèves fictifs, dans le désordre : options, sous-classes, options manquantes, accents. */
const NAMES = ["Zola", "Éwanga", "Abeke", "Mbuyi", "Ilunga", "Élonga", "Nsimba"];
const students: Student[] = Array.from({ length: 336 }, (_, index) => {
  const className = LEVELS[(index * 5) % LEVELS.length];
  const option = /Humanité/.test(className) ? OPTIONS[(index * 3) % OPTIONS.length] : undefined;
  const letter = Math.floor(index / 28) % 2 ? "A" : "B";
  const subClassId = className === "7ème CTEB" ? `cteb-${letter}` : className === "1ère Humanité" && option === "Sciences" ? `sciences-${letter}` : undefined;
  return {
    id: `eleve-${index}`, schoolId: "ecole", schoolYearId: "annee", matricule: `M-${1000 + index}`, nom: NAMES[(index * 11 + Math.floor(index / 7)) % NAMES.length], postnom: `Fictif${index % 13}`, prenom: `Test${index}`,
    className, classId: parent(className), option, subClassId, classOptionKey: subClassId && option ? schoolClassOptionKey(parent(className), option) : undefined,
  } as unknown as Student;
});

const cells = (html: string) => [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)]
  .map((row) => [...row[1].matchAll(/<td[^>]*><span class="cell-inner">([\s\S]*?)<\/span><\/td>/g)].map((cell) => cell[1].replace(/<wbr>|&shy;|\u00ad/g, "")))
  .filter((row) => row.length > 0);
const headers = (html: string) => [...html.matchAll(/<th[^>]*><span class="cell-inner">([^<]*)<\/span><\/th>/g)].map((cell) => cell[1].replace("&#039;", "'"));
const cents = (text: string) => Math.round(Number(text.replace(/[^\d,-]/g, "").replace(",", ".")) * 100);
const total = (rows: string[][], column: number) => rows.reduce((sum, row) => sum + cents(row[column]), 0);

/** Copie FIGÉE des deux tableaux d'avant (version 1.109.0) : elle sert seulement de comparaison. */
const oldOption = (student: Student) => (student.option?.trim() ? schoolOptionDisplayName(school, student.option) : "—");
function oldPayments<Row extends { student: Student }>(rows: Row[], balanceOf: (row: Row) => ReturnType<typeof balance>, money: (value: number) => string) {
  const columns: PdfTableColumn<Row>[] = [
    { header: "Nom de l'élève", render: ({ student }) => `${student.nom} ${student.postnom} ${student.prenom}`.trim() },
    { header: "Matricule", render: ({ student }) => student.matricule },
    { header: "Classe", render: ({ student }) => student.className },
    { header: "Option", render: ({ student }) => oldOption(student) },
    { header: "Montant prévu", render: (row) => money(balanceOf(row).expected), align: "right" },
    { header: "Montant payé", render: (row) => money(balanceOf(row).paid), align: "right" },
    { header: "Solde restant", render: (row) => money(balanceOf(row).remaining), align: "right" },
  ];
  if (rows.some((row) => balanceOf(row).overpaid > 0)) columns.push({ header: "Trop-perçu", render: (row) => money(balanceOf(row).overpaid), align: "right" });
  return pdfSection("Élèves filtrés", pdfTable(columns, rows, "Aucun élève ne correspond aux filtres appliqués.", { fitContent: true }));
}
function oldArrears(list: Student[], details: Record<string, HistoricalDebt[]>, currency: "USD" | "CDF") {
  const rows = list.map((student) => ({ student, total: sumMoney((details[student.id] ?? []).filter((debt) => debt.currency === currency).map((debt) => debt.remaining)) }));
  return pdfTable([
    { header: "Élève", render: ({ student }) => `${student.nom} ${student.postnom} ${student.prenom}`.trim(), weight: 32 },
    { header: "Classe", render: ({ student }) => student.className?.trim() || "—", weight: 17 },
    { header: "Option", render: ({ student }) => oldOption(student), weight: 15 },
    { header: "Matricule", render: ({ student }) => student.matricule, weight: 16 },
    { header: "Total restant", render: (row) => formatCurrencyMoney(row.total, currency), align: "right", weight: 20 },
  ], rows, "Aucun élève ne correspond au critère.", { fitContent: true });
}
const balance = (index: number, currency: "USD" | "CDF") => {
  // En centimes entiers, pour des montants exacts : 120,35 $ et plus, 250 000,50 FC et plus.
  const cents = currency === "USD" ? 12_035 + index * 17 : 25_000_050 + index * 12_505;
  const expected = cents / 100, paid = (index % 9 === 0 ? cents + 500 : index % 4 === 0 ? 0 : Math.round(cents / 3)) / 100;
  return { expected, paid, remaining: remainingMoney(expected, paid), overpaid: overpaidMoney(expected, paid) };
};

describe.each(["USD", "CDF"] as const)("PDF avant et après, sur les mêmes 336 élèves (%s)", (currency) => {
  const money = (value: number) => formatCurrencyMoney(value, currency);

  it("Contrôle des paiements : mêmes élèves, mêmes montants au centime ; seuls l'ordre et la colonne changent", () => {
    const rows = students.map((student, index) => ({ student, index }));
    const balanceOf = (row: (typeof rows)[number]) => balance(row.index, currency);
    const before = oldPayments(rows, balanceOf, money), after = controlPaymentsPdfSections(rows, balanceOf, money, school, classes).join("");
    expect(headers(before)).toEqual(["Nom de l'élève", "Matricule", "Classe", "Option", "Montant prévu", "Montant payé", "Solde restant", "Trop-perçu"]);
    expect(headers(after)).toEqual(["Nom de l'élève", "Matricule", "Classe", "Montant prévu", "Montant payé", "Solde restant", "Trop-perçu"]);
    const old = cells(before), now = cells(after);
    expect([old.length, now.length]).toEqual([336, 336]);
    const moneyByStudent = (list: string[][], from: number) => Object.fromEntries(list.map((row) => [row[1], [row[0], ...row.slice(from)]]));
    expect(moneyByStudent(now, 3)).toEqual(moneyByStudent(old, 4));
    for (const column of [3, 4, 5, 6]) expect(total(now, column)).toBe(total(old, column + 1));
    expect(total(now, 3)).toBeGreaterThan(0);
  });

  it("Rapport d'arriérés : mêmes élèves, mêmes arriérés au centime, même détail des dettes", () => {
    const debt = (student: Student, index: number, money: "USD" | "CDF"): HistoricalDebt => {
      const { expected, paid, remaining } = balance(index, money);
      return { studentId: student.id, schoolYearId: "2025", yearName: "2025-2026", feeTypeId: "f", feeName: "Minerval", expected, paid, remaining, currency: money };
    };
    const details = Object.fromEntries(students.map((student, index) => [student.id, [debt(student, index, "USD"), debt(student, index + 1, "CDF")]]));
    const ordered = sortByStudentClass(students, (student) => student, school, classes);
    const [summary] = controlArrearsPdfSections(ordered, details, currency, school, classes);
    const detail = (list: Student[]) => cells(controlArrearsPdfSections(list, details, currency, school, classes)[1]).map((row) => row.join("|")).sort();
    const old = cells(oldArrears(students, details, currency)), now = cells(summary);
    expect(headers(summary)).toEqual(["Élève", "Classe", "Matricule", "Total restant"]);
    expect([old.length, now.length]).toEqual([336, 336]);
    expect(Object.fromEntries(now.map((row) => [row[2], [row[0], row[3]]]))).toEqual(Object.fromEntries(old.map((row) => [row[3], [row[0], row[4]]])));
    expect(total(now, 3)).toBe(total(old, 4));
    expect(detail(ordered)).toEqual(detail(students));
  });
});

describe("le nom de classe et l'ordre", () => {
  it("option et sous-classe dans « Classe » ; sans option : ni tiret ni vide", () => {
    const labels = new Set(students.map((student) => studentClassLabel(student, school, classes)));
    for (const label of ["Maternelle 1", "8ème CTEB", "7ème CTEB A", "7ème CTEB B", "1ère Sciences A", "1ère Humanité", "2ème Coupe et Couture", "3ème Commerciale et Gestion"]) expect(labels).toContain(label);
    for (const label of labels) expect(label).not.toMatch(/—|\s-|Humanité \S|\s{2}|^\s|\s$/);
    expect(studentClassLabel({ className: "1ère Humanité", option: "Sciences" }, { schoolOptionDisplayNames: { Sciences: "Sciences physiques" } })).toBe("1ère Sciences physiques");
  });

  it("école ou classes absentes (parent, fiche médicale) : « 1ère Humanité », jamais vide", () => {
    const student = { id: "a", nom: "Zola", postnom: "", prenom: "Anne", matricule: "M-1", sexe: "F", className: "1ère Humanité" } as Student;
    expect(studentClassLabel(student)).toBe("1ère Humanité");
    expect(studentClassLabel({ ...student, option: "Sciences", subClassId: "inconnue" })).toBe("1ère Sciences");
    const record = { id: "r", studentId: "a" } as Parameters<typeof medicalRecordPdfSections>[1];
    expect(medicalRecordPdfSections(student, record).join("")).toContain("1ère Humanité");
    // Fiche médicale : seul le nom de la classe peut changer.
    const other = { ...student, option: "Sciences" };
    expect(medicalRecordPdfSections(other, record, { schoolOptionDisplayNames: { Sciences: "Technologies" } }).join("").replace("1ère Technologies", "1ère Sciences"))
      .toBe(medicalRecordPdfSections(other, record).join(""));
  });
  it("jamais la sous-classe d'une autre école ou d'une autre année", () => {
    const [student] = students.filter((item) => item.subClassId === "cteb-A");
    expect(studentClassLabel(student, school, classes.map((item) => ({ ...item, schoolId: "autre" })))).toBe("7ème CTEB");
    expect(studentClassLabel(student, school, classes.map((item) => ({ ...item, schoolYearId: "2024" })))).toBe("7ème CTEB");
  });

  it("niveau, option, sous-classe, puis nom en ordre alphabétique français", () => {
    const ordered = sortByStudentClass(students, (student) => student, school, classes);
    const groups = [...new Set(ordered.map((student) => studentClassLabel(student, school, classes)))];
    expect(groups).toEqual(["Maternelle 1", "5ème Primaire", "7ème CTEB A", "7ème CTEB B", "8ème CTEB",
      "1ère Humanité", "1ère Commerciale et Gestion", "1ère Coupe et Couture", "1ère Sciences A", "1ère Sciences B",
      "2ème Humanité", "2ème Commerciale et Gestion", "2ème Coupe et Couture", "2ème Sciences",
      "3ème Humanité", "3ème Commerciale et Gestion", "3ème Coupe et Couture", "3ème Sciences"]);
    const names = [...new Set(ordered.filter((student) => student.className === "8ème CTEB").map((student) => student.nom))];
    expect(names).toEqual(["Abeke", "Élonga", "Éwanga", "Ilunga", "Mbuyi", "Nsimba", "Zola"].filter((name) => names.includes(name)));
    expect(names.length).toBeGreaterThan(3);
  });

  it("nom de classe déjà enregistré (sanction) : même écriture, donnée inchangée", () => {
    expect(savedClassLabel("3ème Humanité Sciences")).toBe("3ème Sciences");
    for (const label of ["3ème Humanité", "7ème CTEB A", "Maternelle 1", ""]) expect(savedClassLabel(label)).toBe(label);
  });

  // Restent : le texte de recherche de la Coordination, et le nom enregistré dans une sanction (donnée inchangée).
  it("aucun PDF n'a de colonne « Option », et aucun écran n'a sa propre règle", () => {
    const sources = (readdirSync("src", { recursive: true }) as string[]).filter((path) => /\.tsx?$/.test(path) && !path.includes(".test."))
      .map((path) => [path.replaceAll("\\", "/"), readFileSync(`src/${path}`, "utf8")] as const);
    expect(sources.filter(([, code]) => /header:\s*"option"/i.test(code)).map(([path]) => path)).toEqual([]);
    expect(sources.filter(([, code]) => /\$\{student\.className\} \$\{(option|student\.option)/.test(code)).map(([path]) => path)).toEqual(["utils/coordinationSupervision.ts", "utils/discipline.ts"]);
  }, 30_000);
});

describe("aperçu d'un PDF", () => {
  const source = readFileSync("src/utils/pdf.ts", "utf8").replace(/\r\n/g, "\n");
  const shell = source.slice(source.indexOf("function openPdfViewerShell"), source.indexOf("function showPdfInViewer"));
  it("barre du haut : le titre, « PDF » et ✕ seulement ; « Ouvrir le PDF » dans la page, sous le message du téléphone", () => {
    const toolbar = shell.slice(shell.indexOf('<div class="acadea-pdf-viewer__toolbar">'), shell.indexOf('<div class="acadea-pdf-viewer__body">'));
    expect(toolbar.match(/<(button|a) /g)).toHaveLength(2);
    expect(toolbar).toMatch(/data-pdf-download[\s\S]*data-pdf-close/);
    expect(shell).not.toMatch(/Imprimer|data-pdf-print|data-pdf-zoom/);
    const message = shell.slice(shell.indexOf("data-pdf-mobile-message>"), shell.indexOf("<iframe data-pdf-frame"));
    expect(message).toContain("Ouvrir le PDF</a>");
  });
});

describe("statistiques du Secrétaire", () => {
  const { classRows } = buildSecretaryStatistics(students, []);
  const label = (row: { className?: string; option?: string }) => studentClassLabel({ className: row.className as SchoolClass, option: row.option === "—" ? undefined : row.option } as Student, school);
  it("total égal au nombre d'élèves ; deux options d'un même niveau restent deux lignes", () => {
    expect(classRows.reduce((sum, row) => sum + row.count, 0)).toBe(students.length);
    expect(classRows.reduce((sum, row) => sum + row.percentage, 0)).toBeCloseTo(100, 0);
    const second = classRows.filter((row) => row.className === "2ème Humanité");
    expect(second.map(label).sort()).toEqual(["2ème Commerciale et Gestion", "2ème Coupe et Couture", "2ème Humanité", "2ème Sciences"]);
    for (const row of second) expect(row.count).toBe(students.filter((student) => student.className === "2ème Humanité" && (student.option ?? "—") === row.option).length);
    expect(new Set(classRows.map(label)).size).toBe(classRows.length);
  });
});

describe("fiche de l'élève dans Contrôle (école et Coordination)", () => {
  const css = readFileSync("src/styles/ficheActions.css", "utf8").replace(/\r\n/g, "\n");
  const desktop = css.slice(css.indexOf("@media only screen and (min-width: 1024px)"));
  it("ordinateur : icône à gauche de la croix ; téléphone : rien ne change", () => {
    expect(desktop).toContain("[data-fiche-actions] { flex-direction: row-reverse;");
    expect(css.replace(desktop, "").replace(/\/\*[^]*?\*\//g, "")).not.toContain("data-fiche-actions");
    for (const path of ["src/modules/control/ControlModule.tsx", "src/modules/coordination/CoordinationStudentRecord.tsx"])
      expect(readFileSync(path, "utf8")).toContain('<div className="flex shrink-0 flex-col items-end gap-2" data-fiche-actions>');
    // Au téléphone, la Coordination garde le mot « PDF ».
    expect(readFileSync("src/modules/coordination/CoordinationStudentRecord.tsx", "utf8")).toMatch(/<PdfButton (?![^\n]*iconOnly)[^\n]*\/>/);
  });
});
