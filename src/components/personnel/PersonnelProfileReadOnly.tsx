import type { PersonnelProfile } from "../../types";
import { isArchivedPersonnel, isServicePersonnel, personnelIdentity, personnelRoleLabels } from "../../services/personnel";
import type { PersonnelRecord } from "../../services/personnel";
import { studyFunctionLabel } from "../../utils/studyFunction";
import type { AppUser } from "../../types";
import { sexLabel } from "../../utils/sexLabel";
import { personnelSectionsLabel } from "../../utils/personnelSections";
import { terminalNumber } from "../../utils/terminalNumber";
import { Matricule } from "../ui/Matricule";

const shown = (value: unknown) => value === undefined || value === null || value === "" ? "Non renseigné" : String(value);
const dateShown = (value: unknown) => {
  if (!value) return "Non renseigné";
  const timestamp = value as { toDate?: () => Date; toMillis?: () => number };
  const date = typeof timestamp.toDate === "function" ? timestamp.toDate() : typeof timestamp.toMillis === "function" ? new Date(timestamp.toMillis()) : new Date(value as string | number | Date);
  return Number.isNaN(date.getTime()) ? "Non renseigné" : date.toLocaleDateString("fr-FR");
};

/** Deux informations courtes par ligne ; une information longue, ou restée seule, prend toute la largeur. */
export function pleineLargeur(rows: Array<[string, unknown]>): Array<[string, string, boolean]> {
  const cells = rows.map(([label, value]) => [label, shown(value), label.length > 20 || shown(value).length > 16] as [string, string, boolean]);
  for (let index = 0; index < cells.length; index += 1) {
    if (cells[index][2]) continue;
    if (cells[index + 1] && !cells[index + 1][2]) index += 1;
    else cells[index][2] = true;
  }
  return cells;
}

const fonction = (personnel: PersonnelRecord, profile?: PersonnelProfile) => !isServicePersonnel(personnel) && personnel.role === "study_director" ? studyFunctionLabel(personnel as AppUser) : profile?.jobTitle ?? (isServicePersonnel(personnel) ? personnel.jobTitle : studyFunctionLabel(personnel as AppUser) ?? personnelRoleLabels[personnel.role as keyof typeof personnelRoleLabels]);

/** En-tête de la fiche (AdminDrawer « fiche ») : photo ou initiale, nom, fonction, matricule et statut. */
export function personnelFiche(personnel: PersonnelRecord, profile?: PersonnelProfile) {
  const identity = personnelIdentity(personnel, profile);
  const matricule = profile?.matricule || personnel.matricule;
  const archive = isArchivedPersonnel(personnel);
  return {
    titre: "Personnel",
    photo: profile?.photoUrl ? <img src={profile.photoUrl} alt={`Photo de ${personnel.name}`} className="absolute inset-0 h-full w-full object-cover" /> : <>{(identity.firstName || personnel.name).slice(0, 1) || "?"}</>,
    nom: personnel.name,
    infos: <><p>{shown(fonction(personnel, profile))}</p><p>{matricule ? <Matricule value={matricule} /> : "Matricule non renseigné"}</p></>,
    statut: archive ? "Archivé" : "Actif",
    archive,
  };
}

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
