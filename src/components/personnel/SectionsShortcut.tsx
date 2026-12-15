import type { SchoolSection } from "../../types";
import { SECTIONS_REQUIRED_MESSAGE } from "../../utils/sectionRoles";
import { Notice } from "../ui/Notice";

/**
 * 13/12/2026 (décision de Pacifique) : sous le choix des sections d'un compte.
 * « Toutes les sections » coche toutes les sections proposées ; pour un rôle à sections, au moins une est obligatoire.
 */
export function SectionsShortcut({ sections, values, onChange, required, disabled = false }: {
  sections: readonly SchoolSection[];
  values: readonly SchoolSection[];
  onChange: (values: SchoolSection[]) => void;
  required: boolean;
  disabled?: boolean;
}) {
  const allChecked = sections.length > 0 && sections.every((section) => values.includes(section));
  return <>
    {!disabled && sections.length > 1 && <button type="button" className="secondary-button w-full justify-center" disabled={allChecked} onClick={() => onChange([...sections])}>Toutes les sections</button>}
    {required && values.length === 0 && <Notice tone="error" role="alert">{SECTIONS_REQUIRED_MESSAGE}</Notice>}
  </>;
}
