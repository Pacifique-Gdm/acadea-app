import { useCallback, useEffect, useState } from "react";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { formatActivityDateTime } from "../../utils/activityHistory";
import { formatCurrencyMoney } from "../../utils/currency";
import {
  amountToMinor, basisPointsToPercent, discardAllocationTemplateDraft, emptyTemplateForm, loadAllocationTemplate, newTemplateId, percentToBasisPoints, percentsTotal,
  publishAllocationTemplate, templateCurrencyNotes, templateFormProblems, templateToForm, type AllocationTemplate, type TemplateAmounts, type TemplateCurrency, type TemplateForm,
} from "../../services/coordinationAllocationTemplate";
import { allocationTemplateDraftSaver as saver } from "../../services/coordinationAllocationTemplateDraft";

/** Phrase à taper exactement pour pouvoir publier. */
export const PUBLISH_CONFIRMATION = "PUBLIER CE MODÈLE DE RÉPARTITION";

/** Deux boutons : 50/50 par défaut ; le texte le plus long prend plus de place, chacun sur une seule ligne. */
const twoButtons = { className: "grid min-w-0 grid-cols-2 gap-2", style: { gridTemplateColumns: "repeat(2, minmax(max-content, 1fr))" } };
const pairButton = "w-full justify-center whitespace-nowrap px-2 max-sm:text-xs max-[359px]:px-1 max-[359px]:text-[11px]";

