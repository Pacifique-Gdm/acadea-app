import { resolveApiUrl } from "../config/apiUrl";
import { SERVER_MESSAGES } from "../utils/userFacingError";
import { getCurrentFirebaseIdToken } from "./auth";

/** Au-delà, une adresse qui ne répond pas est considérée comme inaccessible depuis cet appareil. */
export const SERVER_PROBE_TIMEOUT_MS = 15_000;

/**
 * Le serveur d'Acadéa n'a pas répondu à cet appareil.
 * - `unreachable` : une lecture n'a pas abouti ;
 * - `notSaved` : l'enregistrement n'a jamais été envoyé, donc rien n'est enregistré (certain) ;
 * - `unconfirmed` : il a été envoyé mais la réponse s'est perdue, on ne sait pas s'il est enregistré.
 */
export class ServerReachError extends Error {
  readonly code: string;
  constructor(readonly outcome: keyof typeof SERVER_MESSAGES, cause?: unknown) {
    super(SERVER_MESSAGES[outcome], { cause });
    this.name = "ServerReachError";
    // Une lecture peut être relancée seule (« unavailable ») ; un enregistrement, jamais.
    this.code = outcome === "unreachable" ? "unavailable" : `acadea/${outcome}`;
  }
}

/** Petite lecture (/version.json) : vrai si le serveur d'Acadéa répond à cet appareil, quelle que soit sa réponse. */
export async function isServerReachable(timeoutMs = SERVER_PROBE_TIMEOUT_MS): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = resolveApiUrl("/api/").replace(/\/api\/$/, "/version.json");
    await fetch(url, { cache: "no-store", mode: "no-cors", signal: controller.signal });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

let writesInProgress = 0;
/** Vrai pendant l'envoi d'un enregistrement : recharger l'écran en perdrait la réponse. */
export const hasWriteInProgress = () => writesInProgress > 0;

/**
 * Appel d'argent au serveur d'Acadéa, une seule fois : aucune nouvelle tentative automatique.
 *
 * Un `fetch` en échec ne dit pas si la demande est arrivée. Pour un enregistrement (`write`), on vérifie donc D'ABORD
 * que le serveur répond, pendant que Google renouvelle la connexion : s'il ne répond pas, rien n'est envoyé et on peut
 * le dire. Une fois l'envoi parti, toute réponse perdue est annoncée comme incertaine.
 */
export async function postFinancial<T>(body: Record<string, unknown>, write: boolean): Promise<{ response: Response; payload: T }> {
  if (write) writesInProgress += 1;
  try {
    // Hors navigateur (tests de service), il n'y a pas de réseau de téléphone à vérifier.
    const reachable = write && typeof window !== "undefined" ? isServerReachable() : Promise.resolve(true);
    const token = await getCurrentFirebaseIdToken();
    if (!await reachable) throw new ServerReachError("notSaved");
    let response: Response;
    try {
      response = await fetch(resolveApiUrl("/api/manage-financial-transaction"), {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch (cause) {
      if (write) throw new ServerReachError("unconfirmed", cause);
      // Appareil vraiment sans Internet : le message habituel reste le bon.
      if (typeof navigator !== "undefined" && navigator.onLine === false) throw cause;
      throw new ServerReachError("unreachable", cause);
    }
    let lost = false;
    const payload = await response.json().catch(() => { lost = true; return {}; }) as T;
    // Réponse coupée en route, ou page d'erreur de l'hébergeur (délai dépassé) : l'enregistrement a pu être fait.
    if (write && lost && (response.ok || response.status >= 500)) throw new ServerReachError("unconfirmed");
    return { response, payload };
  } finally {
    if (write) writesInProgress -= 1;
  }
}
