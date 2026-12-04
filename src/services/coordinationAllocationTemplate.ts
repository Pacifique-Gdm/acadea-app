import { getCurrentFirebaseIdToken } from "./auth";
import { resolveApiUrl } from "../config/apiUrl";
import { optionMatchKey } from "../../api/_lib/feeAllocationModelPlan.js";

/** Lot 7 — modèle commun de répartition de la Coordination (serveur uniquement).
 * Chaque ligne est un pourcentage (`basisPoints`) ou un montant fixe par élève, en USD et en FC (centimes).
 * Modèle ECP (30/11/2026) : en plus, « montant fixe selon la catégorie », « Tout ce qui reste », un troisième niveau
 * (sous-sous-rubriques) et des lignes fusionnées. Tout est facultatif : les anciens modèles gardent la même forme. */
export type TemplateAmountsMinor = { fixedUsdMinor?: number; fixedCdfMinor?: number };
export type TemplateValue = TemplateAmountsMinor & { mode?: "percent" | "fixed" | "category" | "rest"; basisPoints?: number; byCategory?: Record<string, TemplateAmountsMinor> };
export type TemplateCurrency = "USD" | "CDF";
export type TemplateSection = "Maternelle" | "CTEB" | "Secondaire";
export type TemplateCategory = { id: string; name: string; section: TemplateSection; options: Array<{ name: string; aliases: string[] }> };
export type TemplateAllocation = TemplateValue & { rubricId: string };
export type TemplateSubRubric = TemplateValue & { id: string; name: string; subRubrics?: TemplateSubRubric[]; mergedFrom?: Array<{ name: string; basisPoints: number }> };
export type TemplateRubric = { id: string; name: string; subRubrics: TemplateSubRubric[] };
export type TemplateFeeType = { id: string; label: string; allocations: TemplateAllocation[] };
export type AllocationTemplate = { coordinationId: string; name: string; version: number; categories?: TemplateCategory[]; rubrics: TemplateRubric[]; feeTypes: TemplateFeeType[]; defaultAllocations: TemplateAllocation[]; publishedAt: string; publishedByName?: string };

/** Formulaire : saisies en texte (« 40 », « 12,5 »), une case par rubrique. Pour une rubrique d'un type de frais :
 * `rest` (« Tout ce qui reste ») d'abord, puis `category` (montant selon la catégorie), puis `fixed`, sinon pourcentage. */
export type TemplateAmounts = { usd: string; cdf: string };
export type TemplateFormMerged = { name: string; percent: string };
export type TemplateFormSub = { id: string; name: string; percent: string; mode?: "percent" | "fixed"; usd?: string; cdf?: string; merged?: TemplateFormMerged[]; children?: TemplateFormSub[] };
export type TemplateFormCategory = { id: string; name: string; section: TemplateSection; options: Array<{ name: string; aliases: string[] }> };
export type TemplateFormRow = { percents: Record<string, string>; fixed?: Record<string, TemplateAmounts>; category?: Record<string, Record<string, TemplateAmounts>>; rest?: string };
export type TemplateForm = {
  name: string;
  categories?: TemplateFormCategory[];
  rubrics: Array<{ id: string; name: string; subRubrics: TemplateFormSub[] }>;
  feeTypes: Array<{ id: string; label: string; percents: Record<string, string>; fixed?: Record<string, TemplateAmounts>; category?: Record<string, Record<string, TemplateAmounts>>; rest?: string }>;
  defaultPercents: Record<string, string>;
  defaultFixed?: Record<string, TemplateAmounts>;
  defaultCategory?: Record<string, Record<string, TemplateAmounts>>;
  defaultRest?: string;
};
export const CURRENCY_LABELS: Record<TemplateCurrency, string> = { USD: "USD", CDF: "FC" };
const CURRENCY_FIELDS = [["USD", "usd"], ["CDF", "cdf"]] as const;
/** Sections qui peuvent avoir une catégorie. Le Primaire (gratuité) n'en a jamais. */
export const TEMPLATE_SECTIONS: TemplateSection[] = ["Maternelle", "CTEB", "Secondaire"];
export type RowMode = "percent" | "fixed" | "category" | "rest";

