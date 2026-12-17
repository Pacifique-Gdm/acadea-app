import type { AppUser, School, SchoolSection } from "../types";
import { getSchoolSections } from "./schoolConfig";
import { userSectionIds } from "./userSections";
import { NO_SECTION, isSectionAccessRole } from "./sectionRoles";

/**
 * Périmètre de réglage par section (règle unique des sections).
 *
 * - Un compte SANS section agit pour toute l'école (fonctionnement d'avant).
 * - Un compte dont les sections couvrent TOUTES les sections de l'école
 *   (calcul `getSchoolSections`) agit aussi pour toute l'école.
 * - Sinon, il agit seulement sur SES sections (celles qui existent dans l'école).
 *
 * On ne compte jamais « le seul » responsable d'une section.
 * Même logique côté serveur : `api/_lib/sectionAuthority.js`.
 */
export interface SectionAuthority {
  /** Vrai si le compte agit pour toute l'école. */
  wholeSchool: boolean;
  /** Sections que le compte peut régler (toutes celles de l'école s'il agit pour toute l'école). */
  sections: SchoolSection[];
  /** Sections de l'école. */
  schoolSections: SchoolSection[];
}

export interface SectionAuthorityOptions {
  /**
   * Calendrier : lire les sections du compte telles qu'écrites (`recordedSectionIds`), comme la
   * règle Firestore du calendrier. Une section inconnue de l'école (ex. « Lycée ») laisse alors le
   * compte limité, jamais « toute l'école ». Sans `recordedSectionIds` : résultat inchangé.
   */
  recordedSections?: boolean;
}

export function resolveSectionAuthority(
  user: Pick<AppUser, "section" | "sectionIds"> & { id?: string; role?: string; recordedSectionIds?: readonly string[] },
  school: Pick<School, "educationLevels" | "schoolType">,
  options: SectionAuthorityOptions = {},
): SectionAuthority {
  const schoolSections = getSchoolSections(school);
  const assigned: readonly string[] = options.recordedSections && user.recordedSectionIds ? user.recordedSectionIds : userSectionIds(user);
  // 13/12/2026 (décision de Pacifique) : un rôle à sections SANS section n'agit sur rien (jamais « toute l'école »).
  const wholeSchool = (assigned.length === 0 && !isSectionAccessRole(user.role))
    || (schoolSections.length > 0 && schoolSections.every((section) => assigned.includes(section)));
  const sections = wholeSchool ? [...schoolSections] : schoolSections.filter((section) => assigned.includes(section));
  // 17/12/2026 (décision de Pacifique) : plus de « responsable désigné » : le Directeur des études ET le
  // Préfet d'études d'une section la règlent tous les deux. Les anciens choix enregistrés ne sont plus lus.
  return { wholeSchool, sections, schoolSections };
}

/**
 * Le compte peut-il régler cet élément ?
 * `sections` vide ou absent = élément « toute l'école » : réservé à un compte qui agit pour toute l'école.
 * Sinon, toutes les sections de l'élément doivent faire partie de son périmètre.
 */
export function canManageSections(authority: SectionAuthority, sections?: readonly SchoolSection[] | null): boolean {
  if (authority.wholeSchool) return true;
  if (!sections || sections.length === 0) return false;
  return sections.every((section) => authority.sections.includes(section));
}

/**
 * 11/12/2026 : sections à VOIR pour un compte (même calcul que `authoritySections` du serveur).
 * Liste vide = toute l'école (compte sans section, ou qui couvre toutes les sections de l'école).
 * Sinon ses sections : une classe de section inconnue ne lui est jamais montrée.
 */
export function visibilitySections(
  user: Pick<AppUser, "section" | "sectionIds"> & { role?: string },
  school: Pick<School, "educationLevels" | "schoolType">,
): SchoolSection[] {
  const authority = resolveSectionAuthority(user, school);
  if (authority.wholeSchool) return [];
  if (!userSectionIds(user).length && isSectionAccessRole(user.role)) return [NO_SECTION as SchoolSection];
  return authority.sections.length ? authority.sections : userSectionIds(user);
}
