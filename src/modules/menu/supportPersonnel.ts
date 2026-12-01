import { personFunctionLabel } from "../../utils/roleLabels";
import type { SupportPerson } from "./socialSupportRows";

/** Personnel tel que l'écran le reçoit (comptes de l'école et agents de service). */
export type SupportPersonnelEntry = { id: string; name?: string; role?: string; studyFunction?: string; kind?: "service"; jobTitle?: string };

/**
 * Fonction en mots : celle écrite pour un agent de service, sinon le nom du rôle du compte.
 * 01/12/2026 (maquette validée par Pacifique) : vraie fonction pour la Direction des études.
 */
export function supportPersonFonction(person: SupportPersonnelEntry) {
  if (person.kind === "service") return person.jobTitle ?? "";
  return personFunctionLabel(person, "");
}

export function toSupportPeople(personnel: SupportPersonnelEntry[]): SupportPerson[] {
  return personnel.map((person) => ({ id: person.id, name: person.name ?? "", fonction: supportPersonFonction(person) }));
}

/** 01/12/2026 (maquette validée par Pacifique) : opérations de l'Historique écrites en français, jamais le code. */
export const SUPPORT_HISTORY_ACTION_LABELS: Record<string, string> = {
  create: "Prise en charge créée",
  update: "Prise en charge modifiée",
  cancel: "Prise en charge annulée",
  expire: "Prise en charge expirée",
  "validity-update": "Clôture modifiée",
  responsible: "Responsable indiqué",
};

export function supportHistoryActionLabel(action: string | undefined | null) {
  return (action && SUPPORT_HISTORY_ACTION_LABELS[action]) || "Opération enregistrée";
}
