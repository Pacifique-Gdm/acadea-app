import type { AppUser, PersonnelProfile } from "../../types";
import { isArchivedPersonnel, isServicePersonnel, personnelIdentity, personnelRoleLabels } from "../../services/personnel";
import type { PersonnelRecord } from "../../services/personnel";
import { studyFunctionLabel } from "../../utils/studyFunction";
import { Matricule } from "../ui/Matricule";

export const shown = (value: unknown) => value === undefined || value === null || value === "" ? "Non renseigné" : String(value);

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

export const fonction = (personnel: PersonnelRecord, profile?: PersonnelProfile) => !isServicePersonnel(personnel) && personnel.role === "study_director" ? studyFunctionLabel(personnel as AppUser) : profile?.jobTitle ?? (isServicePersonnel(personnel) ? personnel.jobTitle : studyFunctionLabel(personnel as AppUser) ?? personnelRoleLabels[personnel.role as keyof typeof personnelRoleLabels]);

/** En-tête de la fiche (AdminDrawer « fiche ») : photo ou initiale, nom, fonction, matricule et statut. « pret » : fiche administrative chargée. */
export function personnelFiche(personnel: PersonnelRecord, profile?: PersonnelProfile, pret = true) {
  const identity = personnelIdentity(personnel, profile);
  const matricule = profile?.matricule || personnel.matricule;
  const archive = isArchivedPersonnel(personnel);
  return {
    titre: "Personnel",
    photo: profile?.photoUrl ? <img src={profile.photoUrl} alt={`Photo de ${personnel.name}`} className="absolute inset-0 h-full w-full object-cover" /> : <>{(identity.firstName || personnel.name).slice(0, 1) || "?"}</>,
    nom: personnel.name,
    infos: <><p>{shown(fonction(personnel, profile))}</p>{(matricule || pret) && <p>{matricule ? <Matricule value={matricule} /> : "Matricule non renseigné"}</p>}</>,
    statut: archive ? "Archivé" : "Actif",
    archive,
  };
}
