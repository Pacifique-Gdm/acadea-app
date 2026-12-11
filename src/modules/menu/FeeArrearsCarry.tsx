import { useEffect, useRef, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { confirmationMatches } from "../../../api/_lib/confirmationPhrase.js";
import { carryArrearsPhrase, feeCarriesArrears } from "../../utils/feeArrearsCarry.js";
import { loadFeeArrearsHistory, setFeeArrearsCarryOnServer, type FeeArrearsHistoryEntry } from "../../services/feeTypeMutations";
import { userFacingError } from "../../utils/userFacingError";
import type { FeeType } from "../../types";

// Lot « Arriérés par type de frais » (maquette acceptée par Pacifique, 11/12/2026).

/** Étiquette de la liste des types de frais. Jamais de montant : seulement oui / non. */
export function FeeArrearsTag({ fee }: { fee: Pick<FeeType, "carryArrears"> }) {
  const carry = feeCarriesArrears(fee);
  return <span data-testid="fee-arrears-tag" className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-bold ${carry ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-300 bg-slate-100 text-slate-600"}`}>Arriéré : {carry ? "oui" : "non"}</span>;
}

const dateFr = (iso: string) => { const date = new Date(iso); return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("fr-FR"); };
const yesNo = (value: boolean) => (value ? "Oui" : "Non");

type Props = { fee?: FeeType; feeLabel: string; schoolYearId: string; canEdit: boolean; onChanged: (feeTypeId: string, carryArrears: boolean) => void };

/** Interrupteur sous le champ Montant : sur un frais déjà enregistré seulement (un nouveau frais est à Oui). */
export function FeeArrearsCarrySwitch({ fee, feeLabel, schoolYearId, canEdit, onChanged }: Props) {
  const [entries, setEntries] = useState<FeeArrearsHistoryEntry[] | null>(null);
  const [historyError, setHistoryError] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [triedEarly, setTriedEarly] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const requestRef = useRef<string | null>(null);
  const feeId = fee?.id ?? "";

  useEffect(() => {
    setEntries(null); setHistoryError("");
    if (!feeId) return;
    let active = true;
    loadFeeArrearsHistory(feeId)
      .then((result) => { if (active) setEntries(result.entries); })
      .catch((cause: unknown) => { if (active) setHistoryError(userFacingError(cause, "Historique indisponible.")); });
    return () => { active = false; };
  }, [feeId]);

  if (!fee) {
    return <div className="grid gap-1 rounded border border-slate-200 bg-slate-50 p-3 text-xs text-slate-500" data-testid="fee-arrears-new">
      <span className="text-sm font-semibold text-slate-700">Reporter le reste non payé en arriéré l'année suivante : Oui</span>
      Réglage par défaut d'un nouveau frais. Vous pourrez le changer après l'enregistrement, avec « Modifier ».
    </div>;
  }

  const carry = feeCarriesArrears(fee);
  const next = !carry;
  const phrase = carryArrearsPhrase(next);
  const matches = confirmationMatches(typed, phrase);

  function openDialog() {
    if (!canEdit || saving) return;
    setTyped(""); setTriedEarly(false); setError(""); requestRef.current = null; setDialogOpen(true);
  }
  function closeDialog() {
    if (saving) return;
    setDialogOpen(false); setTyped(""); setTriedEarly(false); setError(""); requestRef.current = null;
  }
  async function confirm(event?: FormEvent) {
    event?.preventDefault();
    if (saving || !fee) return;
    // Décision de Pacifique : le message rouge n'apparaît que si l'on confirme trop tôt.
    if (!matches) { setTriedEarly(true); return; }
    setSaving(true); setError("");
    requestRef.current ??= `fee-arrears-${crypto.randomUUID()}`;
    try {
      const result = await setFeeArrearsCarryOnServer({ schoolYearId, requestId: requestRef.current, feeTypeId: fee.id, carryArrears: next, confirmation: typed });
      onChanged(fee.id, result.carryArrears);
      if (result.entry) { const added = result.entry; setEntries((list) => [added, ...(list ?? [])]); }
      requestRef.current = null; setDialogOpen(false); setTyped(""); setTriedEarly(false);
    } catch (cause) {
      setError(userFacingError(cause, "Changement non confirmé. Réessayez : la même demande ne sera pas comptée deux fois."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-1.5 rounded border border-slate-200 bg-slate-50 p-3" data-testid="fee-arrears-switch">
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 text-sm font-semibold text-slate-700" id="fee-arrears-label">Reporter le reste non payé en arriéré l'année suivante</span>
        <button type="button" role="switch" aria-checked={carry} aria-labelledby="fee-arrears-label" onClick={openDialog} disabled={!canEdit || saving}
          className="inline-flex shrink-0 items-center gap-2 text-sm font-bold text-ink disabled:opacity-60">
          <span className={`relative h-6 w-11 rounded-full transition ${carry ? "bg-emerald-700" : "bg-slate-400"}`}>
            <span className={`absolute top-[3px] h-[18px] w-[18px] rounded-full bg-white transition-all ${carry ? "right-[3px]" : "left-[3px]"}`} />
          </span>
          {yesNo(carry)}
        </button>
      </div>
      <p className="text-xs text-slate-500">S'applique seulement au passage d'année. Les arriérés déjà créés ne changent pas.</p>
      <div className="grid gap-0.5 border-t border-dashed border-slate-200 pt-1.5 text-xs text-slate-500" data-testid="fee-arrears-history">
        <span className="font-semibold">Historique</span>
        {historyError && <span>{historyError}</span>}
        {!historyError && entries === null && <span>Chargement…</span>}
        {entries?.length === 0 && <span>Aucun changement : {yesNo(carry)} depuis la création du frais.</span>}
        {entries?.map((entry, index) => <span key={`${entry.createdAt}-${index}`}>{dateFr(entry.createdAt)} · {yesNo(entry.previous)} → {yesNo(entry.carryArrears)}{entry.actorName ? ` · ${entry.actorName}` : ""}</span>)}
      </div>
      {dialogOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4" role="dialog" aria-modal="true" aria-labelledby="fee-arrears-title">
          <form onSubmit={(event) => void confirm(event)} className="grid w-full max-w-md gap-3 rounded border border-slate-200 bg-white p-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="min-w-0">
                <h2 id="fee-arrears-title" className="break-words text-lg font-bold text-ink">{next ? "Reporter ce frais" : "Ne plus reporter ce frais"}</h2>
                <p className="mt-1 break-words text-sm text-slate-500">{feeLabel || fee.name}</p>
              </div>
              <button onClick={closeDialog} disabled={saving} type="button" className="rounded bg-slate-100 p-2 text-slate-700 disabled:opacity-50" aria-label="Fermer sans changer le report"><X className="h-4 w-4" /></button>
            </div>
            <ul className="grid list-disc gap-1 pl-5 text-sm text-slate-700">
              <li>Au prochain passage d'année, le reste non payé de ce frais {next ? <>sera <b>reporté</b> en arriéré.</> : <>ne sera <b>pas</b> reporté en arriéré.</>}</li>
              <li>Les arriérés déjà créés ne changent pas.</li>
              <li>Ce changement est gardé dans l'historique.</li>
            </ul>
            <p className="rounded border border-amber-200 bg-amber-50 p-3 text-sm font-semibold text-amber-900">Pour confirmer, tapez à la main : {phrase}</p>
            <label className="grid gap-1 text-sm font-semibold text-slate-700">Phrase de confirmation (coller interdit)
              <input value={typed} onChange={(event) => { setTyped(event.target.value); setTriedEarly(false); }} onPaste={(event) => event.preventDefault()} onDrop={(event) => event.preventDefault()}
                autoComplete="off" spellCheck={false} className="input" placeholder={phrase} disabled={saving} data-testid="fee-arrears-phrase" />
            </label>
            {triedEarly && !matches && <p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">Phrase incomplète. Tapez exactement : {phrase}</p>}
            {error && <p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>}
            <div className="grid grid-cols-2 gap-2">
              <button onClick={closeDialog} disabled={saving} type="button" className="secondary-button min-w-0 justify-center disabled:opacity-50">Annuler</button>
              <button type="submit" aria-disabled={!matches || saving} className={`primary-button min-w-0 justify-center ${!matches || saving ? "opacity-50" : ""}`}>{saving ? "Enregistrement…" : "Confirmer"}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
