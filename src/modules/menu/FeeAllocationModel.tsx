import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AllocationApiError } from "../../services/feeAllocation";
import { applyAllocationModel, keepAllocationModelVersion, loadSchoolAllocationModel, modelCardKind, type ApplyModelRequest, type SchoolAllocationModel } from "../../services/feeAllocationModel";
import { buildModelPlan, formatPercent, modelDifferences, modelFeeTypes, modelSummary, type ModelChoices, type ModelGroup, type ModelStatus, type ModelSubPlan, type ModelSubValue } from "../../../api/_lib/feeAllocationModelPlan.js";
import { AllocationActionButton as Action } from "./AllocationActionButton";
import { HandTypedPhraseField } from "./FeeAllocationSharing";
import { SUB_RUBRICS_PHRASE } from "./SubRubricsPanel";
import { allocationClassLabel } from "../../utils/feeAllocationView";
import { formatCurrencyMoney } from "../../utils/currency";
import { userFacingError } from "../../utils/userFacingError";
import { ErrorNotice } from "../../components/ui/ErrorNotice";

const message = (cause: unknown) => userFacingError(cause, "Modèle de la coordination indisponible.");
const newId = () => crypto.randomUUID().replaceAll("-", "");

/** Modèle de la coordination pour cette école ; `schoolId` vide (autre rôle) : rien n'est demandé. */
export function useAllocationModel(schoolId: string) {
  const [state, setState] = useState<{ schoolId: string; model: SchoolAllocationModel | null }>({ schoolId: "", model: null });
  const run = useRef(0);
  const reload = useCallback(async () => {
    const current = ++run.current;
    if (!schoolId) return;
    // En cas d'erreur, aucune carte : le reste de la répartition reste utilisable.
    const model = await loadSchoolAllocationModel(schoolId).catch(() => null);
    if (current === run.current) setState({ schoolId, model });
  }, [schoolId]);
  useEffect(() => { const runs = run; void reload(); return () => { runs.current++; }; }, [reload]);
  return { model: schoolId && state.schoolId === schoolId ? state.model : null, reload };
}

const card = "rounded border border-slate-200 bg-white p-3 text-left";
const tag = "mb-1.5 inline-block rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-bold text-ink";
const twoButtons = "mt-2 grid w-full grid-cols-2 gap-2";

/** Carte en haut du panneau « Répartition des frais » : premier usage, nouvelle version, ou sous-rubriques en attente. */
export function AllocationModelCard({ model, onUse, onKept }: { model: SchoolAllocationModel; onUse: () => void; onKept: () => void }) {
  const kind = modelCardKind(model);
  const [differences, setDifferences] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const request = useRef<{ version: number; requestId: string } | null>(null);
  if (!kind) return null;
  const { version } = model.template;
  async function keep() {
    if (busy) return;
    setBusy(true); setError("");
    if (request.current?.version !== version) request.current = { version, requestId: newId() };
    try { await keepAllocationModelVersion({ requestId: request.current.requestId, version, schoolYearId: model.schoolYearId }); onKept(); }
    catch (cause) { setError(message(cause)); } finally { setBusy(false); }
  }
  if (kind !== "update") return <section className={card} data-allocation-model="card">
    <span className={tag}>{model.coordinationName}</span>
    <h3 className="text-sm font-bold text-ink">Modèle de votre coordination — version {version}</h3>
    <p className="mt-1 text-sm text-slate-600">{kind === "subRubrics" ? "Les sous-rubriques du modèle peuvent maintenant être ajoutées." : modelSummary(model.template)}</p>
    <button type="button" className="primary-button mt-2 w-full justify-center" onClick={onUse}>Utiliser le modèle</button>
  </section>;
  const previous = model.copy!.snapshot ?? model.template;
  const lines = differences ? modelDifferences(previous, model.template) : [];
  return <div className="grid min-w-0 gap-3" data-allocation-model="update">
    <section className={card}>
      <span className={tag}>Nouvelle version disponible</span>
      <h3 className="text-sm font-bold text-ink">Modèle — version {version}</h3>
      <p className="mt-1 text-sm text-slate-600">Votre copie reste telle quelle tant que vous ne choisissez rien.</p>
      <button type="button" className="secondary-button mt-2 w-full justify-center" aria-expanded={differences} onClick={() => setDifferences((open) => !open)}>Voir les différences</button>
      <div className={twoButtons}>
        <Action busy={busy} className="secondary-button w-full min-w-0 justify-items-center whitespace-normal px-2" onClick={() => void keep()}>Garder ma version</Action>
        <button type="button" className="primary-button w-full min-w-0 justify-center whitespace-normal px-2" disabled={busy} onClick={onUse}>Appliquer à ma copie</button>
      </div>
      <ErrorNotice error={error} />
    </section>
    {differences && <section className={card} data-allocation-model-differences>
      <h3 className="text-sm font-bold text-ink">Différences (version {model.copy!.version} → {version})</h3>
      {lines.length ? <ul className="my-1 list-disc pl-5 text-sm">{lines.map((line) => <li key={line}>{line}</li>)}</ul> : <p className="my-1 text-sm">Aucun changement de rubrique ni de pourcentage.</p>}
      <p className="text-sm text-slate-600">« Appliquer à ma copie » vaut pour les paiements suivants seulement.</p>
    </section>}
  </div>;
}

