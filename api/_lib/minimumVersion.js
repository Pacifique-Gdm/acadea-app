import { MINIMUM_VERSION_POLICY } from "./minimumVersionPolicy.js";

/** Toutes les écritures d'argent. Les lectures et les réglages n'y sont pas : ils restent permis. */
export const MONEY_WRITE_ACTIONS = new Set([
  "create-payment", "update-payment", "delete-payment",
  "create-expense", "update-expense", "delete-expense",
  "create-cash-inflow",
  "create-personnel-payment", "update-personnel-payment",
  // Changement de classe d'un élève qui a payé : déplace ses paiements et rembourse le trop-perçu.
  "change-student-class",
]);

// Les anciennes copies affichent ce texte tel quel : français simple, sans mot technique, moins de 220 caractères.
export const UPDATE_REQUIRED_MESSAGE = "Mettez à jour Acadéa avant d'encaisser. Cette demande n'a pas été enregistrée. Fermez Acadéa, puis rouvrez-la avec Internet pour recevoir la nouvelle version.";

function parse(version) {
  const match = /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(typeof version === "string" ? version.trim() : "");
  return match ? match.slice(1).map(Number) : null;
}

/** Vrai si `version` est absente, illisible ou plus ancienne que `minimum`. */
export function isBelowVersion(version, minimum) {
  const current = parse(version);
  const floor = parse(minimum);
  if (!floor) throw new Error("Version minimum mal écrite.");
  if (!current) return true;
  const index = floor.findIndex((part, position) => part !== current[position]);
  return index >= 0 && current[index] < floor[index];
}

/**
 * Refus à renvoyer, ou `null`. Statut 425 : la file hors connexion des anciennes copies garde alors le brouillon « en
 * attente » et le renverra après la mise à jour ; avec un autre refus, elle le classerait « Refusée ».
 */
export function minimumVersionRefusal(action, version, policy = MINIMUM_VERSION_POLICY) {
  if (!policy.enforced || !MONEY_WRITE_ACTIONS.has(action) || !isBelowVersion(version, policy.minimum)) return null;
  return { status: 425, code: "update-required", message: UPDATE_REQUIRED_MESSAGE };
}
