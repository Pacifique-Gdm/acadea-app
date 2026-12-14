// 13/12/2026 (décision de Pacifique) : au moins une section est obligatoire pour les rôles à sections.
// « Aucune section » ne veut plus jamais dire « toute l'école » : toute l'école = toutes les sections cochées.
// Fichier partagé par l'écran et le serveur (api/).

/** Rôles dont le compte porte des sections. Les autres (school_admin, parent, coordination, super_admin) ne changent pas. */
export const SECTION_ROLES = ["teacher", "study_director", "discipline_director", "pedagogical_advisor", "orientation_advisor", "cashier", "secretary"];

export const SECTIONS_REQUIRED_MESSAGE = "Choisissez au moins une section.";
export const NO_SECTION_ASSIGNED_MESSAGE = "Aucune section ne vous est attribuée. Contactez l'Administrateur de l'école.";

/** Section impossible : un compte à sections sans section ne correspond à aucune classe, aucun élève, aucun enseignant. */
export const NO_SECTION = "__aucune_section__";

export function isSectionRole(role) {
  return typeof role === "string" && SECTION_ROLES.includes(role);
}

/** Vrai si un formulaire doit être refusé : rôle à sections sans aucune section. */
export function sectionsMissing(required, values) {
  return Boolean(required) && (!Array.isArray(values) || values.length === 0);
}

/**
 * Rôles dont l'ancien compte sans section voit seulement le message NO_SECTION_ASSIGNED_MESSAGE.
 * Caisse et Secrétariat exclus : leur accès ne dépend pas encore des sections (décision du 13/12/2026).
 */
export const NO_SECTION_BLOCKED_ROLES = ["teacher", "study_director", "discipline_director", "pedagogical_advisor", "orientation_advisor"];

/** Vrai pour un ancien compte d'un rôle bloqué sans aucune section renseignée. */
export function noSectionAssigned(user) {
  if (!user || !NO_SECTION_BLOCKED_ROLES.includes(user.role)) return false;
  const declared = [...(Array.isArray(user.sectionIds) ? user.sectionIds : []), user.section].filter((value) => typeof value === "string" && value.trim());
  return declared.length === 0;
}

/**
 * Rôles dont l'ACCÈS suit déjà les sections (Enseignant, Directeurs, Préfet, Conseillers) : sans section, ils ne voient rien.
 * Caisse et Secrétariat : section obligatoire dans le formulaire seulement ; leur accès ne change pas (lot à part).
 */
export function isSectionAccessRole(role) {
  return typeof role === "string" && NO_SECTION_BLOCKED_ROLES.includes(role);
}
