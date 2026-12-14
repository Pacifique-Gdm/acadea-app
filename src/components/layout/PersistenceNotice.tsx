import { useSyncExternalStore } from "react";
import { persistenceStatus } from "../../services/persistenceStatus";
import { Notice } from "../ui/Notice";

export function PersistenceNotice() {
  const state = useSyncExternalStore(persistenceStatus.subscribe, persistenceStatus.getSnapshot);
  if (!state.pending && !state.completed) return null;
  return <Notice tone={state.pending ? "wait" : state.failed ? "error" : "info"} role={state.failed ? "alert" : "status"} aria-live="polite"
    className="fixed bottom-3 right-3 z-[90] w-auto max-w-sm shadow">
    {state.pending ? `Enregistrement en cours (${state.pending})…` : state.failed
      ? "Échec de l’enregistrement. Les modifications affichées ne sont pas toutes confirmées par le serveur. Vérifiez les données avant de réessayer."
      : "Enregistré sur le serveur."}
  </Notice>;
}
