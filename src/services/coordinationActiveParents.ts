import { getCurrentFirebaseIdToken } from "./auth";
import { resolveApiUrl } from "../config/apiUrl";
import type { ActiveParentCounts } from "../utils/activeParentsRule.js";

/**
 * Lot A (17/12/2026) : « Parents actifs » de chaque école de la Coordination, calculés par le serveur
 * (api/manage-coordination.js, action « active-parent-counts ») avec la règle de l'Accueil. Nombres seulement.
 * Fichier à part : l'Accueil n'importe pas les lectures d'arriérés de coordinationService.ts.
 */
export type CoordinationActiveParentCounts = Record<string, { schoolYearId: string } & ActiveParentCounts>;

export async function loadCoordinationActiveParentCounts(): Promise<CoordinationActiveParentCounts> {
  const token = await getCurrentFirebaseIdToken();
  const response = await fetch(resolveApiUrl("/api/manage-coordination"), {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ action: "active-parent-counts" }),
  });
  const payload = await response.json().catch(() => ({})) as { counts?: CoordinationActiveParentCounts; error?: string };
  if (!response.ok) throw new Error(payload.error || "Nombre de parents actifs indisponible.");
  return payload.counts ?? {};
}
