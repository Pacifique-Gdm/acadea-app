import { auth } from "../firebase";
import { resolveApiUrl } from "../config/apiUrl";
import { getCurrentFirebaseIdToken } from "./auth";
import { noteUpdateRequired, VERSION_HEADERS } from "./serverRequest";
import { inspectOfflineOperations, transitionOfflineOperation, type OfflineOperation, type OfflineOperationKind, type OfflineScope } from "./offlineQueue";
import type { OfflineDraftPayloads } from "./offlineDrafts";

type PendingOperation = OfflineOperation<OfflineDraftPayloads[OfflineOperationKind]>;
type ApiResult = { ok?: boolean; gradeId?: string; attendanceId?: string; student?: { id: string };
  payment?: { id: string; studentId: string; schoolId: string; schoolYearId: string; currency: string; receiptNumber?: string };
  code?: string; error?: string };
const running = new Map<string, Promise<OfflineSyncResult>>();
export type OfflineSyncResult = "DONE" | "AUTH_REQUIRED";

export function offlineRetryDelay(attempts: number, random = Math.random()): number {
  const exponent = Math.min(5, Math.max(0, attempts - 1));
  return Math.min(60_000, Math.round(2_000 * 2 ** exponent * (0.9 + Math.min(1, Math.max(0, random)) * 0.2)));
}

async function submit(scope: OfflineScope, operation: PendingOperation): Promise<void> {
  const token = await getCurrentFirebaseIdToken().catch((cause: unknown) => {
    // Rien n'est parti : ce n'est jamais un doute sur un paiement.
    const error = (cause instanceof Error ? cause : new Error(String(cause))) as Error & { network?: boolean };
    error.network = true;
    throw error;
  });
  if (auth?.currentUser?.uid !== scope.userId) {
    const error = new Error("Le compte connecté ne correspond plus au brouillon local.") as Error & { code: string };
    error.code = "auth/account-mismatch";
    throw error;
  }
  const payload = operation.payload;
  let endpoint: string;
  let body: Record<string, unknown>;
  switch (operation.kind) {
    case "grade":
      endpoint = "/api/manage-teacher-grading";
      body = { action: "sync-offline-grade", schoolId: scope.schoolId, schoolYearId: scope.schoolYearId,
        operationId: operation.id, ...payload };
      break;
    case "attendance":
      endpoint = "/api/manage-teacher-grading";
      body = { action: "sync-offline-attendance", operationId: operation.id,
        schoolId: scope.schoolId, schoolYearId: scope.schoolYearId, ...payload };
      break;
    case "student_enrollment": {
      const enrollment = payload as OfflineDraftPayloads["student_enrollment"];
      endpoint = "/api/provision-school-account";
      body = { action: "save-manual-student", offlineOperationId: operation.id,
        student: { ...enrollment, id: `student-${operation.id}`, schoolId: scope.schoolId,
          schoolYearId: scope.schoolYearId, annee_scolaire_id: scope.schoolYearId,
          matricule: "", status: "ACTIVE", address: "", phone: "" } };
      break;
    }
    case "payment_proposal": {
      const proposal = payload as OfflineDraftPayloads["payment_proposal"];
      endpoint = "/api/manage-financial-transaction";
      body = { action: "create-payment", schoolYearId: scope.schoolYearId,
        studentId: proposal.studentId, feeTypeId: proposal.feeTypeId, amount: proposal.amount,
        note: proposal.note ?? "", expectedCurrency: proposal.currency,
        expectedFeeAmount: proposal.expectedFeeAmount, clientRequestId: operation.id,
        ...(proposal.proposedAt ? { proposedAt: proposal.proposedAt } : {}) };
      break;
    }
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  let response: Response;
  let result: ApiResult;
  try {
    try {
      response = await fetch(resolveApiUrl(endpoint), { method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...VERSION_HEADERS },
        body: JSON.stringify(body), signal: controller.signal });
    } catch (cause) {
      // Aucune réponse : refus du RÉSEAU. Le renvoi garde le même numéro interne ; le serveur rend alors le même paiement.
      const error = new Error("Réseau indisponible : l'opération est gardée sur cet appareil.") as Error & { network: boolean; cause: unknown };
      error.network = true;
      error.cause = cause;
      throw error;
    }
    result = await response.json().catch(() => ({})) as ApiResult;
  } finally {
    clearTimeout(timeout);
  }
  if (!response.ok) {
    noteUpdateRequired(result.code);
    const error = new Error(result.error || `Synchronisation refusée (HTTP ${response.status}).`) as Error & { status: number; code?: string };
    error.status = response.status;
    error.code = result.code;
    throw error;
  }
  if (operation.kind === "grade" && (!result.ok || !result.gradeId)) throw new Error("Accusé de cote incomplet.");
  if (operation.kind === "attendance" && (!result.ok || !result.attendanceId)) throw new Error("Accusé de présence incomplet.");
  if (operation.kind === "student_enrollment" && result.student?.id !== `student-${operation.id}`) throw new Error("Accusé d'inscription incomplet.");
  if (operation.kind === "payment_proposal") {
    const proposal = payload as OfflineDraftPayloads["payment_proposal"];
    if (!result.payment?.id || !result.payment.receiptNumber || result.payment.schoolId !== scope.schoolId
      || result.payment.schoolYearId !== scope.schoolYearId || result.payment.studentId !== proposal.studentId
      || result.payment.currency !== proposal.currency) throw new Error("Accusé de paiement incomplet ou incohérent.");
  }
}

