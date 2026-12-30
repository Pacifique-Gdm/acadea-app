import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FeeType, Payment, Student } from "../../types";
import { MoneyInput } from "../../components/ui";
import { SupportStudentPicker } from "./SupportStudentPicker";
import { getApplicableFeeTypes } from "../../utils/stats";
import {
  supportAmount,
  supportBalance,
  supportReductionCeiling,
  supportCeilingMessage,
} from "../../../api/_lib/socialSupportMath.js";
import { toMoneyMinor, fromMoneyMinor } from "../../utils/money";
import { formatCurrencyMoney } from "../../utils/currency";
import { userFacingError } from "../../utils/userFacingError";
import { supportNatures, supportReasons, supportResponsibleLabel } from "./socialSupportRows";
import { supportPersonFonction, toSupportPeople } from "./supportPersonnel";
import { Notice } from "../../components/ui/Notice";
import { ButtonLoading } from "../../components/ui";

type Person = { id: string; name: string; role?: string; kind?: "service"; jobTitle?: string };
type Nature = "full" | "percent" | "fixed";
type Motif = { reason: string; otherReasonText: string; personnelId: string };
const emptyMotif: Motif = { reason: "", otherReasonText: "", personnelId: "" };

const pupilName = (s: Student) => [s.nom, s.postnom, s.prenom].filter(Boolean).join(" ");

/** Champ d'une ligne qui grandit : le texte passe à la ligne, rien n'est caché (320 px compris). */
/** Hauteur du champ = son texte ; rien n'est fixé tant que le champ est caché (hauteur mesurée 0). */
function fitWrapText(el: HTMLTextAreaElement) {
  el.style.height = "auto";
  if (el.scrollHeight > 0) el.style.height = `${el.scrollHeight + 2}px`;
}

function WrapText({ value, onChange, className, disabled, placeholder, ariaLabel }: { value: string; onChange: (value: string) => void; className: string; disabled: boolean; placeholder?: string; ariaLabel?: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    if (ref.current) fitWrapText(ref.current);
  }, [value]);
  // L'onglet « Nouveau » est construit caché (le tiroir s'ouvre sur « Bénéficiaires ») : la hauteur mesurée
  // y vaut 0. On la recalcule dès que le champ devient visible ou change de largeur (essai du 01/12).
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let width = el.clientWidth;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      fitWrapText(el);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return <textarea ref={ref} rows={1} aria-label={ariaLabel} className={`${className} resize-none overflow-hidden break-words`} maxLength={160} value={value} disabled={disabled} placeholder={placeholder}
    onChange={(event) => onChange(event.target.value.replace(/[\r\n]+/g, " "))} />;
}

/**
 * Onglet « Nouveau » (30/11/2026) : plusieurs élèves en liste, nature par élève, « Autre motif » écrit.
 * 01/12/2026 (décision de Pacifique) : motif par élève (le même pour tous par défaut) ; plus de case « Responsable » :
 * le responsable est calculé (membre du personnel choisi, sinon section de l'enfant) et n'est jamais envoyé.
 * Nature : liste déroulante de la 1.46.4 pour chaque élève (« Réduction en montant fixe » par défaut).
 * Bouton grisé tant qu'il manque quelque chose ; la ligne rouge dessous dit quoi compléter ;
 * il s'active tout seul dès que tout est rempli (changement du 30/11, même règle que le Modèle ECP).
 * Chaque élève reste une décision séparée, contrôlée par le serveur (montants, plafond, année).
 */
