import type { School, SchoolClassRecord, Student } from "../types";
import { pdfSection, pdfTable, type PdfTableColumn } from "./pdf";
import { sortByStudentClass, studentClassLabel } from "./studentClassLabel";

type Balance = { expected: number; paid: number; remaining: number; overpaid: number };

/** PDF « Contrôle des paiements » : option et sous-classe dans « Classe » (30/12/2026), plus de colonne « Option ».
 *  Les montants viennent tels quels de l'écran : ici, seulement l'ordre (niveau, option, sous-classe, nom) et les colonnes. */
export function controlPaymentsPdfSections<Row extends { student: Student }>(
  rows: Row[],
  balanceOf: (row: Row) => Balance,
  formatMoney: (value: number) => string,
  school: Pick<School, "schoolOptionDisplayNames"> = {},
  classes: readonly SchoolClassRecord[] = [],
) {
  const columns: PdfTableColumn<Row>[] = [
    { header: "Nom de l'élève", render: ({ student }) => `${student.nom} ${student.postnom} ${student.prenom}`.trim() },
    { header: "Matricule", render: ({ student }) => student.matricule, oneLine: true },
    { header: "Classe", render: ({ student }) => studentClassLabel(student, school, classes) || "—", oneLine: true },
    { header: "Montant prévu", render: (row) => formatMoney(balanceOf(row).expected), align: "right" },
    { header: "Montant payé", render: (row) => formatMoney(balanceOf(row).paid), align: "right" },
    { header: "Solde restant", render: (row) => formatMoney(balanceOf(row).remaining), align: "right" },
  ];
  if (rows.some((row) => balanceOf(row).overpaid > 0)) {
    columns.push({ header: "Trop-perçu", render: (row) => formatMoney(balanceOf(row).overpaid), align: "right" });
  }
  return [pdfSection("Élèves filtrés", pdfTable(columns, sortByStudentClass(rows, (row) => row.student, school, classes),
    "Aucun élève ne correspond aux filtres appliqués.", { fitContent: true }))];
}
