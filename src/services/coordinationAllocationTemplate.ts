import { getCurrentFirebaseIdToken } from "./auth";
import { resolveApiUrl } from "../config/apiUrl";

/** Lot 7 — modèle commun de répartition de la Coordination (serveur uniquement).
 * Chaque ligne est un pourcentage (`basisPoints`) ou un montant fixe par élève, en USD et en FC (centimes). */
export type TemplateValue = { mode?: "percent" | "fixed"; basisPoints?: number; fixedUsdMinor?: number; fixedCdfMinor?: number };
export type TemplateCurrency = "USD" | "CDF";
export type TemplateAllocation = TemplateValue & { rubricId: string };
export type TemplateSubRubric = TemplateValue & { id: string; name: string };
export type TemplateRubric = { id: string; name: string; subRubrics: TemplateSubRubric[] };
export type TemplateFeeType = { id: string; label: string; allocations: TemplateAllocation[] };
export type AllocationTemplate = { coordinationId: string; name: string; version: number; rubrics: TemplateRubric[]; feeTypes: TemplateFeeType[]; defaultAllocations: TemplateAllocation[]; publishedAt: string; publishedByName?: string };

/** Formulaire : saisies en texte (« 40 », « 12,5 »), une case par rubrique. Une rubrique présente dans `fixed` (ou
 * `defaultFixed`) est en montant fixe ; sinon en pourcentage. */
export type TemplateAmounts = { usd: string; cdf: string };
export type TemplateFormSub = { id: string; name: string; percent: string; mode?: "percent" | "fixed"; usd?: string; cdf?: string };
export type TemplateForm = {
  name: string;
  rubrics: Array<{ id: string; name: string; subRubrics: TemplateFormSub[] }>;
  feeTypes: Array<{ id: string; label: string; percents: Record<string, string>; fixed?: Record<string, TemplateAmounts> }>;
  defaultPercents: Record<string, string>;
  defaultFixed?: Record<string, TemplateAmounts>;
};
export const CURRENCY_LABELS: Record<TemplateCurrency, string> = { USD: "USD", CDF: "FC" };
const CURRENCY_FIELDS = [["USD", "usd"], ["CDF", "cdf"]] as const;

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

