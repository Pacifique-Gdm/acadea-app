// 12/12/2026 (décision de Pacifique) : choix « toutes les classes » selon les sections du compte.
// - compte qui couvre toutes les sections de l'école (périmètre vide) : « Toutes les classes » (toute l'école) ;
// - compte à plusieurs sections : « Toutes mes classes », limité aux classes de SES sections ;
// - compte à une seule section : aucun des deux choix.
export function allClassesChoiceLabel(sectionScope: readonly string[] | null | undefined): string | undefined {
  const sections = new Set(sectionScope ?? []);
  if (sections.size === 0) return "Toutes les classes";
  if (sections.size >= 2) return "Toutes mes classes";
  return undefined;
}
