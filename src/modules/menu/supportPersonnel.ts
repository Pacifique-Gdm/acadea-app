import { personnelRoleLabels } from "../../services/personnel";
import type { SupportPerson } from "./socialSupportRows";

/** Personnel tel que l'écran le reçoit (comptes de l'école et agents de service). */
export type SupportPersonnelEntry = { id: string; name?: string; role?: string; kind?: "service"; jobTitle?: string };

/** Fonction en mots : celle écrite pour un agent de service, sinon le nom du rôle du compte. */
export function supportPersonFonction(person: SupportPersonnelEntry) {
  if (person.kind === "service") return person.jobTitle ?? "";
  return personnelRoleLabels[person.role as keyof typeof personnelRoleLabels] ?? person.role ?? "";
}

export function toSupportPeople(personnel: SupportPersonnelEntry[]): SupportPerson[] {
  return personnel.map((person) => ({ id: person.id, name: person.name ?? "", fonction: supportPersonFonction(person) }));
}
