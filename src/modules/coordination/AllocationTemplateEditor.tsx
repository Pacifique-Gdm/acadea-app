import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { formatActivityDateTime } from "../../utils/activityHistory";
import { formatCurrencyMoney } from "../../utils/currency";
import {
  amountToMinor, basisPointsToPercent, discardAllocationTemplateDraft, emptyTemplateForm, formRow, loadAllocationTemplate, mergeSubLines, newTemplateId, percentToBasisPoints, percentsTotal,
  publishAllocationTemplate, removeRubric, rowMode, setRowMode, templateCurrencyNotes, templateFormProblems, templateToForm, unmergeSubLine, withFormRow,
  type AllocationTemplate, type RowMode, type TemplateAmounts, type TemplateCurrency, type TemplateForm, type TemplateFormSub, type TemplateSchools,
} from "../../services/coordinationAllocationTemplate";
import { allocationTemplateDraftSaver as saver } from "../../services/coordinationAllocationTemplateDraft";
import { CategoriesSection } from "./AllocationTemplateCategories";
import { LineButtons, TemplateLine, type LineSelection } from "./AllocationTemplateLines";
import { groupRestText, groupTotalText, visibleCategories, visibleSections } from "./allocationTemplateView";
import { LoadingSkeleton } from "../../components/ui";
import { confirmationMatches } from "../../../api/_lib/confirmationPhrase.js";
import { Notice } from "../../components/ui/Notice";
import { ButtonLoading } from "../../components/ui";
import { BackLevel } from "../../components/ui/drawerLevel";
import { ButtonBar } from "../../components/ui/ButtonBar";

/** Phrase à taper exactement pour pouvoir publier. */
export const PUBLISH_CONFIRMATION = "PUBLIER CE MODÈLE DE RÉPARTITION";

/** Deux boutons : 50/50 par défaut ; le texte le plus long prend plus de place, chacun sur une seule ligne. */
const twoButtons = { className: "grid min-w-0 grid-cols-2 gap-2", style: { gridTemplateColumns: "repeat(2, minmax(max-content, 1fr))" } };
const pairButton = "w-full justify-center whitespace-nowrap px-2 max-sm:text-xs max-[359px]:px-1 max-[359px]:text-[11px]";
/** « Ajouter une sous-rubrique » / « Retirer la rubrique » : 50/50 ; sous 360 px le texte passe à la ligne dans le bouton (jamais coupé). */
const rubricPair = "grid min-w-0 grid-cols-2 gap-2";
const rubricButton = "secondary-button w-full min-w-0 justify-center whitespace-nowrap px-2 text-center max-sm:text-xs max-[359px]:whitespace-normal max-[359px]:px-1";

/** Mode d'une rubrique dans un type de frais. Modèle ECP : aussi « selon la catégorie » et « Tout ce qui reste » (un seul par type). */
function ModeSelect({ label, mode, restTaken, onChange }: { label: string; mode: RowMode; restTaken: boolean; onChange: (mode: RowMode) => void }) {
  return <label className="grid min-w-0 gap-1">Mode
    <select className="input min-w-0 w-full" aria-label={label} value={mode} onChange={(event) => onChange(event.target.value as RowMode)}>
      <option value="percent">Pourcentage</option><option value="fixed">Montant fixe par élève</option>
      <option value="category">Montant fixe selon la catégorie</option><option value="rest" disabled={restTaken}>Tout ce qui reste</option>
    </select>
  </label>;
}

function AmountFields({ label, amounts, onChange }: { label: string; amounts: Partial<TemplateAmounts>; onChange: (field: keyof TemplateAmounts, value: string) => void }) {
  return <div className="grid min-w-0 grid-cols-2 gap-2">{(["usd", "cdf"] as const).map((field) => <label key={field} className="grid min-w-0 gap-1">{field === "usd" ? "Montant en USD" : "Montant en FC"}
    <input className="input min-w-0 w-full" inputMode="decimal" maxLength={20} aria-label={`${label} — montant en ${field === "usd" ? "USD" : "FC"}`} value={amounts[field] ?? ""} onChange={(event) => onChange(field, event.target.value)} placeholder="0" />
  </label>)}</div>;
}