export const newTemplateId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}${Math.random()}`).replace(/[^a-zA-Z0-9]/g, "").slice(0, 24);

/** « 12,5 » → 1250 ; vide → 0 ; texte invalide → NaN (bloque la publication). */
export function percentToBasisPoints(value: string): number {
  const text = value.trim().replace(",", ".");
  if (!text) return 0;
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return Number.NaN;
  return Math.round(Number(text) * 100);
}
export const basisPointsToPercent = (value: number) => (value / 100).toLocaleString("fr-FR", { maximumFractionDigits: 2 });
const percentText = (value: number) => String(value / 100).replace(".", ",");

/** Mode d'une rubrique dans un type de frais (ou dans « Tout autre frais »). */
export function rowMode(row: TemplateFormRow, rubricId: string): RowMode {
  if (row.rest === rubricId) return "rest";
  if (row.category?.[rubricId]) return "category";
  if (row.fixed?.[rubricId]) return "fixed";
  return "percent";
}
/** Total des pourcentages ; `fixed` : rubriques qui ne sont pas en pourcentage (montant fixe, par catégorie, reste). */
export function percentsTotal(percents: Record<string, string>, rubricIds: string[], fixed: Record<string, unknown> = {}): number {
  return rubricIds.reduce((sum, id) => sum + (fixed[id] ? 0 : percentToBasisPoints(percents[id] ?? "") || 0), 0);
}

/** « 5 600 » ou « 2,50 » → centimes ; vide → undefined ; texte invalide ou zéro → NaN. */
export function amountToMinor(value: string): number | undefined {
  const text = value.replace(/\s/g, "").replace(",", ".");
  if (!text) return undefined;
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return Number.NaN;
  const minor = Math.round(Number(text) * 100);
  return minor > 0 && Number.isSafeInteger(minor) ? minor : Number.NaN;
}

const minorAmounts = (amounts: Partial<TemplateAmounts>): TemplateAmountsMinor => {
  const usd = amountToMinor(amounts.usd ?? ""), cdf = amountToMinor(amounts.cdf ?? "");
  return { ...(usd === undefined ? {} : { fixedUsdMinor: usd }), ...(cdf === undefined ? {} : { fixedCdfMinor: cdf }) };
};
const fixedValue = (amounts: Partial<TemplateAmounts>) => ({ mode: "fixed" as const, ...minorAmounts(amounts) });
const amountText = (minor?: number) => (minor === undefined ? "" : percentText(minor));
const toAmounts = (value: TemplateAmountsMinor): TemplateAmounts => ({ usd: amountText(value.fixedUsdMinor), cdf: amountText(value.fixedCdfMinor) });

export function emptyTemplateForm(): TemplateForm {
  return { name: "", rubrics: [{ id: newTemplateId(), name: "", subRubrics: [] }], feeTypes: [], defaultPercents: {} };
}

function subToForm(sub: TemplateSubRubric): TemplateFormSub {
  const line: TemplateFormSub = sub.mode === "fixed"
    ? { id: sub.id, name: sub.name, percent: "", mode: "fixed", ...toAmounts(sub) } : { id: sub.id, name: sub.name, percent: percentText(sub.basisPoints ?? 0) };
  if (sub.mergedFrom) line.merged = sub.mergedFrom.map((part) => ({ name: part.name, percent: percentText(part.basisPoints) }));
  if (sub.subRubrics) line.children = sub.subRubrics.map(subToForm);
  return line;
}

export function templateToForm(template: AllocationTemplate | null): TemplateForm {
  if (!template) return emptyTemplateForm();
  const toPercents = (lines: TemplateAllocation[]) => Object.fromEntries(lines.filter((line) => !line.mode || line.mode === "percent").map((line) => [line.rubricId, percentText(line.basisPoints ?? 0)]));
  const toFixed = (lines: TemplateAllocation[]) => Object.fromEntries(lines.filter((line) => line.mode === "fixed").map((line) => [line.rubricId, toAmounts(line)]));
  const toCategory = (lines: TemplateAllocation[]) => Object.fromEntries(lines.filter((line) => line.mode === "category")
    .map((line) => [line.rubricId, Object.fromEntries(Object.entries(line.byCategory ?? {}).map(([id, amounts]) => [id, toAmounts(amounts)]))]));
  const some = (lines: TemplateAllocation[], mode: string) => lines.some((line) => line.mode === mode);
  const rest = (lines: TemplateAllocation[]) => lines.find((line) => line.mode === "rest")?.rubricId;
  const rowExtras = (lines: TemplateAllocation[], keys: { fixed: string; category: string; rest: string }) => ({
    ...(some(lines, "fixed") ? { [keys.fixed]: toFixed(lines) } : {}),
    ...(some(lines, "category") ? { [keys.category]: toCategory(lines) } : {}),
    ...(rest(lines) ? { [keys.rest]: rest(lines) } : {}),
  });
  return {
    name: template.name,
    ...(template.categories ? { categories: template.categories.map((category) => ({ ...category, options: category.options.map((option) => ({ name: option.name, aliases: [...option.aliases] })) })) } : {}),
    rubrics: template.rubrics.map((rubric) => ({ id: rubric.id, name: rubric.name, subRubrics: rubric.subRubrics.map(subToForm) })),
    feeTypes: template.feeTypes.map((feeType) => ({ id: feeType.id, label: feeType.label, percents: toPercents(feeType.allocations), ...rowExtras(feeType.allocations, { fixed: "fixed", category: "category", rest: "rest" }) })),
    defaultPercents: toPercents(template.defaultAllocations),
    ...rowExtras(template.defaultAllocations, { fixed: "defaultFixed", category: "defaultCategory", rest: "defaultRest" }),
  };
}

/** Lignes de répartition (type de frais ou « Tout autre frais ») avec leurs montants fixes. */
function allocationRows(form: TemplateForm): Array<{ label: string; percents: Record<string, string>; fixed: Record<string, TemplateAmounts>; category: Record<string, Record<string, TemplateAmounts>>; rest?: string }> {
  return [...form.feeTypes.map((type) => ({ label: type.label.trim() || "type de frais", percents: type.percents, fixed: type.fixed ?? {}, category: type.category ?? {}, rest: type.rest })),
    { label: "Tout autre frais", percents: form.defaultPercents, fixed: form.defaultFixed ?? {}, category: form.defaultCategory ?? {}, rest: form.defaultRest }];
}
/** Rubriques d'une ligne qui ne sont pas en pourcentage. */
const notPercent = (row: ReturnType<typeof allocationRows>[number]): Record<string, unknown> => ({ ...row.fixed, ...row.category, ...(row.rest ? { [row.rest]: true } : {}) });

/** Toutes les sous-rubriques et sous-sous-rubriques d'une rubrique, avec le nom de leur parent. */
function subLines(rubric: TemplateForm["rubrics"][number]) {
  return rubric.subRubrics.flatMap((sub) => [{ sub, parent: rubric.name }, ...(sub.children ?? []).map((child) => ({ sub: child, parent: sub.name }))]);
}

/** Tous les montants fixes du formulaire, avec l'endroit où ils sont saisis. */
function fixedEntries(form: TemplateForm) {
  const name = new Map(form.rubrics.map((rubric) => [rubric.id, rubric.name.trim() || "rubrique"]));
  const unnamed = new Set(form.rubrics.filter((rubric) => !rubric.name.trim()).map((rubric) => rubric.id));
  const categories = form.categories ?? [];
  return [
    ...form.rubrics.flatMap((rubric) => subLines(rubric).filter(({ sub }) => sub.mode === "fixed")
      .map(({ sub, parent }) => ({ unnamed: !rubric.name.trim(), where: `« ${sub.name.trim() || "sous-rubrique"} » de « ${parent.trim() || "rubrique"} »`, usd: sub.usd ?? "", cdf: sub.cdf ?? "" }))),
    ...allocationRows(form).flatMap((row) => Object.entries(row.fixed).filter(([id]) => name.has(id) && rowMode(row, id) === "fixed")
      .map(([id, amounts]) => ({ unnamed: unnamed.has(id), where: `« ${name.get(id)} » dans « ${row.label} »`, ...amounts }))),
    ...allocationRows(form).flatMap((row) => Object.entries(row.category).filter(([id]) => name.has(id) && rowMode(row, id) === "category")
      .flatMap(([id, byCategory]) => categories.map((category) => ({ unnamed: unnamed.has(id), where: `« ${name.get(id)} » (${category.name.trim() || "catégorie"}) dans « ${row.label} »`,
        usd: byCategory[category.id]?.usd ?? "", cdf: byCategory[category.id]?.cdf ?? "" })))),
  ];
}

/** Une ligne courte par monnaie manquante quand la publication reste possible (aucune école ne l'utilise). */
export function templateCurrencyNotes(form: TemplateForm, currencies: TemplateCurrency[]): string[] {
  const entries = fixedEntries(form);
  return CURRENCY_FIELDS.filter(([currency, field]) => !currencies.includes(currency) && entries.some((entry) => !entry[field].trim() && (entry.usd.trim() || entry.cdf.trim())))
    .map(([currency]) => `Montant en ${CURRENCY_LABELS[currency]} manquant : publication possible, aucune école de la coordination n'utilise cette monnaie.`);
}

