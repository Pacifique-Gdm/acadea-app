import { reportClientFailure } from "../services/clientFailureTelemetry";
import { classifyError, SERVER_MESSAGES, userFacingError } from "./userFacingError";

/** Les trois messages affichés quand des données ne se chargent pas. */
export const LOAD_MESSAGES = Object.freeze({
  offline: "Pas de connexion Internet. Les montants s'afficheront dès le retour de la connexion.",
  slow: "Connexion Internet trop lente. Réessayez ou rapprochez-vous d'un meilleur réseau.",
  acadea: "Problème de chargement chez Acadéa. Réessayez dans un instant ; si cela continue, prévenez l'Administrateur.",
});
/** À l'Administrateur lui-même, on ne dit pas « prévenez l'Administrateur ». */
const ADMIN_ACADEA_MESSAGE = LOAD_MESSAGES.acadea.replace("prévenez l'Administrateur", "prévenez le support Acadéa");
let readerIsSchoolAdmin = false;
/** Rôle de la personne connectée, donné par l'application. */
export function setLoadMessageReader(role: string | undefined) { readerIsSchoolAdmin = role === "school_admin"; }
const SESSION_MESSAGE = "Votre session a expiré. Veuillez vous reconnecter.";

export function firebaseErrorCode(error: unknown) {
  if (typeof error === "object" && error !== null && "code" in error) return String(error.code).replace(/^firestore\//, "");
  if (typeof error === "object" && error !== null && "name" in error && error.name === "QuotaExceededError") return "browser-storage-quota";
  return "unknown";
}

export function retryableRefreshError(error: unknown) {
  return ["unavailable", "deadline-exceeded", "network-request-failed"].includes(firebaseErrorCode(error));
}

/** Cause d'un chargement en échec. « business » : une règle déjà écrite en clair par Acadéa. */
export function loadFailureKind(error: unknown): "offline" | "slow" | "acadea" | "session" | "business" {
  const code = firebaseErrorCode(error).split("/").at(-1) ?? "unknown";
  if (code === "unauthenticated") return "session";
  if (code === "network-request-failed" || (typeof navigator !== "undefined" && navigator.onLine === false)) return "offline";
  // Notre site ne répond pas à cet appareil : « Impossible de joindre Acadéa », et non « trop lente ».
  if (error instanceof Error && error.message === SERVER_MESSAGES.unreachable) return "business";
  if (["client-timeout", "deadline-exceeded", "unavailable"].includes(code)) return "slow";
  if (code === "permission-denied") return "acadea";
  const kind = classifyError(error);
  if (kind === "business" || kind === "update") return "business";
  if (kind === "session") return "session";
  if (kind === "network") return "offline";
  // « server » : téléphone relié à Internet mais pas au site d'Acadéa ; le message existant le dit mieux.
  if (kind === "server") return "business";
  if (kind === "timeout") return "slow";
  return "acadea";
}

export function refreshErrorMessage(error: unknown) {
  const kind = loadFailureKind(error);
  const acadea = readerIsSchoolAdmin ? ADMIN_ACADEA_MESSAGE : LOAD_MESSAGES.acadea;
  if (kind === "business") return userFacingError(error, acadea);
  return kind === "session" ? SESSION_MESSAGE : kind === "acadea" ? acadea : LOAD_MESSAGES[kind];
}

/** Chargement d'un écran : message à afficher, et panne d'Acadéa notée. */
export function loadErrorMessage(error: unknown, module = "load") {
  logRefreshError({ module, error });
  return refreshErrorMessage(error);
}

export function logRefreshError(params: { module: string; error: unknown }) {
  const details = typeof params.error === "object" && params.error !== null ? params.error : {};
  const collection = "collectionPath" in details ? String(details.collectionPath).split("/")[0] : "";
  const durationMs = "durationMs" in details && typeof details.durationMs === "number" ? details.durationMs : undefined;
  const code = firebaseErrorCode(params.error);
  console.warn("[Acadéa refresh]", {
    module: params.module,
    action: "refresh",
    collection: /^[a-zA-Z][a-zA-Z0-9]*$/.test(collection) ? collection : "unknown",
    errorCode: /^[a-z-]+$/.test(code) ? code : "unknown",
    durationMs,
    timestamp: new Date().toISOString(),
  });
  // Refus ou erreur d'Acadéa : noté dans le journal du serveur (code seulement, sans nom ni montant).
  if (loadFailureKind(params.error) === "acadea") void reportClientFailure("data.load", params.error, Date.now() - (durationMs ?? 0));
}
