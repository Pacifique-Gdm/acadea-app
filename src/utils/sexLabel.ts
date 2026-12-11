// 11/12/2026 (décision de Pacifique) : même écriture partout, « Masculin » et « Féminin » en toutes lettres,
// jamais « M » / « F » à l'écran, dans les listes, les fiches, les PDF et les exports. En base, on garde M / F.
import { PERSON_GENDER_LABELS } from "../../api/_lib/personName.js";

/** « M » → « Masculin », « F » → « Féminin » ; une ancienne valeur différente est montrée telle quelle ; vide → "". */
export function sexLabel(value?: string | null): string {
  const key = String(value ?? "").trim();
  return (PERSON_GENDER_LABELS as Record<string, string>)[key.toUpperCase()] ?? key;
}
