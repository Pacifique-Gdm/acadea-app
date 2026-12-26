// Liste des départs anticipés (Pacifique, 26/12/2026, D5.5 et D5.6) : élèves de la semaine, ou personnel du jour. Un départ noté à la
// main par erreur peut être retiré (réponse P8) ; un départ vu par le terminal, jamais.
import { useState } from "react";
import { departuresText, type EarlyDeparture } from "../../../api/_lib/earlyDeparture.js";
import { ButtonBar } from "../ui/ButtonBar";
import { ButtonLoading } from "../ui/ButtonLoading";
import { ErrorNotice } from "../ui/ErrorNotice";

export type DepartureItem = { date: string; personId: string; name: string; gender?: string | null; detail: string; departures: readonly EarlyDeparture[] };

export function EarlyDeparturesList({ title, items, onCancel }: { title: string; items: DepartureItem[]; onCancel: (item: DepartureItem) => Promise<void> }) {
  const [asking, setAsking] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  if (!items.length) return null;
  const cancel = async (item: DepartureItem) => {
    setBusy(true); setError(null);
    try { await onCancel(item); setAsking(""); }
    catch (cause) { setError(cause); }
    finally { setBusy(false); }
  };
  return <section className="grid min-w-0 gap-2 rounded border border-slate-200 bg-white p-4 shadow-sm" data-departs-anticipes>
    <h2 className="font-bold text-ink">{`${title} (${items.length})`}</h2>
    <ul className="grid min-w-0 divide-y divide-slate-200">
      {items.map((item) => { const key = `${item.date}-${item.personId}`, open = asking === key; return <li key={key} className="grid min-w-0 gap-2 py-3 text-sm">
        <div className="min-w-0">
          <b className="block break-words text-ink">{item.name}</b>
          <span className="block break-words text-xs font-semibold text-slate-600">{item.detail}</span>
          <span className="block break-words text-xs font-bold text-amber-800">{departuresText(item.departures, item.gender)}</span>
        </div>
        {item.departures.some((departure) => departure.source === "manual") && (open ? <>
          <p className="text-sm text-slate-600">Retirer ce départ noté par erreur ? La présence ne change pas.</p>
          <ErrorNotice error={error} />
          <ButtonBar className="grid min-w-0 grid-cols-2 gap-2">
            <button type="button" className="secondary-button justify-center" disabled={busy} onClick={() => setAsking("")}>Garder</button>
            <button type="button" className="primary-button justify-center" disabled={busy} onClick={() => void cancel(item)}><ButtonLoading busy={busy} label="Retrait…" shortLabel="Retrait…">Retirer</ButtonLoading></button>
          </ButtonBar>
        </> : <button type="button" className="secondary-button justify-center justify-self-start" disabled={busy} onClick={() => { setError(null); setAsking(key); }}>Annuler ce départ</button>)}
      </li>; })}
    </ul>
  </section>;
}
