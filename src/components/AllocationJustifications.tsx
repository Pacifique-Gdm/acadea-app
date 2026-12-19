import { useEffect, useState, useSyncExternalStore } from "react";
import { readStaffChildrenRefresh, subscribeStaffChildrenRefresh } from "../services/staffChildren";
import { formatCurrencyMoney } from "../utils/currency";
import { ErrorNotice } from "./ui/ErrorNotice";
import { LoadingSkeleton } from "./ui";
import { loadErrorMessage } from "../utils/refreshErrors";
import { Notice } from "./ui/Notice";

/** Lot « 3 étapes » : justifications des écritures (motif écrit, photo, preuve Acadéa), consultables plus tard.
 * Montrées à l'Administrateur de l'école et au Super administrateur ; le serveur vérifie le rôle et signe les photos (10 minutes). */
export type AllocationJustification = {
  id: string; decidedAt: string | null; decision: "accepted" | "rejected"; kind: "declaration" | "proof";
  reason: string | null; refusal: string | null; nature: string; amount: number | null; currency: "USD" | "CDF" | null;
  receiptNumber: string | null; entryDate: string | null; actorName: string; hasPhoto: boolean; photoUrl: string | null;
};
export type AllocationJustificationsResult = { rows: AllocationJustification[]; truncated: boolean; photoUrlMinutes: number };

export function parseJustifications(value: unknown): AllocationJustificationsResult {
  const data = value as Partial<AllocationJustificationsResult> | null;
  if (!data || !Array.isArray(data.rows) || typeof data.truncated !== "boolean") throw new Error("Justifications incomplètes.");
  return { rows: data.rows, truncated: data.truncated, photoUrlMinutes: Number(data.photoUrlMinutes) || 10 };
}

const day = (value: string | null) => (value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleDateString("fr-FR") : "date inconnue");

export function AllocationJustifications({ load, refreshToken = 0 }: { load: () => Promise<AllocationJustificationsResult>; refreshToken?: number }) {
  const [result, setResult] = useState<AllocationJustificationsResult | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function refresh() {
    setBusy(true); setError("");
    try { setResult(await load()); } catch (cause) { setError(loadErrorMessage(cause)); } finally { setBusy(false); }
  }
  // Petit lot 1.53.4 : la liste est lue dès l'ouverture de l'écran ; sans AUCUNE photo de justification, rien n'est affiché
  // (ni le bloc, ni la phrase sur le lien des photos, ni le bouton). Chaque ouverture du bloc redemande des liens neufs.
  // Petit lot « Boutons Actualiser » : plus de bouton « Actualiser la liste » ; la flèche ronde de l'en-tête relit la liste
  // (signal de l'en-tête de l'école, ou refreshToken donné par le portail Coordination).
  const headerRefresh = useSyncExternalStore(subscribeStaffChildrenRefresh, readStaffChildrenRefresh, readStaffChildrenRefresh);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void refresh(); }, [headerRefresh, refreshToken]);
  if (!result || !result.rows.some((row) => row.hasPhoto)) return null;
  return <details className="text-sm" data-justifications onToggle={(event) => { if ((event.target as HTMLDetailsElement).open && !busy) void refresh(); }}>
    <summary className="cursor-pointer">Voir les justifications</summary>
    <div className="mt-2 grid gap-2 text-left">
      {busy && <LoadingSkeleton label="Chargement des justifications…" shape="rows" count={3} />}
      <ErrorNotice error={error} onRetry={refresh} load="Les justifications n'ont pas pu être chargées" />
      {result && !result.rows.length && <p>Aucune justification enregistrée pour cette année.</p>}
      {result?.rows.map((row) => <article key={row.id} className="grid gap-1 rounded border p-2" data-justification>
        <p className="font-semibold">{row.nature}{row.receiptNumber ? ` · reçu ${row.receiptNumber}` : ""} · {day(row.entryDate)}{row.amount !== null && row.currency ? ` · ${formatCurrencyMoney(row.amount, row.currency)}` : ""}</p>
        <p>{row.decision === "accepted" ? (row.kind === "declaration" ? "Justifiée par un motif écrit" : "Justifiée par une preuve Acadéa") : "Justification refusée"} — {row.actorName}, le {day(row.decidedAt)}.</p>
        {row.reason && <p>Motif : «&nbsp;{row.reason}&nbsp;»</p>}
        {row.refusal && <Notice tone="wait">Raison du refus : {row.refusal}</Notice>}
        {row.photoUrl ? <a className="secondary-button justify-self-start" href={row.photoUrl} target="_blank" rel="noopener noreferrer" data-justification-photo>Voir la photo</a>
          : row.hasPhoto ? <p>Photo jointe, momentanément indisponible : actualisez.</p> : null}
      </article>)}
      {result && <p className="text-xs text-slate-600">Le lien de chaque photo est valable {result.photoUrlMinutes} minutes ; rouvrez la liste pour en obtenir un nouveau.{result.truncated ? " Seules les 200 plus récentes sont affichées." : ""}</p>}
    </div>
  </details>;
}
