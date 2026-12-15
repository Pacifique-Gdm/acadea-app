import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { reloadFailures, useLoadFailures } from "../ui/loadFailures";

/**
 * Flèche ronde ↻ de l'en-tête, seul moyen de réessayer un chargement. Point rouge : des données de la page n'ont pas
 * pu être chargées ; un appui relance alors tout ce qui a échoué, et seulement cela. Sans échec : actualisation habituelle.
 */
export function RefreshArrow({ onRefresh, refreshing = false, className = "", iconClassName = "h-5 w-5" }: {
  onRefresh: () => unknown;
  refreshing?: boolean;
  className?: string;
  iconClassName?: string;
}) {
  const { failed, reloading } = useLoadFailures();
  const [pressed, setPressed] = useState(false);
  const turning = refreshing || reloading || pressed;

  async function press() {
    if (turning) return;
    setPressed(true);
    try {
      if (!(await reloadFailures())) await onRefresh();
    } finally {
      setPressed(false);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void press()}
      disabled={turning}
      className={`relative inline-flex items-center justify-center text-slate-500 transition hover:text-ink disabled:cursor-not-allowed disabled:opacity-50 ${className}`.trim()}
      title="Actualiser"
      aria-label={failed && !turning ? "Actualiser : des données n'ont pas pu être chargées" : "Actualiser"}
    >
      <RefreshCw aria-hidden="true" className={`${iconClassName} ${turning ? "animate-spin" : ""}`.trim()} />
      {turning && <span className="sr-only">Actualisation en cours</span>}
      {failed && !turning && <span data-testid="refresh-failed-dot" className="absolute right-1 top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-red-600 dark:border-slate-900" />}
    </button>
  );
}
