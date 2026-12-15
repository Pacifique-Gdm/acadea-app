// Passage d'année 1.74.0 : « qui, quel rôle, quand » pour la trace des étapes.
import type { YearPassageTraceEntry } from "../../services/provisioning";

export const ROLE_LABELS: Record<string, string> = { secretary: "Secrétaire", school_admin: "Administrateur" };
/** « Marie Kabila, Secrétaire, le 2 septembre 2027 à 9 h 14 » */
export function traceLabel(entry: YearPassageTraceEntry | undefined) {
  if (!entry) return "";
  const date = new Date(entry.at);
  const when = Number.isNaN(date.getTime()) ? "" : `, le ${date.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })} à ${date.getHours()} h ${String(date.getMinutes()).padStart(2, "0")}`;
  return `${entry.name || "Compte sans nom"}, ${ROLE_LABELS[entry.role] ?? entry.role}${when}`;
}

