import { internetSeenRecently } from "./internetWitness";

/** Classement unique des erreurs affichées à l'écran.
 *
 * Règle : un message clair déjà écrit en français par Acadéa (règle métier)
 * reste affiché tel quel. Tout texte technique (Firebase, fetch, codes,
 * anglais…) est remplacé par l'un des cinq messages ci-dessous, ou par un
 * message « serveur d'Acadéa » quand c'est notre site qui ne répond pas. */
export type ErrorKind = "network" | "timeout" | "session" | "permission" | "other" | "server" | "unconfirmed" | "update" | "business";

export const ERROR_MESSAGES = Object.freeze({
  network: "Pas d'Internet. Vérifiez le Wi-Fi ou les données mobiles, puis réessayez.",
  timeout: "Le service met plus de temps que prévu à répondre. Veuillez réessayer dans un instant.",
  session: "Votre session a expiré. Veuillez vous reconnecter pour continuer.",
  permission: "Accès refusé. Votre compte n'a pas le droit de faire cette opération. Contactez l'administrateur de votre école.",
  other: "Une erreur est survenue. Veuillez réessayer. Si le problème persiste, contactez l'assistance Acadéa.",
} satisfies Record<Exclude<ErrorKind, "business" | "server" | "unconfirmed" | "update">, string>);

/** Internet marche, mais Acadéa ne répond pas à cet appareil. */
export const SERVER_MESSAGES = Object.freeze({
  /** Lecture, ou opération dont on ne sait rien de plus : ne dit rien de l'enregistrement. */
  unreachable: "Impossible de joindre Acadéa depuis cet appareil. Essayez un autre réseau (Wi-Fi ou autre opérateur), puis réessayez.",
  /** Seulement quand il est CERTAIN que rien n'a été envoyé. */
  notSaved: "Impossible de joindre Acadéa depuis cet appareil. Rien n'est enregistré. Essayez un autre réseau (Wi-Fi ou autre opérateur), puis réessayez.",
  /** Envoi parti, réponse perdue : l'opération a pu être enregistrée. */
  unconfirmed: "La réponse d'Acadéa s'est perdue. L'opération est peut-être déjà enregistrée : vérifiez l'historique avant de recommencer.",
});

/** Échec brut de `fetch` ou d'un fichier de l'application : seul notre site est appelé ainsi
 * (la base et les photos, chez Google, ont leurs propres codes). */
const RAW_FETCH_FAILURE = /^(?:failed to fetch|load failed|networkerror when attempting to fetch|importing a module script failed|error loading dynamically imported module)(?!.*(?:googleapis|firebase|google))/i;

const NETWORK = /network-request-failed|failed to fetch|networkerror|network error|network request failed|load failed|fetch failed|err_network|err_internet_disconnected|err_connection|client is offline|\boffline\b|\bunavailable\b|connexion indisponible|r[ée]ponse r[ée]seau perdue/;
const TIMEOUT = /deadline-exceeded|timeout|timed out|time out|trop long|aborterror/;
const SESSION = /unauthenticated|user-token-expired|id-token-expired|requires-recent-login|invalid-user-token|user-disabled|token-expired|session a expir|session invalide|\b401\b/;
const PERMISSION = /permission-denied|missing or insufficient permissions|insufficient permission|\b403\b|forbidden|unauthorized/;

/** Codes techniques connus (Firebase, Firestore, Auth, Storage, navigateur). */
const TECHNICAL_CODES = /\b(?:[a-z]+\/)?(?:permission-denied|network-request-failed|deadline-exceeded|resource-exhausted|failed-precondition|not-found|already-exists|invalid-argument|unauthenticated|unavailable|internal-error|out-of-range|unimplemented|data-loss|user-token-expired|id-token-expired|too-many-requests|quota-exceeded|requires-recent-login|popup-closed-by-user|user-not-found|wrong-password|invalid-credential|invalid-email|email-already-in-use|weak-password|object-not-found|retry-limit-exceeded|unauthorized|canceled|cancelled)\b/;
/** Texte technique ou en anglais : jamais affiché tel quel. */
const TECHNICAL = /firebase|firestore|\bauth\/|\bstorage\/|\bfunctions\/|failed to fetch|load failed|networkerror|typeerror|referenceerror|syntaxerror|\bundefined\b|\bnull\b|\bnan\b|https?:\/\/|\bat [\w.]+ \(|[{}]|\b(?:the|is|was|are|not|of|to|for|with|failed|error|missing|insufficient|request|unexpected|cannot|could|invalid|function|object|property|reading|internal|unknown|denied|offline|network|timeout|server|exceeded|permissions?)\b/i;

function errorCode(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error ? String((error as { code: unknown }).code) : "";
}

function errorText(error: unknown) {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null && "message" in error) {
    const message = (error as { message: unknown }).message;
    return typeof message === "string" ? message : "";
  }
  return "";
}

