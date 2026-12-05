/**
 * Lot A — consigne de Pacifique (5/12/2026) : seule une panne passagère (réseau, surcharge Google) est relancée ;
 * une erreur permanente n'est jamais relancée, elle est notée et signalée.
 * Codes Firestore / gRPC : https://grpc.github.io/grpc/core/md_doc_statuscodes.html
 */
const TRANSIENT = new Set<unknown>([
  4, 8, 10, 13, 14, "deadline-exceeded", "resource-exhausted", "aborted", "internal", "unavailable",
  "DEADLINE_EXCEEDED", "RESOURCE_EXHAUSTED", "ABORTED", "INTERNAL", "UNAVAILABLE",
  "ECONNRESET", "ETIMEDOUT", "EAI_AGAIN", "ECONNREFUSED", "EPIPE", "ENOTFOUND", "ESOCKETTIMEDOUT",
]);
const PERMANENT = new Set<unknown>([
  3, 5, 6, 7, 9, 11, 12, 16, "invalid-argument", "not-found", "already-exists", "permission-denied", "failed-precondition",
  "out-of-range", "unimplemented", "unauthenticated", "INVALID_ARGUMENT", "NOT_FOUND", "ALREADY_EXISTS", "PERMISSION_DENIED",
  "FAILED_PRECONDITION", "OUT_OF_RANGE", "UNIMPLEMENTED", "UNAUTHENTICATED",
]);

/**
 * Vrai si l'erreur vient d'une panne passagère : la fonction lève l'erreur et Google la relance.
 * Faux pour une erreur permanente (code refusé, erreur de programme) : relancer ne changerait rien.
 * Erreur sans code connu (coupure réseau sans code) : traitée comme passagère ; la garde des 24 h borne ces relances.
 */
export function isTransientError(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  if (TRANSIENT.has(code)) return true;
  if (PERMANENT.has(code)) return false;
  if (error instanceof TypeError && /fetch failed|network|socket/i.test(error.message)) return true;
  if (error instanceof TypeError || error instanceof RangeError || error instanceof SyntaxError || error instanceof ReferenceError) return false;
  return true;
}

export const errorCode = (error: unknown) => String((error as { code?: unknown } | null)?.code ?? "");
export const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 300);
