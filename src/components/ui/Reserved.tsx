import type { ReactNode } from "react";

/** Texte d'un bouton ou d'un titre dont le nombre arrive après coup (Pacifique, 25/12/2026) : la place du plus long texte
 * attendu (`longest`, par exemple « Placer (000) ») est gardée dès le premier affichage. La réserve est dessinée par
 * styles.css (« .reserved »), invisible, jamais lue ni copiée ; un texte plus long que prévu reste entier. */
export function Reserved({ longest, children, className = "" }: { longest: string; children: ReactNode; className?: string }) {
  return <span className={`reserved ${className}`.trim()} data-longest={longest}><span>{children}</span></span>;
}