const CANONICAL = new Map<string, ErrorKind>([
  ...Object.entries(ERROR_MESSAGES).map(([kind, text]) => [text, kind as ErrorKind] as const),
  [SERVER_MESSAGES.unreachable, "server"],
  [SERVER_MESSAGES.notSaved, "server"],
  [SERVER_MESSAGES.unconfirmed, "unconfirmed"],
]);

/** Vrai quand le texte contient un détail technique ou de l'anglais. */
export function isTechnicalText(text: string) {
  const value = text.trim();
  if (!value || CANONICAL.has(value)) return false;
  return TECHNICAL_CODES.test(value.toLowerCase()) || TECHNICAL.test(value);
}

/** Classe une erreur (objet, Error ou texte déjà affiché). */
export function classifyError(error: unknown): ErrorKind {
  const text = errorText(error).trim();
  const canonical = CANONICAL.get(text);
  if (canonical) return canonical;
  if (text.startsWith("Mettez à jour Acadéa")) return "update";
  // Un message clair déjà rédigé par Acadéa reste affiché tel quel.
  if (text && !isTechnicalText(text)) return "business";
  const code = errorCode(error).toLowerCase();
  const status = typeof error === "object" && error !== null && "status" in error ? Number((error as { status: unknown }).status) || "" : "";
  const name = error instanceof Error ? error.name : "";
  const detail = `${code} ${name} ${text} ${status}`.toLowerCase();
  if (NETWORK.test(detail) || RAW_FETCH_FAILURE.test(text)) {
    const onLine = typeof navigator === "undefined" ? undefined : navigator.onLine;
    // Appareil hors ligne, ou connexion Google elle-même en échec : c'est bien Internet qui manque.
    if (onLine === false || /network-request-failed/.test(detail)) return "network";
    // Google ou notre site vient de répondre : Internet marche, ce n'est pas lui la cause.
    if (internetSeenRecently()) return "server";
    // Sans témoin, seul l'échec d'un appel à notre site désigne Acadéa ; un appel Google en échec désigne Internet.
    return !code && RAW_FETCH_FAILURE.test(text) && onLine === true ? "server" : "network";
  }
  if (TIMEOUT.test(detail)) return "timeout";
  if (SESSION.test(detail)) return "session";
  if (PERMISSION.test(detail)) return "permission";
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "network";
  return "other";
}

/** Texte à afficher : message métier gardé, sinon l'un des messages
 * communs. `fallback` sert seulement quand l'erreur n'a ni texte ni code. */
export function userFacingError(error: unknown, fallback: string): string {
  const text = errorText(error).trim();
  if (!text && !errorCode(error)) return fallback;
  const kind = classifyError(error);
  if (kind === "business" || kind === "update" || CANONICAL.has(text)) return text;
  return kind === "server" ? SERVER_MESSAGES.unreachable : kind === "unconfirmed" ? SERVER_MESSAGES.unconfirmed : ERROR_MESSAGES[kind];
}

/** Session expirée, accès refusé, application trop ancienne : relire ne sert à rien. */
export function isReloadable(message: string) {
  return !["session", "permission", "update"].includes(classifyError(message));
}

/** Message métier qui invite à recommencer : le bouton « Réessayer » a un sens. */
export function isRetryableBusinessText(text: string) {
  return /r[ée]essay|connexion|indisponible|interrompu|nouvel essai|pour le moment|impossible de charger|chargement|actualis/i.test(text);
}
