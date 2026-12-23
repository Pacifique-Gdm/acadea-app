import type { Student } from "../types";
import type { HistoricalDebt } from "../services/financialTransactions";
import { formatCurrencyMoney } from "./currency";
import { sumMoney } from "./money";
import { pdfSection, pdfTable } from "./pdf";
import { schoolOptionDisplayName } from "./schoolOptions";

type ArrearsStudent = Pick<Student, "id" | "nom" | "postnom" | "prenom" | "matricule" | "className" | "option">;
type OptionNames = { schoolOptionDisplayNames?: Record<string, string> };

/** Option lisible (nom affiché par l’école), jamais vide : « — » sans option (16/12/2026). */
export function arrearsPdfOption(student: Pick<Student, "option">, school: OptionNames = {}) {
  const option = student.option?.trim();
  return option ? schoolOptionDisplayName(school, option) : "—";
}

export function controlArrearsPdfSections(students: ArrearsStudent[], details: Record<string, HistoricalDebt[]>, currency: "USD" | "CDF", school: OptionNames = {}) {
  const summary = students.map((student) => ({
    student,
    total: sumMoney((details[student.id] ?? []).filter((debt) => debt.currency === currency).map((debt) => debt.remaining)),
  }));
  const debts = students.flatMap((student) => (details[student.id] ?? [])
    .filter((debt) => debt.currency === currency && debt.remaining > 0)
    .map((debt) => ({ student, debt })));
  return [
    pdfSection("Total des arriérés par élève", pdfTable([
      // Demande de Pacifique (16/12/2026) : Élève, Classe, Option, Matricule, Total restant ; aucun tri ajouté.
      { header: "Élève", render: ({ student }) => `${student.nom} ${student.postnom} ${student.prenom}`.trim(), weight: 32 },
      { header: "Classe", render: ({ student }) => student.className?.trim() || "—", weight: 17 },
      { header: "Option", render: ({ student }) => arrearsPdfOption(student, school), weight: 15 },
      { header: "Matricule", render: ({ student }) => student.matricule, weight: 16 },
      { header: "Total restant", render: ({ total }) => formatCurrencyMoney(total, currency), align: "right", weight: 20 },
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
