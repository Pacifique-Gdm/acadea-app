import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TransactionComboChart } from "./Dashboard";

const rows = [{
  date: "2026-10-29",
  label: "29 octobre",
  payments: 3_000_001,
  expenses: 1_500_000,
  transactions: [],
}];

function renderedAxis(currency: "CDF" | "USD") {
  return renderToStaticMarkup(createElement(TransactionComboChart, {
    rows,
    period: "today",
    onPeriodChange: () => {},
    currency,
  })).replace(/[\u00a0\u202f]/g, " ");
}

describe("rendu SVG du graphique financier partagé", () => {
  it("Entrées, sorties et solde CDF au centime", () => {
    const svg = renderedAxis("CDF");
    expect(svg).toContain("Entrées · 3 000 001,00 FC");
    expect(svg).toContain("Sorties · 1 500 000,00 FC");
    expect(svg).toContain("1 500 001,00 FC");
    expect(svg).not.toContain("<svg");
  });

  it("Entrées, sorties et solde USD au centime", () => {
    const svg = renderedAxis("USD");
    expect(svg).toContain("Entrées · 3 000 001,00 $");
    expect(svg).toContain("Sorties · 1 500 000,00 $");
    expect(svg).toContain("1 500 001,00 $");
    expect(svg).not.toContain(" FC");
  });
});
