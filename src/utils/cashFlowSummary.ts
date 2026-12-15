import type { SchoolCurrency } from "./currency";
import { fromMoneyMinor, toMoneyMinor } from "./money";

/** Graphique de l'Accueil « Entrées contre sorties » (modèle C choisi par Pacifique, 5/12/2026).
 * Reprend EXACTEMENT les lignes par jour du calcul existant (buildDashboardTransactionDayRows) :
 * aucune nouvelle source de montants. Tous les calculs se font en centimes, sans virgule.
 * Une seule monnaie par appel : une école qui a des FC et des $ a un bloc par monnaie, jamais additionnés. */
export type CashFlowDayInput = { date: string; label?: string; payments: number; expenses: number };
export type CashFlowDay = { date: string; label: string; inflow: number; outflow: number; balance: number };
export type CashFlowSummary = {
  empty: boolean;
  inflow: number;
  outflow: number;
  balance: number;
  /** Part des entrées dans la barre (0 à 100). */
  inflowShare: number;
  /** Sur 100 encaissés, combien ont été dépensés (arrondi à l'unité) ; null sans aucune entrée. */
  spentPer100: number | null;
  /** Jours avec au moins un mouvement (les jours à 0 sont cachés). */
  days: CashFlowDay[];
};

export function buildCashFlowSummary(rows: readonly CashFlowDayInput[]): CashFlowSummary {
  let inflowMinor = 0;
  let outflowMinor = 0;
  const days: CashFlowDay[] = [];
  for (const row of rows) {
    const dayIn = toMoneyMinor(row.payments);
    const dayOut = toMoneyMinor(row.expenses);
    inflowMinor += dayIn;
    outflowMinor += dayOut;
    if (dayIn === 0 && dayOut === 0) continue;
    days.push({ date: row.date, label: row.label || row.date, inflow: fromMoneyMinor(dayIn), outflow: fromMoneyMinor(dayOut), balance: fromMoneyMinor(dayIn - dayOut) });
  }
  const movedMinor = inflowMinor + outflowMinor;
  return {
    empty: inflowMinor === 0 && outflowMinor === 0,
    inflow: fromMoneyMinor(inflowMinor),
    outflow: fromMoneyMinor(outflowMinor),
    balance: fromMoneyMinor(inflowMinor - outflowMinor),
    inflowShare: movedMinor === 0 ? 0 : (inflowMinor / movedMinor) * 100,
    spentPer100: inflowMinor === 0 ? null : Math.round((outflowMinor / inflowMinor) * 100),
    days,
  };
}

/** « 100 FC » ou « 100 $ » : la monnaie du bloc, signe après le nombre. */
export function per100Unit(currency: SchoolCurrency) {
  return currency === "CDF" ? "FC" : "$";
}

/** Phrase sous le solde : « Sur 100 FC encaissés, 37 FC ont été dépensés » ; sans entrée, « Aucun encaissement… » ;
 * sans dépense (ou moins de 1 sur 100), une phrase simple au lieu de « 0 $ a été dépensé » (14/12/2026). */
export function cashFlowSentence(summary: Pick<CashFlowSummary, "spentPer100"> & Partial<Pick<CashFlowSummary, "outflow">>, currency: SchoolCurrency) {
  if (summary.spentPer100 === null) return "Aucun encaissement sur cette période.";
  const unit = per100Unit(currency);
  if (summary.spentPer100 === 0) return summary.outflow ? `Moins de 1 ${unit} dépensé sur 100 ${unit} encaissés` : "Aucune dépense sur cette période.";
  const count = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(summary.spentPer100);
  return `Sur 100 ${unit} encaissés, ${count} ${unit} ${summary.spentPer100 > 1 ? "ont été dépensés" : "a été dépensé"}`;
}

const cashFlowNumber = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Montant du graphique : signe de la monnaie APRÈS le nombre, partout (« 3 000 001,00 $ », « 787 500,00 FC »),
 * espace insécable avant le signe, « − » devant si négatif. Ne change pas la fonction commune (lot Accueil #242). */
export function formatCashFlowMoney(value: number, currency: SchoolCurrency) {
  const sign = value < 0 ? "\u2212" : "";
  return `${sign}${cashFlowNumber.format(Math.abs(value))}\u00a0${per100Unit(currency)}`;
}

export const CASH_FLOW_EMPTY_TEXT = "Aucun paiement ni dépense sur cette période.";
