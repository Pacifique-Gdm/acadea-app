import type { SchoolYear } from "../types";

const LABELS: Record<SchoolYear["status"], string> = { active: "Active", archived: "Archivée", draft: "Brouillon" };

/** État d'une année scolaire en français. Affichage seulement : la valeur enregistrée reste « active », « archived » ou « draft ». */
export function schoolYearStatusLabel(status: SchoolYear["status"]) {
  return LABELS[status] ?? "—";
}
