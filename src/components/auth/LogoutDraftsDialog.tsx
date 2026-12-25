import { useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { usePhoneBack } from "../ui/phoneBack";
import { listUnsentOfflineOperations } from "../../services/offlineQueue";
import { canOpenOfflineQueue, openOfflineQueue } from "../offline/offlineQueueOpener";
import { DRAFT_MONEY_WARNING, draftLines, draftsHaveRefused, draftsHoldMoney, type UnsentDraft } from "./logoutDraftsSummary";
import { ButtonBar } from "../ui/ButtonBar";

/** P4, lot 1 : texte de l'avertissement (les brouillons ne sont jamais supprimés par la déconnexion). */
export function logoutDraftsMessage(count: number) {
  return `${draftsIntro(count)}. ${draftsFuture(count, false)}`;
}

const draftsIntro = (count: number) => `Vous avez ${count} brouillon${count > 1 ? "s" : ""} non envoyé${count > 1 ? "s" : ""} sur cet appareil`;

function draftsFuture(count: number, someRefused: boolean) {
  const plural = count > 1;
  const stay = `${plural ? "Ils resteront" : "Il restera"} ici, réservé${plural ? "s" : ""} à votre compte`;
  if (someRefused) return `${stay}. Un brouillon refusé ne part pas tout seul : montrez-le à l'Administrateur.`;
  return `${stay}, et ${plural ? "seront envoyés" : "sera envoyé"} à votre prochaine connexion.`;
}

export function LogoutDraftsDialog({ count, drafts = [], onStay, onLogout, onShowDrafts }: {
  count: number; drafts?: readonly UnsentDraft[]; onStay: () => void; onLogout: () => void; onShowDrafts?: () => void;
}) {
  const stayRef = useRef<HTMLButtonElement>(null);
  const lines = draftLines(drafts);
  usePhoneBack(true, onStay);
  useEffect(() => {
    stayRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onStay(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onStay]);
  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/50 p-4">
      <div role="alertdialog" aria-modal="true" aria-labelledby="logout-drafts-title" aria-describedby="logout-drafts-text"
        className="max-h-full w-full max-w-md overflow-y-auto rounded-lg bg-white p-5 shadow-xl">
        <h2 id="logout-drafts-title" className="text-lg font-bold text-slate-900">Brouillons non envoyés</h2>
        <div id="logout-drafts-text" className="mt-3 grid gap-2 text-left text-sm text-slate-700">
          {lines.length ? <>
            <p>{draftsIntro(count)} :</p>
            <ul className="grid gap-1 font-semibold text-slate-900">{lines.map((line) => <li key={line} className="break-words">– {line}</li>)}</ul>
            {draftsHoldMoney(drafts) && <p className="font-bold text-red-700">{DRAFT_MONEY_WARNING}</p>}
            <p>{draftsFuture(count, draftsHaveRefused(drafts))}</p>
          </> : <p>{logoutDraftsMessage(count)}</p>}
        </div>
        {onShowDrafts && <button type="button" onClick={onShowDrafts} className="mt-4 w-full rounded border border-blue-200 bg-blue-50 px-3 py-2.5 text-sm font-bold text-blue-800 hover:bg-blue-100">Voir les brouillons</button>}
        <ButtonBar className="mt-3 grid grid-cols-2 gap-3">
          <button ref={stayRef} type="button" onClick={onStay} className="rounded border border-slate-300 px-3 py-2.5 text-sm font-bold text-slate-800 hover:bg-slate-50">Rester connecté</button>
          <button type="button" onClick={onLogout} className="rounded border border-red-200 bg-red-50 px-3 py-2.5 text-sm font-bold text-red-700 hover:bg-red-100">Me déconnecter</button>
        </ButtonBar>
      </div>
    </div>
  );
}

/** Ouvre l'avertissement au-dessus de tout écran ; `true` = se déconnecter, `false` = rester connecté. */
export async function confirmLogoutWithDrafts(count: number, userId: string): Promise<boolean> {
  if (typeof document === "undefined") return true;
  // Détail illisible : l'avertissement simple (le nombre) reste affiché.
  const drafts = await listUnsentOfflineOperations(userId).catch(() => []);
  return new Promise((resolve) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const close = (answer: boolean) => { root.unmount(); host.remove(); resolve(answer); };
    root.render(<LogoutDraftsDialog count={count} drafts={drafts} onStay={() => close(false)} onLogout={() => close(true)}
      onShowDrafts={canOpenOfflineQueue() ? () => { close(false); openOfflineQueue(); } : undefined} />);
  });
}
