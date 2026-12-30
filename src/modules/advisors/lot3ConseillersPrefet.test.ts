// Revue de Pacifique du 16/12/2026, lot 3 : Accueil des Conseillers et du Préfet, Enseignants, Élèves du Menu.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { AdvisorStudent } from "./advisorService";
import { advisorStudentAllLabel, advisorStudentFilterChoices, advisorStudentFilterSummary, applyAdvisorStudentFilter } from "./advisorStudentsFilter";
import { advisorStudentsPdfColumns } from "./advisorStudentsPdf";
import { studyDashboardCardIcons } from "../studies/PrefectCardIcons";
// 29/12/2026 (Pacifique) : un seul bouton « PDF » partagé (PdfButton), icône et mot « PDF », jamais « Télécharger ».

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const between = (source: string, from: string, to: string) => source.slice(source.indexOf(from), source.indexOf(to));
const student = (id: string, className: string, section: string, option?: string): AdvisorStudent => ({ id, name: `Élève ${id}`, matricule: `M${id}`, className, section, gender: "F", status: "ACTIVE", option });

describe("Accueil : petites icônes, 3 cartes par rangée (téléphone et ordinateur)", () => {
  it("Conseiller pédagogique : les 6 cartes ont une icône", () => {
    const portal = read("./PedagogicalAdvisorPortal.tsx");
    expect((between(portal, "const cards = [", "] as const;").match(/, [A-Z][A-Za-z]+\],/g) ?? []).length).toBe(5);
    expect(portal).toContain("...cards.map(([label, value, tone, icon]) => ({ label, value, missing: overview.error ? \"—\" : undefined, tone, icon }))");
    expect(portal).toContain('icon: ClipboardCheck, onClick: () => setActiveTab("visits")');
  });

  it("Conseiller d'orientation : les 6 cartes ont une icône", () => {
    const dashboard = between(read("./OrientationAdvisorPortal.tsx"), 'activeTab === "dashboard"', 'activeTab === "students"');
    expect((dashboard.match(/\{ label: "/g) ?? []).length).toBe(6);
    expect((dashboard.match(/, icon: [A-Z][A-Za-z]+/g) ?? []).length).toBe(6);
  });

  it("Préfet : 6 cartes du haut avec icône et sans petit texte ; 9 cartes du bas avec icône", () => {
    const section = read("../studies/PrefectDashboardSection.tsx");
    expect((section.match(/\{ label: "/g) ?? []).length).toBe(6);
    expect((section.match(/, icon: [A-Z][A-Za-z]+/g) ?? []).length).toBe(6);
    expect(section).not.toContain("detail:");
    expect(section).not.toMatch(/des conseillers pédagogiques|des conseillers d'orientation|élèves pointés|Indisponibilités d'enseignants approuvées/);
    const portal = read("../studies/StudyDirectorPortal.tsx");
    const labels = [...between(portal, "const dashboardCards = [", "] as const;").matchAll(/\["([^"]+)"/g)].map((match) => match[1]);
    expect(labels).toHaveLength(9);
    for (const label of labels) expect(studyDashboardCardIcons[label], label).toBeTruthy();
    expect(portal).toContain("icon: studyDashboardCardIcons[label]");
  });

  it("la situation des paiements du Préfet ne change pas (pourcentages seulement)", () => {
    const payments = read("../studies/PrefectPaymentsSection.tsx");
    expect(payments).toContain("Aucun montant affiché.");
    expect(payments).not.toMatch(/amount|currency|formatMoney/i);
  });
});

describe("Enseignants des Conseillers : petit tableau Classe | Cours | Périodes", () => {
  const contents = read("./AdvisorContents.tsx");
  it("plus de note sous le titre, un tableau dans chaque carte", () => {
    expect(contents).not.toContain("Affectations en lecture seule");
    expect(contents).toContain("<TeacherCoursesTable courses={teacher.courses} />");
    for (const header of ["Classe</th>", "Cours</th>", "Périodes</th>"]) expect(contents).toContain(header);
    expect(contents).toContain('className="mt-2 w-full table-fixed');
  });
});

describe("Élèves du Menu des Conseillers : filtres et PDF", () => {
  const students = [student("1", "6e B", "Secondaire", "Scientifique"), student("2", "10e A", "Secondaire"), student("3", "2e A", "Primaire")];

  it("les valeurs dépendent du filtre choisi, dans l'ordre naturel et sans vide", () => {
    expect(advisorStudentFilterChoices(students, "class")).toEqual(["2e A", "6e B", "10e A"]);
    expect(advisorStudentFilterChoices(students, "section")).toEqual(["Primaire", "Secondaire"]);
    expect(advisorStudentFilterChoices(students, "option")).toEqual(["Scientifique"]);
    expect(applyAdvisorStudentFilter(students, { kind: "section", value: "Secondaire" }).map((row) => row.id)).toEqual(["1", "2"]);
    expect(applyAdvisorStudentFilter(students, { kind: "option", value: "Scientifique" }).map((row) => row.id)).toEqual(["1"]);
    expect(applyAdvisorStudentFilter(students, { kind: "class", value: "" })).toHaveLength(3);
  });

  it("textes en français, courts sur téléphone", () => {
    expect(advisorStudentAllLabel("class")).toBe("Toutes les classes");
    expect(advisorStudentAllLabel("option", true)).toBe("Options");
    expect(advisorStudentAllLabel("option", false, true)).toBe("Aucune option");
    expect(advisorStudentFilterSummary({ kind: "class", value: "6e B" }, " Kab ")).toEqual(["Classe : 6e B", "Recherche : Kab"]);
  });

  it("PDF sans aucune colonne d'argent ; colonne Option seulement s'il y en a une", () => {
    expect(advisorStudentsPdfColumns(students).map((column) => column.header)).toEqual(["Nom complet", "Matricule", "Sexe", "Classe", "Section", "Option"]);
    expect(advisorStudentsPdfColumns(students.slice(1)).map((column) => column.header)).not.toContain("Option");
    expect(advisorStudentsPdfColumns(students)[2].render(students[0], 0)).toBe("Féminin");
    expect(read("./advisorStudentsPdf.ts")).not.toMatch(/payment|paiement|amount|balance|solde/i);
  });

  it("à droite de la recherche : Filtre, Valeur, PDF ; plus de note au-dessus des tiroirs du Menu", () => {
    const contents = read("./AdvisorContents.tsx");
    const studentsBlock = between(contents, "export function AdvisorStudentsContent", "export function AdvisorGradesContent");
    const order = ['aria-label="Rechercher un élève"', 'aria-label="Filtre"', 'aria-label="Valeur"', "<PdfButton"].map((text) => studentsBlock.indexOf(text));
    expect(order.every((index) => index > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(studentsBlock).toContain("md:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]");
    expect(contents).not.toContain("Lecture seule, sans aucune information d'argent");
    expect(contents).not.toContain("Cotes en lecture seule (moyenne de la classe par période)");
    expect(contents).not.toContain('<p className="text-sm text-slate-600">Lecture seule.</p>');
    for (const portal of ["./PedagogicalAdvisorPortal.tsx", "./OrientationAdvisorPortal.tsx"]) expect(read(portal)).toContain("<AdvisorStudentsContent scope={scope} pdf={{ school, year }} />");
    expect(contents).not.toMatch(/>\s*Actualiser\s*</);
  });
});
