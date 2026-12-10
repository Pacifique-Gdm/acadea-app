import type { OfflineOperation } from "../../services/offlineQueue";

/**
 * Petit lot 4 (11/12/2026, demande de Pacifique) : le bandeau « Des opérations nécessitent votre intervention (N) »
 * ne s'affiche que s'il reste au moins une opération à traiter (N ≥ 1) et disparaît tout seul quand N repasse à 0.
 * Une vraie opération en attente, en conflit ou refusée n'est jamais cachée : session à rétablir ou échec de
 * synchronisation restent signalés tant qu'il y a des opérations à envoyer. Une lecture impossible du stockage local
 * reste toujours signalée (on ne sait pas alors s'il y a des opérations).
 */
export function offlineInterventionNeeded({ loading, operations, unreadableCount, authRequired, readError, syncError }: {
  loading: boolean; operations: Pick<OfflineOperation, "status">[]; unreadableCount: number; authRequired: boolean; readError?: unknown; syncError?: unknown;
}) {
  if (readError) return true;
  if (loading) return false;
  const outstanding = operations.filter((operation) => operation.status !== "SERVER_CONFIRMED").length + unreadableCount;
  if (outstanding < 1) return false;
  return operations.some((item) => item.status === "CONFLICT" || item.status === "REJECTED") || unreadableCount > 0 || authRequired || Boolean(syncError);
}
