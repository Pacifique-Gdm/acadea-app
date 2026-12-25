import { auth } from "../firebase";
import { resolveApiUrl } from "../config/apiUrl";
import { getCurrentFirebaseIdToken } from "./auth";
import { noteUpdateRequired, VERSION_HEADERS } from "./serverRequest";
import { inspectOfflineOperations, transitionOfflineOperation, type OfflineOperation, type OfflineOperationKind, type OfflineScope } from "./offlineQueue";
import type { OfflineDraftPayloads } from "./offlineDrafts";
import { announcePaymentVerified, paymentFailureOutcome, resentPaymentRequest, withPaymentLock } from "./onlinePaymentGuard";

type PendingOperation = OfflineOperation<OfflineDraftPayloads[OfflineOperationKind]>;
type ApiResult = { ok?: boolean; created?: number; existing?: number; gradeId?: string; attendanceId?: string; student?: { id: string };
  payment?: { id: string; studentId: string; schoolId: string; schoolYearId: string; currency: string; receiptNumber?: string;
    collectionSchoolYearId?: string; currentStudentId?: string; formerStudentId?: string };
  code?: string; error?: string };
const running = new Map<string, Promise<OfflineSyncResult>>();
export type OfflineSyncResult = "DONE" | "AUTH_REQUIRED";

export function offlineRetryDelay(attempts: number, random = Math.random()): number {
  const exponent = Math.min(5, Math.max(0, attempts - 1));
  return Math.min(60_000, Math.round(2_000 * 2 ** exponent * (0.9 + Math.min(1, Math.max(0, random)) * 0.2)));
}

/** Contenu exact d'un paiement en ligne resté sans réponse ; absent pour une saisie faite hors connexion. */
const onlineRequest = (operation: PendingOperation) => operation.kind === "payment_proposal"
  ? (operation.payload as OfflineDraftPayloads["payment_proposal"]).request : undefined;

/** Session à rétablir ; une coupure du réseau pendant le renouvellement du jeton n'en fait pas partie. */
const isAuthenticationFailure = (error: { status?: number; code?: string }) => error.status === 401 || error.code === "unauthenticated"
  || ["auth/account-mismatch", "auth/invalid-user-token", "auth/user-token-expired", "auth/user-disabled"].includes(error.code ?? "");

async function submit(scope: OfflineScope, operation: PendingOperation): Promise<ApiResult> {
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
    case "staff_attendance": {
      // Même envoi que l'écran en ligne : le serveur ne change jamais une présence déjà saisie, un renvoi est donc sans danger.
      const { personId, date, status, reason } = payload as OfflineDraftPayloads["staff_attendance"];
      endpoint = "/api/provision-school-account";
      body = { action: "record-staff-manual-attendance", schoolId: scope.schoolId, date, status, reason, personIds: [personId] };
      break;
    }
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
      // Paiement en ligne sans réponse : même numéro et même contenu que le premier envoi.
      if (proposal.request) {
        body = { action: "create-payment", ...resentPaymentRequest(proposal.request, operation.createdAt) };
        break;
      }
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
  if (operation.kind === "staff_attendance" && (result.created ?? 0) + (result.existing ?? 0) !== 1) throw new Error("Accusé de présence du personnel incomplet.");
  if (operation.kind === "student_enrollment" && result.student?.id !== `student-${operation.id}`) throw new Error("Accusé d'inscription incomplet.");
  if (operation.kind === "payment_proposal") {
    const proposal = payload as OfflineDraftPayloads["payment_proposal"];
    const paid = result.payment;
    if (proposal.request ? !paid?.id || !paid.receiptNumber || paid.schoolId !== scope.schoolId
      || (paid.collectionSchoolYearId ?? paid.schoolYearId) !== scope.schoolYearId
      || (paid.formerStudentId ?? paid.currentStudentId ?? paid.studentId) !== proposal.studentId
      : !result.payment?.id || !result.payment.receiptNumber || result.payment.schoolId !== scope.schoolId
      || result.payment.schoolYearId !== scope.schoolYearId || result.payment.studentId !== proposal.studentId
      || result.payment.currency !== proposal.currency) throw new Error("Accusé de paiement incomplet ou incohérent.");
  }
  return result;
}

/**
 * Vérifie un paiement en ligne resté sans réponse (garde-fou du double paiement, 14/12/2026).
 * Il est peut-être déjà enregistré : jamais déclaré expiré ni refusé sur un simple doute ; seul un refus métier du
 * serveur, qui cherche d'abord ce même numéro, prouve qu'il n'existe pas.
 */
