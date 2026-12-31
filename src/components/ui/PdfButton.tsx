import { Download } from "lucide-react";
import type { ButtonHTMLAttributes } from "react";
import { ButtonLoading } from "./ButtonLoading";

/** Le seul bouton « PDF » d'Acadéa (décision de Pacifique, 29/12/2026) : petite icône de téléchargement et mot « PDF »,
 * jamais « Télécharger ». L'aperçu du PDF (utils/pdf.ts, écrit en texte HTML) suit le même dessin.
 * Dans une barre qui défile, il défile avec les autres boutons, jamais fixé à droite (Pacifique, 30/12/2026).
 * « iconOnly » : seulement la fiche d'élève, à côté de sa croix (30/12/2026 : les filtres d'« Élèves » écrivent « PDF »). */
type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & { busy?: boolean; busyLabel?: string; iconOnly?: boolean };

export function PdfButton({ busy = false, busyLabel = "Génération du PDF…", iconOnly = false, className = "pdf-export-button", type = "button", title = iconOnly ? "PDF" : undefined, "aria-label": name = iconOnly ? "PDF" : undefined, disabled, ...rest }: Props) {
  return <button disabled={disabled || busy} className={className} type={type} title={title} aria-label={busy ? undefined : name} {...rest}>
    <Download className="h-4 w-4 shrink-0" aria-hidden="true" /> <ButtonLoading busy={busy} label={busyLabel} shortLabel="PDF…">{iconOnly ? null : "PDF"}</ButtonLoading>
  </button>;
}
