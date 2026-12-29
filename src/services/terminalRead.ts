// 29/12/2026 (Pacifique) : « l'écran doit LIRE d'abord et n'afficher RIEN d'alarmant avant la fin de la lecture ».
// Une seule façon de lire l'état du terminal et ses passages, pour tous les écrans et tous les rôles : un échec court est relu
// tout seul, sans rien afficher ; l'alerte n'arrive qu'après un échec confirmé, et « Pas d'Internet » seulement si l'appareil
// n'a vraiment pas Internet. Lectures seulement : jamais un enregistrement (il pourrait partir deux fois).
import { classifyError, ERROR_MESSAGES, SERVER_MESSAGES } from "../utils/userFacingError";

/** Texte neutre pendant la lecture (et pendant les nouvelles tentatives). */
export const TERMINAL_READING = "Vérification du terminal…";
/** Attente avant chaque nouvelle tentative automatique. */
export const TERMINAL_RETRY_MS: readonly number[] = [1000, 3000];

const pause = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

/** Échec confirmé : la vraie cause, sans jamais accuser Internet quand l'appareil est connecté. */
export function confirmedTerminalFailure(error: unknown): unknown {
  const text = error instanceof Error ? error.message : "";
  const unreachable = ["network", "server"].includes(classifyError(error)) || text.startsWith("Connexion indisponible");
  if (!unreachable) return error;
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;
  return new Error(offline ? ERROR_MESSAGES.network : SERVER_MESSAGES.unreachable, { cause: error });
}

/** Lit ; en cas d'échec, relit seul avant de le dire. Session expirée, accès refusé, version trop ancienne : relire ne sert à rien. */
export async function readTerminal<T>(read: () => Promise<T>, delays: readonly number[] = TERMINAL_RETRY_MS): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try { return await read(); }
    catch (error) {
      if (attempt >= delays.length || ["session", "permission", "update"].includes(classifyError(error))) throw confirmedTerminalFailure(error);
      await pause(delays[attempt]);
    }
  }
}
