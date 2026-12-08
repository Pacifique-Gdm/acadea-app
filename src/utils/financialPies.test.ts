// 9/12/2026 — les deux camemberts de l'Accueil : mêmes montants que les cartes, jamais de camembert faux.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dashboardPdfFeeShareChart } from "./dashboardPdf";
import { buildFinancialPies, financialPieMessage } from "./financialPies";

const pies = (paid: number, expenses: number, expected = 1000) => buildFinancialPies({ expected, paid, remaining: Math.max(0, expected - paid), expenses });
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
    const amounts = { expected: 1000, paid: 100, remaining: 900, expenses: 250 };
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

  it("jamais chez le Super admin", () => {
    expect(readFileSync(new URL("../modules/platform/PlatformModule.tsx", import.meta.url), "utf8")).not.toMatch(/FinancialFeeShareChart|financialPies/);
  });
});