/** Rubrique sans nom : ce message remplace ceux qui ne pourraient pas la nommer. */
const NAME_RUBRIC_FIRST = "Donnez d'abord un nom à la rubrique.";

/** Catégories : nom, une seule pour Maternelle et CTEB, une option dans une seule catégorie. */
function categoryProblems(form: TemplateForm): string[] {
  const categories = form.categories ?? [];
  const problems: string[] = [];
  if (categories.some((category) => !category.name.trim())) problems.push("Chaque catégorie doit avoir un nom.");
  const names = categories.map((category) => category.name.trim().toLocaleLowerCase("fr")).filter(Boolean);
  if (new Set(names).size !== names.length) problems.push("Deux catégories portent le même nom.");
  for (const section of ["Maternelle", "CTEB"]) if (categories.filter((category) => category.section === section).length > 1) problems.push(`Une seule catégorie pour la section ${section}.`);
  const seen = new Map<string, string>();
  for (const category of categories) for (const option of category.options) for (const text of [option.name, ...option.aliases]) {
    const key = optionMatchKey(text);
    if (!key) continue;
    const where = seen.get(key);
    if (where !== undefined && where !== category.name) problems.push(`« ${text.trim()} » est déjà dans la catégorie « ${where} » : une option ne peut être que dans une seule catégorie.`);
    seen.set(key, category.name);
  }
  return problems;
}

