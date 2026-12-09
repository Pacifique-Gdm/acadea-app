import type { CashInflow, Payment } from "../types";
import type { SchoolCurrency } from "./currency";
import { sumMoney } from "./money";

/** Tout l'argent reçu pendant l'année : frais, arriérés et autres entrées de caisse. Mêmes opérations que le solde de
 * caisse du serveur (api/_lib/cashBalance.js), à partir des données déjà chargées : aucune lecture Firebase. */
export function sumCashReceived(payments: readonly Payment[], cashInflows: readonly CashInflow[], { yearBySchoolId, currency, startDate = "", endDate = "" }: {
  yearBySchoolId: ReadonlyMap<string, string>;
  currency: SchoolCurrency;
  startDate?: string;
  endDate?: string;
}) {
  const inPeriod = (value: string) => { const day = value.slice(0, 10); return (!startDate || day >= startDate) && (!endDate || day <= endDate); };
  const received = new Map<string, number>();
  for (const payment of payments) {
    // Un arriéré compte dans l'année où il est encaissé, pas dans celle de la dette.
    if (yearBySchoolId.get(payment.schoolId) === (payment.collectionSchoolYearId || payment.schoolYearId) && payment.currency === currency && inPeriod(payment.paidAt)) received.set(`p:${payment.schoolId}:${payment.id}`, payment.amount);
  }
  for (const inflow of cashInflows) {
    if (yearBySchoolId.get(inflow.schoolId) === inflow.schoolYearId && inflow.currency === currency && inPeriod(inflow.entryDate)) received.set(`e:${inflow.schoolId}:${inflow.id}`, inflow.amount);
  }
  return sumMoney([...received.values()]);
}