async function verifyOnlinePayment(scope: OfflineScope, operation: PendingOperation): Promise<OfflineSyncResult> {
  // Un envoi du même paiement est en cours (cet écran ou un autre onglet) : il donnera lui-même le résultat.
  const result = await withPaymentLock(operation.id, true, async (): Promise<OfflineSyncResult> => {
    try {
      if (operation.status === "SYNCING") await transitionOfflineOperation(scope, operation.id, "RETRYABLE_ERROR", "Vérification après interruption.");
      await transitionOfflineOperation(scope, operation.id, "SYNCING");
    } catch { return "DONE"; } // réglé entre-temps devant le Caissier
    try {
      const { payment } = await submit(scope, operation);
      await transitionOfflineOperation(scope, operation.id, "SERVER_CONFIRMED", undefined, payment?.receiptNumber);
      announcePaymentVerified(operation.id, payment?.receiptNumber ?? "", payment);
      if (typeof window !== "undefined") window.dispatchEvent(new Event("acadea:financial-projection-changed"));
      return "DONE";
    } catch (cause) {
      const error = cause as Error & { status?: number; code?: string };
      const authenticationFailure = isAuthenticationFailure(error);
      const refused = paymentFailureOutcome(error) === "refused";
      await transitionOfflineOperation(scope, operation.id, refused ? "CONFLICT" : "RETRYABLE_ERROR", error.message || "Réponse serveur indisponible.");
      return authenticationFailure ? "AUTH_REQUIRED" : "DONE";
    }
  });
  return result ?? "DONE";
}

/** Consigne d'un paiement hors ligne refusé pour son montant ou une règle : il n'est jamais renvoyé. */
export const SHOW_ADMIN = "Montrez-le à l'Administrateur.";

/** Ajoute la consigne une seule fois : le serveur l'écrit déjà pour une date de saisie refusée. */
function withShowAdmin(message: string | undefined): string {
  const reason = (message || "Paiement refusé.").trim();
  return reason.endsWith(SHOW_ADMIN) ? reason : `${reason} ${SHOW_ADMIN}`;
}

/**
 * PR 330 (décision de Pacifique, 14/12/2026) : un paiement hors ligne n'est renvoyé que si le refus vient du réseau
 * ou d'une erreur passagère (aucune réponse, session à rétablir, 408/425/429, erreur 5xx, accusé incomplet), toujours
 * avec le même numéro interne : le serveur rend alors le même paiement. Refus de montant ou de règle : jamais renvoyé.
 */
export function paymentFailureStatus(error: { status?: number }): "RETRYABLE_ERROR" | "REJECTED" | "CONFLICT" {
  if (error.status === 409) return "CONFLICT";
  if (error.status && error.status >= 400 && error.status < 500 && ![401, 408, 425, 429].includes(error.status)) return "REJECTED";
  return "RETRYABLE_ERROR";
}

async function syncUnlocked(scope: OfflineScope, onChange?: () => void): Promise<OfflineSyncResult> {
  if (auth?.currentUser?.uid !== scope.userId) return "AUTH_REQUIRED";
  const { operations } = await inspectOfflineOperations(scope) as { operations: PendingOperation[] };
  for (const operation of operations.sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    if (auth?.currentUser?.uid !== scope.userId) return "AUTH_REQUIRED";
    if (["SERVER_CONFIRMED", "CONFLICT", "REJECTED"].includes(operation.status)) continue;
    if (onlineRequest(operation)) {
      onChange?.();
      const verified = await verifyOnlinePayment(scope, operation);
      onChange?.();
      if (verified === "AUTH_REQUIRED") return verified;
      continue;
    }
    if (operation.status === "SYNCING") await transitionOfflineOperation(scope, operation.id, "RETRYABLE_ERROR", "Vérification après interruption.");
    if (Date.parse(operation.expiresAt) <= Date.now()) {
      await transitionOfflineOperation(scope, operation.id, "REJECTED", operation.kind === "payment_proposal"
        ? "Ce paiement n'a pas été enregistré : il n'a pas été envoyé dans les 30 jours. Montrez-le à l'Administrateur."
        : "Brouillon expiré : vérification humaine nécessaire.");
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
      const authenticationFailure = isAuthenticationFailure(error);
      const temporaryFailure = [408, 425, 429].includes(error.status ?? 0);
      if (operation.kind === "payment_proposal" && !authenticationFailure && paymentFailureStatus(error) !== "RETRYABLE_ERROR") {
        await transitionOfflineOperation(scope, operation.id, paymentFailureStatus(error), withShowAdmin(error.message));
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