/** Contrôle d'un groupe de lignes (sous-rubriques d'une rubrique, ou sous-sous-rubriques d'une sous-rubrique). */
function levelProblems(lines: TemplateFormSub[], parent: string, word: string, about: (message: string) => void) {
  const values = lines.filter((s) => s.mode !== "fixed").map((s) => percentToBasisPoints(s.percent));
  if (lines.some((s) => !s.name.trim())) about(`Chaque ${word} de « ${parent} » doit avoir un nom.`);
  if (values.some((v) => !Number.isFinite(v) || v <= 0)) about(`Pourcentage invalide dans les ${word}s de « ${parent} ».`);
  else if (values.reduce((a, b) => a + b, 0) > 10000) about(`Les ${word}s de « ${parent} » dépassent 100 %.`);
  for (const line of lines.filter((s) => s.merged)) {
    const parts = (line.merged ?? []).map((part) => percentToBasisPoints(part.percent));
    if (parts.length < 2 || parts.some((v) => !Number.isFinite(v) || v <= 0)) about(`Fusion invalide dans « ${line.name.trim() || parent} ».`);
  }
}

/** Problèmes à corriger avant publication (le serveur revérifie tout). Liste vide = publication possible.
 * `currencies` : monnaies utilisées par les écoles de la coordination (leur montant est alors obligatoire). */
