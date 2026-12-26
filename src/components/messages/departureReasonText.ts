import type { DepartureReasons } from "../../services/provisioning";
import type { AppNotification } from "../../types";

// Motif d'un départ anticipé, pour le parent : lecture et phrases, sans écran (voir DepartureReason.tsx).
export const REASON_WAIT_MS = 15_000;
export type ReasonState = "loading" | "offline" | "unavailable" | DepartureReasons["reasons"];

/** Phrases montrées sous le message ; aucune erreur technique. */
export function reasonLines(state: ReasonState): string[] {
  if (state === "loading") return ["Lecture du motif…"];
  if (state === "offline") return ["Motif visible avec une connexion."];
  if (state === "unavailable") return ["Motif non disponible pour le moment."];
  const title = (firstName: string) => (state.length > 1 ? `Motif pour ${firstName}` : "Motif");
  return state.map(({ firstName, reason }) => (reason ? `${title(firstName)} : ${reason.replace(/[.\s]+$/, "")}.` : `${title(firstName)} retiré par l'école.`));
}

/** Lecture au serveur, 15 secondes au plus : une réponse perdue ou un refus devient une phrase simple. */
export async function readReasons(notification: Pick<AppNotification, "id" | "schoolId">, request: (input: { schoolId: string; notificationId: string }) => Promise<DepartureReasons>, online = () => navigator.onLine, waitMs = REASON_WAIT_MS): Promise<ReasonState> {
  if (!online()) return "offline";
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("Réponse trop longue.")), waitMs); });
    const answer = await Promise.race([request({ schoolId: notification.schoolId, notificationId: notification.id }), late]);
    return Array.isArray(answer?.reasons) ? answer.reasons : "unavailable";
  } catch { return online() ? "unavailable" : "offline"; }
  finally { clearTimeout(timer); }
}
