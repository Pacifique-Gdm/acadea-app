// 16/12/2026 (Pacifique) : PDF de la liste des élèves des Conseillers, avec les filtres appliqués.
// Mêmes colonnes que l'écran : aucune donnée d'argent.
import type { School, SchoolYear } from "../../types";
import { pdfSection, pdfTable, renderAcadPdfPreview, type PdfTableColumn } from "../../utils/pdf";
import { sexLabel } from "../../utils/sexLabel";
import { formatCount } from "../../utils/numberFormat";
import type { AdvisorStudent } from "./advisorService";

export function advisorStudentsPdfColumns(students: readonly AdvisorStudent[]): PdfTableColumn<AdvisorStudent>[] {
  const columns: PdfTableColumn<AdvisorStudent>[] = [
    { header: "Nom complet", render: (student) => student.name || "-" },
    { header: "Matricule", render: (student) => student.matricule || "-" },
    { header: "Sexe", render: (student) => sexLabel(student.gender) || "-", align: "center" },
    { header: "Classe", render: (student) => student.className || "-" },
    { header: "Section", render: (student) => student.section || "-" },
  ];
  if (students.some((student) => student.option?.trim())) columns.push({ header: "Option", render: (student) => student.option?.trim() || "-" });
  return columns;
}

export async function exportAdvisorStudentsPdf(school: School, year: SchoolYear, students: AdvisorStudent[], filters: string[]) {
  const columns = advisorStudentsPdfColumns(students);
  await renderAcadPdfPreview({ vectorText: true,
    filename: `eleves-${year.name}.pdf`,
    title: "Liste des élèves",
    school,
    year,
    subtitle: `Filtres appliqués : ${filters.join(" | ")}`,
    studentCount: students.length,
    throwOnError: true,
    sections: [pdfSection("Élèves", pdfTable(columns, students, "Aucun élève ne correspond aux filtres appliqués.", { fitContent: true,
      footerHtml: `<tr><td colspan="${columns.length - 1}">Total élèves</td><td class="align-right">${formatCount(students.length)}</td></tr>`,
    }))],
  });
}
