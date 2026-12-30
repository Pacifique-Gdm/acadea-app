import type { SchoolClassRecord, Student } from "../types";
import type { HistoricalDebt } from "../services/financialTransactions";
import { formatCurrencyMoney } from "./currency";
import { sumMoney } from "./money";
import { pdfSection, pdfTable } from "./pdf";
import { studentClassLabel } from "./studentClassLabel";

type ArrearsStudent = Pick<Student, "id" | "nom" | "postnom" | "prenom" | "matricule" | "className" | "option"> & Partial<Pick<Student, "schoolId" | "schoolYearId" | "classId" | "subClassId" | "classOptionKey">>;
type OptionNames = { schoolOptionDisplayNames?: Record<string, string> };

export function controlArrearsPdfSections(students: ArrearsStudent[], details: Record<string, HistoricalDebt[]>, currency: "USD" | "CDF", school: OptionNames = {}, classes: readonly SchoolClassRecord[] = []) {
  const summary = students.map((student) => ({
    student,
    total: sumMoney((details[student.id] ?? []).filter((debt) => debt.currency === currency).map((debt) => debt.remaining)),
  }));
  const debts = students.flatMap((student) => (details[student.id] ?? [])
    .filter((debt) => debt.currency === currency && debt.remaining > 0)
    .map((debt) => ({ student, debt })));
  return [
    pdfSection("Total des arriérés par élève", pdfTable([
      // Demande de Pacifique (30/12/2026) : option et sous-classe dans « Classe », plus de colonne « Option » ; aucun tri ajouté ici.
      { header: "Élève", render: ({ student }) => `${student.nom} ${student.postnom} ${student.prenom}`.trim(), weight: 38 },
      { header: "Classe", render: ({ student }) => studentClassLabel(student, school, classes) || "—", weight: 27 },
      { header: "Matricule", render: ({ student }) => student.matricule, weight: 16 },
      { header: "Total restant", render: ({ total }) => formatCurrencyMoney(total, currency), align: "right", weight: 19 },
    ], summary, "Aucun élève ne correspond au critère.", { fitContent: true })),
    pdfSection("Détail des dettes historiques impayées", pdfTable([
      { header: "Élève", render: ({ student }) => `${student.nom} ${student.prenom}`.trim() },
      { header: "Année d'origine", render: ({ debt }) => debt.yearName },
      { header: "Frais", render: ({ debt }) => debt.feeName },
      { header: "Attendu", render: ({ debt }) => formatCurrencyMoney(debt.expected, currency), align: "right" },
      { header: "Payé", render: ({ debt }) => formatCurrencyMoney(debt.paid, currency), align: "right" },
      { header: "Restant", render: ({ debt }) => formatCurrencyMoney(debt.remaining, currency), align: "right" },
    ], debts, "Aucune dette historique impayée pour ces élèves.", { fitContent: true })),
  ];
}