/** « $10,00 ou 28 000,00 FC » : total des montants fixes saisis, par monnaie. */
function fixedTotalText(fixed: TemplateAmounts[]) {
  return ([["USD", "usd"], ["CDF", "cdf"]] as const).flatMap(([currency, field]) => {
    const values = fixed.map((amounts) => amountToMinor(amounts[field]));
    return values.every((value) => value !== undefined && Number.isFinite(value)) ? [formatCurrencyMoney(values.reduce<number>((sum, value) => sum + value!, 0) / 100, currency)] : [];
  }).join(" ou ");
}

/** Lot 7 — « Modèles de répartition » du Coordinateur. Aucune donnée d'école n'est lue ni affichée ici
 * (le serveur donne seulement les monnaies utilisées, pour savoir quel montant est obligatoire). */
export function AllocationTemplateEditor() {
  const [published, setPublished] = useState<AllocationTemplate | null>(null);
  const [form, setForm] = useState<TemplateForm>(emptyTemplateForm);
  const [currencies, setCurrencies] = useState<TemplateCurrency[]>([]);
  const [schools, setSchools] = useState<TemplateSchools | undefined>();
  const [selection, setSelection] = useState<LineSelection | null>(null);
  const [draftAt, setDraftAt] = useState("");
  const [draftError, setDraftError] = useState<unknown>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [phrase, setPhrase] = useState("");
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(async () => {
    setState("loading"); setError(null);
    try {
      // Saisie restée en attente (fermeture du panneau) : envoyée avant de relire ; refusée, elle est oubliée.
      await saver.flush();
      await saver.cancel();
      const result = await loadAllocationTemplate();
      saver.reset(result.draftRevision ?? 0);
      setPublished(result.template); setCurrencies(result.currencies ?? []); setSchools(result.schools); setSelection(null);
      setForm(result.draft?.form ?? templateToForm(result.template)); setDraftAt(result.draft?.updatedAt ?? ""); setState("ready");
    } catch (cause) { setError(cause); setState("error"); }
  }, []);
  useEffect(() => {
    saver.listen((saved) => { setDraftAt(saved.updatedAt); setDraftError(null); }, setDraftError);
    void load();
    // Fermeture du panneau : la dernière saisie part tout de suite.
    return () => { saver.listen(() => {}, () => {}); void saver.flush(); };
  }, [load]);

  if (state === "loading") return <LoadingSkeleton label="Chargement du modèle…" shape="rows" />;
  if (state === "error") return <ErrorNotice error={error} onRetry={load} load="Le modèle de répartition n'a pas pu être chargé" fallback="Lecture du modèle impossible." />;

  const rubricIds = form.rubrics.map((r) => r.id);
  const problems = templateFormProblems(form, currencies);
  const notes = templateCurrencyNotes(form, currencies);
  const nextVersion = (published?.version ?? 0) + 1;
  const confirmed = confirmationMatches(phrase, PUBLISH_CONFIRMATION);
  const update = (change: (draft: TemplateForm) => TemplateForm) => {
    if (busy) return;
    const next = change(structuredClone(form));
    setMessage(""); setForm(next); saver.schedule(next);
  };
  async function publish() {
    if (busy || problems.length || !confirmed) return;
    setBusy(true); setError(null); setMessage("");
    try {
      await saver.cancel();
      const { template, draftRevision } = await publishAllocationTemplate(form, published?.version ?? 0);
      saver.reset(draftRevision ?? saver.revision());
      setPublished(template); setForm(templateToForm(template)); setDraftAt(""); setPhrase(""); setConfirmDiscard(false); setMessage(`Version ${template.version} publiée.`);
    } catch (cause) { setError(cause); saver.schedule(form); }
    finally { setBusy(false); }
  }
  async function discard() {
    if (busy) return;
    setBusy(true); setError(null); setMessage("");
    try {
      await saver.cancel();
      const { revision } = await discardAllocationTemplateDraft(saver.revision());
      saver.reset(revision);
      setForm(templateToForm(published)); setDraftAt(""); setDraftError(null); setConfirmDiscard(false); setPhrase(""); setMessage("Brouillon abandonné.");
    } catch (cause) { setError(cause); }
    finally { setBusy(false); }
  }

  /** Répartition d'un type de frais (ou de « Tout autre frais ») : un mode et une valeur par rubrique. */
  const allocationLines = (index: number | "default", label: string) => {
    const row = formRow(form, index);
    const setRow = (change: (current: typeof row) => typeof row) => update((d) => withFormRow(d, index, change(formRow(d, index))));
    const skip: Record<string, unknown> = { ...row.fixed, ...row.category, ...(row.rest ? { [row.rest]: true } : {}) };
    const fixed = Object.fromEntries(rubricIds.filter((id) => rowMode(row, id) === "fixed").map((id) => [id, row.fixed![id]]));
    const total = percentsTotal(row.percents, rubricIds, skip);
    const amountsText = fixedTotalText(Object.values(fixed));
    const restName = row.rest ? form.rubrics.find((rubric) => rubric.id === row.rest)?.name.trim() || "rubrique" : "";
    const byCategory = rubricIds.some((id) => rowMode(row, id) === "category");
    const categories = visibleCategories(form, schools);
    return <div className="grid min-w-0 gap-2">
      {form.rubrics.map((rubric) => {
        const name = `${label} — ${rubric.name || "rubrique"}`;
        const mode = rowMode(row, rubric.id);
        return <div key={rubric.id} className="grid min-w-0 gap-2 sm:grid-cols-[1fr_1.2fr_2fr] sm:items-end">
          <span className="break-words font-semibold sm:pb-2">{rubric.name || "Rubrique sans nom"}</span>
          <ModeSelect label={`${name} — mode`} mode={mode} restTaken={Boolean(row.rest && row.rest !== rubric.id)} onChange={(next) => setRow((current) => setRowMode(current, rubric.id, next))} />
          {mode === "fixed" ? <AmountFields label={name} amounts={row.fixed![rubric.id]} onChange={(field, value) => setRow((current) => ({ ...current, fixed: { ...current.fixed, [rubric.id]: { ...current.fixed![rubric.id], [field]: value } } }))} />
            : mode === "rest" ? <p className="text-slate-600 sm:pb-2">Reçoit ce qui reste du frais après les autres rubriques.</p>
            : mode === "category" ? <div className="grid min-w-0 gap-2 sm:col-span-3" data-template-category-amounts>
              {categories.length ? categories.map((category) => <div key={category.id} className="grid min-w-0 gap-1">
                <span className="break-words text-xs font-semibold">{category.name.trim() || "Catégorie sans nom"}</span>
                <AmountFields label={`${name} (${category.name.trim() || "catégorie"})`} amounts={row.category![rubric.id]?.[category.id] ?? {}} onChange={(field, value) => setRow((current) => {
                  const amounts = current.category![rubric.id] ?? {};
                  return { ...current, category: { ...current.category, [rubric.id]: { ...amounts, [category.id]: { ...(amounts[category.id] ?? { usd: "", cdf: "" }), [field]: value } } } };
                })} />
              </div>) : <Notice tone="wait">Ajoutez d'abord une catégorie (section « Catégories »).</Notice>}
              {visibleSections(schools).includes("Primaire") && <p className="text-xs text-slate-600">Primaire (gratuité) : non concernée, aucun montant.</p>}
            </div>
            : <label className="grid min-w-0 gap-1">Pourcentage (%)
              <input className="input min-w-0 w-full" inputMode="decimal" maxLength={20} aria-label={`${name} en pourcentage`} value={row.percents[rubric.id] ?? ""} onChange={(event) => setRow((current) => ({ ...current, percents: { ...current.percents, [rubric.id]: event.target.value } }))} placeholder="0" />
            </label>}
        </div>;
      })}
      <p className={`text-sm ${total > 10000 ? "font-semibold text-red-700" : "text-slate-600"}`}>{row.rest
        ? `Pourcentages : ${basisPointsToPercent(total)} %${amountsText ? ` · Montants fixes : ${amountsText} par élève` : ""} · « ${restName} » reçoit tout ce qui reste · Non affecté : rien.`
        : Object.keys(fixed).length || byCategory
          ? `Pourcentages : ${basisPointsToPercent(total)} % · Montants fixes${amountsText ? ` : ${amountsText} par élève` : ""} · Non affecté : calculé chez chaque école, selon son frais.`
          : `Total : ${basisPointsToPercent(total)} % · Non affecté : ${basisPointsToPercent(Math.max(0, 10000 - total))} %`}</p>
    </div>;
  };
  const restText = (rubric: TemplateForm["rubrics"][number]) => {
    const used = rubric.subRubrics.reduce((sum, sub) => sum + (sub.mode === "fixed" ? 0 : percentToBasisPoints(sub.percent) || 0), 0);
    const rest = `${basisPointsToPercent(Math.max(0, 10000 - used))} %`;
    return rubric.subRubrics.some((sub) => sub.mode === "fixed")
      ? `calculé chez chaque école (${rest} de la rubrique, moins les montants fixes convertis en %)` : rest;
  };
  /** Cocher une ligne : la sélection reste dans un seul groupe (cocher ailleurs recommence la sélection). */
  const toggleLine = (rubricId: string, parentId: string | null, id: string) => setSelection((current) => {
    if (!current || current.rubricId !== rubricId || current.parentId !== parentId) return { rubricId, parentId, ids: [id] };
    const ids = current.ids.includes(id) ? current.ids.filter((item) => item !== id) : [...current.ids, id];
    return ids.length ? { ...current, ids } : null;
  });
  const groupOf = (rubric: TemplateForm["rubrics"][number], parentId: string | null) => parentId === null ? rubric.subRubrics : rubric.subRubrics.find((sub) => sub.id === parentId)?.children ?? [];
  const setGroup = (d: TemplateForm, rubricIndex: number, parentId: string | null, lines: TemplateFormSub[]) => {
    const rubric = d.rubrics[rubricIndex];
    if (parentId === null) { rubric.subRubrics = lines; return d; }
    const parent = rubric.subRubrics.find((sub) => sub.id === parentId);
    if (parent) { if (lines.length) parent.children = lines; else delete parent.children; }
    return d;
  };
  const lineFields = (label: string, amounts: Partial<TemplateAmounts>, onChange: (field: keyof TemplateAmounts, value: string) => void) => <AmountFields label={label} amounts={amounts} onChange={onChange} />;
  const groupLines = (rubricIndex: number, parentId: string | null, level: 2 | 3): ReactNode[] => {
    const rubric = form.rubrics[rubricIndex];
    return groupOf(rubric, parentId).map((line, lineIndex) => {
      const label = `${level === 2 ? "Sous-rubrique" : "Sous-sous-rubrique"} ${line.name || lineIndex + 1} de ${(parentId === null ? rubric.name : groupOf(rubric, null).find((sub) => sub.id === parentId)?.name) || "rubrique"}`;
      const checked = selection?.rubricId === rubric.id && selection.parentId === parentId && selection.ids.includes(line.id);
      const children = level === 2 ? line.children ?? [] : [];
      return <div key={line.id} className="grid min-w-0">
        <TemplateLine line={line} level={level} label={label} checked={checked} amountFields={lineFields}
          onCheck={() => toggleLine(rubric.id, parentId, line.id)}
          onChange={(next) => update((d) => setGroup(d, rubricIndex, parentId, groupOf(d.rubrics[rubricIndex], parentId).map((item) => (item.id === line.id ? next : item))))}
          onRemove={() => { if (checked) setSelection(null); update((d) => setGroup(d, rubricIndex, parentId, groupOf(d.rubrics[rubricIndex], parentId).filter((item) => item.id !== line.id))); }}
          onUnmerge={() => { setSelection(null); update((d) => setGroup(d, rubricIndex, parentId, unmergeSubLine(groupOf(d.rubrics[rubricIndex], parentId), line.id))); }} />
        {children.length > 0 && <>
          {groupLines(rubricIndex, line.id, 3)}
          <p className="py-1 pl-5 text-xs italic text-slate-600" data-template-sub-sub-rest>{line.name || "Sous-rubrique"} : {groupTotalText(children)} · ↳↳ Reste : {groupRestText(children)}</p>
        </>}
      </div>;
    });
  };

  return <div className="grid min-w-0 gap-4 text-sm" data-allocation-template-editor
    /* Brouillon enregistré tout seul, même à la fermeture : rien à perdre, sauf si l'envoi a échoué. */
    data-saisie-gardee={draftError ? undefined : ""}>
    <Notice tone="info">Cet écran ne montre aucune donnée d'élève ni d'argent des écoles. Les écoles de votre coordination utiliseront ce modèle et pourront le modifier ; il ne change jamais une répartition déjà validée.</Notice>
    {published ? <p className="text-slate-600">Version publiée : <b>{published.version}</b>, le {formatActivityDateTime(published.publishedAt)}{published.publishedByName ? ` par ${published.publishedByName}` : ""}.</p> : <p className="text-slate-600">Aucun modèle publié pour l'instant.</p>}
    {/* Place réservée : la ligne apparaît après 2 secondes sans faire descendre le formulaire. */}
    <p role="status" className="min-h-4 text-xs font-semibold text-amber-800">{draftAt && <span data-template-draft>Brouillon enregistré le {formatActivityDateTime(draftAt)}.</span>}</p>
    <ErrorNotice error={draftError} fallback="Brouillon non enregistré." />
    <label className="grid min-w-0 gap-1 font-semibold">Nom du modèle
      <input className="input min-w-0 w-full" value={form.name} maxLength={80} onChange={(event) => update((d) => ({ ...d, name: event.target.value }))} placeholder="Modèle 2026-2027" />
    </label>

    <CategoriesSection form={form} schools={schools} update={update} />

    <section className="grid min-w-0 gap-3" aria-label="Rubriques du modèle">
      <h3 className="font-semibold">Rubriques, sous-rubriques et sous-sous-rubriques</h3>
      <p className="text-left text-xs text-slate-600">À chaque niveau : « % » ou « Fixe ». Ordre de calcul : montants fixes, puis %, puis « Tout ce qui reste ». Ce qui n'est pas réparti va dans «&nbsp;↳&nbsp;Reste&nbsp;». Cochez 2 lignes d'un même groupe pour les fusionner ; cochez une sous-rubrique pour lui ajouter des sous-sous-rubriques.</p>
      {form.rubrics.map((rubric, index) => {
        const mergeCount = selection?.rubricId === rubric.id ? groupOf(rubric, selection.parentId).filter((line) => selection.ids.includes(line.id) && line.mode !== "fixed").length : 0;
        const addTarget = selection?.rubricId === rubric.id && selection.parentId === null && selection.ids.length === 1 ? rubric.subRubrics.find((sub) => sub.id === selection.ids[0]) : undefined;
        return <div key={rubric.id} className="grid min-w-0 gap-2 rounded border border-l-4 border-l-mint p-3 max-sm:p-2">
          <label className="grid min-w-0 gap-1 font-medium">Rubrique
            <input className="input min-w-0 w-full" value={rubric.name} maxLength={80} onChange={(event) => update((d) => { d.rubrics[index].name = event.target.value; return d; })} placeholder="Personnel" />
          </label>
          {rubric.subRubrics.length > 0 && <div className="grid min-w-0 border-t border-slate-100">{groupLines(index, null, 2)}</div>}
          {rubric.subRubrics.length > 0 && <p className="text-right text-xs font-bold text-emerald-700">{groupTotalText(rubric.subRubrics)}</p>}
          {rubric.subRubrics.length > 0 && <p className="italic text-slate-600" data-template-sub-rest>↳ Reste ({rubric.name || "rubrique"}) : {restText(rubric)}</p>}
          {rubric.subRubrics.length > 0 && <LineButtons mergeCount={mergeCount} addTo={addTarget ? addTarget.name.trim() || "sous-rubrique" : null}
            onMerge={() => {
              if (!selection || mergeCount < 2) return;
              const { parentId, ids } = selection;
              setSelection(null);
              update((d) => setGroup(d, index, parentId, mergeSubLines(groupOf(d.rubrics[index], parentId), ids)));
            }}
            onAdd={() => {
              if (!addTarget) return;
              update((d) => { const parent = d.rubrics[index].subRubrics.find((sub) => sub.id === addTarget.id); if (parent) parent.children = [...(parent.children ?? []), { id: newTemplateId(), name: "", percent: "" }]; return d; });
            }} />}
          <ButtonBar className={rubricPair}>
            <button type="button" className={rubricButton} onClick={() => update((d) => { d.rubrics[index].subRubrics.push({ id: newTemplateId(), name: "", percent: "" }); return d; })}>Ajouter une sous-rubrique</button>
            <button type="button" className={rubricButton} disabled={form.rubrics.length <= 1} onClick={() => { setSelection(null); update((d) => removeRubric(d, rubric.id)); }}>Retirer la rubrique</button>
          </ButtonBar>
        </div>;
      })}
      <ButtonBar {...twoButtons}>
        <button type="button" className={`secondary-button ${pairButton}`} onClick={() => update((d) => { d.rubrics.push({ id: newTemplateId(), name: "", subRubrics: [] }); return d; })}>Ajouter une rubrique</button>
        <button type="button" className={`secondary-button ${pairButton}`} onClick={() => update((d) => { d.feeTypes.push({ id: newTemplateId(), label: "", percents: {} }); return d; })}>Ajouter un type de frais</button>
      </ButtonBar>
    </section>

    <section className="grid min-w-0 gap-3" aria-label="Répartition par type de frais">
      <h3 className="font-semibold">Répartition par type de frais</h3>
      <p className="text-left text-slate-600">Le type de frais est reconnu par le début du nom du frais de l'école (« Frais scolaires 3e Comm. » → Frais scolaires). L'administrateur de l'école voit la correspondance proposée et peut la corriger avant de valider.</p>
      {form.feeTypes.map((feeType, index) => <div key={feeType.id} className="grid min-w-0 gap-2 rounded border p-3">
        <label className="grid min-w-0 gap-1 font-medium">Type de frais
          <input className="input min-w-0 w-full" value={feeType.label} maxLength={60} onChange={(event) => update((d) => { d.feeTypes[index].label = event.target.value; return d; })} placeholder="Frais scolaires" />
        </label>
        {allocationLines(index, feeType.label || "Type de frais")}
        <button type="button" className="secondary-button w-full justify-center" onClick={() => update((d) => { d.feeTypes.splice(index, 1); return d; })}>Retirer le type de frais</button>
      </div>)}
      <div className="grid min-w-0 gap-2 rounded border p-3">
        <h4 className="font-medium">Tout autre frais (par défaut)</h4>
        <p className="text-xs text-slate-600">Sert aussi pour un frais éventuel au primaire.</p>
        {allocationLines("default", "Tout autre frais")}
      </div>
    </section>

    {notes.map((note) => <Notice tone="wait" key={note} data-template-currency-note>{note}</Notice>)}
    {problems.length > 0 && <ul className="grid gap-1 rounded bg-amber-50 p-3 text-amber-900" aria-label="À corriger avant publication">{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>}
    {error ? <ErrorNotice error={error} fallback="Publication impossible." /> : null}
    {message && <Notice tone="info" role="status">{message}</Notice>}
    <label className="grid min-w-0 gap-1 font-semibold">Pour publier, tapez exactement «&nbsp;{PUBLISH_CONFIRMATION}&nbsp;»
      <input className="input min-w-0 w-full" value={phrase} autoComplete="off" autoCapitalize="characters" spellCheck={false} onChange={(event) => setPhrase(event.target.value)} />
    </label>
    {draftAt && confirmDiscard
      ? <div className="grid min-w-0 gap-2 rounded border border-red-200 bg-red-50 p-3" role="alertdialog" aria-label="Abandonner le brouillon"><BackLevel close={() => { if (!busy) setConfirmDiscard(false); }} />
        <p>Abandonner le brouillon ? {published ? `Le formulaire reviendra à la version ${published.version} publiée.` : "Le formulaire sera vidé."}</p>
        <ButtonBar {...twoButtons}>
          <button type="button" autoFocus className={`secondary-button ${pairButton}`} disabled={busy} onClick={() => setConfirmDiscard(false)}>Annuler</button>
          <button type="button" className={`primary-button ${pairButton}`} disabled={busy} onClick={() => void discard()}>{busy ? "Abandon…" : "Abandonner"}</button>
        </ButtonBar>
      </div>
      : <ButtonBar {...(draftAt ? twoButtons : { className: "grid min-w-0" })} data-template-actions>
        {draftAt && <button type="button" className={`secondary-button ${pairButton}`} disabled={busy} onClick={() => setConfirmDiscard(true)}>Abandonner le brouillon</button>}
        <button type="button" className={`primary-button ${pairButton}`} disabled={busy || problems.length > 0 || !confirmed} onClick={() => void publish()}><ButtonLoading busy={busy} label="Publication du modèle…" shortLabel="Publication…">{`Publier la version ${nextVersion}`}</ButtonLoading></button>
      </ButtonBar>}
  </div>;
}
