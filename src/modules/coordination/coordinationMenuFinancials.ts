import type { CashInflow, Expense, FeeType, Payment, School, Student } from "../../types";

/**
 * Données financières du Menu de la Coordination, pour une période donnée,
 * à passer telles quelles à `groupCoordinationFinancialsByCurrency`.
 * - « Types de frais » : appelé SANS dates (toute l'année active).
 * - « Rapport financier » : appelé avec les dates choisies.
 * Mêmes règles dans les deux cas (réductions, anciens élèves, arriérés, devises).
 */
export function coordinationMenuFinancialInputs({ schools, students, feeTypes, payments, expenses, cashInflows, from = "", to = "" }: {
  /** Écoles du périmètre affiché. */
  schools: School[];
  /** Élèves actifs de l'année active (déjà filtrés). */
  students: Student[];
  /** Types de frais de l'année active (déjà filtrés). */
  feeTypes: FeeType[];
  /** Tous les paiements lus (non filtrés). */
  payments: Payment[];
  /** Toutes les dépenses lues, devise résolue (non filtrées). */
  expenses: Expense[];
  /** Toutes les autres entrées de caisse lues (non filtrées). */
  cashInflows: CashInflow[];
  from?: string;
  to?: string;
}) {
  const activeYearBySchool = new Map(schools.map((school) => [school.id, school.activeSchoolYearId]));
  const inActiveSchoolYear = (item: { schoolId: string; schoolYearId: string }) => activeYearBySchool.get(item.schoolId) === item.schoolYearId;
  const inRange = (date: string) => (!from || date >= from) && (!to || date <= to);
  const yearPayments = payments.filter((item) => inActiveSchoolYear(item) && inRange(item.paidAt));
  // Lot 21 : les paiements des anciens élèves ont leur propre ligne, hors « Arriérés encaissés ».
  const collectedPayments = payments.filter((item) => item.collectionSchoolYearId && activeYearBySchool.get(item.schoolId) === item.collectionSchoolYearId && inRange(item.paidAt));
  const formerStudentPayments = collectedPayments.filter((item) => item.formerStudent === true);
  const arrearsPayments = collectedPayments.filter((item) => item.formerStudent !== true);
  const yearExpenses = expenses.filter((item) => inActiveSchoolYear(item) && inRange(item.spentAt));
  const yearCashInflows = cashInflows.filter((item) => inActiveSchoolYear(item) && inRange(item.entryDate));
  // Lot 27c-2 : paiements d'anciens élèves comptés à la fois dans le prévu et dans l'encaissé.
  const countedStudents = new Set(students.map((item) => `${item.schoolId}:${item.id}`));
  const formerCounted = payments.filter((item) => item.formerStudent === true && activeYearBySchool.get(item.schoolId) === (item.collectionSchoolYearId ?? item.schoolYearId)
    && !countedStudents.has(`${item.schoolId}:${item.studentId}`) && inRange(item.paidAt));
  const unknownCollectedCurrency = collectedPayments.some((payment) => payment.currency !== "CDF" && payment.currency !== "USD");
  return {
    input: { schools, students, feeTypes, payments: yearPayments, expenses: yearExpenses, cashInflows: yearCashInflows, formerPayments: formerCounted },
    formerStudentPayments, arrearsPayments, unknownCollectedCurrency,
  };
}
