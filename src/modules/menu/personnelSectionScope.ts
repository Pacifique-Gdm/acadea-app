import type { AppUser, School } from "../../types";
import { isSectionAccessRole } from "../../utils/sectionRoles";
import { visibilitySections } from "../../utils/sectionAuthority";
import { userSectionIds } from "../../utils/userSections";

/**
 * 14/12/2026 (oui de Pacifique) : Menu > Personnels enseignants.
 *
 * Règle unique des sections pour les Directeurs (Directeur des études, Directeur primaire,
 * Directrice maternelle) et le Préfet :
 * - un compte qui couvre toutes les sections de l'école voit toute l'école ;
 * - sinon il voit seulement les personnels d'au moins une de ses sections ;
 * - un compte sans section ne voit personne.
 * Un personnel sans section n'est montré qu'aux comptes qui couvrent toute l'école.
 * Les autres rôles (Administrateur, etc.) ne changent pas.
 */
export function personnelInSectionScope(
  user: Pick<AppUser, "role" | "section" | "sectionIds">,
  school: Pick<School, "educationLevels" | "schoolType">,
  item: { section?: AppUser["section"] | null; sectionIds?: AppUser["sectionIds"] },
): boolean {
  if (!isSectionAccessRole(user.role)) return true;
  const scope = visibilitySections(user, school);
  if (!scope.length) return true;
  return userSectionIds({ section: item.section ?? undefined, sectionIds: item.sectionIds }).some((section) => scope.includes(section));
}
