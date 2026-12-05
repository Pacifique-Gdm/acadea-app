import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { buildCashFlowSummary, cashFlowSentence, CASH_FLOW_EMPTY_TEXT, formatCashFlowMoney } from "./cashFlowSummary";
import { dashboardPdfTransactionChart } from "./dashboardPdf";
import { formatCurrencyMoney } from "./currency";
import { TransactionComboChart } from "../modules/dashboard/Dashboard";

/** Espace insécable avant le signe de la monnaie. */
const N = String.fromCharCode(0xa0);
const row = (date: string, payments: number, expenses: number) => ({ date, label: date.slice(8), payments, expenses, transactions: [] });

function renderChart(rows: ReturnType<typeof row>[], currency: "USD" | "CDF") {
  return renderToStaticMarkup(createElement(TransactionComboChart, {
    rows, period: "last5", onPeriodChange: () => undefined, currency,
    formatAmount: (value: number) => formatCurrencyMoney(value, currency),
  }));
}

describe("Accueil — Entrées contre sorties (1.55.8), essai au centime", () => {
  it("USD seul : Il reste = Entrées − Sorties, la somme des jours = le total", () => {
    const rows = [row("2026-12-01", 100.1, 20.05), row("2026-12-02", 0.2, 0.1), row("2026-12-03", 0.7, 0)];
    const summary = buildCashFlowSummary(rows);
    expect(summary.inflow).toBe(101);
    expect(summary.outflow).toBe(20.15);
    expect(summary.balance).toBe(80.85);
    const dayIn = Math.round(summary.days.reduce((sum, day) => sum + day.inflow * 100, 0));
    const dayOut = Math.round(summary.days.reduce((sum, day) => sum + day.outflow * 100, 0));
    const dayBalance = Math.round(summary.days.reduce((sum, day) => sum + day.balance * 100, 0));
    expect([dayIn, dayOut, dayBalance]).toEqual([10100, 2015, 8085]);
    expect(cashFlowSentence(summary, "USD")).toBe("Sur 100 $ encaissés, 20 $ ont été dépensés");
    const html = renderChart(rows, "USD");
    expect(html).toContain(`Entrées · 101,00${N}$`);
    expect(html).toContain(`Sorties · 20,15${N}$`);
    expect(html).toContain(`80,85${N}$`);
    expect(html).not.toMatch(/\$\d/);
    expect(html).not.toContain("<title>");
    expect(html).not.toContain("Paiements :");
  });

  it("CDF seul : signe FC après le nombre, milliers séparés", () => {
    const rows = [row("2026-12-01", 1250000, 462500)];
    const summary = buildCashFlowSummary(rows);
    expect(summary.balance).toBe(787500);
    expect(cashFlowSentence(summary, "CDF")).toBe("Sur 100 FC encaissés, 37 FC ont été dépensés");
    const html = renderChart(rows, "CDF");
    expect(html).toContain(`Il reste`);
    expect(html).toContain(formatCashFlowMoney(787500, "CDF"));
    expect(formatCashFlowMoney(787500, "CDF")).toBe(`787${String.fromCharCode(0x202f)}500,00${N}FC`.replace(String.fromCharCode(0x202f), formatCashFlowMoney(1000, "CDF").charAt(1)));
  });

  it("les deux monnaies : un bloc par monnaie, jamais additionnés", () => {
    const usd = buildCashFlowSummary([row("2026-12-01", 50, 10)]);
    const cdf = buildCashFlowSummary([row("2026-12-01", 100000, 30000)]);
    expect(usd.balance).toBe(40);
    expect(cdf.balance).toBe(70000);
    const usdPdf = dashboardPdfTransactionChart([row("2026-12-01", 50, 10)], "USD", "5 derniers jours");
    const cdfPdf = dashboardPdfTransactionChart([row("2026-12-01", 100000, 30000)], "CDF", "5 derniers jours");
    expect(usdPdf).toContain(`40,00${N}$`);
    expect(usdPdf).not.toContain("FC");
    expect(cdfPdf).toContain(formatCashFlowMoney(70000, "CDF"));
    expect(cdfPdf).not.toContain("$");
  });

  it("sorties plus grandes : solde en rouge avec le signe moins", () => {
    const rows = [row("2026-12-01", 10, 25.5)];
    const summary = buildCashFlowSummary(rows);
    expect(summary.balance).toBe(-15.5);
    expect(cashFlowSentence(summary, "USD")).toBe("Sur 100 $ encaissés, 255 $ ont été dépensés");
    const html = renderChart(rows, "USD");
    expect(html).toMatch(/text-red-600[^"]*" data-testid="cash-flow-balance">−15,50\u00a0\$</);
    expect(dashboardPdfTransactionChart(rows, "USD", "Aujourd'hui")).toContain(`−15,50${N}$`);
  });

  it("aucune entrée : la phrase « Sur 100… » est remplacée", () => {
    const summary = buildCashFlowSummary([row("2026-12-01", 0, 12)]);
    expect(summary.spentPer100).toBeNull();
    expect(cashFlowSentence(summary, "CDF")).toBe("Aucun encaissement sur cette période.");
    expect(renderChart([row("2026-12-01", 0, 12)], "USD")).toContain("Aucun encaissement sur cette période.");
  });

  it("période vide : un seul message, à l'écran et au PDF", () => {
    const rows = [row("2026-12-01", 0, 0), row("2026-12-02", 0, 0)];
    expect(buildCashFlowSummary(rows).empty).toBe(true);
    expect(buildCashFlowSummary([]).empty).toBe(true);
    expect(renderChart(rows, "USD")).toContain(CASH_FLOW_EMPTY_TEXT);
    expect(dashboardPdfTransactionChart(rows, "USD", "Aujourd'hui")).toContain(CASH_FLOW_EMPTY_TEXT);
  });

  it("jours à 0 cachés, les autres gardés dans l'ordre", () => {
    const rows = [row("2026-12-01", 5, 0), row("2026-12-02", 0, 0), row("2026-12-03", 0, 2)];
    expect(buildCashFlowSummary(rows).days.map((day) => day.date)).toEqual(["2026-12-01", "2026-12-03"]);
    const html = renderChart(rows, "USD");
    expect(html).toContain("Afficher les transactions du");
    expect((html.match(/<li /g) ?? []).length).toBe(2);
  });

  it("garde les 3 boutons de période", () => {
    const html = renderChart([row("2026-12-01", 5, 1)], "USD");
    for (const label of ["Aujourd&#x27;hui", "5 derniers jours", "Semaine en cours"]) expect(html).toContain(label);
  });
});

describe("Élèves par classe — une couleur par famille (1.55.8)", () => {
  it("donne toujours la même couleur à une famille, sans rouge ni vert", async () => {
    const { classFamilyTone, CLASS_COUNT_TONE } = await import("./classFamilyTone");
    expect(classFamilyTone("1ère Maternelle")).toBe("text-violet-700");
    expect(classFamilyTone("3ème Primaire")).toBe(classFamilyTone("6ème Primaire"));
    expect(classFamilyTone("7ème CTEB")).toBe("text-amber-700");
    expect(classFamilyTone("1ère Humanité Sciences")).toBe("text-teal-700");
    for (const tone of [classFamilyTone("1ère Maternelle"), classFamilyTone("3ème Primaire"), classFamilyTone("7ème CTEB"), classFamilyTone("4ème Commerciale"), CLASS_COUNT_TONE]) {
      expect(tone).not.toMatch(/red|green|emerald|mint|rose/);
    }
  });
});
