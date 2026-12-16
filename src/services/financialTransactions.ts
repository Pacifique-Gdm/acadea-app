import type { CashInflow, Expense, Payment } from "../types";
import { apiErrorMessage } from "../utils/rateLimitErrors";
import { sendGuardedPayment, type PaymentGuardContext } from "./onlinePaymentGuard";
import { postFinancial } from "./serverRequest";
import { validateArrearsTotals, type ArrearsTotals } from "../utils/arrearsFilter";

type FinancialAction =
  | "create-payment"
  | "create-expense"
  | "create-cash-inflow"
  | "update-payment"
  | "update-expense"
  | "delete-payment"
  | "delete-expense"
  | "change-student-class";

type FinancialResponse = {
  payment?: Payment;
  expense?: Expense;
  cashInflow?: CashInflow;
  deletedId?: string;
  kind?: "payment" | "expense";
  idempotent?: boolean;
  error?: string;
  code?: string;
  /** Secondes à attendre quand le serveur refuse pour « trop de demandes » (429). */
  retryAfter?: number;
  debts?: HistoricalDebt[];
  settled?: HistoricalDebt[];
  totals?: ArrearsTotals;
  details?: Record<string, HistoricalDebt[]>;
  resolvedCurrencies?: Record<string, "USD" | "CDF">;
  classChange?: StudentClassChangeResult;
};

/** Lot E : résultat du changement de classe fait par le serveur (caissier seulement). */
export type StudentClassChangeResult = {
  id: string; studentId: string; fromClassName: string; toClassName: string; updatedAt: string; stays: string[];
  moves: { paymentId: string; receiptNumber: string | null; fromFeeTypeId: string; pieces: { paymentId: string; feeTypeId: string; amount: number }[]; refundedAmount?: number; allocation: "reassigned" | "unchanged" }[];
  /** Lot F : remboursement en espèces du trop-perçu, fait dans la même opération. */
  refund?: StudentRefundReceipt;
};

export type StudentRefundReceipt = { expenseId: string; receiptNumber: string; amount: number; currency: "USD" | "CDF"; method: "cash"; paymentMethod: string; cashierName: string; createdAt: string };

export class FinancialRequestError extends Error {
  readonly status: number;
  readonly code: string;
  /** Délai d'attente (secondes) demandé par le serveur après un refus « trop de demandes ». */
  readonly retryAfter?: number;

  constructor(status: number, code: string, message: string, retryAfter?: number) {
    super(message);
    this.name = "FinancialRequestError";
    this.status = status;
    this.code = code;
    if (typeof retryAfter === "number" && Number.isFinite(retryAfter) && retryAfter > 0) this.retryAfter = retryAfter;
  }
}

export type HistoricalDebt = {
  schoolYearId: string;
  yearName: string;
  studentId: string;
  feeTypeId: string;
  feeName: string;
  expected: number;
  paid: number;
  remaining: number;
  currency: "USD" | "CDF";
};

async function financialRequest(input: Record<string, unknown> & { action: FinancialAction | "list-arrears" | "list-arrears-batch" | "list-resolved-expense-currencies" | "search-former-students" | "list-former-debts" | "list-former-students"; clientRequestId?: string }) {
  // Tout ce qui n'est pas une lecture (« list-… », « search-… ») enregistre quelque chose.
  const { response, payload } = await postFinancial<FinancialResponse>(input, !/^(?:list|search)-/.test(input.action));
  if (!response.ok) throw new FinancialRequestError(response.status,
    typeof payload.code === "string" ? payload.code : response.status === 429 ? "resource-exhausted" : "unknown",
    apiErrorMessage(response.status, payload, "Opération financière impossible."), payload.retryAfter);
  return payload;
}

export async function resolveHistoricalExpenseCurrencies(expenses: Expense[], failOnError = false): Promise<Expense[]> {
  const unresolvedIds = [...new Set(expenses.filter((expense) => !expense.currency && expense.personnelPaymentId)
    .map((expense) => expense.id))];
  if (!unresolvedIds.length) return expenses;
  try {
    const resolved = new Map<string, "USD" | "CDF">();
    for (let index = 0; index < unresolvedIds.length; index += 50) {
      const response = await financialRequest({ action: "list-resolved-expense-currencies",
        expenseIds: unresolvedIds.slice(index, index + 50) });
      for (const [id, currency] of Object.entries(response.resolvedCurrencies ?? {})) {
        if (currency === "CDF" || currency === "USD") resolved.set(id, currency);
      }
    }
    return expenses.map((expense) => expense.currency || !resolved.has(expense.id)
      ? expense : { ...expense, currency: resolved.get(expense.id) });
  } catch (error) {
    if (failOnError) throw error;
    // Preserve the unknown currency and keep financial exports blocked on API failure.
    return expenses;
  }
}

export type FormerStudentDebts = {
  id: string; matricule: string; className: string; name: string; exitReason: string;
  debts: HistoricalDebt[]; totals: { USD: number; CDF: number };
  schoolYearId?: string; archivedThisYear?: boolean;
};

/** Lot 22 : tous les élèves archivés ayant une dette, lus une fois à l'ouverture du formulaire. */
export function listFormerStudents(input: { schoolYearId: string }) {
  return financialRequest({ action: "list-former-students", ...input }).then((result) => {
    const students = (result as { students?: FormerStudentDebts[] }).students;
    if (!Array.isArray(students)) throw new Error("Réponse de la liste des anciens élèves incomplète.");
    return students;
  });
}

