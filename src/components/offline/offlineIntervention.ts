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

/**
 * 15/12/2026 : l'avis restait toujours devant les boutons du haut de la page (« Historique » du Contrôle).
 * Une fois la liste ouverte puis fermée, il se retire, mais SEULEMENT s'il ne reste que des paiements refusés : leur
 * compteur rouge reste toujours en haut de l'écran. Rend une clé (la même liste de refus), ou "" quand l'avis doit rester.
 * Un nouveau refus, une autre opération refusée, une lecture impossible ou un envoi bloqué le montrent de nouveau.
 */
export function refusedPaymentsNoticeKey({ operations, unreadableCount, authRequired, readError, syncError }: {
  operations: Pick<OfflineOperation, "id" | "kind" | "status">[]; unreadableCount: number; authRequired: boolean; readError?: unknown; syncError?: unknown;
}) {
  if (readError || unreadableCount > 0) return "";
  // Session à rétablir ou envoi en échec : à signaler seulement tant qu'il reste quelque chose à envoyer.
  const toSend = operations.some((item) => item.status !== "CONFLICT" && item.status !== "REJECTED" && item.status !== "SERVER_CONFIRMED");
  if (toSend && (syncError || authRequired)) return "";
  const refused = operations.filter((item) => item.status === "CONFLICT" || item.status === "REJECTED");
  return refused.every((item) => item.kind === "payment_proposal") ? refused.map((item) => item.id).sort().join("|") : "";
}
