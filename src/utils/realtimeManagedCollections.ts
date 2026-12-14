import type { AppData, AppUser } from "../types";

/** Données tenues à jour en temps réel par l'application, selon le rôle. */
export type RealtimeManagedCollection = "students" | "parents" | "feeTypes" | "payments" | "expenses" | "cashInflows" | "valves" | "disciplineSanctions";

export function realtimeManagedCollections(role: AppUser["role"]): RealtimeManagedCollection[] {
  if (role === "school_admin" || role === "cashier") return ["students", "parents", "feeTypes", "payments", "expenses", "cashInflows", "valves"];
  if (role === "discipline_director") return ["students", "parents", "disciplineSanctions", "valves"];
  if (role === "secretary") return ["students", "parents", "valves"];
  if (role === "parent") return ["valves"];
  return [];
}

/** Garde d'une relecture ponctuelle seulement ce que le temps réel ne tient pas déjà à jour.
 * Après un passage d'année, la relecture peut rendre l'ancienne liste (nouvelles fiches pas encore livrées)
 * et arriver APRÈS le temps réel : elle effacerait les élèves de l'écran jusqu'au changement suivant
 * (« Élèves à placer » affichait 2 au lieu de 4). */
export function withoutRealtimeCollections<T extends Partial<AppData>>(refreshed: T, role: AppUser["role"]): Partial<T> {
  const managed = new Set<string>(realtimeManagedCollections(role));
  return Object.fromEntries(Object.entries(refreshed).filter(([key]) => !managed.has(key))) as Partial<T>;
}
