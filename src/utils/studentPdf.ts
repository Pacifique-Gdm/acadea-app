import { countLabel } from "./plural";
import type { School, SchoolClass, SchoolClassRecord, SchoolYear, Student } from "../types";
import { pdfInfoGrid, pdfSection, pdfTable, renderAcadPdfPreview } from "./pdf";
import type { PdfTableColumn } from "./pdf";
import { classGroupKey, sortByStudentClass, studentClassLabel } from "./studentClassLabel";
import { compareStudentsAlphabetically } from "./studentSearch.js";
import { displayStudentBirthDate } from "./studentBirthDate";
import { formatPercentFr } from "./percentFr";
import { sexLabel } from "./sexLabel";

/** Tableaux PDF (petit lot d'affichage n° 3, 23/12/2026) : date de naissance au format de l'application (jj/mm/aaaa),
 *  jamais « 2012-09-25 » ; « — » si elle manque ou ne se lit pas, au lieu de « Non renseignée ». */
export function pdfStudentBirthDate(value?: string) {
  const shown = displayStudentBirthDate(value);
  return shown === "Non renseignée" ? "—" : shown;
}

export function sortStudentsAlphabeticallyForPdf<T extends Pick<Student, "id" | "nom" | "postnom" | "prenom">>(students: T[]) {
  return [...students].sort(compareStudentsAlphabetically);
}

export async function exportStudentsPdf(school: School, year: SchoolYear, students: Student[], filters: string[], classes: readonly SchoolClassRecord[] = []) {
  const orderedStudents = sortStudentsAlphabeticallyForPdf(students);
  // Décision de Pacifique (22/12/2026) : une seule colonne « Classe », libellée comme à l'écran (« 4ème Mécanique »,
  // via studentClassLabel.ts), sans colonne Option. Même appel que StudentsModule.tsx.
  const totalLabelColspan = 4;
  const studentColumns: PdfTableColumn<Student>[] = [
    { header: "Matricule", render: (student) => student.matricule || "-" },
    { header: "Nom complet", render: (student) => [student.nom, student.postnom, student.prenom].filter(Boolean).join(" ").trim() || "-" },
    { header: "Sexe", render: (student) => sexLabel(student.sexe) || "-", align: "center" },
    { header: "Classe", render: (student) => studentClassLabel(student, school, classes) || "-", oneLine: true },
    { header: "Date de naissance", render: (student) => pdfStudentBirthDate(student.birthDate) },
  ];
  await renderAcadPdfPreview({ vectorText: true,
    filename: `eleves-${year.name}.pdf`,
    title: "Liste des élèves",
    school,
    year,
    subtitle: `Filtres appliqués : ${filters.join(" | ")}`,
    studentCount: orderedStudents.length,
    sections: [
      pdfSection(
        "Élèves",
        pdfTable(
          studentColumns,
          orderedStudents,
          "Aucun élève ne correspond aux filtres appliqués.",
          { fitContent: true,
            footerHtml: `
              <tr>
                <td colspan="${totalLabelColspan}">Total élèves</td>
                <td class="align-right">${orderedStudents.length}</td>
              </tr>
            `,
          },
        ),
      ),
    ],
  });
}

