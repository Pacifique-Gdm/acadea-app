import type { AppUser, SchoolSection } from "../types";
import { schoolSectionLabels } from "./schoolConfig";
import { userSectionIds } from "./userSections";

// 14/12/2026 (lot 1.74.9, oui de Pacifique) : l'Administrateur de l'école couvre toute l'école. Sa fiche affiche
// « Toute l'école » comme section ; rien n'est enregistré dans la base (affichage seulement).
export const WHOLE_SCHOOL_SECTION_LABEL = "Toute l'école";

type PersonnelSectionsRow = { role?: string; kind?: string; section?: AppUser["section"] | null; sectionIds?: readonly SchoolSection[] };

/** Sections affichées sur la fiche (et ses PDF) : « Toute l'école » pour l'Administrateur, sinon ses sections. */
export function personnelSectionsLabel(personnel: PersonnelSectionsRow): string {
  const service = personnel.kind === "service";
  if (!service && personnel.role === "school_admin") return WHOLE_SCHOOL_SECTION_LABEL;
  const sections = service ? [...(personnel.sectionIds ?? [])] : userSectionIds({ section: personnel.section ?? undefined, sectionIds: personnel.sectionIds ? [...personnel.sectionIds] : undefined });
  return sections.map((section) => schoolSectionLabels[section]).join(", ");
}
