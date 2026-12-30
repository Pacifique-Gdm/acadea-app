import type { PersonnelProfile } from "../../types";
import { isArchivedPersonnel, isServicePersonnel, personnelIdentity } from "../../services/personnel";
import type { PersonnelRecord } from "../../services/personnel";
import { sexLabel } from "../../utils/sexLabel";
import { personnelSectionsLabel } from "../../utils/personnelSections";
import { terminalNumber } from "../../utils/terminalNumber";
import { fonction, pleineLargeur } from "./personnelFiche";

const dateShown = (value: unknown) => {
  if (!value) return "Non renseigné";
  const timestamp = value as { toDate?: () => Date; toMillis?: () => number };
  const date = typeof timestamp.toDate === "function" ? timestamp.toDate() : typeof timestamp.toMillis === "function" ? new Date(timestamp.toMillis()) : new Date(value as string | number | Date);
  return Number.isNaN(date.getTime()) ? "Non renseigné" : date.toLocaleDateString("fr-FR");
};

/** « enTete » : photo, matricule, fonction et statut sont déjà dans l'en-tête (personnelFiche) ; sinon ils restent ici. */
export function PersonnelProfileReadOnly({ personnel, profile, schoolName, enTete = false }: { personnel: PersonnelRecord; profile?: PersonnelProfile; schoolName?: string; enTete?: boolean }) {
  const identity = personnelIdentity(personnel, profile);
  const service = isServicePersonnel(personnel);
  // 19/12/2026 : matricule de la fiche, sinon celui du compte ; numéro pour le terminal = matricule sans tirets.
  const matricule = profile?.matricule || personnel.matricule;
  const detailSections: Array<[string, Array<[string, unknown]>]> = [
    ["IDENTIFICATION", [...(enTete ? [] : [["Matricule", matricule] as [string, unknown]]), ["Numéro pour le terminal", terminalNumber(matricule)], ["Nom", identity.lastName], ["Post-nom", identity.middleName], ["Prénom", identity.firstName], ["Sexe", sexLabel(profile?.gender || personnel.gender)], ["Date de naissance", dateShown(profile?.birthDate)], ["Lieu de naissance", profile?.birthPlace]]],
    ["COORDONNÉES", [["Téléphone", personnel.phone], ...(!service ? [["E-mail", personnel.email] as [string, unknown]] : []), ["Adresse", profile?.address ?? (service ? undefined : personnel.address)]]],
    ["SITUATION PROFESSIONNELLE", [...(enTete ? [] : [["Fonction", fonction(personnel, profile)] as [string, unknown]]), ...(schoolName ? [["École", schoolName] as [string, unknown]] : []), ["Date d’engagement", dateShown(profile?.engagementDate)], ["Type de contrat", profile?.contractType], ["Sections", personnelSectionsLabel(personnel)], ...(enTete ? [] : [["Statut", isArchivedPersonnel(personnel) ? "Archivé" : "Actif"] as [string, unknown]])]],
    ["FORMATION ET QUALIFICATIONS", [["Niveau d’études", profile?.educationLevel], ["Diplôme", profile?.diploma], ["Spécialité", profile?.specialty], ["Établissement de formation", profile?.trainingInstitution], ["Année d’obtention", profile?.graduationYear]]],
    ["INFORMATIONS COMPLÉMENTAIRES", [["Personne à contacter", profile?.emergencyContactName], ["Lien avec la personne", profile?.emergencyContactRelationship], ["Téléphone", profile?.emergencyContactPhone]]],
    ["OBSERVATIONS", [["Observations", profile?.observations]]],
    ["INFORMATIONS SYSTÈME — LECTURE SEULE", [["Date d’établissement de la fiche", dateShown(personnel.createdAt)]]],
  ];
  return <>
    {!enTete && profile?.photoUrl && <img src={profile.photoUrl} alt={`Photo de ${personnel.name}`} className="mx-auto h-32 w-28 rounded border object-contain"/>}
    <div className="grid gap-3">{detailSections.map(([title, rows]) => <section key={title}><h3 className="mb-1.5">{title}</h3><dl className="grid grid-cols-2 gap-1.5">{pleineLargeur(rows).map(([label, text, wide]) => <div key={label} className={`min-w-0 rounded bg-slate-50 px-2 py-1.5 ${wide ? "col-span-2" : ""}`.trim()}><dt className="text-xs text-slate-500">{label}</dt><dd className={`whitespace-pre-wrap break-words text-sm text-ink ${label === "Observations" ? "" : "font-bold"}`.trim()}>{text}</dd></div>)}</dl></section>)}</div>
  </>;
}
