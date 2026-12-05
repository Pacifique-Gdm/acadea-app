import { describe, expect, it } from "vitest";
import { formatCurrencyMoney, formatMoneyInput, formatSchoolMoney, parseMoneyInput, resolveSchoolCurrency, resolveSchoolYearCurrency, schoolCurrencySymbol, schoolWithYearCurrency } from "./currency";

describe("devise d'école", () => {
  it("utilise USD comme fallback historique", () => {
    expect(resolveSchoolCurrency({})).toBe("USD");
    expect(schoolCurrencySymbol({})).toBe("$");
    expect(formatSchoolMoney(12, {})).toBe("12,00 $");
  });

  it("rend le franc congolais", () => {
    expect(schoolCurrencySymbol({ currency: "CDF" })).toBe("FC");
    expect(formatSchoolMoney(12, { currency: "CDF" })).toBe("12,00 FC");
  });

  it("formate directement une valeur dans sa devise d'origine", () => {
    expect(formatCurrencyMoney(1360, "USD").replace(/[\u00a0\u202f]/g, " ")).toBe("1 360,00 $");
    expect(formatCurrencyMoney(2450000, "CDF").replace(/[\u00a0\u202f]/g, " ")).toBe("2 450 000,00 FC");
  });

  it("préserve zéro, signe et décimales avec les séparateurs de milliers", () => {
    const display = (value: number) => formatCurrencyMoney(value, "CDF").replace(/[\u00a0\u202f]/g, " ");
    expect(display(0)).toBe("0,00 FC");
    expect(display(-12500)).toBe("-12 500,00 FC");
    expect(display(1250000.5)).toBe("1 250 000,50 FC");
  });

  it("résout la devise annuelle avant le fallback école", () => {
    expect(resolveSchoolYearCurrency({ currency: "USD" }, { currency: "CDF" })).toBe("USD");
    expect(resolveSchoolYearCurrency({ currency: "CDF" }, { currency: "USD" })).toBe("CDF");
    expect(resolveSchoolYearCurrency({}, { currency: "CDF" })).toBe("CDF");
    expect(schoolWithYearCurrency({ id: "school", currency: "CDF" } as import("../types").School, { currency: "USD" }).currency).toBe("USD");
  });

  it.each([
    ["0", "0"], ["1000", "1 000"], ["15000", "15 000"], ["125000", "125 000"], ["1000000", "1 000 000"], ["2500000", "2 500 000"], ["25000000", "25 000 000"], ["1 234,50", "1 234,50"],
  ])("formate la saisie %s sans changer sa valeur numérique", (raw, formatted) => {
    expect(formatMoneyInput(raw)).toBe(formatted);
    expect(Number(parseMoneyInput(formatted))).toBe(Number(parseMoneyInput(raw)));
  });

  it("accepte le copier-coller avec espaces et conserve une saisie vide", () => {
    expect(parseMoneyInput(" 2\u202f500\u00a0000,75 FC ")).toBe("2500000.75");
    expect(formatMoneyInput("")).toBe("");
  });

  it("accepte virgule ou point mais ne corrige jamais silencieusement une saisie ambiguë", () => {
    expect(parseMoneyInput("100,50")).toBe("100.50");
    expect(parseMoneyInput("100.50")).toBe("100.50");
    expect(parseMoneyInput("0,25")).toBe("0.25");
    expect(parseMoneyInput("1 250,75")).toBe("1250.75");
    for (const invalid of ["1,000", "1.000", "1,2,3", "12abc", "1 25,50", "-1,50"]) {
      expect(parseMoneyInput(invalid)).toBe(invalid);
      expect(formatMoneyInput(invalid)).toBe(invalid);
    }
    expect(formatMoneyInput("1250,")).toBe("1 250,");
  });
});