/** Lot 21 : recherche des seuls élèves archivés ayant une dette. */
export function searchFormerStudents(input: { schoolYearId: string; query: string }) {
  return financialRequest({ action: "search-former-students", ...input }).then((result) => {
    const students = (result as { students?: FormerStudentDebts[] }).students;
    if (!Array.isArray(students)) throw new Error("Réponse de recherche incomplète.");
    return students;
  });
}

export function loadFormerStudentDebts(input: { schoolYearId: string; formerStudentId: string }) {
  return financialRequest({ action: "list-former-debts", ...input }).then((result) => {
    const value = result as unknown as FormerStudentDebts;
    if (!Array.isArray(value.debts)) throw new Error("Réponse des dettes incomplète.");
    return value;
  });
}

/** Paiement d'une dette d'année passée d'un ancien élève (élève archivé). */
export function createFormerStudentPaymentTransaction(input: { schoolYearId: string; formerStudentId: string; feeTypeId: string; debtSchoolYearId?: string; amount: number; note?: string; clientRequestId: string }, guard?: PaymentGuardContext) {
  return guard ? sendGuardedPayment(input, guard, sendPayment) : sendPayment(input);
}

/** L'appel lui-même, une seule fois. Les écrans passent par le garde-fou du double paiement (`guard`). */
function sendPayment(input: Record<string, unknown> & { clientRequestId: string }) {
  return financialRequest({ action: "create-payment", ...input }).then((result) => {
    if (!result.payment) throw new Error("Réponse de paiement incomplète.");
    return result.payment;
  });
}

export function createPaymentTransaction(input: { supportDecisionId?: string; schoolYearId: string; studentId: string; feeTypeId: string; debtSchoolYearId?: string; amount: number; note?: string; clientRequestId: string }, guard?: PaymentGuardContext) {
  return guard ? sendGuardedPayment(input, guard, sendPayment) : sendPayment(input);
}

export function loadStudentArrears(input: { schoolYearId: string; studentId: string }) {
  return financialRequest({ action: "list-arrears", ...input }).then((result) => {
    if (!Array.isArray(result.debts) || !Array.isArray(result.settled)) throw new Error("Réponse des arriérés incomplète.");
    return { debts: result.debts, settled: result.settled };
  });
}

export async function loadStudentArrearsBatch(schoolYearId: string, studentIds: string[]) {
  const result = await financialRequest({ action: "list-arrears-batch", schoolYearId, studentIds });
  return validateArrearsTotals(result.totals, studentIds);
}

export async function loadStudentArrearsDetailsBatch(schoolYearId: string, studentIds: string[]) {
  const result = await financialRequest({ action: "list-arrears-batch", schoolYearId, studentIds, includeDetails: true });
  validateArrearsTotals(result.totals, studentIds);
  if (!result.details || studentIds.some((id) => !Array.isArray(result.details?.[id]))) throw new Error("Détail des arriérés incomplet.");
  return result.details;
}

export function createExpenseTransaction(input: { schoolYearId: string; amount: number; category: string; categoryDetail?: string; description: string; beneficiary: string; paymentMethod: string; reference?: string; clientRequestId: string; allocationRubricId?: string; allocationSubRubricId?: string }) {
  return financialRequest({ action: "create-expense", ...input }).then((result) => {
    if (!result.expense) throw new Error("Réponse de dépense incomplète.");
    return result.expense;
  });
}

export function createCashInflowTransaction(input: { schoolYearId: string; amount: number; category: CashInflow["category"]; categoryDetail?: string; description: string; source: string; paymentMethod: string; reference?: string; entryDate: string; clientRequestId: string }) {
  return financialRequest({ action: "create-cash-inflow", ...input }).then((result) => {
    if (!result.cashInflow) throw new Error("Réponse de recette incomplète.");
    return result.cashInflow;
  });
}

export function updatePaymentTransaction(input: { transactionId: string; amount: number; reason: string; confirmation: string; expectedUpdatedAt: string; clientRequestId: string }) {
  return financialRequest({ action: "update-payment", ...input }).then((result) => {
    if (!result.payment) throw new Error("Réponse de correction de paiement incomplète.");
    return result.payment;
  });
}

export function updateExpenseTransaction(input: { transactionId: string; amount: number; category: string; description: string; reason: string; clientRequestId: string }) {
  return financialRequest({ action: "update-expense", ...input }).then((result) => {
    if (!result.expense) throw new Error("Réponse de correction de dépense incomplète.");
    return result.expense;
  });
}

export function deleteFinancialTransaction(input: { kind: "payment" | "expense"; transactionId: string; reason: string; clientRequestId: string }) {
  return financialRequest({ action: input.kind === "payment" ? "delete-payment" : "delete-expense", transactionId: input.transactionId, reason: input.reason, clientRequestId: input.clientRequestId }).then((result) => {
    if (result.deletedId !== input.transactionId || result.kind !== input.kind) throw new Error("Réponse de suppression financière incomplète.");
    return result;
  });
}

/** Lot E : seul le caissier change la classe d'un élève qui a payé ; le serveur rattache ses paiements en une fois. */
export async function changeStudentClassTransaction(input: { schoolYearId: string; studentId: string; className: string; classId?: string; subClassId?: string;
  classOptionKey?: string; section?: string; option?: string; expectedUpdatedAt: string; clientRequestId: string;
  refund?: { amount: number; method: "cash"; confirmation: string } }) {
  const payload = await financialRequest({ action: "change-student-class", ...input });
  if (!payload.classChange) throw new FinancialRequestError(500, "unknown", "Changement de classe non confirmé.");
  return payload.classChange;
}