export function templateFormProblems(form: TemplateForm, currencies: TemplateCurrency[] = []): string[] {
  const problems: string[] = [];
  const rubricIds = form.rubrics.map((r) => r.id);
  if (!form.name.trim()) problems.push("Donnez un nom au modèle.");
  if (!form.rubrics.length) problems.push("Ajoutez au moins une rubrique.");
  if (form.rubrics.some((r) => !r.name.trim())) problems.push("Chaque rubrique doit avoir un nom.");
  problems.push(...categoryProblems(form));
  for (const rubric of form.rubrics) {
    const about = (message: string) => problems.push(rubric.name.trim() ? message : NAME_RUBRIC_FIRST);
    levelProblems(rubric.subRubrics, rubric.name, "sous-rubrique", about);
    for (const sub of rubric.subRubrics.filter((s) => s.children?.length)) levelProblems(sub.children ?? [], sub.name.trim() || "sous-rubrique", "sous-sous-rubrique", about);
  }
  if (form.feeTypes.some((f) => !f.label.trim())) problems.push("Chaque type de frais doit avoir un nom.");
  for (const row of allocationRows(form)) {
    const { label, percents } = row;
    const skip = notPercent(row);
    if (rubricIds.some((id) => !skip[id] && Number.isNaN(percentToBasisPoints(percents[id] ?? "")))) problems.push(`Pourcentage invalide dans « ${label} ».`);
    else if (percentsTotal(percents, rubricIds, skip) > 10000) problems.push(`« ${label} » dépasse 100 %.`);
    if (Object.keys(row.category).some((id) => rubricIds.includes(id) && rowMode(row, id) === "category") && !(form.categories ?? []).length) problems.push(`« ${label} » : ajoutez d'abord une catégorie.`);
  }
  for (const entry of fixedEntries(form)) {
    const values = [amountToMinor(entry.usd), amountToMinor(entry.cdf)];
    const about = (message: string) => problems.push(entry.unnamed ? NAME_RUBRIC_FIRST : message);
    if (values.some((value) => Number.isNaN(value))) about(`Montant invalide pour ${entry.where}.`);
    else if (values.every((value) => value === undefined)) about(`Saisissez un montant pour ${entry.where}.`);
    else for (const [currency, field] of CURRENCY_FIELDS) {
      if (!entry[field].trim() && currencies.includes(currency)) about(`Saisissez le montant en ${CURRENCY_LABELS[currency]} pour ${entry.where} : une école utilise cette monnaie.`);
    }
  }
  // Une seule ligne pour demander de nommer la rubrique.
  const lines = new Set(problems);
  if (lines.has(NAME_RUBRIC_FIRST)) lines.delete("Chaque rubrique doit avoir un nom.");
  return [...lines];
}

/** Fusionne des lignes en pourcentage (cochées) en une seule, à la place de la première. Une ligne déjà fusionnée
 * apporte ses propres lignes : « Défaire la fusion » les rend toutes. Moins de 2 lignes : rien ne change. */
export function mergeSubLines(lines: TemplateFormSub[], ids: string[], id = newTemplateId()): TemplateFormSub[] {
  const chosen = lines.filter((line) => ids.includes(line.id) && line.mode !== "fixed");
  if (chosen.length < 2) return lines;
  const merged = chosen.flatMap((line) => line.merged ?? [{ name: line.name.trim(), percent: line.percent }]);
  const total = merged.reduce((sum, part) => sum + (percentToBasisPoints(part.percent) || 0), 0);
  const line: TemplateFormSub = { id, name: chosen.map((part) => part.name.trim()).join(" + "), percent: percentText(total), merged };
  return lines.flatMap((item) => (item.id === chosen[0].id ? [line] : chosen.includes(item) ? [] : [item]));
}
/** « Défaire la fusion » : les lignes d'origine reviennent à la place de la ligne fusionnée. */
export function unmergeSubLine(lines: TemplateFormSub[], id: string): TemplateFormSub[] {
  return lines.flatMap((line) => (line.id === id && line.merged ? line.merged.map((part) => ({ id: newTemplateId(), name: part.name, percent: part.percent })) : [line]));
}

/** Change le mode d'une rubrique dans une ligne de répartition. « Tout ce qui reste » : une seule rubrique par ligne
 * (la précédente repasse en pourcentage). Retourne une nouvelle ligne ; les valeurs des autres rubriques ne changent pas. */
export function setRowMode<T extends TemplateFormRow>(row: T, rubricId: string, mode: RowMode): T {
  const next = structuredClone(row);
  const fixed = { ...next.fixed }, category = { ...next.category };
  delete fixed[rubricId]; delete category[rubricId];
  if (next.rest === rubricId || mode === "rest") delete next.rest;
  if (mode === "fixed") fixed[rubricId] = { usd: "", cdf: "" };
  if (mode === "category") category[rubricId] = {};
  if (mode === "rest") next.rest = rubricId;
  if (Object.keys(fixed).length) next.fixed = fixed; else delete next.fixed;
  if (Object.keys(category).length) next.category = category; else delete next.category;
  return next;
}

