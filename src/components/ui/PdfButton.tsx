import { Download } from "lucide-react";
import type { ButtonHTMLAttributes } from "react";
import { ButtonLoading } from "./ButtonLoading";

/** Le seul bouton « PDF » d'Acadéa (décision de Pacifique, 29/12/2026) : petite icône de téléchargement et mot « PDF »,
 * jamais « Télécharger ». L'aperçu du PDF (utils/pdf.ts, écrit en texte HTML) suit le même dessin.
 * « data-pdf-a-droite » : au téléphone, dans une barre qui défile, il reste visible à droite (buttonBarScroll.ts), sauf en icône seule.
 * « iconOnly » : seulement les filtres d'« Élèves » et la fiche d'élève de Contrôle, faute de place (le mot reste écrit au téléphone). */
type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & { busy?: boolean; busyLabel?: string; iconOnly?: boolean };

export function PdfButton({ busy = false, busyLabel = "Génération du PDF…", iconOnly = false, className = "pdf-export-button", type = "button", title = iconOnly ? "PDF" : undefined, "aria-label": name = iconOnly ? "PDF" : undefined, disabled, ...rest }: Props) {
  return <button disabled={disabled || busy} data-pdf-a-droite={iconOnly ? undefined : ""} className={className} type={type} title={title} aria-label={busy ? undefined : name} {...rest}>
    <Download className="h-4 w-4 shrink-0" aria-hidden="true" /> <ButtonLoading busy={busy} label={busyLabel} shortLabel="PDF…">{iconOnly ? <span className="pdf-word">PDF</span> : "PDF"}</ButtonLoading>
  </button>;
}
