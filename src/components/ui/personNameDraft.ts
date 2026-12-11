// 10/12/2026 (tableau validé par Pacifique) : « Nom », « Post-nom », « Prénom » et « Sexe » (Masculin / Féminin),
// partout où un compte ou une fiche de personne (hors élèves) est créé ou modifié. Obligatoires : Nom, Post-nom ou
// Prénom, et Sexe. Le nom enregistré reste « Nom Post-nom Prénom ». Une ancienne fiche dont le sexe vaut autre chose
// (« Autre ») garde sa valeur : elle reste proposée dans la liste.
import { joinPersonName, personNameProblem, suggestedLoginEmail } from "../../../api/_lib/personName.js";

export type PersonNameDraft = { lastName: string; middleName: string; firstName: string; gender: string };

// 11/12/2026 (décision de Pacifique) : Masculin déjà choisi à l'ouverture de tout formulaire de personne, comme pour
// les élèves ; un ancien compte sans sexe ouvert dans « Modifier » montre aussi Masculin avant d'enregistrer.
export const DEFAULT_PERSON_GENDER = "M";
export const emptyPersonName = (): PersonNameDraft => ({ lastName: "", middleName: "", firstName: "", gender: DEFAULT_PERSON_GENDER });

type NameSource = { name?: string; fullName?: string; lastName?: string | null; middleName?: string | null; firstName?: string | null; gender?: string | null };

/** Fiche existante : ses cases ; fiche plus ancienne sans cases : l'ancien nom complet dans « Nom » (rien n'est effacé). */
export function personNameDraftFrom(record?: NameSource | null): PersonNameDraft {
  if (!record) return emptyPersonName();
  const gender = typeof record.gender === "string" && record.gender.trim() ? record.gender : DEFAULT_PERSON_GENDER;
  if (record.lastName || record.middleName || record.firstName) {
    return { lastName: record.lastName ?? "", middleName: record.middleName ?? "", firstName: record.firstName ?? "", gender };
  }
  return { lastName: record.name ?? record.fullName ?? "", middleName: "", firstName: "", gender };
}

export const personNameOf = (draft: PersonNameDraft): string => joinPersonName(draft);

/** Message si la saisie est incomplète, sinon "". Un ancien sexe déjà enregistré est accepté tel quel. */
export function personNameDraftProblem(draft: PersonNameDraft, keptGender = ""): string {
  return personNameProblem(draft, keptGender && draft.gender === keptGender ? "M" : draft.gender);
}

/** Ce que le serveur reçoit : les 3 cases et le sexe. */
export const personNamePayload = (draft: PersonNameDraft) => ({
  nameParts: { lastName: draft.lastName, middleName: draft.middleName, firstName: draft.firstName },
  gender: draft.gender,
});

/** Adresse proposée à la création, tant que la personne ne l'a pas tapée elle-même. */
export function autoLoginEmail(draft: PersonNameDraft, domain: string, takenEmails: Iterable<string> = []): string {
  return suggestedLoginEmail(draft, domain, [...takenEmails]);
}