/** Ligne de répartition d'un type de frais, ou de « Tout autre frais » (`"default"`), au même format. */
export function formRow(form: TemplateForm, index: number | "default"): TemplateFormRow {
  if (index !== "default") return form.feeTypes[index];
  return { percents: form.defaultPercents, ...(form.defaultFixed ? { fixed: form.defaultFixed } : {}), ...(form.defaultCategory ? { category: form.defaultCategory } : {}), ...(form.defaultRest ? { rest: form.defaultRest } : {}) };
}
/** Remplace la ligne de répartition `index` du formulaire (nouveau formulaire). */
export function withFormRow(form: TemplateForm, index: number | "default", row: TemplateFormRow): TemplateForm {
  if (index !== "default") return { ...form, feeTypes: form.feeTypes.map((type, i) => (i === index ? { id: type.id, label: type.label, ...row } : type)) };
  const rest: TemplateForm = { ...form };
  delete rest.defaultFixed; delete rest.defaultCategory; delete rest.defaultRest;
  return { ...rest, defaultPercents: row.percents, ...(row.fixed ? { defaultFixed: row.fixed } : {}), ...(row.category ? { defaultCategory: row.category } : {}), ...(row.rest ? { defaultRest: row.rest } : {}) };
}
/** « Retirer la rubrique » : elle disparaît aussi de toutes les lignes de répartition (pourcentage, montants, reste). */
export function removeRubric(form: TemplateForm, rubricId: string): TemplateForm {
  let next: TemplateForm = { ...form, rubrics: form.rubrics.filter((rubric) => rubric.id !== rubricId) };
  for (const index of [...form.feeTypes.map((_, i) => i), "default" as const]) {
    const row = setRowMode(formRow(next, index), rubricId, "percent");
    const percents = { ...row.percents };
    delete percents[rubricId];
    next = withFormRow(next, index, { ...row, percents });
  }
  return next;
}
/** Retirer une catégorie : ses montants disparaissent aussi des rubriques « selon la catégorie ». */
export function removeCategory(form: TemplateForm, categoryId: string): TemplateForm {
  let next: TemplateForm = { ...form, categories: (form.categories ?? []).filter((category) => category.id !== categoryId) };
  for (const index of [...form.feeTypes.map((_, i) => i), "default" as const]) {
    const row = formRow(next, index);
    if (!row.category) continue;
    const category = Object.fromEntries(Object.entries(row.category).map(([rubricId, amounts]) => {
      const kept = { ...amounts };
      delete kept[categoryId];
      return [rubricId, kept];
    }));
    next = withFormRow(next, index, { ...row, category });
  }
  return next;
}

/** Nombre d'écoles qui ont une option (ou l'un de ses autres noms), d'après les options réelles des écoles. */
export function optionSchools(schools: TemplateSchools | undefined, name: string): number {
  const key = optionMatchKey(name);
  return (schools?.options ?? []).filter((option) => optionMatchKey(option.name) === key).reduce((sum, option) => sum + option.schools, 0);
}
/** Options réelles des écoles qui ne sont encore rangées dans aucune catégorie (ni comme option, ni comme autre nom). */
export function unrankedSchoolOptions(form: TemplateForm, schools: TemplateSchools | undefined): Array<{ name: string; schools: number }> {
  const ranked = new Set((form.categories ?? []).flatMap((category) => category.options.flatMap((option) => [option.name, ...option.aliases])).map(optionMatchKey));
  return (schools?.options ?? []).filter((option) => !ranked.has(optionMatchKey(option.name)));
}

function subToInput(sub: TemplateFormSub, level: 2 | 3): TemplateSubRubric {
  const merged = sub.merged?.map((part) => ({ name: part.name.trim(), basisPoints: percentToBasisPoints(part.percent) }));
  const value = sub.mode === "fixed" ? fixedValue(sub) : { basisPoints: merged ? merged.reduce((sum, part) => sum + part.basisPoints, 0) : percentToBasisPoints(sub.percent) };
  const children = level === 2 && sub.children?.length ? { subRubrics: sub.children.map((child) => subToInput(child, 3)) } : {};
  return { id: sub.id, name: sub.name.trim(), ...value, ...(merged ? { mergedFrom: merged } : {}), ...children };
}

