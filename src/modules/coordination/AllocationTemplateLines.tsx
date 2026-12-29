import type { ReactNode } from "react";
import type { TemplateAmounts, TemplateFormSub } from "../../services/coordinationAllocationTemplate";
import { BarGroup, ButtonBar } from "../../components/ui/ButtonBar";

/** Modèle ECP — lignes d'un groupe (sous-rubriques d'une rubrique, ou sous-sous-rubriques d'une sous-rubrique) :
 * case à cocher, nom, choix « % » ou « Fixe », valeur ; composition d'une ligne fusionnée et « Défaire la fusion ». */
export type LineSelection = { rubricId: string; parentId: string | null; ids: string[] };

type LineProps = {
  line: TemplateFormSub; level: 2 | 3; label: string; checked: boolean;
  onCheck: () => void; onChange: (line: TemplateFormSub) => void; onRemove: () => void; onUnmerge: () => void;
  amountFields: (label: string, amounts: Partial<TemplateAmounts>, onChange: (field: keyof TemplateAmounts, value: string) => void) => ReactNode;
};

/** Une ligne. Deux rangées : (case, nom, ✕) puis (choix et valeur) — rien ne déborde à 320 px. */
export function TemplateLine({ line, level, label, checked, onCheck, onChange, onRemove, onUnmerge, amountFields }: LineProps) {
  const fixed = line.mode === "fixed";
  const arrow = level === 2 ? "↳" : "↳↳";
  const setMode = (next: boolean) => {
    const base: TemplateFormSub = { id: line.id, name: line.name, percent: "", ...(line.merged ? { merged: line.merged } : {}), ...(line.children ? { children: line.children } : {}) };
    onChange(next ? { ...base, mode: "fixed", usd: "", cdf: "" } : base);
  };
  const toggle = (on: boolean) => `button-text px-2 py-1 text-[11px] font-bold ${on ? "bg-ink text-white" : "bg-white text-slate-600"}`;
  return <div className={`grid min-w-0 grid-cols-[22px_minmax(0,1fr)_auto] items-center gap-x-2 sm:grid-cols-[22px_minmax(0,1fr)_auto_auto] gap-y-1 border-b border-slate-100 py-1.5 ${level === 3 ? "pl-5 text-[13px]" : ""} ${checked ? "bg-emerald-50" : line.merged ? "bg-amber-50" : ""}`} data-template-line={level}>
    <input type="checkbox" className="h-4 w-4" checked={checked} onChange={onCheck} aria-label={`Cocher ${label}`} />
    <label className="flex min-w-0 items-center gap-1"><span aria-hidden="true" className="shrink-0 text-slate-500">{arrow}</span>
      {/* Un nom long passe à la ligne, jamais coupé (téléphone à 320 px). */}
      <textarea rows={1} className="input min-w-0 w-full resize-none overflow-hidden break-words [field-sizing:content]" value={line.name} maxLength={80} aria-label={label} placeholder={level === 2 ? "Sous-rubrique" : "Sous-sous-rubrique"}
        onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }} onChange={(event) => onChange({ ...line, name: event.target.value.replace(/\s*\n\s*/g, " ") })} />
    </label>
    <button type="button" className="col-start-3 row-start-1 px-1 text-xs font-bold text-red-700 sm:col-start-4" aria-label={`Retirer ${label}`} onClick={onRemove}>✕</button>
    <div className="col-span-2 col-start-2 flex min-w-0 flex-wrap items-center gap-2 sm:col-span-1 sm:col-start-3 sm:row-start-1 sm:max-w-[380px]">
      <ButtonBar as="span" className="inline-flex shrink-0 overflow-hidden rounded border border-slate-300" role="group" aria-label={`${label} — mode`}>
        <button type="button" className={toggle(!fixed)} aria-pressed={!fixed} onClick={() => setMode(false)}>%</button>
        <button type="button" className={toggle(fixed)} aria-pressed={fixed} disabled={Boolean(line.merged)} onClick={() => setMode(true)}>Fixe</button>
      </ButtonBar>
      {fixed
        ? <div className="min-w-0 flex-1 basis-full sm:basis-0">{amountFields(label, line, (field, value) => onChange({ ...line, [field]: value }))}</div>
        : <label className="flex shrink-0 items-center gap-1"><input className="input w-20 text-right" inputMode="decimal" maxLength={20} aria-label={`${label} en pourcentage`} value={line.percent} disabled={Boolean(line.merged)}
          onChange={(event) => onChange({ ...line, percent: event.target.value })} placeholder="0" /> %</label>}
    </div>
    {line.merged && <p className="col-span-2 col-start-2 text-[11px] text-amber-800 sm:col-span-3" data-template-merged>
      {line.merged.map((part) => `${part.name} ${part.percent || "0"} %`).join(" + ")} · <button type="button" className="font-bold text-mint underline" onClick={onUnmerge}>Défaire la fusion</button>
    </p>}
  </div>;
}

/** Deux boutons sous un groupe de lignes, 50/50 : textes longs à l'ordinateur, courts au téléphone (≤ 640 px).
 * « Fusionner » s'active dès 2 lignes cochées d'un même groupe ; « Ajouter » dès qu'une sous-rubrique est cochée. */
export function LineButtons({ lines, mergeCount, addTo, onMerge, onAdd, onAddSub, onRemove, canRemove }: { lines: boolean; onAddSub: () => void; onRemove: () => void; canRemove: boolean; mergeCount: number; addTo: string | null; onMerge: () => void; onAdd: () => void }) {
  const rubricButton = "secondary-button w-full min-w-0 justify-center whitespace-nowrap px-2 text-center";
  const button = "secondary-button w-full min-w-0 justify-center whitespace-normal px-2 text-center";
  return <ButtonBar className="grid min-w-0 gap-2">{lines && <BarGroup className="grid min-w-0 grid-cols-2 gap-2" data-template-line-buttons>
    <button type="button" className={button} disabled={mergeCount < 2} onClick={onMerge}>
      <span className="max-sm:hidden">{mergeCount >= 2 ? `Fusionner les ${mergeCount} lignes cochées` : "Fusionner les lignes cochées"}</span>
      <span className="sm:hidden">{mergeCount >= 2 ? `Fusionner (${mergeCount})` : "Fusionner"}</span>
    </button>
    <button type="button" className={button} disabled={!addTo} onClick={onAdd}>
      <span className="max-sm:hidden">{addTo ? `Ajouter une sous-sous-rubrique à « ${addTo} »` : "Ajouter une sous-sous-rubrique"}</span>
      <span className="break-words sm:hidden [overflow-wrap:anywhere]">{addTo ? `Ajouter dans « ${addTo} »` : "Ajouter dans…"}</span>
    </button>
  </BarGroup>}
  <BarGroup className="grid min-w-0 grid-cols-2 gap-2">
    <button type="button" className={rubricButton} onClick={onAddSub}>Ajouter une sous-rubrique</button>
    <button type="button" className={rubricButton} disabled={!canRemove} onClick={onRemove}>Retirer la rubrique</button>
  </BarGroup></ButtonBar>;
}