export function SocialSupportCreateForm({
  students,
  classLabel,
  feeTypes,
  payments,
  currency,
  yearId,
  yearName,
  yearValid,
  contextReady,
  busy,
  personnel,
  onConfirm,
}: {
  students: Student[];
  classLabel: (student: Student) => string;
  feeTypes: FeeType[];
  payments: Payment[];
  currency: "USD" | "CDF";
  yearId?: string;
  yearName?: string;
  yearValid: boolean;
  contextReady: boolean;
  busy: boolean;
  personnel: Person[];
  onConfirm: (requests: Array<Record<string, unknown> & { studentId: string }>) => Promise<boolean>;
}) {
  const money = (value: number) => formatCurrencyMoney(value, currency);
  const [query, setQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [checkedFees, setCheckedFees] = useState<string[]>([]);
  const [natureById, setNatureById] = useState<Record<string, Nature>>({});
  const [valuesById, setValuesById] = useState<Record<string, Record<string, string>>>({});
  const [sameMotif, setSameMotif] = useState(true);
  const [motif, setMotif] = useState<Motif>(emptyMotif);
  const [motifById, setMotifById] = useState<Record<string, Motif>>({});
  const [observation, setObservation] = useState("");
  const [attempted, setAttempted] = useState(false);
  const people = toSupportPeople(personnel);

  const selected = selectedIds.map((id) => students.find((s) => s.id === id)).filter((s): s is Student => !!s);
  const applicableById: Record<string, FeeType[]> = Object.fromEntries(selected.map((pupil) => [pupil.id, getApplicableFeeTypes(pupil, feeTypes)]));
  // Frais proposés : ceux des élèves choisis, reconnus par leur nom (comme la création groupée d'avant).
  const feeChoices = (() => {
    const byName = new Map<string, number[]>();
    for (const pupil of selected) for (const fee of applicableById[pupil.id] ?? []) {
      byName.set(fee.name, [...(byName.get(fee.name) ?? []), fee.amount]);
    }
    return [...byName.entries()].map(([name, amounts]) => ({ name, amounts: [...new Set(amounts)] }));
  })();
  const checked = checkedFees.filter((name) => feeChoices.some((choice) => choice.name === name));

  const plans = selected.map((pupil) => {
    const nature: Nature = natureById[pupil.id] ?? "fixed";
    const values = valuesById[pupil.id] ?? {};
    const lines = checked.map((name) => {
      const matches = (applicableById[pupil.id] ?? []).filter((fee) => fee.name === name);
      if (matches.length !== 1) return { name, fee: undefined, error: `Frais ${name} absent ou ambigu pour cet élève.`, amount: 0, paid: 0, remaining: 0, ceiling: 0, raw: "" };
      const fee = matches[0];
      const balance = supportBalance(pupil, fee, payments);
      const ceiling = supportReductionCeiling(balance);
      const raw = values[name] ?? "";
      try {
        if (!nature) throw new Error("");
        if (nature !== "full" && (!raw.trim() || !/^\d+(?:\.\d{1,2})?$/.test(raw))) throw new Error("Saisir un nombre valide.");
        const basis = toMoneyMinor(Math.max(0, balance.net - balance.commitment));
        const amountMinor = supportAmount(nature, Number(raw), basis);
        if (amountMinor > ceiling) throw new Error(supportCeilingMessage(ceiling, currency));
        const amount = fromMoneyMinor(amountMinor);
        return { name, fee, error: "", amount, paid: balance.paid, remaining: Math.max(0, balance.net - amount - balance.paid), ceiling, raw };
      } catch (cause) {
        return { name, fee, error: nature ? userFacingError(cause, "Valeur invalide.") : "", amount: 0, paid: balance.paid, remaining: balance.remaining, ceiling, raw };
      }
    });
    return { pupil, nature, lines };
  });
  // Un seul élève : un seul motif, sans case à cocher.
  const same = sameMotif || selected.length <= 1;
  const motifOf = (id: string): Motif => (same ? motif : motifById[id] ?? emptyMotif);
  const changeMotif = (id: string | null, patch: Partial<Motif>) => {
    // Changer de motif efface le texte précisé et le personnel choisi (comme avant).
    const next = (old: Motif): Motif => ("reason" in patch ? { ...emptyMotif, ...patch } : { ...old, ...patch });
    if (id === null) setMotif(next);
    else setMotifById((old) => ({ ...old, [id]: next(old[id] ?? emptyMotif) }));
  };

  function missingItem() {
    if (!contextReady) return "Chargement en cours, patientez.";
    if (!yearValid) return "Année clôturée ou sans date de clôture : confirmation impossible.";
    if (!selected.length) return "Choisissez au moins un élève.";
    if (!checked.length) return "Cochez au moins un frais.";
    const empty = plans.filter((plan) => plan.nature !== "full" && plan.lines.some((line) => line.fee && !line.raw.trim()));
    if (empty.length) {
      const what = empty.every((plan) => plan.nature === "percent") ? "le pourcentage" : empty.every((plan) => plan.nature === "fixed") ? "le montant" : "le montant ou le pourcentage";
      return `Saisissez ${what} (${empty.length} élève${empty.length > 1 ? "s" : ""}).`;
    }
    if (plans.some((plan) => plan.lines.some((line) => line.error))) return "Corrigez les montants en rouge.";
    for (const pupil of selected) {
      const m = motifOf(pupil.id);
      const who = same ? "" : ` (${pupilName(pupil)})`;
      if (!m.reason) return `Choisissez le motif${who}.`;
      if (m.reason === "other" && !m.otherReasonText.trim()) return `Précisez le motif${who}.`;
      if (m.reason === "personnel" && !m.personnelId) return `Choisissez le personnel concerné${who}.`;
      if (m.otherReasonText.trim().length > 160) return `160 caractères au plus pour le motif${who}.`;
    }
    return "";
  }

  async function confirm() {
    if (busy) return;
    setAttempted(true);
    if (missingItem()) return;
    // Aucun responsable envoyé : il est calculé à l'affichage (01/12/2026).
    const requests = plans.map((plan) => {
      const m = motifOf(plan.pupil.id);
      return {
        action: "save-social-support",
        studentId: plan.pupil.id,
        schoolYearId: yearId,
        nature: plan.nature,
        reason: m.reason,
        personnelId: m.reason === "personnel" ? m.personnelId : "",
        observation,
        ...(m.reason === "other" ? { otherReasonText: m.otherReasonText.trim() } : {}),
        lines: plan.lines.map((line) => ({ feeTypeId: line.fee!.id, value: Number(line.raw) })),
      };
    });
    await onConfirm(requests);
  }

  function reset() {
    setQuery(""); setSelectedIds([]); setCheckedFees([]); setNatureById({}); setValuesById({});
    setSameMotif(true); setMotif(emptyMotif); setMotifById({}); setObservation(""); setAttempted(false);
  }

  // Toujours calculé : la ligne est visible sans cliquer, et le bouton reste grisé tant qu'elle existe.
  const missing = missingItem();
  const bad = (flag: boolean) => (attempted && flag ? " !border-2 !border-red-700" : "");
  const totals = plans.reduce((sum, plan) => ({
    amount: sum.amount + plan.lines.reduce((s, l) => s + toMoneyMinor(l.amount), 0),
    paid: sum.paid + plan.lines.reduce((s, l) => s + toMoneyMinor(l.paid), 0),
    remaining: sum.remaining + plan.lines.reduce((s, l) => s + toMoneyMinor(l.remaining), 0),
  }), { amount: 0, paid: 0, remaining: 0 });

  /** Motif, texte précisé et personnel concerné ; suffix = « — Nom de l'élève » quand chaque élève a le sien. */
  function renderMotifFields(id: string | null, m: Motif, suffix: string) {
    return (
      <>
        <label className="grid gap-1 text-sm">
          <span>Motif de l’avantage *</span>
          <select aria-label={suffix ? `Motif de l’avantage${suffix}` : undefined} className={`input${bad(!m.reason)}`} value={m.reason} disabled={busy}
            onChange={(event) => changeMotif(id, { reason: event.target.value })}>
            <option value="">Sélectionner un motif</option>
            {Object.entries(supportReasons).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        {m.reason === "other" && (
          <label className="grid gap-1 text-sm">
            <span>Précisez le motif *</span>
            <WrapText ariaLabel={suffix ? `Précisez le motif${suffix}` : undefined} className={`input${bad(!m.otherReasonText.trim())}`} value={m.otherReasonText} disabled={busy}
              placeholder="Ex. : enfant orphelin" onChange={(value) => changeMotif(id, { otherReasonText: value })} />
          </label>
        )}
        {m.reason === "personnel" && (
          <label className="grid gap-1 text-sm">
            <span>Personnel concerné *</span>
            <select aria-label={suffix ? `Personnel concerné${suffix}` : undefined} className={`input${bad(!m.personnelId)}`} value={m.personnelId} disabled={busy}
              onChange={(event) => changeMotif(id, { personnelId: event.target.value })}>
              <option value="">Sélectionner un personnel</option>
              {personnel.map((p) => <option key={p.id} value={p.id}>{p.name} — {supportPersonFonction(p)}</option>)}
            </select>
          </label>
        )}
      </>
    );
  }

  /** Responsable calculé, affiché seulement (jamais envoyé) dès que le motif est complet. */
  function renderResponsible(pupil: Student, m: Motif, withName: boolean) {
    if (!m.reason || (m.reason === "personnel" && !m.personnelId)) return null;
    const label = supportResponsibleLabel({ reason: m.reason, personnelId: m.personnelId, className: pupil.className }, people);
    return (
      <p key={`responsible-${pupil.id}`} className="min-w-0 break-words rounded bg-teal-50 px-2 py-1 text-sm" data-testid="support-auto-responsible">
        {withName && `${pupilName(pupil)} — `}Responsable : <b>{label}</b>
        {m.reason !== "personnel" && <span className="text-xs text-slate-500"> (automatique, selon la classe)</span>}
      </p>
    );
  }

  return (
    <div className="grid min-w-0 gap-4">
      <section className="grid min-w-0 gap-2">
        <h3 className="font-bold">1. Élèves bénéficiaires</h3>
        <SupportStudentPicker students={students} classLabel={classLabel} selectedIds={selectedIds} query={query} onQuery={setQuery}
          loading={!contextReady} disabled={busy} onChange={setSelectedIds} />
      </section>
      {selected.length > 0 && (
        <section className="grid min-w-0 gap-2">
          <h3 className="font-bold">2. Frais concernés</h3>
          {feeChoices.map((choice) => (
            <label key={choice.name} className="flex min-w-0 items-start gap-2">
              <input type="checkbox" className="mt-1" checked={checked.includes(choice.name)} disabled={busy}
                onChange={(event) => setCheckedFees((old) => event.target.checked ? [...old, choice.name] : old.filter((name) => name !== choice.name))} />
              <span className="min-w-0 break-words">
                <b>{choice.name}</b>{" "}
                <span className="text-xs text-slate-500">· officiel {choice.amounts.length === 1 ? money(choice.amounts[0]) : "selon la classe"}</span>
              </span>
            </label>
          ))}
          {!feeChoices.length && <p>Aucun frais applicable.</p>}
        </section>
      )}
      {selected.length > 0 && (
        <section className="grid min-w-0 gap-2">
          <h3>3. Nature de l’avantage, pour chaque élève</h3>
          {plans.map((plan) => {
            const name = pupilName(plan.pupil);
            return (
              <div key={plan.pupil.id} className="grid min-w-0 gap-2 rounded border border-l-4 border-l-teal-600 p-3" data-testid="support-pupil-nature">
                <p className="min-w-0 break-words font-bold text-ink">{name}</p>
                <select aria-label={`Nature de l’avantage — ${name}`} className="input" value={plan.nature} disabled={busy}
                  onChange={(event) => { const id = event.target.value as Nature; setNatureById((old) => ({ ...old, [plan.pupil.id]: id })); setValuesById((old) => ({ ...old, [plan.pupil.id]: {} })); }}>
                  {(["fixed", "percent", "full"] as const).map((id) => <option key={id} value={id}>{supportNatures[id]}</option>)}
                </select>
                {plan.lines.map((line) => (
                  <div key={line.name} className="grid min-w-0 gap-1">
                    {plan.nature && plan.nature !== "full" && line.fee && (
                      <label className="grid min-w-0 gap-1 text-sm">
                        <span className="break-words">{line.name} — {plan.nature === "percent" ? "Pourcentage entier" : "Montant"}</span>
                        {plan.nature === "percent" ? (
                          <span className="flex items-center gap-2">
                            <input className={`input text-right${bad(!!line.error)}`} inputMode="numeric" aria-label={`${name} — ${line.name} — Pourcentage`} value={line.raw} disabled={busy}
                              onChange={(event) => { if (/^\d{0,3}$/.test(event.target.value) && Number(event.target.value) <= 100) setValuesById((old) => ({ ...old, [plan.pupil.id]: { ...old[plan.pupil.id], [line.name]: event.target.value } })); }} />
                            <span className="text-xs text-slate-600">%</span>
                          </span>
                        ) : (
                          <MoneyInput className={`input text-right${bad(!!line.error)}`} ariaLabel={`${name} — ${line.name} — Montant`} value={line.raw} disabled={busy}
                            onChange={(value) => { const normalized = value.replace(",", "."); if (!normalized || /^\d*(?:\.\d{0,2})?$/.test(normalized)) setValuesById((old) => ({ ...old, [plan.pupil.id]: { ...old[plan.pupil.id], [line.name]: normalized } })); }} />
                        )}
                      </label>
                    )}
                    {line.fee && <p className="break-words text-xs text-slate-600">{line.name} — Montant maximal de réduction : {money(fromMoneyMinor(line.ceiling))}{line.paid > 0 ? ` (${money(line.paid)} déjà payés)` : ""}</p>}
                    {line.error && (plan.nature !== "full" ? line.raw.trim() || attempted : true) && <Notice tone="error" role="alert">{line.error}</Notice>}
                  </div>
                ))}
              </div>
            );
          })}
        </section>
      )}
      <section className="grid min-w-0 gap-2">
        <h3>4. Motif de l’avantage, pour chaque élève</h3>
        {selected.length > 1 && (
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={sameMotif} disabled={busy}
              onChange={(event) => {
                const keep = event.target.checked;
                setSameMotif(keep);
                if (!keep) setMotifById((old) => Object.fromEntries(selected.map((pupil) => [pupil.id, old[pupil.id] ?? motif])));
              }} />
            <span>Le même motif pour les {selected.length} élèves</span>
          </label>
        )}
        {same ? (
          <>
            {renderMotifFields(null, motif, "")}
            {selected.map((pupil) => renderResponsible(pupil, motif, selected.length > 1))}
          </>
        ) : selected.map((pupil) => {
          const name = pupilName(pupil);
          return (
            <div key={pupil.id} className="grid min-w-0 gap-2 rounded border border-l-4 border-l-teal-600 p-3" data-testid="support-pupil-motif">
              <p className="min-w-0 break-words font-bold text-ink">{name}</p>
              {renderMotifFields(pupil.id, motifOf(pupil.id), ` — ${name}`)}
              {renderResponsible(pupil, motifOf(pupil.id), false)}
            </div>
          );
        })}
        <label className="grid gap-1 text-sm">
          <span>Observation administrative</span>
          <textarea className="input" maxLength={2000} value={observation} disabled={busy} onChange={(event) => setObservation(event.target.value)} />
        </label>
      </section>
      <section className="grid min-w-0 gap-2">
        <h3>5. Validité et récapitulatif</h3>
        <p>Année scolaire : {yearName ?? "Aucune année active"}</p>
        <p>Valable jusqu’au : Clôture de l'année active</p>
        {plans.length > 0 && checked.length > 0 && (
          <div className="grid min-w-0 rounded border text-sm" data-testid="support-recap">
            {plans.map((plan) => (
              <div key={plan.pupil.id} className="grid min-w-0 grid-cols-2 gap-x-2 border-b px-3 py-2 sm:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]">
                <span className="col-span-2 break-words font-bold sm:col-span-1">{pupilName(plan.pupil)}</span>
                <span className="min-w-0"><span className="block text-xs text-slate-500">Réduction</span>{money(fromMoneyMinor(plan.lines.reduce((s, l) => s + toMoneyMinor(l.amount), 0)))}</span>
                <span className="min-w-0"><span className="block text-xs text-slate-500">Encaissé</span>{money(fromMoneyMinor(plan.lines.reduce((s, l) => s + toMoneyMinor(l.paid), 0)))}</span>
                <span className="min-w-0"><span className="block text-xs text-slate-500">Reste à payer</span>{money(fromMoneyMinor(plan.lines.reduce((s, l) => s + toMoneyMinor(l.remaining), 0)))}</span>
              </div>
            ))}
            {plans.length > 1 && (
              <div className="grid min-w-0 grid-cols-2 gap-x-2 bg-slate-50 px-3 py-2 font-bold sm:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]">
                <span className="col-span-2 sm:col-span-1">Total ({plans.length} élèves)</span>
                <span className="min-w-0"><span className="block text-xs font-normal text-slate-500">Réduction</span>{money(fromMoneyMinor(totals.amount))}</span>
                <span className="min-w-0"><span className="block text-xs font-normal text-slate-500">Encaissé</span>{money(fromMoneyMinor(totals.paid))}</span>
                <span className="min-w-0"><span className="block text-xs font-normal text-slate-500">Reste à payer</span>{money(fromMoneyMinor(totals.remaining))}</span>
              </div>
            )}
          </div>
        )}
      </section>
      <div className="grid gap-1">
        <button type="button" className="primary-button w-full" aria-busy={busy} disabled={busy || !!missing} onClick={() => void confirm()}>
          <ButtonLoading busy={busy} label="Enregistrement de la prise en charge…" shortLabel="Enregistrement…">{"Confirmer la prise en charge"}</ButtonLoading>
        </button>
        {missing && <Notice tone="error" role="status" aria-live="polite" data-testid="support-missing">{missing}</Notice>}
      </div>
      <button type="button" className="secondary-button" disabled={busy} onClick={reset}>
        Réinitialiser le formulaire
      </button>
    </div>
  );
}
