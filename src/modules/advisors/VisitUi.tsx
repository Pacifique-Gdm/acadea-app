// 15/12/2026 : petites pièces communes des fiches de visite et des notes de suivi (maquette acceptée par Pacifique).
// Boutons toujours en deux parts égales, texte aligné à gauche, rien ne déborde à 320 px.
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { Trash2, TriangleAlert, type LucideIcon } from "lucide-react";
import { ErrorNotice } from "../../components/ui";
import { VISIT_TONE_CLASS, type VisitTone } from "./visitDisplay";
import { ButtonLoading } from "../../components/ui";
import { useBackLevel } from "../../components/ui/drawerLevel";
import { ButtonBar } from "../../components/ui/ButtonBar";

export const visitCard = "grid min-w-0 content-start gap-2 rounded border border-slate-200 bg-white p-3 shadow-sm";
export const visitArticle = "flex h-full min-w-0 flex-col items-stretch gap-2 rounded border border-slate-200 bg-white p-3 text-left shadow-sm";

export const Pill = ({ tone, children }: { tone: VisitTone; children: ReactNode }) =>
  <span className={`self-start justify-self-start rounded-full px-2.5 py-1 text-xs font-bold ${VISIT_TONE_CLASS[tone]}`} data-visit-pill={tone}>{children}</span>;

/** Deux boutons côte à côte, en parts égales. */
export const TwoButtons = ({ children, bottom = false }: { children: ReactNode; bottom?: boolean }) =>
  <ButtonBar className={`grid auto-cols-fr grid-flow-col gap-2 ${bottom ? "mt-auto" : ""}`} data-two-buttons>{children}</ButtonBar>;

export function VisitButton({ primary = false, danger = false, icon: Icon, children, onClick, disabled = false, type = "button", className = "" }: {
  primary?: boolean; danger?: boolean; icon?: LucideIcon; children: ReactNode; onClick?: () => void; disabled?: boolean; type?: "button" | "submit"; className?: string;
}) {
  const look = danger
    ? `inline-flex w-full min-w-0 items-center justify-center gap-2 rounded px-2 py-2 text-sm font-semibold disabled:opacity-50 ${primary ? "bg-red-700 text-white hover:bg-red-800" : "border border-red-200 bg-white text-red-700 hover:bg-red-50"}`
    : `${primary ? "primary-button" : "secondary-button"} w-full min-w-0 justify-center px-2 disabled:opacity-50`;
  return <button type={type} className={`${look} ${className}`} onClick={onClick} disabled={disabled}>{Icon && <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />}<span className="min-w-0 truncate">{children}</span></button>;
}

/** Titre de page avec, à droite, la croix (écran du Conseiller). */
export const PageTitle = ({ title, children }: { title: string; children?: ReactNode }) =>
  <div className="flex min-w-0 items-center justify-between gap-3"><h1 className="min-w-0 break-words text-2xl font-bold text-ink">{title}</h1>{children}</div>;

/** Question avant de supprimer (images A4 et D2 de la maquette). */
export function DeleteQuestion({ title, summary, warning, busy, error, onCancel, onConfirm }: {
  title: string; summary: string; warning: string; busy: boolean; error: unknown; onCancel: () => void; onConfirm: () => void;
}) {
  // Retour du téléphone et croix du tiroir : ferment cette question seule, comme « Annuler ».
  const cancel = useBackLevel(true, () => { if (!busy) onCancel(); });
  const dialog = <div className="fixed inset-0 z-[80] flex items-center justify-center bg-ink/40 p-4" data-delete-question>
    <div role="alertdialog" aria-modal="true" aria-label={title} className="grid w-full min-w-0 max-w-md gap-3 rounded bg-white p-4 text-left shadow-2xl">
      <p className="break-words text-lg font-bold text-ink">{title}</p>
      <p className="break-words text-sm text-slate-700">{summary}</p>
      <div className="flex min-w-0 gap-2 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800"><TriangleAlert className="h-5 w-5 shrink-0" aria-hidden="true" /><p className="min-w-0 break-words">{warning}</p></div>
      <ErrorNotice error={error} />
      <TwoButtons>
        <VisitButton onClick={cancel} disabled={busy}>Annuler</VisitButton>
        <VisitButton primary danger icon={Trash2} onClick={onConfirm} disabled={busy}><ButtonLoading busy={busy} label="Suppression de la fiche…" shortLabel="Suppression…">{"Supprimer"}</ButtonLoading></VisitButton>
      </TwoButtons>
    </div>
  </div>;
  return typeof document === "undefined" ? dialog : createPortal(dialog, document.body);
}
