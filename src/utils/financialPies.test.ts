// 9/12/2026 — les deux camemberts de l'Accueil : mêmes montants que les cartes, jamais de camembert faux.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dashboardPdfFeeShareChart } from "./dashboardPdf";
// @ts-expect-error fichier du serveur sans types
import { readCashBalance } from "../../api/_lib/cashBalance.js";
import type { CashInflow, Expense, Payment } from "../types";
import { sumCashReceived } from "./cashReceived";
import { buildFinancialPies, financialPieMessage, type FinancialCash } from "./financialPies";

const pies = (paid: number, expenses: number, expected = 1000, cash: FinancialCash = { received: paid, scope: "year" }) => buildFinancialPies({ expected, paid, remaining: Math.max(0, expected - paid), expenses, cash });
const texts = (pie: ReturnType<typeof pies>[number]) => pie.slices.map((slice) => slice.text.replace(/\s/g, " "));

describe("camemberts de l'Accueil", () => {
  it("reprend les montants des cartes : payé, reste à payer, dépenses, reste en caisse", () => {
    const [paid, received] = pies(600, 150);
    expect(texts(paid)).toEqual(["60 %", "40 %"]);
    expect(paid.legend.map((row) => [row.label, row.amount])).toEqual([["Payé", 600], ["Reste à payer", 400]]);
    expect(paid.total).toEqual({ label: "Net exigible", amount: 1000 });
    expect(texts(received)).toEqual(["25 %", "75 %"]);
    expect(received.legend.map((row) => [row.label, row.amount])).toEqual([["Dépensé", 150], ["Reste en caisse", 450]]);
    expect(received.total).toEqual({ label: "Argent reçu", amount: 600 });
  });

  it("rien payé : cercle gris « 0 % payé » ; aucune dépense : cercle bleu « 100 % en caisse »", () => {
    const [paid, received] = pies(0, 0);
    expect(paid.slices).toMatchObject([{ text: "0 % payé", color: "#cbd5e1" }]);
    expect(received).toMatchObject({ slices: [], message: "nothing-received" });
    expect(pies(600, 0)[1].slices).toMatchObject([{ text: "100 % en caisse", color: "#2563eb" }]);
    expect(pies(600, 600)[1].slices).toMatchObject([{ text: "100 % dépensé" }]);
    expect(pies(1200, 0)[0].slices).toMatchObject([{ text: "100 % payé" }]);
    expect(pies(0, 0, 0)[0]).toMatchObject({ slices: [], message: "nothing-due" });
  });

  it("dépenses plus grandes que l'argent reçu : une phrase avec les deux montants, aucun camembert", () => {
    const amounts = { expected: 1000, paid: 60, remaining: 940, expenses: 250, cash: { received: 100, scope: "year" as const } };
    const received = buildFinancialPies(amounts)[1];
    expect(received).toMatchObject({ slices: [], message: "overspent" });
    expect(financialPieMessage("overspent", amounts, (value) => `${value} FC`)).toBe("Les dépenses (250 FC) dépassent l'argent reçu (100 FC).");
    const pdf = dashboardPdfFeeShareChart(amounts, "CDF");
    expect(pdf.match(/<svg/g)).toHaveLength(1);
    expect(pdf).toContain("dépassent l&#039;argent reçu");
  });

  it("une petite part garde une taille visible, avec son vrai pourcentage à côté", () => {
    const [three] = pies(30, 0), [tiny] = pies(1, 0);
    expect(texts(three)).toEqual(["3 %", "97 %"]);
    expect(three.slices[0]).toMatchObject({ anchor: "start", textColor: undefined });
    expect(texts(tiny)).toEqual(["moins de 1 %", "plus de 99 %"]);
    expect(tiny.slices[0].path).toBe(three.slices[0].path);
  });

  it("« en caisse » seulement pour toute l'année ; période : « après dépenses » ; section ou doute : une phrase", () => {
    expect(pies(600, 150, 1000, { received: 1000, scope: "year" })[1]).toMatchObject({ legend: [{ amount: 150 }, { label: "Reste en caisse", amount: 850 }], total: { amount: 1000 } });
    const period = pies(600, 0, 1000, { received: 600, scope: "period" })[1];
    expect(JSON.stringify(period)).not.toContain("en caisse");
    expect(period).toMatchObject({ slices: [{ text: "0 % dépensé" }], legend: [{}, { label: "Reste après dépenses", amount: 600 }] });
    expect(pies(600, 0, 1000, { received: 600, scope: "section" })[1]).toMatchObject({ slices: [], message: "section" });
    expect(buildFinancialPies({ expected: 1000, paid: 600, remaining: 400, expenses: 0 })[1]).toMatchObject({ slices: [], message: "unconfirmed" });
  });

  it("l'argent reçu est le même que le solde de caisse du serveur, au centime", async () => {
    const payment = (id: string, amount: number, extra: Partial<Payment> = {}) => ({ id, schoolId: "s", schoolYearId: "y", studentId: "e", feeTypeId: "f", amount, currency: "USD", paidAt: "2026-10-01", cashierName: "", ...extra }) as Payment;
    const payments = [
      payment("frais", 100.1), payment("ancien", 5.55, { schoolYearId: "avant", collectionSchoolYearId: "y", formerStudent: true }),
      payment("arriere", 20.2, { schoolYearId: "avant", collectionSchoolYearId: "y", paidAt: "2026-12-01" }),
      payment("plus-tard", 1000, { collectionSchoolYearId: "apres" }), payment("francs", 3000, { currency: "CDF" }), payment("autre-ecole", 7, { schoolId: "x" }),
    ];
    const inflows = [{ id: "don", schoolId: "s", schoolYearId: "y", amount: 50.05, currency: "USD", entryDate: "2026-11-01" }, { id: "vieux", schoolId: "s", schoolYearId: "avant", amount: 9, currency: "USD", entryDate: "2025-11-01" }] as CashInflow[];
    const expenses = [{ id: "d", schoolId: "s", schoolYearId: "y", amount: 30.3, currency: "USD" }] as Expense[];
    type Filter = [string, string];
    const rows: Record<string, { id: string }[]> = { payments, cashInflows: inflows, expenses };
    const query = (name: string, filters: Filter[]): unknown => ({
      where: (field: string, _operator: string, value: string) => query(name, [...filters, [field, value]]),
      get: async () => ({ docs: rows[name].filter((row) => filters.every(([field, value]) => (row as unknown as Record<string, unknown>)[field] === value)).map((row) => ({ id: row.id, data: () => row })) }),
    });
    const yearBySchoolId = new Map([["s", "y"]]);
    for (const currency of ["USD", "CDF"] as const) {
      const server = await readCashBalance({ db: { collection: (name: string) => query(name, []) }, reader: undefined, schoolId: "s", schoolYearId: "y", currency, yearCurrency: "USD" });
      expect(Math.round(sumCashReceived(payments, inflows, { yearBySchoolId, currency }) * 100)).toBe(server.receivedCents);
    }
    expect(sumCashReceived([...payments, payments[0]], inflows, { yearBySchoolId, currency: "USD" })).toBe(175.9);
    expect(sumCashReceived(payments, inflows, { yearBySchoolId, currency: "USD", startDate: "2026-11-01", endDate: "2026-11-30" })).toBe(50.05);
  });

  it("un trop-perçu remboursé ne gonfle pas « Reste en caisse » : il est reçu, puis sorti du même montant", () => {
    const row = { schoolId: "s", schoolYearId: "y", currency: "USD", paidAt: "2026-10-01" };
    const received = sumCashReceived([{ ...row, id: "garde", amount: 500 }, { ...row, id: "rembourse", amount: 90, refundedAmount: 90 }] as Payment[], [], { yearBySchoolId: new Map([["s", "y"]]), currency: "USD" });
    const pie = pies(500, 90, 1000, { received, scope: "year" })[1];
    expect(pie.legend).toMatchObject([{ label: "Dépensé", amount: 90 }, { label: "Reste en caisse", amount: 500 }]);
  });

  it("jamais chez le Super admin", () => {
    expect(readFileSync(new URL("../modules/platform/PlatformModule.tsx", import.meta.url), "utf8")).not.toMatch(/FinancialFeeShareChart|financialPies/);
  });
});
