import { basisPointsToPercent, percentToBasisPoints, type TemplateForm, type TemplateFormSub, type TemplateSchools, type TemplateSection } from "../../services/coordinationAllocationTemplate";

/** Modèle ECP — petits calculs d'affichage de l'écran du Coordinateur (sans donnée d'école). */
/** Sections visibles : celles des écoles (toutes si le serveur ne les donne pas). */
export function visibleSections(schools: TemplateSchools | undefined): Array<TemplateSection | "Primaire"> {
  return schools?.sections?.length ? schools.sections : ["Maternelle", "Primaire", "CTEB", "Secondaire"];
}
export const visibleCategories = (form: TemplateForm, schools: TemplateSchools | undefined) =>
  (form.categories ?? []).filter((category) => visibleSections(schools).includes(category.section));

/** Total des pourcentages d'un groupe (les montants fixes sont convertis chez chaque école). */
export const groupPercent = (lines: TemplateFormSub[]) => lines.reduce((sum, line) => sum + (line.mode === "fixed" ? 0 : percentToBasisPoints(line.percent) || 0), 0);
/** « Total : 100 % ✓ » quand le groupe fait exactement 100 % en pourcentages. */
export function groupTotalText(lines: TemplateFormSub[]) {
  const total = groupPercent(lines);
  return `Total : ${basisPointsToPercent(total)} %${total === 10000 && !lines.some((line) => line.mode === "fixed") ? " ✓" : ""}`;
}
/** Ce qui reste d'un groupe, ou « calculé chez chaque école » s'il a des montants fixes. */
export function groupRestText(lines: TemplateFormSub[]) {
  const rest = `${basisPointsToPercent(Math.max(0, 10000 - groupPercent(lines)))} %`;
  return lines.some((line) => line.mode === "fixed") ? `calculé chez chaque école (${rest}, moins les montants fixes convertis en %)` : rest;
}