export function formToTemplateInput(form: TemplateForm) {
  const rubricIds = form.rubrics.map((r) => r.id);
  const categoryIds = (form.categories ?? []).map((category) => category.id);
  const toAllocations = (row: TemplateFormRow) => rubricIds.flatMap((rubricId): TemplateAllocation[] => {
    const mode = rowMode(row, rubricId);
    if (mode === "rest") return [{ rubricId, mode: "rest" }];
    if (mode === "category") return [{ rubricId, mode: "category", byCategory: Object.fromEntries(categoryIds
      .map((id) => [id, minorAmounts(row.category?.[rubricId]?.[id] ?? {})] as const).filter(([, amounts]) => Object.keys(amounts).length)) }];
    if (mode === "fixed") return [{ rubricId, ...fixedValue(row.fixed?.[rubricId] ?? {}) }];
    const basisPoints = percentToBasisPoints(row.percents[rubricId] ?? "");
    return basisPoints > 0 ? [{ rubricId, basisPoints }] : [];
  });
  return {
    name: form.name.trim(),
    ...(form.categories ? { categories: form.categories.map((category) => ({ id: category.id, name: category.name.trim(), section: category.section,
      options: category.options.map((option) => ({ name: option.name.trim(), aliases: option.aliases.map((alias) => alias.trim()).filter(Boolean) })) })) } : {}),
    rubrics: form.rubrics.map((rubric) => ({ id: rubric.id, name: rubric.name.trim(), subRubrics: rubric.subRubrics.map((sub) => subToInput(sub, 2)) })),
    feeTypes: form.feeTypes.map((feeType) => ({ id: feeType.id, label: feeType.label.trim(), allocations: toAllocations(feeType) })),
    defaultAllocations: toAllocations({ percents: form.defaultPercents, fixed: form.defaultFixed, category: form.defaultCategory, rest: form.defaultRest }),
  };
}

async function call<T>(input: Record<string, unknown>): Promise<T> {
  const token = await getCurrentFirebaseIdToken();
  const response = await fetch(resolveApiUrl("/api/manage-coordination"), { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(input) });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "Opération sur le modèle de répartition impossible.");
  return payload as T;
}

/** Sections et options réelles des écoles de la coordination (nombre d'écoles par option). */
export type TemplateSchools = { sections: Array<TemplateSection | "Primaire">; options: Array<{ name: string; schools: number }>; schoolCount?: number; sectionSchools?: Partial<Record<TemplateSection | "Primaire", number>> };
export type AllocationEditorState = { template: AllocationTemplate | null; draft?: { form: TemplateForm; updatedAt: string } | null; draftRevision?: number; currencies?: TemplateCurrency[]; schools?: TemplateSchools };
/** Lot « Arbre complet » : état du modèle chez les écoles (Coordination), lu par le serveur. */
export type CoordinationModelSchools = Record<string, { rubrics: Record<string, { modelName?: string; pendingSubs?: boolean; subModelNames?: Record<string, string> }> }>;
export type CoordinationModelStatus = { version: number; total?: number; applied?: number; notApplied?: string[]; schools?: CoordinationModelSchools };
export const loadCoordinationModelStatus = (schoolIds: string[]) => call<CoordinationModelStatus>({ action: "allocation-model-status", schoolIds });
export const loadAllocationTemplate = () => call<AllocationEditorState>({ action: "allocation-template-read" });
export const publishAllocationTemplate = (form: TemplateForm, expectedVersion: number) => call<{ template: AllocationTemplate; draftRevision?: number }>({ action: "allocation-template-publish", expectedVersion, ...formToTemplateInput(form) });
export const saveAllocationTemplateDraft = (form: TemplateForm, revision: number) => call<{ revision: number; updatedAt: string }>({ action: "allocation-template-draft-save", form, revision });
export const discardAllocationTemplateDraft = (revision: number) => call<{ revision: number }>({ action: "allocation-template-draft-discard", revision });
