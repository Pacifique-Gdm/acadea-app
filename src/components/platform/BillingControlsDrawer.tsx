import { useState } from "react";
import type { BillingControls } from "../../services/billingControls";
import { userFacingError } from "../../utils/userFacingError";
import { ErrorNotice } from "../ui/ErrorNotice";
import { confirmationMatches } from "../../../api/_lib/confirmationPhrase.js";
import { formatDateAtHour } from "../../utils/roleLabels";
import { ButtonLoading } from "../ui";

type BillingControlsDrawerProps = {
  controls: BillingControls;
  loading: boolean;
  error: string;
  /** Relance la lecture des contrôles (flèche ↻ de l'en-tête). */
  onRetry?: () => void;
  updatedBy?: string;
  onSetValvesUploadsEnabled: (enabled: boolean, updatedBy?: string) => Promise<void>;
};

const suspendConfirmation = "SUSPENDRE LES PIÈCES JOINTES";
const reactivateConfirmation = "RÉACTIVER LES PIÈCES JOINTES";

export function BillingControlsDrawer({
  controls,
  loading,
  error,
  onRetry,
  updatedBy,
  onSetValvesUploadsEnabled,
}: BillingControlsDrawerProps) {
  const [mode, setMode] = useState<"suspend" | "reactivate" | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [feedback, setFeedback] = useState("");
  const [saving, setSaving] = useState(false);
  const expectedConfirmation = mode === "suspend" ? suspendConfirmation : reactivateConfirmation;
  const actionDisabled = !mode || !confirmationMatches(confirmation, expectedConfirmation) || saving || loading;

  async function confirmAction() {
    if (!mode || actionDisabled) return;
    setSaving(true);
    setFeedback("");
    try {
      await onSetValvesUploadsEnabled(mode === "reactivate", updatedBy);
      setFeedback(mode === "reactivate" ? "Les nouvelles pièces jointes Valves sont réactivées." : "Les nouvelles pièces jointes Valves sont suspendues.");
      setMode(null);
      setConfirmation("");
    } catch (saveError) {
      setFeedback(userFacingError(saveError, "Action impossible. Veuillez réessayer."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-4">
      <div className="rounded border border-slate-200 bg-slate-50 p-4">
        <p className="text-sm font-semibold text-slate-600">État actuel</p>
        <p className={`mt-1 text-lg font-bold ${controls.valvesUploadsEnabled ? "text-emerald-700" : "text-red-700"}`}>
          {controls.valvesUploadsEnabled ? "Autorisé" : "Suspendu"}
        </p>
        {controls.updatedAt && <p className="mt-1 text-xs text-slate-500">Dernière mise à jour : {formatDateAtHour(controls.updatedAt)}</p>}
      </div>

      <ErrorNotice error={error} onRetry={onRetry} load="Les réglages de facturation n'ont pas pu être chargés" />
      {feedback && <p className="rounded border border-mint/30 bg-mint/10 p-3 text-sm font-semibold text-mint">{feedback}</p>}

      <div className="grid gap-2">
        {controls.valvesUploadsEnabled ? <button
          type="button"
          className="w-full rounded border border-red-200 bg-red-50 px-4 py-3 text-sm font-bold text-red-700 transition hover:bg-red-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
          disabled={loading || saving}
          onClick={() => {
            setMode("suspend");
            setConfirmation("");
            setFeedback("");
          }}
        >
          Suspendre les pièces jointes
        </button> : <button
          type="button"
          className="w-full rounded border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-700 transition hover:bg-emerald-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
          disabled={loading || saving}
          onClick={() => {
            setMode("reactivate");
            setConfirmation("");
            setFeedback("");
          }}
        >
          Réactiver les pièces jointes
        </button>}
      </div>

      {mode && (
        <div className="grid gap-3 rounded border border-amber-200 bg-amber-50 p-4">
          <p className="text-sm font-semibold text-amber-900">
            Tapez exactement : <span className="font-extrabold">{expectedConfirmation}</span>
          </p>
          <p className="text-sm text-amber-900">{mode === "suspend" ? "Les utilisateurs ne pourront plus ajouter de nouvelles pièces jointes Valves. Les pièces existantes seront conservées." : "Les utilisateurs pourront de nouveau ajouter des pièces jointes Valves."}</p>
          <input
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            className="input bg-white"
            placeholder={expectedConfirmation}
            disabled={saving}
          />
          <button
            type="button"
            className="primary-button justify-center disabled:cursor-not-allowed disabled:opacity-50"
            disabled={actionDisabled}
            onClick={() => void confirmAction()}
          >
            <ButtonLoading busy={saving} label="Enregistrement du changement…" shortLabel="Enregistrement…">{mode === "suspend" ? "Confirmer la suspension" : "Confirmer la réactivation"}</ButtonLoading>
          </button>
        </div>
      )}
    </div>
  );
}
