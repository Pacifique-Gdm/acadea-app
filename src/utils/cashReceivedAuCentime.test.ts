import { describe, expect, it } from "vitest";
import type { CashInflow, Payment } from "../types";
import { sumCashReceived } from "./cashReceived";
import { sumMoney } from "./money";

// ARGENT : pour des paiements normaux (avec date), l'argent reçu affiché reste exactement le même qu'avant la 1.74.8.
// La référence ci-dessous recopie l'ancien calcul mot pour mot. Données fictives.
function ancienCalcul(payments: readonly Payment[], cashInflows: readonly CashInflow[], { yearBySchoolId, currency, startDate = "", endDate = "" }: { yearBySchoolId: ReadonlyMap<string, string>; currency: string; startDate?: string; endDate?: string }) {
  const inPeriod = (value: string) => { const day = value.slice(0, 10); return (!startDate || day >= startDate) && (!endDate || day <= endDate); };
  const received = new Map<string, number>();
  for (const payment of payments) {
    if (yearBySchoolId.get(payment.schoolId) === (payment.collectionSchoolYearId || payment.schoolYearId) && payment.currency === currency && inPeriod(payment.paidAt)) received.set(`p:${payment.schoolId}:${payment.id}`, payment.amount);
  }
  for (const inflow of cashInflows) {
    if (yearBySchoolId.get(inflow.schoolId) === inflow.schoolYearId && inflow.currency === currency && inPeriod(inflow.entryDate)) received.set(`e:${inflow.schoolId}:${inflow.id}`, inflow.amount);
  }
  return sumMoney([...received.values()]);
}

const montants = [0.01, 0.1, 0.2, 0.3, 1.05, 12.35, 25.1, 40.15, 99.99, 100, 150.5, 333.33, 1250.75, 0.07, 7.05];
const jours = ["2026-09-01", "2026-09-30", "2026-10-01", "2026-10-03T08:15:00Z", "2026-10-31", "2026-11-15", "2027-01-02T23:59:59Z", "2027-06-30"];
const payments = montants.flatMap((amount, i) => jours.map((paidAt, j) => ({
  id: `p${i}-${j}`, schoolId: j % 3 === 0 ? "autre" : "school", schoolYearId: i % 4 === 0 ? "ancienne" : "year", collectionSchoolYearId: i % 4 === 0 && j % 2 ? "year" : undefined,
  studentId: `s${i}`, feeTypeId: "fee", amount, currency: (i + j) % 5 === 0 ? "CDF" : "USD", cashierName: "Caissier", paidAt,
}) as Payment));
const cashInflows = montants.map((amount, i) => ({ id: `e${i}`, schoolId: "school", schoolYearId: "year", amount, currency: i % 3 ? "USD" : "CDF", entryDate: jours[i % jours.length] }) as unknown as CashInflow);
const filtres = [{}, { startDate: "2026-10-01" }, { endDate: "2026-10-31" }, { startDate: "2026-10-01", endDate: "2026-10-31" }, { startDate: "2026-10-03", endDate: "2026-10-03" }, { startDate: "2027-07-01" }];

describe("argent reçu : paiements avec date, inchangé au centime", () => {
  for (const currency of ["USD", "CDF"] as const) for (const filtre of filtres) {
    it(`${currency} ${JSON.stringify(filtre)}`, () => {
      const options = { yearBySchoolId: new Map([["school", "year"], ["autre", "year"]]), currency, ...filtre };
      const nouveau = sumCashReceived(payments, cashInflows, options);
      expect(nouveau).toBe(ancienCalcul(payments, cashInflows, options));
      expect(Math.round(nouveau * 100) / 100).toBe(nouveau);
    });
  }

  it("un exemple vérifié à la main", () => {
    const simples = [40.15, 25.1, 0.1, 0.2].map((amount, i) => ({ id: `x${i}`, schoolId: "school", schoolYearId: "year", studentId: "s", feeTypeId: "fee", amount, currency: "USD", cashierName: "C", paidAt: `2026-10-0${i + 1}` }) as Payment);
    const options = { yearBySchoolId: new Map([["school", "year"]]), currency: "USD" as const };
    expect(sumCashReceived(simples, [], options)).toBe(65.55);
    expect(sumCashReceived(simples, [], { ...options, startDate: "2026-10-02", endDate: "2026-10-03" })).toBe(25.2);
  });
});
