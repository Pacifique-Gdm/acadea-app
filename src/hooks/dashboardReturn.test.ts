import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Expense } from "../types";

const calls = vi.hoisted(() => ({ currencies: 0 }));
vi.mock("../firebase", () => ({ auth: { currentUser: { uid: "user-a" } }, db: undefined }));
vi.mock("../services/clientFailureTelemetry", () => ({ reportClientFailure: vi.fn() }));
vi.mock("../services/financialTransactions", () => ({
  resolveHistoricalExpenseCurrencies: vi.fn(async (rows: Expense[]) => { calls.currencies += 1; return rows.map((row) => ({ ...row, currency: "USD" })); }),
}));

import { useExpenseCurrencyResolution } from "./useResolvedExpenseCurrencies";
import { clearExpenseCurrencyCache, resolvePendingExpenseCurrencies } from "../services/expenseCurrencyCache";

const expenses = [{ id: "e1", schoolId: "school-a", schoolYearId: "year-a", amount: 10, category: "Salaire", description: "Paie", personnelPaymentId: "pay-1" }] as Expense[];

/** Reproduit l'écran : chaque retour sur le Dashboard recrée le composant et des tableaux neufs. */
// 16/12/2026 : l'Accueil ne calcule plus aucun arriéré (useDashboardArrears supprimé) ; reste la devise des dépenses.
function DashboardProbe({ spend }: { spend: Expense[] }) {
  const currencies = useExpenseCurrencyResolution(spend);
  return createElement("output", null, `devises=${currencies.status}`);
}
const renderDashboard = () => renderToString(createElement(DashboardProbe, { spend: expenses.map((row) => ({ ...row })) }));

describe("retour sur le tableau de bord", () => {
  beforeEach(() => { clearExpenseCurrencyCache(); calls.currencies = 0; });

  it("affiche immédiatement les derniers résultats vérifiés, sans appel serveur, quand rien n'a changé", async () => {
    expect(renderDashboard()).toContain("devises=loading");
    // Première visite : 1 vérification de devises.
    await resolvePendingExpenseCurrencies(expenses, "user-a");
    expect(calls).toEqual({ currencies: 1 });

    // Aller sur un autre onglet puis revenir : nouveau composant, tableaux recréés.
    expect(renderDashboard()).toContain("devises=ready");
    expect(renderDashboard()).toContain("devises=ready");
    expect(calls).toEqual({ currencies: 1 });
  });
});
