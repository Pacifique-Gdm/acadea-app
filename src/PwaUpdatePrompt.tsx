import { useState, useSyncExternalStore } from "react";
import { appVersion } from "./components/ui/AppVersion";
import { phoneBack } from "./components/ui/phoneBack";
import { hasTypedText } from "./components/ui/typedFields";
import { preparePwaUpdate, versionCheck } from "./pwa";
import { persistenceStatus } from "./services/persistenceStatus";
import { hasWriteInProgress } from "./services/serverRequest";
import type { VersionState } from "./utils/versionCheck";
import { ButtonLoading } from "./components/ui";
import { ButtonBar } from "./components/ui/ButtonBar";

export const VERSION_NOTICES = Object.freeze({
  outdated: "Nouvelle version d'Acadéa disponible.",
  unverifiable: `Cet appareil ne peut pas vérifier sa version : impossible de joindre Acadéa. La version ouverte (${appVersion}) est peut-être ancienne. Essayez un autre réseau (Wi-Fi ou autre opérateur).`,
  stillUnverifiable: "Toujours impossible de joindre Acadéa depuis cet appareil. Essayez un autre réseau (Wi-Fi ou autre opérateur).",
  failed: "La nouvelle version n'a pas pu être téléchargée. Vous gardez la version actuelle. Essayez un autre réseau, puis recommencez.",
  ready: "La nouvelle version est prête. Terminez votre saisie, puis mettez à jour.",
  saving: "Un enregistrement est en cours. Attendez la fin, puis mettez à jour.",
});

type Feedback = "" | "stillUnverifiable" | "failed" | "ready" | "saving";

export function VersionNotice({ status, feedback, busy, onLater, onAct }: {
  status: "outdated" | "unverifiable";
  feedback: Feedback;
  busy: boolean;
  onLater: () => void;
  onAct: () => void;
}) {
  const outdated = status === "outdated";
  return (
    <div role="status" aria-live="polite" data-version-notice={status} className="fixed inset-x-3 bottom-4 z-[90] mx-auto max-w-xl rounded border border-blue-100 bg-white p-4 shadow-2xl sm:bottom-6">
      <div className="grid min-w-0 gap-3">
        <p className="min-w-0 break-words text-sm font-semibold text-ink">{VERSION_NOTICES[feedback || status]}</p>
        {/* 14/12/2026 (demande de Pacifique) : deux boutons de même largeur, sur toute la largeur du bandeau. */}
        <ButtonBar className="grid min-w-0 grid-cols-2 gap-2">
          <button type="button" onClick={onLater} disabled={busy} className="secondary-button justify-center disabled:opacity-50">
            {outdated ? "Plus tard" : "Masquer"}
          </button>
          <button type="button" onClick={onAct} disabled={busy} className="primary-button justify-center disabled:opacity-50">
            <ButtonLoading busy={busy} label={outdated ? "Téléchargement de la mise à jour…" : "Vérification de la version…"} shortLabel={outdated ? "Téléchargement…" : "Vérification…"}>{outdated ? "Mettre à jour" : "Vérifier"}</ButtonLoading>
          </button>
        </ButtonBar>
      </div>
    </div>
  );
}

export default function PwaUpdatePrompt() {
  const state = useSyncExternalStore(versionCheck.subscribe, versionCheck.getState);
  const [hidden, setHidden] = useState<VersionState | null>(null);
  const [busy, setBusy] = useState(false);
  const [lastFeedback, setLastFeedback] = useState<{ status: VersionState["status"]; text: Feedback }>({ status: "unknown", text: "" });
  const [reload, setReload] = useState<(() => void) | null>(null);

  if ((state.status !== "outdated" && state.status !== "unverifiable") || (hidden === state && !busy)) return null;
  const status = state.status;
  // Une remarque ne vaut que pour le message sous lequel elle a été donnée.
  const feedback = lastFeedback.status === status ? lastFeedback.text : "";
  const setFeedback = (text: Feedback) => setLastFeedback({ status, text });

  /** Recharge seulement si rien ne part en route, et après « Abandonner la saisie ? » si du texte est tapé. */
  function reloadSafely(activate: () => void) {
    if (hasWriteInProgress() || persistenceStatus.getSnapshot().pending) { setFeedback("saving"); return; }
    setFeedback("ready");
    phoneBack.requestClose({ losesInput: () => hasTypedText(document.body), close: activate });
  }

  async function act() {
    setFeedback("");
    if (status === "outdated" && reload) { reloadSafely(reload); return; }
    setBusy(true);
    try {
      if (status === "outdated") {
        const activate = await preparePwaUpdate();
        setReload(() => activate);
        reloadSafely(activate);
      } else {
        await versionCheck.check();
        if (versionCheck.getState().status === "unverifiable") setFeedback("stillUnverifiable");
      }
    } catch (error) {
      console.warn("Nouvelle version d'Acadéa non reçue, version actuelle gardée.", error);
      setFeedback("failed");
    } finally {
      setBusy(false);
    }
  }

  return <VersionNotice status={status} feedback={feedback} busy={busy}
    onLater={() => { setHidden(state); setFeedback(""); }} onAct={() => void act()} />;
}
