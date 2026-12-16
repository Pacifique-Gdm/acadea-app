import { expect, it } from "vitest";
import { arrearsPdfOption, controlArrearsPdfSections } from "./controlArrearsPdf";
import { formatCurrencyMoney } from "./currency";
import type { HistoricalDebt } from "../services/financialTransactions";

it("imprime uniquement les dettes historiques restantes dans la devise de l'école", () => {
  const student = { id: "s", nom: "Finance", postnom: "", prenom: "Élève", matricule: "M-1", className: "1ère Humanité" as const };
  const debt = (feeName: string, expected: number, paid: number, currency: "USD" | "CDF", yearName: string): HistoricalDebt => ({
    studentId: "s", schoolYearId: yearName, yearName, feeTypeId: feeName, feeName, expected, paid, remaining: Math.max(expected - paid, 0), currency,
  });
  const sections = controlArrearsPdfSections([student], { s: [
    debt("Dette historique A", 100, 60, "USD", "2024-2025"),
    debt("Dette historique B", 30, 5, "USD", "2025-2026"),
    debt("Dette soldée", 20, 20, "USD", "2025-2026"),
    debt("Dette autre devise", 10000, 1000, "CDF", "2023-2024"),
  ] }, "USD").join(" ");
  expect(sections).toContain("65,00");
  expect(sections).toContain("Dette historique A");
  expect(sections).toContain("Dette historique B");
  expect(sections).not.toContain("Dette soldée");
  expect(sections).not.toContain("Dette autre devise");
  expect(sections).not.toContain("10 000,00");
});

// Point 6 (demande de Pacifique, 16/12/2026) : colonnes Classe et Option ; aucun montant ne change.
it("ajoute Classe et Option dans l'ordre demandé, « — » sans option, sans toucher aux montants ni à l'ordre des élèves", () => {
  const debt = (studentId: string, expected: number, paid: number): HistoricalDebt => ({
    studentId, schoolYearId: "2024-2025", yearName: "2024-2025", feeTypeId: "f", feeName: "Minerval", expected, paid, remaining: Math.max(expected - paid, 0), currency: "USD",
  });
  const withOption = { id: "a", nom: "Mambu", postnom: "Kiese", prenom: "Fanny", matricule: "M-2", className: "3ème Humanité" as const, option: "Sciences" as const };
  const withoutOption = { id: "b", nom: "Kamanda", postnom: "Kamanda", prenom: "Jeanne", matricule: "M-1", className: "7ème CTEB" as const };
  const details = { a: [debt("a", 100.1, 40.05), debt("a", 30, 0)], b: [debt("b", 12.34, 0)] };
  const html = controlArrearsPdfSections([withoutOption, withOption], details, "USD", { schoolOptionDisplayNames: { Sciences: "Sciences physiques" } })[0];
  const headers = [...html.matchAll(/<th[^>]*><span class="cell-inner">([^<]*)<\/span><\/th>/g)].map((match) => match[1]);
  expect(headers).toEqual(["Élève", "Classe", "Option", "Matricule", "Total restant"]);
  const cells = [...html.matchAll(/<td[^>]*><span class="cell-inner">([^<]*)<\/span><\/td>/g)].map((match) => match[1]);
  // Ordre reçu gardé (aucun tri ajouté) ; montants identiques à ceux d'avant le changement.
  expect(cells).toEqual(["Kamanda Kamanda Jeanne", "7ème CTEB", "—", "M-1", formatCurrencyMoney(12.34, "USD"),
    "Mambu Kiese Fanny", "3ème Humanité", "Sciences physiques", "M-2", formatCurrencyMoney(90.05, "USD")]);
  expect(arrearsPdfOption({ option: undefined })).toBe("—");
  expect(arrearsPdfOption({ option: "Sciences" })).toBe("Sciences");
});