/** Consigne d'un paiement hors ligne qui ne sera pas renvoyé. */
export const SHOW_ADMIN = "Montrez-le à l'Administrateur.";
/** Réponse du serveur incomplète ou en panne : on ne sait pas si le paiement est enregistré. */
export const PAYMENT_DOUBT = "Paiement non confirmé : il n'est pas renvoyé, pour éviter un double paiement.";

/**
 * PR 330 (demande de Pacifique) : un paiement hors ligne n'est renvoyé que s'il a été refusé par le RÉSEAU
 * (aucune réponse, session à rétablir, serveur occupé 408/425/429). Refus de montant ou de règle : « REJECTED ».
 * Dans le doute (accusé incomplet, erreur 5xx, réponse illisible) : « CONFLICT », jamais renvoyé.
 */
export function paymentFailureStatus(error: { status?: number; network?: boolean }, notProcessed: boolean): "RETRYABLE_ERROR" | "REJECTED" | "CONFLICT" {
  if (error.network || notProcessed) return "RETRYABLE_ERROR";
  if (error.status && error.status >= 400 && error.status < 500 && error.status !== 409) return "REJECTED";
  return "CONFLICT";
}

async function syncUnlocked(scope: OfflineScope, onChange?: () => void): Promise<OfflineSyncResult> {
  if (auth?.currentUser?.uid !== scope.userId) return "AUTH_REQUIRED";
  const { operations } = await inspectOfflineOperations(scope) as { operations: PendingOperation[] };
  for (const operation of operations.sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    if (auth?.currentUser?.uid !== scope.userId) return "AUTH_REQUIRED";
    if (["SERVER_CONFIRMED", "CONFLICT", "REJECTED"].includes(operation.status)) continue;
    if (operation.status === "SYNCING") await transitionOfflineOperation(scope, operation.id, "RETRYABLE_ERROR", "Vérification après interruption.");
    if (Date.parse(operation.expiresAt) <= Date.now()) {
      await transitionOfflineOperation(scope, operation.id, "REJECTED", "Brouillon expiré : vérification humaine nécessaire.");
      onChange?.();
      continue;
    }
    await transitionOfflineOperation(scope, operation.id, "SYNCING");
    onChange?.();
    try {
      await submit(scope, operation);
      await transitionOfflineOperation(scope, operation.id, "SERVER_CONFIRMED");
      if (typeof window !== 'undefined' && ['student_enrollment', 'payment_proposal'].includes(operation.kind)) {
        window.dispatchEvent(new Event('acadea:financial-projection-changed'));
      }
    } catch (cause) {
      const error = cause as Error & { status?: number; code?: string };
      const authenticationFailure = error.status === 401 || error.code === "unauthenticated"
        || ["auth/account-mismatch", "auth/invalid-user-token", "auth/user-token-expired", "auth/user-disabled"].includes(error.code ?? "");
      const temporaryFailure = [408, 425, 429].includes(error.status ?? 0);
      if (operation.kind === "payment_proposal") {
        const status = paymentFailureStatus(error, authenticationFailure || temporaryFailure);
        const doubt = status === "CONFLICT" && (!error.status || error.status >= 500);
        const message = status === "RETRYABLE_ERROR" ? error.message || "Réseau indisponible."
          : `${doubt ? PAYMENT_DOUBT : (error.message || PAYMENT_DOUBT).trim()} ${SHOW_ADMIN}`;
        await transitionOfflineOperation(scope, operation.id, status, message);
        if (authenticationFailure) { onChange?.(); return "AUTH_REQUIRED"; }
        onChange?.();
        continue;
      }
      const status = error.status === 409 ? "CONFLICT" : authenticationFailure || temporaryFailure || !error.status || error.status >= 500
        ? "RETRYABLE_ERROR" : "REJECTED";
      await transitionOfflineOperation(scope, operation.id, status, error.message || "Réponse serveur indisponible.");
      if (authenticationFailure) { onChange?.(); return "AUTH_REQUIRED"; }
    }
    onChange?.();
  }
  return "DONE";
}

/** Sends only after a fresh Firebase token; the server remains the authority for every operation. */
export function syncOfflineOperations(scope: OfflineScope, onChange?: () => void): Promise<OfflineSyncResult> {
  const key = JSON.stringify([scope.userId, scope.schoolId, scope.schoolYearId]);
  const existing = running.get(key);
  if (existing) return existing;
  const task = async (): Promise<OfflineSyncResult> => {
    if ("locks" in navigator) return navigator.locks.request("acadea-offline-sync", { mode: "exclusive" }, () => syncUnlocked(scope, onChange));
    return syncUnlocked(scope, onChange);
  };
  const promise = task().finally(() => { running.delete(key); });
  running.set(key, promise);
  return promise;
}
