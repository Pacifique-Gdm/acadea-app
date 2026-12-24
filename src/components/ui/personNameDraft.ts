// 10/12/2026 (tableau validé par Pacifique) : « Nom », « Post-nom », « Prénom » et « Sexe » (Masculin / Féminin),
// partout où un compte ou une fiche de personne (hors élèves) est créé ou modifié. Obligatoires : Nom, Post-nom ou
// Prénom, et Sexe. Le nom enregistré reste « Nom Post-nom Prénom ». Une ancienne fiche dont le sexe vaut autre chose
// (« Autre ») garde sa valeur : elle reste proposée dans la liste.
import { joinPersonName, personNameEditProblem, personNameProblem, sameNameParts, suggestedLoginEmail } from "../../../api/_lib/personName.js";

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

/** 24/12/2026 : modification d'un compte ou d'une fiche ; un ancien nom resté dans une seule case ne bloque rien s'il n'est pas touché. */
export function personNameDraftEditProblem(draft: PersonNameDraft, previous: Pick<PersonNameDraft, "lastName" | "middleName" | "firstName">, keptGender = ""): string {
  return personNameEditProblem(draft, previous, keptGender && draft.gender === keptGender ? "M" : draft.gender);
}

/** Ancien nom complet dans la seule case « Nom », pas encore touché : l'écran l'explique. */
export function oldNameInOneBox(draft: PersonNameDraft, previous: Pick<PersonNameDraft, "lastName" | "middleName" | "firstName">): boolean {
  return !previous.middleName.trim() && !previous.firstName.trim() && sameNameParts(draft, previous);
}
export const OLD_NAME_MESSAGE = "Ancien compte : le nom complet est dans la case «\u00a0Nom\u00a0». Vous pouvez enregistrer le sexe ou le téléphone sans y toucher. Pour corriger le nom, remplissez aussi «\u00a0Post-nom\u00a0» ou «\u00a0Prénom\u00a0».";

/** Ce que le serveur reçoit : les 3 cases et le sexe. */
export const personNamePayload = (draft: PersonNameDraft) => ({
  nameParts: { lastName: draft.lastName, middleName: draft.middleName, firstName: draft.firstName },
  gender: draft.gender,
});

/** Adresse proposée à la création, tant que la personne ne l'a pas tapée elle-même. */
export function autoLoginEmail(draft: PersonNameDraft, domain: string, takenEmails: Iterable<string> = []): string {
  return suggestedLoginEmail(draft, domain, [...takenEmails]);
}