export function calculateStudentAge(birthDate?: string) {
  if (!birthDate) return null;
  const date = new Date(`${birthDate.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(date.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - date.getFullYear();
  const birthdayThisYear = new Date(today.getFullYear(), date.getMonth(), date.getDate());
  if (today < birthdayThisYear) age -= 1;
  return age >= 0 ? age : null;
}

export interface AgeHomogeneityPdfContext {
  sectionLabel?: string;
  classLabel?: string;
  statusLabel?: string;
}

export async function exportAgeHomogeneityPdf(school: School, year: SchoolYear, students: Student[], context: AgeHomogeneityPdfContext = {}, classes: readonly SchoolClassRecord[] = []) {
  type StudentAgeDetailRow = {
    index: number;
    student: Student;
    age: number | null;
    theoreticalAge: number | null;
    situation: "Âge normal" | "En avance" | "En retard" | "Non déterminé";
    observation: string;
  };
  type AgeHomogeneitySummaryRow = {
    index: number;
    className: string;
    minAge: number | null;
    maxAge: number | null;
    averageAge: number | null;
    normal: number;
    early: number;
    late: number;
    total: number;
    homogeneityRate: number;
  };

  const theoreticalAgeByClass = new Map<SchoolClass, number>([
    ["Maternelle 1", 3],
    ["Maternelle 2", 4],
    ["Maternelle 3", 5],
    ["1ère Primaire", 6],
    ["2ème Primaire", 7],
    ["3ème Primaire", 8],
    ["4ème Primaire", 9],
    ["5ème Primaire", 10],
    ["6ème Primaire", 11],
    ["7ème CTEB", 12],
    ["8ème CTEB", 13],
    ["1ère Humanité", 14],
    ["2ème Humanité", 15],
    ["3ème Humanité", 16],
    ["4ème Humanité", 17],
  ]);
  const sortedStudents = sortByStudentClass(students, (student) => student, school, classes);
  const detailRows: StudentAgeDetailRow[] = sortedStudents.map((student, index) => {
    const age = calculateStudentAge(student.birthDate);
    const theoreticalAge = theoreticalAgeByClass.get(student.className) ?? null;
    const situation =
      age === null || theoreticalAge === null
        ? "Non déterminé"
        : age < theoreticalAge
          ? "En avance"
          : age > theoreticalAge
            ? "En retard"
            : "Âge normal";
    const observation =
      age === null
        ? "Date de naissance absente ou invalide"
        : theoreticalAge === null
          ? "Âge théorique non défini"
          : situation === "Âge normal"
            ? "Conforme"
            : situation;
    return { index: index + 1, student, age, theoreticalAge, situation, observation };
  });
  // Regroupé par classe et option enregistrées ; le nom ne sert qu'à être lu.
  const representedClasses = [...new Set(detailRows.map((row) => classGroupKey(row.student)))];
  const summaryRows: AgeHomogeneitySummaryRow[] = representedClasses.map((classKey) => {
    const classRows = detailRows.filter((row) => classGroupKey(row.student) === classKey);
    if (classRows.length === 0) return null;
    const knownAgeRows = classRows.filter((row) => row.age !== null);
    const ages = knownAgeRows.map((row) => row.age as number);
    const normal = classRows.filter((row) => row.situation === "Âge normal").length;
    const early = classRows.filter((row) => row.situation === "En avance").length;
    const late = classRows.filter((row) => row.situation === "En retard").length;
    return {
      index: 0,
      className: studentClassLabel(classRows[0].student, school),
      minAge: ages.length ? Math.min(...ages) : null,
      maxAge: ages.length ? Math.max(...ages) : null,
      averageAge: ages.length ? ages.reduce((sum, age) => sum + age, 0) / ages.length : null,
      normal,
      early,
      late,
      total: classRows.length,
      homogeneityRate: knownAgeRows.length ? Math.round((normal / knownAgeRows.length) * 100) : 0,
    };
  })
    .filter((row): row is Omit<AgeHomogeneitySummaryRow, "index"> & { index: number } => Boolean(row))
    .map((row, index) => ({ ...row, index: index + 1 }));
  const missingBirthDateCount = detailRows.filter((row) => row.age === null).length;
  const formatAge = (age: number | null) => (age === null ? "—" : `${age} ans`);
  const formatAverageAge = (age: number | null) => (age === null ? "—" : `${age.toFixed(1).replace(".", ",")} ans`);

  await renderAcadPdfPreview({ vectorText: true,
    filename: `homogeneite-age-${year.name}.pdf`,
    title: "Tableau d'homogénéité d'âge",
    school,
    year,
    subtitle: "Synthèse et détail de l'homogénéité d'âge scolaire",
    sections: [
      pdfSection(
        "Informations de calcul",
        pdfInfoGrid([
          { label: "Élèves analysés", value: detailRows.length },
          { label: "Classes représentées", value: summaryRows.length },
          { label: "Section", value: context.sectionLabel || "Toutes les sections" },
          { label: "Classe", value: context.classLabel || "Toutes les classes" },
          { label: "Statut", value: context.statusLabel || "Tous les statuts" },
          { label: "Date de calcul", value: new Intl.DateTimeFormat("fr-FR").format(new Date()) },
          {
            label: "Données manquantes",
            value: missingBirthDateCount > 0 ? `${countLabel(missingBirthDateCount, "élève")} sans date de naissance exploitable` : "Aucune",
          },
        ], { className: "age-calculation-info-grid", columns: 7 }),
      ),
      pdfSection(
        "Synthèse de l'homogénéité d'âge scolaire par classe",
        pdfTable(
          [
            { header: "N°", render: (row) => row.index, align: "center" },
            { header: "Classe", render: (row) => row.className, oneLine: true },
            { header: "Effectif total", render: (row) => row.total, align: "center" },
            { header: "Âge minimum", render: (row) => formatAge(row.minAge), align: "center" },
            { header: "Âge maximum", render: (row) => formatAge(row.maxAge), align: "center" },
            { header: "Âge moyen", render: (row) => formatAverageAge(row.averageAge), align: "center" },
            { header: "Élèves à l'âge normal", render: (row) => row.normal, align: "center" },
            { header: "Élèves en avance", render: (row) => row.early, align: "center" },
            { header: "Élèves en retard", render: (row) => row.late, align: "center" },
            { header: "Taux d'homogénéité", render: (row) => formatPercentFr(row.homogeneityRate), align: "center" },
          ],
          summaryRows,
          "Aucune donnée d'âge exploitable pour les élèves sélectionnés.", { fitContent: true }),
      ),
      pdfSection(
        "Détail de l'homogénéité d'âge scolaire par élève",
        pdfTable(
          [
            { header: "N°", render: (row) => row.index, align: "center" },
            { header: "Matricule", render: (row) => row.student.matricule || "—" },
            { header: "Nom et prénom", render: (row) => `${row.student.nom} ${row.student.postnom} ${row.student.prenom}`.replace(/\s+/g, " ").trim() || "—" },
            { header: "Sexe", render: (row) => sexLabel(row.student.sexe), align: "center" },
            { header: "Date de naissance", render: (row) => pdfStudentBirthDate(row.student.birthDate), align: "center" },
            { header: "Âge", render: (row) => formatAge(row.age), align: "center" },
            { header: "Classe", render: (row) => studentClassLabel(row.student, school, classes), oneLine: true },
            { header: "Âge théorique", render: (row) => formatAge(row.theoreticalAge), align: "center" },
            { header: "Situation", render: (row) => row.situation },
            { header: "Observation", render: (row) => row.observation },
          ],
          detailRows,
          "Aucun élève ne correspond aux filtres appliqués.", { fitContent: true }),
        { pageBreakBefore: true },
      ),
    ],
  });
}
