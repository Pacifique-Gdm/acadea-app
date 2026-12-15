import type { OfflineOperation } from "../../services/offlineQueue";

/**
 * Lot « date de saisie hors ligne » (14/12/2026, oui de Pacifique) : textes du Caissier pour ses paiements
 * saisis hors ligne. Partie pure, testée sans navigateur.
 */
type Row = Pick<OfflineOperation, "kind" | "status" | "createdAt">;

const WAITING: readonly OfflineOperation["status"][] = ["LOCAL_PENDING", "SYNCING", "RETRYABLE_ERROR"];
const DAY_MS = 24 * 60 * 60 * 1000;

/** Paiements pas encore envoyés au serveur (refusés exclus : ils ont leur propre message). */
export function waitingPayments(rows: readonly Row[]): Row[] {
  return rows.filter((row) => row.kind === "payment_proposal" && WAITING.includes(row.status));
}

/** Compteur toujours visible : « 1 paiement en attente d'envoi », « 2 paiements en attente d'envoi ». */
export function waitingPaymentsLabel(count: number): string {
  return count > 1 ? `${count} paiements en attente d'envoi` : `${count} paiement en attente d'envoi`;
}

/** Message bien visible quand au moins un paiement attend depuis plus de 24 h ; vide sinon. */
export function stalePaymentsMessage(rows: readonly Row[], now = Date.now()): string {
  const stale = waitingPayments(rows).filter((row) => now - Date.parse(row.createdAt) > DAY_MS).length;
  if (stale < 1) return "";
  return stale > 1
    ? `${stale} paiements ne sont pas encore envoyés depuis hier : connectez-vous à Internet.`
    : "1 paiement n'est pas encore envoyé depuis hier : connectez-vous à Internet.";
}

/** Paiement refusé : argent déjà reçu en main, jamais effacé ; toujours le même message simple. */
export function refusedPaymentMessage(error: string | undefined): string {
  const reason = (error ?? "").trim();
  if (reason.startsWith("Ce paiement n'a pas été enregistré")) return reason;
  // La consigne peut déjà être écrite par l'envoi (PR 330) : elle ne paraît qu'une fois.
  const cleaned = reason.replace(/\s*Montrez-le à l'Administrateur\.?$/, "").replace(/[.\s]+$/, "") || "le serveur l'a refusé";
  return `Ce paiement n'a pas été enregistré : ${cleaned.charAt(0).toLowerCase()}${cleaned.slice(1)}. Montrez-le à l'Administrateur.`;
}

/** Message unique si le téléphone refuse de garder le stockage à coup sûr. */
export const STORAGE_NOT_PERSISTED_MESSAGE = "Ce téléphone peut effacer les paiements gardés hors ligne s'il manque de place. "
  + "Envoyez vos paiements dès que possible : connectez-vous à Internet.";
