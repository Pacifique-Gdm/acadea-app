import type { CashInflow, Expense, Payment } from "../types";
import { getTransactionPeriodDates, isInDashboardDateRange } from "./dashboardDates";
import { activityTimestamp } from "./activityHistory";

export function defaultControlHistoryDate() {
  return getTransactionPeriodDates("today")[0];
}

export type ControlHistoryFilters = { schoolId: string; startDate: string; endDate: string };
export function matchesControlHistory(operation: Payment | Expense | CashInflow, filters: ControlHistoryFilters) {
  return (!filters.schoolId || operation.schoolId === filters.schoolId)
    && isInDashboardDateRange("paidAt" in operation ? operation.paidAt : "spentAt" in operation ? operation.spentAt : operation.entryDate, filters.startDate, filters.endDate);
}
// Ordre d'affichage inchangé : la plus récente en haut, selon l'heure de création, sinon la date.
export function sortControlHistory<T extends Payment | Expense | CashInflow>(operations: T[], date: (operation: T) => string) {
  return [...operations].sort((first, second) => activityTimestamp(second.createdAt ?? date(second)) - activityTimestamp(first.createdAt ?? date(first)));
}
export function controlHistoryCurrency(operation: Payment | Expense | CashInflow) {
  return operation.currency === "CDF" || operation.currency === "USD" ? operation.currency : null;
}