const STATUS: Record<ModelStatus, string> = { present: "déjà là", new: "nouvelle", choose: "à choisir", taken: "modèle pris", kept: "gardée" };
const statusClass = (status: ModelStatus) => `text-[11px] font-bold ${status === "new" ? "text-emerald-700" : "text-slate-500"}`;
const cell = "border-b border-slate-200 py-1.5 pl-1 pr-1 align-middle sm:px-1.5";
const numberCell = `${cell} whitespace-nowrap text-right`;

/** Décision de l'utilisateur : les frais déjà en service ne changent pas, et la confirmation le dit en une ligne. */
const lockedFeesText = (count: number) => count > 1 ? `${count} frais déjà en service ne changent pas.` : "1 frais déjà en service ne change pas.";

/** Confirmation dans le même panneau : rien n'est écrit avant « Créer le brouillon ». */
export function AllocationModelScreen({ model, onClose, onSaved }: { model: SchoolAllocationModel; onClose: () => void; onSaved: (notice: string) => void }) {
  const [choices, setChoices] = useState<Required<ModelChoices>>(() => ({ feeTypes: Object.fromEntries(model.fees.map((fee) => [fee.id, fee.typeId ?? "default"])), takeModel: {}, kept: {} }));
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false), [uncertain, setUncertain] = useState(false), [error, setError] = useState("");
  const request = useRef<ApplyModelRequest | null>(null);
  const locked = useRef(false);
  const plan = useMemo(() => buildModelPlan({ template: model.template, previous: model.copy?.snapshot ?? null, catalog: model.catalog, fees: model.fees, choices }), [model, choices]);
  const money = (minor: number) => formatCurrencyMoney(minor / 100, model.currency);
  const types = modelFeeTypes(model.template);
  const subChanges = plan.subRubrics.some((sub) => sub.changed);
  const phraseNeeded = model.active && subChanges;
  const ready = !plan.errors.length && (!phraseNeeded || typed === SUB_RUBRICS_PHRASE);
  const shownSubs = new Set(plan.groups.flatMap((group) => group.rows.map((row) => row.key)));
  const otherSubs = plan.subRubrics.filter((sub) => !shownSubs.has(sub.key));
  const hasBox = plan.groups.some((group) => group.rows.some((row) => row.editKey));
  const subDiffs = plan.subRubrics.flatMap((sub) => sub.diffs);

  const change = (next: Partial<Required<ModelChoices>>) => { request.current = null; setError(""); setChoices((current) => ({ ...current, ...next })); };
  async function save() {
    if (locked.current || (!request.current && !ready)) return;
    locked.current = true; setBusy(true); setError("");
    request.current ??= { requestId: newId(), version: model.template.version, schoolYearId: model.schoolYearId, choices,
      revisions: Object.fromEntries(model.fees.map((fee) => [fee.id, fee.draftRevision])), ...(phraseNeeded ? { confirmation: typed } : {}) };
    try {
      const result = await applyAllocationModel(request.current);
      request.current = null;
      onSaved(result.draftCount ? `Brouillon créé pour ${result.draftCount} frais. Publiez-le pour qu'il s'applique aux paiements suivants.`
        : "Modèle enregistré. Il vaut pour les paiements suivants seulement.");
    } catch (cause) {
      const pending = !(cause instanceof AllocationApiError && cause.confirmedRejection);
      setUncertain(pending); if (!pending) request.current = null; setError(message(cause));
    } finally { locked.current = false; setBusy(false); }
  }

  const schoolSub = (value: ModelSubValue) => value.mode === "fixed" ? money(value.fixedMinor) : formatPercent(value.basisPoints);
  const subRows = (sub: ModelSubPlan) => [...sub.rows.map((row) => <tr key={`${sub.key}/${row.key}`} className="text-xs" data-model-sub-row>
    <td className={`${cell} pl-4 sm:pl-5`}>↳ {row.name}</td><td className={numberCell}>{row.modelBasisPoints === null ? "—" : formatPercent(row.modelBasisPoints)}</td>
    <td className={numberCell}>{schoolSub(row.school)}</td><td className={cell}><span className={statusClass(row.status)}>{STATUS[row.status]}</span></td></tr>),
    <tr key={`${sub.key}/reste`} className="text-xs italic text-slate-600"><td className={`${cell} pl-4 sm:pl-5`}>↳ Reste</td><td className={numberCell}>{formatPercent(sub.restModelBasisPoints)}</td>
      <td className={numberCell}>{sub.restSchoolBasisPoints === null ? "—" : formatPercent(sub.restSchoolBasisPoints)}</td><td className={cell} /></tr>];
  const head = <thead><tr className="text-xs text-slate-600"><th className={`${cell} text-left`}>Rubrique</th><th className={numberCell}>Modèle</th><th className={numberCell}>Votre école</th><th className={cell}><span className="sr-only">État</span></th></tr></thead>;
  const groupTable = (group: ModelGroup) => {
    const over = group.totalBasisPoints > 10000;
    return <div key={group.key} className="min-w-0" data-model-group>
      {plan.groups.length > 1 && <h4 className="mb-1 text-[13px] font-bold">{group.typeLabel} — {group.fees.map((fee) => allocationClassLabel(fee.classOptionKey || fee.className || "")).join(", ")}</h4>}
      <table className="w-full border-collapse text-xs sm:text-[13px]">{head}<tbody>
        {group.rows.flatMap((row) => {
          const sub = plan.subRubrics.find((item) => item.key === row.key);
          return [<tr key={row.key} data-model-row={row.key}>
            <td className={`${cell} break-words`}>{row.name}</td>
            <td className={numberCell}>{row.modelBasisPoints === null ? "—" : formatPercent(row.modelBasisPoints)}</td>
            <td className={numberCell}>{row.editKey
              ? <span className="inline-flex items-center gap-1"><input aria-label={`Pourcentage de ${row.name}`} inputMode="decimal" value={row.editValue ?? ""} aria-invalid={row.invalid || over} disabled={busy || uncertain}
                  className={`w-12 rounded border px-1.5 py-1 text-right sm:w-16 ${row.invalid || over ? "border-2 border-red-700 font-bold text-red-700" : "border-slate-400"}`}
                  onChange={(event) => change({ kept: { ...choices.kept, [row.editKey!]: event.target.value } })} />%</span>
              : row.fixedMinor !== null ? money(row.fixedMinor) : formatPercent(row.basisPoints)}</td>
            <td className={cell}><span className={statusClass(row.status)}>{STATUS[row.status]}</span></td>
          </tr>, ...(sub ? subRows(sub) : [])];
        })}
        <tr className="italic text-slate-600" data-model-rest><td className={cell}>Reste</td><td className={numberCell}>{formatPercent(group.restModelBasisPoints)}</td>
          <td className={numberCell}><span className={!over && group.restSchoolBasisPoints !== group.restModelBasisPoints ? "font-bold text-emerald-700" : undefined}>{formatPercent(group.restSchoolBasisPoints)}</span></td><td className={cell} /></tr>
        <tr className="border-t-2 border-slate-300 font-bold" data-model-total><td className={cell}>Total</td><td className={numberCell}>100 %</td>
          <td className={`${numberCell} ${over ? "text-red-700" : ""}`}>{formatPercent(group.totalBasisPoints)}</td><td className={cell} /></tr>
      </tbody></table>
    </div>;
  };
  const diffBox = (diffKey: string, label: string, mine: string, wanted: string, take: boolean) => <div key={diffKey} className="rounded border border-amber-200 bg-amber-50 p-2.5 text-[13px]" data-model-diff>
    <p><b className="text-amber-800">{label} :</b> votre école a {mine}, le modèle propose {wanted}.</p>
    <div className={twoButtons}>{([[false, "Garder le mien"], [true, "Prendre celui du modèle"]] as const).map(([value, text]) =>
      <button key={text} type="button" aria-pressed={take === value} disabled={busy || uncertain}
        className={`secondary-button w-full min-w-0 justify-center whitespace-normal px-2 ${take === value ? "outline outline-2 outline-offset-1 outline-teal-600" : ""}`}
        onClick={() => change({ takeModel: { ...choices.takeModel, [diffKey]: value } })}>{text}</button>)}</div>
  </div>;

  return <div className="grid min-w-0 gap-3 text-left" data-allocation-model="screen">
    <button type="button" className="justify-self-start text-[13px] font-semibold text-teal-700" disabled={busy} onClick={onClose}>← Retour</button>
    <div><h3 className="text-[15px] font-bold text-ink">Utiliser le modèle (version {model.template.version})</h3>
      <p className="text-xs text-slate-500">Rien n'est enregistré avant « Créer le brouillon ».</p></div>
    {plan.groups.map(groupTable)}
    {!plan.groups.length && <p className="text-sm text-slate-600">Aucun frais à préparer pour le moment.</p>}
    {model.lockedCount > 0 && <p className="text-[13px] font-semibold text-slate-700" data-model-locked>{lockedFeesText(model.lockedCount)}</p>}
    {otherSubs.length > 0 && <table className="w-full border-collapse text-xs sm:text-[13px]">{head}<tbody>{otherSubs.flatMap((sub) => [<tr key={sub.key}><td className={cell} colSpan={4}>{sub.name}</td></tr>, ...subRows(sub)])}</tbody></table>}
    {hasBox && <p className="text-[11px] text-slate-600">Une rubrique « gardée » (absente du modèle) a une case : vous pouvez changer son % ici.</p>}
    {plan.errors.map((text) => <p key={text} role="alert" className="text-[13px] font-semibold text-red-700">{text}</p>)}
    {plan.rubricDiffs.map((diff) => diffBox(diff.key, diff.label, diff.values.join(" ou "), diff.modelBasisPoints.map(formatPercent).join(" ou "), diff.take))}
    {subDiffs.map((diff) => diffBox(diff.key, diff.label, schoolSub(diff.mine), formatPercent(diff.modelBasisPoints), diff.take))}
    {model.fees.length > 0 && <div className="min-w-0"><h4 className="mb-1 text-[13px] font-bold">Vos frais et leur type</h4>
      <table className="w-full table-fixed border-collapse text-xs sm:text-[13px]"><thead><tr className="text-xs text-slate-600"><th className={`${cell} text-left`}>Frais de l'école</th><th className={`${cell} w-[48%] text-left`}>Type proposé</th></tr></thead>
        <tbody>{model.fees.map((fee) => {
          const label = `${fee.name} ${allocationClassLabel(fee.classOptionKey || fee.className || "")}`.trim();
          return <tr key={fee.id}><td className={`${cell} break-words`}>{label}</td><td className={cell}>
            <select aria-label={`Type proposé pour ${label}`} className="w-full min-w-0 rounded border border-slate-300 bg-white p-1.5" value={choices.feeTypes[fee.id]} disabled={busy || uncertain}
              onChange={(event) => change({ feeTypes: { ...choices.feeTypes, [fee.id]: event.target.value } })}>{types.map((type) => <option key={type.id} value={type.id}>{type.label}</option>)}</select>
          </td></tr>;
        })}</tbody></table></div>}
    <p className="rounded bg-slate-100 p-2.5 text-xs text-slate-700">Le Reste se recalcule pour que le total fasse 100 %. Rien n'est recréé en double. Vaut pour les paiements suivants seulement.
      {!model.active && subChanges && " Les sous-rubriques seront proposées après l'activation."}</p>
    {phraseNeeded && <HandTypedPhraseField phrase={SUB_RUBRICS_PHRASE} value={typed} onChange={(value) => { request.current = null; setTyped(value); }} />}
    <ErrorNotice error={error} />
    {uncertain && <p className="text-sm">L'enregistrement a peut-être abouti. La vérification renvoie exactement la même demande.</p>}
    <div className="sticky bottom-0 grid w-full grid-cols-2 gap-2 border-t border-slate-100 bg-white pt-3" data-model-actions>
      <button type="button" className="secondary-button w-full justify-center" disabled={busy} onClick={onClose}>Annuler</button>
      <Action className="primary-button w-full justify-items-center" busy={busy} disabled={!uncertain && !ready} onClick={() => void save()}>{uncertain ? "Vérifier la même demande" : "Créer le brouillon"}</Action>
    </div>
  </div>;
}