export function percentsTotal(percents: Record<string, string>, rubricIds: string[], fixed: Record<string, TemplateAmounts> = {}): number {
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

const fixedValue = (amounts: Partial<TemplateAmounts>) => {
  const usd = amountToMinor(amounts.usd ?? ""), cdf = amountToMinor(amounts.cdf ?? "");
  return { mode: "fixed" as const, ...(usd === undefined ? {} : { fixedUsdMinor: usd }), ...(cdf === undefined ? {} : { fixedCdfMinor: cdf }) };
};
const amountText = (minor?: number) => (minor === undefined ? "" : percentText(minor));
const toAmounts = (value: TemplateValue): TemplateAmounts => ({ usd: amountText(value.fixedUsdMinor), cdf: amountText(value.fixedCdfMinor) });

export function emptyTemplateForm(): TemplateForm {
  return { name: "", rubrics: [{ id: newTemplateId(), name: "", subRubrics: [] }], feeTypes: [], defaultPercents: {} };
}

export function templateToForm(template: AllocationTemplate | null): TemplateForm {
  if (!template) return emptyTemplateForm();
  const toPercents = (lines: TemplateAllocation[]) => Object.fromEntries(lines.filter((line) => line.mode !== "fixed").map((line) => [line.rubricId, percentText(line.basisPoints ?? 0)]));
  const toFixed = (lines: TemplateAllocation[]) => Object.fromEntries(lines.filter((line) => line.mode === "fixed").map((line) => [line.rubricId, toAmounts(line)]));
  const some = (lines: TemplateAllocation[]) => lines.some((line) => line.mode === "fixed");
  return {
    name: template.name,
    rubrics: template.rubrics.map((rubric) => ({ id: rubric.id, name: rubric.name, subRubrics: rubric.subRubrics.map((sub): TemplateFormSub => sub.mode === "fixed"
      ? { id: sub.id, name: sub.name, percent: "", mode: "fixed", ...toAmounts(sub) } : { id: sub.id, name: sub.name, percent: percentText(sub.basisPoints ?? 0) }) })),
    feeTypes: template.feeTypes.map((feeType) => ({ id: feeType.id, label: feeType.label, percents: toPercents(feeType.allocations), ...(some(feeType.allocations) ? { fixed: toFixed(feeType.allocations) } : {}) })),
    defaultPercents: toPercents(template.defaultAllocations),
    ...(some(template.defaultAllocations) ? { defaultFixed: toFixed(template.defaultAllocations) } : {}),
  };
}

/** Lignes de répartition (type de frais ou « Tout autre frais ») avec leurs montants fixes. */
function allocationRows(form: TemplateForm): Array<{ label: string; percents: Record<string, string>; fixed: Record<string, TemplateAmounts> }> {
  return [...form.feeTypes.map((type) => ({ label: type.label.trim() || "type de frais", percents: type.percents, fixed: type.fixed ?? {} })),
    { label: "Tout autre frais", percents: form.defaultPercents, fixed: form.defaultFixed ?? {} }];
}

/** Tous les montants fixes du formulaire, avec l'endroit où ils sont saisis. */
function fixedEntries(form: TemplateForm) {
  const name = new Map(form.rubrics.map((rubric) => [rubric.id, rubric.name.trim() || "rubrique"]));
  const unnamed = new Set(form.rubrics.filter((rubric) => !rubric.name.trim()).map((rubric) => rubric.id));
  return [
    ...form.rubrics.flatMap((rubric) => rubric.subRubrics.filter((sub) => sub.mode === "fixed")
      .map((sub) => ({ unnamed: !rubric.name.trim(), where: `« ${sub.name.trim() || "sous-rubrique"} » de « ${rubric.name.trim() || "rubrique"} »`, usd: sub.usd ?? "", cdf: sub.cdf ?? "" }))),
    ...allocationRows(form).flatMap((row) => Object.entries(row.fixed).filter(([id]) => name.has(id))
      .map(([id, amounts]) => ({ unnamed: unnamed.has(id), where: `« ${name.get(id)} » dans « ${row.label} »`, ...amounts }))),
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

/** Problèmes à corriger avant publication (le serveur revérifie tout). Liste vide = publication possible.
 * `currencies` : monnaies utilisées par les écoles de la coordination (leur montant est alors obligatoire). */
export function templateFormProblems(form: TemplateForm, currencies: TemplateCurrency[] = []): string[] {
  const problems: string[] = [];
  const rubricIds = form.rubrics.map((r) => r.id);
  if (!form.name.trim()) problems.push("Donnez un nom au modèle.");
  if (!form.rubrics.length) problems.push("Ajoutez au moins une rubrique.");
  if (form.rubrics.some((r) => !r.name.trim())) problems.push("Chaque rubrique doit avoir un nom.");
  for (const rubric of form.rubrics) {
    const values = rubric.subRubrics.filter((s) => s.mode !== "fixed").map((s) => percentToBasisPoints(s.percent));
    const about = (message: string) => problems.push(rubric.name.trim() ? message : NAME_RUBRIC_FIRST);
    if (rubric.subRubrics.some((s) => !s.name.trim())) about(`Chaque sous-rubrique de « ${rubric.name} » doit avoir un nom.`);
    if (values.some((v) => !Number.isFinite(v) || v <= 0)) about(`Pourcentage invalide dans les sous-rubriques de « ${rubric.name} ».`);
    else if (values.reduce((a, b) => a + b, 0) > 10000) about(`Les sous-rubriques de « ${rubric.name} » dépassent 100 %.`);
  }
  if (form.feeTypes.some((f) => !f.label.trim())) problems.push("Chaque type de frais doit avoir un nom.");
  for (const { label, percents, fixed } of allocationRows(form)) {
    if (rubricIds.some((id) => !fixed[id] && Number.isNaN(percentToBasisPoints(percents[id] ?? "")))) problems.push(`Pourcentage invalide dans « ${label} ».`);
    else if (percentsTotal(percents, rubricIds, fixed) > 10000) problems.push(`« ${label} » dépasse 100 %.`);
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

export function formToTemplateInput(form: TemplateForm) {
  const rubricIds = form.rubrics.map((r) => r.id);
  const toAllocations = (percents: Record<string, string>, fixed: Record<string, TemplateAmounts> = {}) => rubricIds.flatMap((rubricId): TemplateAllocation[] => {
    if (fixed[rubricId]) return [{ rubricId, ...fixedValue(fixed[rubricId]) }];
    const basisPoints = percentToBasisPoints(percents[rubricId] ?? "");
    return basisPoints > 0 ? [{ rubricId, basisPoints }] : [];
  });
  return {
    name: form.name.trim(),
    rubrics: form.rubrics.map((rubric) => ({ id: rubric.id, name: rubric.name.trim(), subRubrics: rubric.subRubrics.map((sub) => ({ id: sub.id, name: sub.name.trim(),
      ...(sub.mode === "fixed" ? fixedValue(sub) : { basisPoints: percentToBasisPoints(sub.percent) }) })) })),
    feeTypes: form.feeTypes.map((feeType) => ({ id: feeType.id, label: feeType.label.trim(), allocations: toAllocations(feeType.percents, feeType.fixed) })),
    defaultAllocations: toAllocations(form.defaultPercents, form.defaultFixed),
  };
}

async function call<T>(input: Record<string, unknown>): Promise<T> {
  const token = await getCurrentFirebaseIdToken();
  const response = await fetch(resolveApiUrl("/api/manage-coordination"), { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(input) });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "Opération sur le modèle de répartition impossible.");
  return payload as T;
}

export type AllocationEditorState = { template: AllocationTemplate | null; draft?: { form: TemplateForm; updatedAt: string } | null; draftRevision?: number; currencies?: TemplateCurrency[] };
export const loadAllocationTemplate = () => call<AllocationEditorState>({ action: "allocation-template-read" });
export const publishAllocationTemplate = (form: TemplateForm, expectedVersion: number) => call<{ template: AllocationTemplate; draftRevision?: number }>({ action: "allocation-template-publish", expectedVersion, ...formToTemplateInput(form) });
export const saveAllocationTemplateDraft = (form: TemplateForm, revision: number) => call<{ revision: number; updatedAt: string }>({ action: "allocation-template-draft-save", form, revision });
export const discardAllocationTemplateDraft = (revision: number) => call<{ revision: number }>({ action: "allocation-template-draft-discard", revision });
