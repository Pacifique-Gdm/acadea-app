import { getClassSection } from "./studentClasses";

/** « Élèves par classe » (5/12/2026) : une couleur par famille de classes, toujours la même, lisible en mode sombre.
 * Ni rouge ni vert (réservés à l'argent). Les chiffres ont une seule couleur sobre. */
const FAMILY_TONES = {
  Maternelle: "text-violet-700",
  Primaire: "text-blue-700",
  CTEB: "text-amber-700",
  Secondaire: "text-teal-700",
} as const;

export function classFamilyTone(className: string) {
  return FAMILY_TONES[getClassSection(className as Parameters<typeof getClassSection>[0]) as keyof typeof FAMILY_TONES] ?? FAMILY_TONES.Primaire;
}

export const CLASS_COUNT_TONE = "text-slate-700";