function ModeSelect({ label, fixed, onChange }: { label: string; fixed: boolean; onChange: (fixed: boolean) => void }) {
  return <label className="grid min-w-0 gap-1">Mode
    <select className="input min-w-0 w-full" aria-label={label} value={fixed ? "fixed" : "percent"} onChange={(event) => onChange(event.target.value === "fixed")}>
      <option value="percent">Pourcentage</option><option value="fixed">Montant fixe par élève</option>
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
      setPublished(result.template); setCurrencies(result.currencies ?? []);
      setForm(result.draft?.form ?? templateToForm(result.template)); setDraftAt(result.draft?.updatedAt ?? ""); setState("ready");
    } catch (cause) { setError(cause); setState("error"); }
  }, []);
  useEffect(() => {
    saver.listen((saved) => { setDraftAt(saved.updatedAt); setDraftError(null); }, setDraftError);
    void load();
    // Fermeture du panneau : la dernière saisie part tout de suite.
    return () => { saver.listen(() => {}, () => {}); void saver.flush(); };
  }, [load]);

  if (state === "loading") return <p role="status">Chargement du modèle…</p>;
  if (state === "error") return <ErrorNotice error={error} onRetry={() => void load()} fallback="Lecture du modèle impossible." />;

  const rubricIds = form.rubrics.map((r) => r.id);
  const problems = templateFormProblems(form, currencies);
  const notes = templateCurrencyNotes(form, currencies);
  const nextVersion = (published?.version ?? 0) + 1;
  const confirmed = phrase.normalize("NFC") === PUBLISH_CONFIRMATION;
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

  const allocationLines = (percents: Record<string, string>, fixed: Record<string, TemplateAmounts>, label: string,
    setPercent: (rubricId: string, value: string) => void, setFixed: (rubricId: string, amounts: TemplateAmounts | null) => void) => {
    const total = percentsTotal(percents, rubricIds, fixed);
    const amounts = rubricIds.flatMap((id) => (fixed[id] ? [fixed[id]] : []));
    const amountsText = fixedTotalText(amounts);
    return <div className="grid min-w-0 gap-2">
      {form.rubrics.map((rubric) => {
        const name = `${label} — ${rubric.name || "rubrique"}`;
        return <div key={rubric.id} className="grid min-w-0 gap-2 sm:grid-cols-[1fr_1.2fr_2fr] sm:items-end">
          <span className="break-words font-semibold sm:pb-2">{rubric.name || "Rubrique sans nom"}</span>
          <ModeSelect label={`${name} — mode`} fixed={Boolean(fixed[rubric.id])} onChange={(next) => setFixed(rubric.id, next ? { usd: "", cdf: "" } : null)} />
          {fixed[rubric.id]
            ? <AmountFields label={name} amounts={fixed[rubric.id]} onChange={(field, value) => setFixed(rubric.id, { ...fixed[rubric.id], [field]: value })} />
            : <label className="grid min-w-0 gap-1">Pourcentage (%)
              <input className="input min-w-0 w-full" inputMode="decimal" maxLength={20} aria-label={`${name} en pourcentage`} value={percents[rubric.id] ?? ""} onChange={(event) => setPercent(rubric.id, event.target.value)} placeholder="0" />
            </label>}
        </div>;
      })}
      <p className={`text-sm ${total > 10000 ? "font-semibold text-red-700" : "text-slate-600"}`}>{amounts.length
        ? `Pourcentages : ${basisPointsToPercent(total)} % · Montants fixes${amountsText ? ` : ${amountsText} par élève` : ""} · Non affecté : calculé chez chaque école, selon son frais.`
        : `Total : ${basisPointsToPercent(total)} % · Non affecté : ${basisPointsToPercent(Math.max(0, 10000 - total))} %`}</p>
    </div>;
  };
  const withFixed = (current: Record<string, TemplateAmounts> | undefined, rubricId: string, amounts: TemplateAmounts | null) => {
    const next = { ...current };
    if (amounts) next[rubricId] = amounts; else delete next[rubricId];
    return Object.keys(next).length ? next : undefined;
  };
  const restText = (rubric: TemplateForm["rubrics"][number]) => {
    const used = rubric.subRubrics.reduce((sum, sub) => sum + (sub.mode === "fixed" ? 0 : percentToBasisPoints(sub.percent) || 0), 0);
    const rest = `${basisPointsToPercent(Math.max(0, 10000 - used))} %`;
    return rubric.subRubrics.some((sub) => sub.mode === "fixed")
      ? `calculé chez chaque école (${rest} de la rubrique, moins les montants fixes convertis en %)` : rest;
  };

  return <div className="grid min-w-0 gap-4 text-sm" data-allocation-template-editor>
    <p className="rounded bg-blue-50 p-3 text-justify">Cet écran ne montre aucune donnée des écoles : ni élèves, ni paiements, ni soldes. Les écoles de votre coordination pourront utiliser ce modèle et le modifier librement ; il ne change jamais une répartition déjà validée.</p>
    {published ? <p className="text-slate-600">Version publiée : <b>{published.version}</b>, le {formatActivityDateTime(published.publishedAt)}{published.publishedByName ? ` par ${published.publishedByName}` : ""}.</p> : <p className="text-slate-600">Aucun modèle publié pour l'instant.</p>}
    {/* Place réservée : la ligne apparaît après 2 secondes sans faire descendre le formulaire. */}
    <p role="status" className="min-h-4 text-xs font-semibold text-amber-800">{draftAt && <span data-template-draft>Brouillon enregistré le {formatActivityDateTime(draftAt)}.</span>}</p>
    <ErrorNotice error={draftError} fallback="Brouillon non enregistré." />
    <label className="grid min-w-0 gap-1 font-semibold">Nom du modèle
      <input className="input min-w-0 w-full" value={form.name} maxLength={80} onChange={(event) => update((d) => ({ ...d, name: event.target.value }))} placeholder="Modèle 2026-2027" />
    </label>

    <section className="grid min-w-0 gap-3" aria-label="Rubriques du modèle">
      <h3 className="font-semibold">Rubriques et sous-rubriques</h3>
      {form.rubrics.map((rubric, index) => <div key={rubric.id} className="grid min-w-0 gap-2 rounded border p-3">
        <label className="grid min-w-0 gap-1 font-medium">Rubrique
          <input className="input min-w-0 w-full" value={rubric.name} maxLength={80} onChange={(event) => update((d) => { d.rubrics[index].name = event.target.value; return d; })} placeholder="Personnel" />
        </label>
        {rubric.subRubrics.map((sub, subIndex) => {
          const name = `Sous-rubrique ${sub.name || subIndex + 1} de ${rubric.name || "rubrique"}`;
          return <div key={sub.id} className="grid min-w-0 gap-2 border-l-4 border-slate-200 pl-2">
            <div className="grid min-w-0 gap-2 sm:grid-cols-[1.3fr_1fr_2fr] sm:items-end">
              <label className="grid min-w-0 gap-1">Sous-rubrique
                <input className="input min-w-0 w-full" value={sub.name} maxLength={80} onChange={(event) => update((d) => { d.rubrics[index].subRubrics[subIndex].name = event.target.value; return d; })} placeholder="Enseignant" />
              </label>
              <ModeSelect label={`${name} — mode`} fixed={sub.mode === "fixed"} onChange={(fixed) => update((d) => {
                const line = d.rubrics[index].subRubrics[subIndex];
                d.rubrics[index].subRubrics[subIndex] = fixed ? { id: line.id, name: line.name, percent: "", mode: "fixed", usd: "", cdf: "" } : { id: line.id, name: line.name, percent: "" };
                return d;
              })} />
              {sub.mode === "fixed"
                ? <AmountFields label={name} amounts={sub} onChange={(field, value) => update((d) => { d.rubrics[index].subRubrics[subIndex][field] = value; return d; })} />
                : <label className="grid min-w-0 gap-1">Pourcentage de la rubrique (%)
                  <input className="input min-w-0 w-full" inputMode="decimal" maxLength={20} value={sub.percent} onChange={(event) => update((d) => { d.rubrics[index].subRubrics[subIndex].percent = event.target.value; return d; })} placeholder="0" />
                </label>}
            </div>
            <button type="button" className="secondary-button w-full justify-center" onClick={() => update((d) => { d.rubrics[index].subRubrics.splice(subIndex, 1); return d; })}>Retirer</button>
          </div>;
        })}
        {rubric.subRubrics.length > 0 && <p className="italic text-slate-600" data-template-sub-rest>↳ Reste ({rubric.name || "rubrique"}) : {restText(rubric)}</p>}
        <div {...twoButtons}>
          <button type="button" className={`secondary-button ${pairButton}`} onClick={() => update((d) => { d.rubrics[index].subRubrics.push({ id: newTemplateId(), name: "", percent: "" }); return d; })}>Ajouter une sous-rubrique</button>
          <button type="button" className={`secondary-button ${pairButton}`} disabled={form.rubrics.length <= 1} onClick={() => update((d) => {
            d.rubrics.splice(index, 1);
            d.feeTypes.forEach((feeType) => { delete feeType.percents[rubric.id]; feeType.fixed = withFixed(feeType.fixed, rubric.id, null); if (!feeType.fixed) delete feeType.fixed; });
            delete d.defaultPercents[rubric.id];
            d.defaultFixed = withFixed(d.defaultFixed, rubric.id, null);
            if (!d.defaultFixed) delete d.defaultFixed;
            return d;
          })}>Retirer la rubrique</button>
        </div>
      </div>)}
      <button type="button" className="secondary-button w-full justify-center" onClick={() => update((d) => { d.rubrics.push({ id: newTemplateId(), name: "", subRubrics: [] }); return d; })}>Ajouter une rubrique</button>
    </section>

    <section className="grid min-w-0 gap-3" aria-label="Répartition par type de frais">
      <h3 className="font-semibold">Répartition par type de frais</h3>
      <p className="text-justify text-slate-600">Le type de frais est reconnu par le début du nom du frais de l'école (« Minerval 1ère » → Minerval). L'administrateur de l'école voit la correspondance proposée et peut la corriger avant de valider.</p>
      {form.feeTypes.map((feeType, index) => <div key={feeType.id} className="grid min-w-0 gap-2 rounded border p-3">
        <label className="grid min-w-0 gap-1 font-medium">Type de frais
          <input className="input min-w-0 w-full" value={feeType.label} maxLength={60} onChange={(event) => update((d) => { d.feeTypes[index].label = event.target.value; return d; })} placeholder="Minerval" />
        </label>
        {allocationLines(feeType.percents, feeType.fixed ?? {}, feeType.label || "Type de frais",
          (rubricId, value) => update((d) => { d.feeTypes[index].percents[rubricId] = value; return d; }),
          (rubricId, amounts) => update((d) => { const next = withFixed(d.feeTypes[index].fixed, rubricId, amounts); if (next) d.feeTypes[index].fixed = next; else delete d.feeTypes[index].fixed; return d; }))}
        <button type="button" className="secondary-button w-full justify-center" onClick={() => update((d) => { d.feeTypes.splice(index, 1); return d; })}>Retirer le type de frais</button>
      </div>)}
      <button type="button" className="secondary-button w-full justify-center" onClick={() => update((d) => { d.feeTypes.push({ id: newTemplateId(), label: "", percents: {} }); return d; })}>Ajouter un type de frais</button>
      <div className="grid min-w-0 gap-2 rounded border p-3">
        <h4 className="font-medium">Tout autre frais (par défaut)</h4>
        {allocationLines(form.defaultPercents, form.defaultFixed ?? {}, "Tout autre frais",
          (rubricId, value) => update((d) => { d.defaultPercents[rubricId] = value; return d; }),
          (rubricId, amounts) => update((d) => { const next = withFixed(d.defaultFixed, rubricId, amounts); if (next) d.defaultFixed = next; else delete d.defaultFixed; return d; }))}
      </div>
    </section>

    {notes.map((note) => <p key={note} className="rounded bg-amber-50 p-3 text-amber-900" data-template-currency-note>{note}</p>)}
    {problems.length > 0 && <ul className="grid gap-1 rounded bg-amber-50 p-3 text-amber-900" aria-label="À corriger avant publication">{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>}
    {error ? <ErrorNotice error={error} fallback="Publication impossible." /> : null}
    {message && <p role="status" className="rounded bg-green-50 p-3 font-semibold text-green-800">{message}</p>}
    <label className="grid min-w-0 gap-1 font-semibold">Pour publier, tapez exactement «&nbsp;{PUBLISH_CONFIRMATION}&nbsp;»
      <input className="input min-w-0 w-full" value={phrase} autoComplete="off" autoCapitalize="characters" spellCheck={false} onChange={(event) => setPhrase(event.target.value)} />
    </label>
    {draftAt && confirmDiscard
      ? <div className="grid min-w-0 gap-2 rounded border border-red-200 bg-red-50 p-3" role="alertdialog" aria-label="Abandonner le brouillon">
        <p>Abandonner le brouillon ? {published ? `Le formulaire reviendra à la version ${published.version} publiée.` : "Le formulaire sera vidé."}</p>
        <div {...twoButtons}>
          <button type="button" autoFocus className={`secondary-button ${pairButton}`} disabled={busy} onClick={() => setConfirmDiscard(false)}>Annuler</button>
          <button type="button" className={`primary-button ${pairButton}`} disabled={busy} onClick={() => void discard()}>{busy ? "Abandon…" : "Abandonner"}</button>
        </div>
      </div>
      : <div {...(draftAt ? twoButtons : { className: "grid min-w-0" })} data-template-actions>
        {draftAt && <button type="button" className={`secondary-button ${pairButton}`} disabled={busy} onClick={() => setConfirmDiscard(true)}>Abandonner le brouillon</button>}
        <button type="button" className={`primary-button ${pairButton}`} disabled={busy || problems.length > 0 || !confirmed} onClick={() => void publish()}>{busy ? "Publication…" : `Publier la version ${nextVersion}`}</button>
      </div>}
  </div>;
}
