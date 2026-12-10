/** Une école = une seule monnaie : ancienne dette d'une autre monnaie refusée (français simple). */
export const DEBT_CURRENCY_MISMATCH_MESSAGE: string;
export class FinancialApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string);
}

export type FinancialOperationResult = {
  payment?: {
    id: string;
    schoolId: string;
    schoolYearId: string;
    studentId: string;
    feeTypeId: string;
    amount: number;
    receiptNumber: string;
    [key: string]: unknown;
  };
  expense?: {
    id: string;
    schoolId: string;
    schoolYearId: string;
    amount: number;
    [key: string]: unknown;
  };
  deletedId?: string;
  kind?: "payment" | "expense";
  idempotent: boolean;
};

export function authorizeFinancialCaller(
  caller: { uid: string; role?: unknown; schoolId?: unknown; email?: unknown },
  action: string,
): void;

export type HistoricalDebt = {
  schoolYearId: string;
  yearName: string;
  studentId: string;
  feeTypeId: string;
  feeName: string;
  expected: number;
  paid: number;
  remaining: number;
  currency: "CDF" | "USD";
};

export function listStudentArrears(input: {
  db: unknown;
  caller: { uid: string; role?: unknown; schoolId?: unknown; email?: unknown };
  body: Record<string, unknown>;
}): Promise<{ debts: HistoricalDebt[]; settled: HistoricalDebt[] }>;

export function listScopedStudentArrears(input: {
  db: unknown;
  studentId: string;
  schoolIds: string[];
}): Promise<{ debts: HistoricalDebt[]; settled: HistoricalDebt[] }>;

export function listScopedStudentArrearsBatch(input: {
  db: unknown;
  studentIds: string[];
  schoolIds: string[];
  includeDetails?: boolean;
}): Promise<{ totals: Record<string, { USD: number; CDF: number }>; details?: Record<string, HistoricalDebt[]> }>;

export function listStudentArrearsBatch(input: {
  db: unknown;
  caller: { uid: string; role?: unknown; schoolId?: unknown; email?: unknown };
  body: Record<string, unknown>;
}): Promise<{ totals: Record<string, { USD: number; CDF: number }>; details?: Record<string, HistoricalDebt[]> }>;

export function executeFinancialOperation(input: {
  db: unknown;
  caller: { uid: string; role?: unknown; schoolId?: unknown; email?: unknown };
  body: Record<string, unknown>;
  now?: string;
}): Promise<FinancialOperationResult>;
