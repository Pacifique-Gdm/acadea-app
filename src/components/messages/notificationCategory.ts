import type { AppNotification } from "../../types";

export type NotificationCategory = "terminal" | "argent" | "ordinaire";

const MONEY_TYPES = ["payment", "financial_correction", "allocation_alert"];

/**
 * 29/12/2026 (demande de Pacifique) : catégorie d'un message de la cloche, d'après le type déjà enregistré, jamais d'après son texte
 * (un message ordinaire qui parle d'un paiement reste ordinaire).
 * - terminal : présences, retards, absences, listes et pannes du terminal ;
 * - argent : paiements, avertissements de paiement, prises en charge, corrections, alertes de répartition ;
 * - ordinaire : tout le reste (cotes, observations, valves, visites, indisponibilités, premier cours, vacances et congés).
 */
export function notificationCategory({ type }: Pick<AppNotification, "type">): NotificationCategory {
  if (type === "attendance") return "terminal";
  return MONEY_TYPES.includes(type) ? "argent" : "ordinaire";
}
