// 01/12/2026 (maquette validée par Pacifique) : un seul endroit pour écrire en français le rôle d'une personne.
// - Direction des études : sa vraie fonction (Directrice maternelle, Directeur primaire, Préfet d'études,
//   Directeur des études) ; sans fonction enregistrée, « Directeur des études » comme avant.
// - « Directeur de discipline » avec un d minuscule, comme les autres rôles.
// Affichage seulement : aucun droit ne dépend de ces textes.
import { studyFunctionLabel } from "./studyFunction";

export const ROLE_LABELS: Record<string, string> = {
  super_admin: "Super Administrateur",
  coordination_admin: "Coordinateur",
  sub_coordination_admin: "Sous-coordinateur",
  school_admin: "Administrateur",
  admin: "Administrateur",
  cashier: "Caissier",
  discipline_director: "Directeur de discipline",
  study_director: "Directeur des études",
  secretary: "Secrétaire",
  teacher: "Enseignant",
  parent: "Parent",
  pedagogical_advisor: "Conseiller pédagogique",
  orientation_advisor: "Conseiller d'orientation",
  system: "Automatique",
};

/** Nom français d'un code de rôle ; jamais le code anglais (repli : texte donné). */
export function roleLabel(role: string | undefined | null, fallback = "Personnel"): string {
  return (role && ROLE_LABELS[role]) || fallback;
}

/** Rôle d'une personne connue : vraie fonction pour la Direction des études, sinon le nom du rôle. */
export function personFunctionLabel(person: { role?: string | null; studyFunction?: string | null } | undefined | null, fallback = "Personnel"): string {
  if (!person) return fallback;
  if (person.role === "study_director") return studyFunctionLabel({ role: "study_director", studyFunction: person.studyFunction ?? undefined }) ?? fallback;
  return roleLabel(person.role, fallback);
}

const pad = (value: number) => String(value).padStart(2, "0");
/** Espace insécable (code 160) : écrit ainsi pour ne pas mettre de caractère invisible dans le code. */
const NBSP = String.fromCharCode(0xa0);

/** Date et heure sans les secondes : « 29/11/2026 à 14 h 09 » (heure locale).
 * Espaces insécables dans « à 14 h 09 » : l'heure reste sur une seule ligne (écran et PDF). */
export function formatDateAtHour(value: string | number | Date | undefined | null): string {
  if (value === undefined || value === null || value === "") return "Date inconnue";
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return "Date inconnue";
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} à${NBSP}${pad(date.getHours())}${NBSP}h${NBSP}${pad(date.getMinutes())}`;
}

/**
 * Fonction d'un bénéficiaire Salaire / Prime. Les paiements enregistrés gardent le code du rôle (ex. « study_director ») :
 * on l'écrit en français. `studyFunction` : fonction lue sur le compte (liste à jour) ; absente pour un ancien paiement,
 * on écrit alors « Direction des études » sans deviner la fonction.
 */
export function payrollJobTitleText(jobTitle: string, hasAccount: boolean, studyFunction?: string | null): string {
  if (!hasAccount) return jobTitle;
  if (jobTitle === "study_director" || jobTitle === "director_of_studies") {
    return studyFunction === undefined ? "Direction des études" : personFunctionLabel({ role: "study_director", studyFunction });
  }
  if (jobTitle === "school_admin") return "Administrateur scolaire";
  return ROLE_LABELS[jobTitle] ?? jobTitle;
}
