import { createContext, useContext, useEffect, useSyncExternalStore, type ReactNode } from "react";
import type { AppUser } from "../../types";
import { ErrorNotice } from "../ui/ErrorNotice";
import { LoadingSkeleton } from "../ui/Skeleton";

/**
 * Signal unique « paiements + frais + élèves de CETTE école et de CETTE année tous reçus ».
 * Tant qu'il n'est pas vrai, aucun montant n'est affiché : un solde calculé sans les
 * paiements serait faux (ex. « Solde 215,00 $ » au lieu de 35,00 $).
 * Une fois vrai pour une école et une année, il le reste (hors ligne, actualisation) :
 * les données complètes déjà reçues restent visibles.
 */
export const FINANCIAL_KEYS = ["payments", "feeTypes", "students"] as const;
export type FinancialKey = typeof FINANCIAL_KEYS[number];
export type FinancialReceipt = { scope: string; keys: FinancialKey[] };

export const EMPTY_FINANCIAL_RECEIPT: FinancialReceipt = { scope: "", keys: [] };

export function financialScope(schoolId?: string, schoolYearId?: string) {
  return schoolId && schoolYearId ? `${schoolId}:${schoolYearId}` : "";
}

/** Note les lectures reçues pour une école et une année ; une autre portée repart de zéro. */
export function markFinancialReceipt(previous: FinancialReceipt, scope: string, keys: readonly FinancialKey[]): FinancialReceipt {
  if (!scope || keys.length === 0) return previous;
  const base = previous.scope === scope ? previous.keys : [];
  const next = [...new Set([...base, ...keys])];
  if (previous.scope === scope && next.length === base.length) return previous;
  return { scope, keys: next };
}

export function financialDataReady(receipt: FinancialReceipt, scope: string) {
  return Boolean(scope) && receipt.scope === scope && FINANCIAL_KEYS.every((key) => receipt.keys.includes(key));
}

/** Rôles dont l'écran calcule des montants avec des paiements lus en plusieurs fois. */
export function waitsForFinancialData(role: AppUser["role"] | undefined) {
  return role === "school_admin" || role === "cashier" || role === "secretary";
}

export type FinancialReadiness = { pending: boolean; error: string; retry?: () => void };

const ReadyByDefault: FinancialReadiness = { pending: false, error: "" };
const FinancialReadinessContext = createContext<FinancialReadiness>(ReadyByDefault);

export function FinancialReadinessProvider({ value, children }: { value: FinancialReadiness; children: ReactNode }) {
  return <FinancialReadinessContext.Provider value={value}>{children}</FinancialReadinessContext.Provider>;
}

export function useFinancialReadiness() {
  return useContext(FinancialReadinessContext);
}

// Nombre de cartes d'échec affichées : l'en-tête n'écrit alors pas le même message une seconde fois.
let shownCards = 0;
const cardListeners = new Set<() => void>();
function changeShownCards(step: number) { shownCards += step; cardListeners.forEach((listener) => listener()); }
function subscribeCards(listener: () => void) { cardListeners.add(listener); return () => { cardListeners.delete(listener); }; }

export function useLoadErrorCardShown() {
  return useSyncExternalStore(subscribeCards, () => shownCards > 0, () => false);
}

export function LoadErrorCard({ readiness }: { readiness: FinancialReadiness }) {
  useEffect(() => { changeShownCards(1); return () => changeShownCards(-1); }, []);
  return <ErrorNotice error={readiness.error} onRetry={readiness.retry} />;
}

/** Attente (ou échec avec « Réessayer ») à la place des montants. Jamais 0,00 ni un solde. */
export function FinancialWaiting({ readiness, label = "Chargement des paiements…" }: { readiness: FinancialReadiness; label?: string }) {
  if (readiness.error) {
    return <LoadErrorCard readiness={readiness} />;
  }
  return (
    <div data-testid="financial-waiting" className="grid min-w-0 gap-3">
      <p role="status" className="text-sm font-semibold text-slate-600">{label}</p>
      <LoadingSkeleton label={label} shape="cards" />
    </div>
  );
}

/** Montre l'écran seulement quand toutes les données de montants sont reçues. */
export function FinancialGate({ readiness, children, label }: { readiness: FinancialReadiness; children?: ReactNode; label?: string }) {
  if (readiness.pending || readiness.error) return <FinancialWaiting readiness={readiness} label={label} />;
  return <>{children}</>;
}
