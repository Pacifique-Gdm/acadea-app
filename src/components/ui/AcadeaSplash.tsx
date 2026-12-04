import type { CSSProperties } from "react";

/** Esthétique, point 2 : écran de chargement d'Acadéa. Double anneau qui
 * tourne (bleu dehors, vert dedans, sens contraires) autour du rond bleu « A »,
 * « ACADÉA » lettre par lettre (le « É » en vert), puis le slogan en fondu.
 * Le style est dans index.html (même écran avant le chargement du code) ;
 * animations coupées si l'appareil demande de les réduire.
 * Réservé au démarrage et aux grands chargements d'écran : dans les drawers et
 * les cartes, ce sont les silhouettes grises (LoadingSkeleton). */
export const ACADEA_SPLASH_SLOGAN = "La gestion scolaire dans ma poche";
const LETTERS = ["A", "C", "A", "D", "É", "A"];

export function AcadeaSplash({ label = "Chargement d’Acadéa…", fullScreen = true }: { label?: string; fullScreen?: boolean }) {
  return (
    <div data-testid="acadea-splash" className={`acadea-splash${fullScreen ? " acadea-splash--full" : " rounded"}`} role="status" aria-live="polite">
      <div className="acadea-splash__mark" aria-hidden="true">
        <span className="acadea-splash__ring acadea-splash__ring--outer" />
        <span className="acadea-splash__ring acadea-splash__ring--inner" />
        <span className="acadea-splash__core">A</span>
      </div>
      <p className="acadea-splash__name" aria-hidden="true">{LETTERS.map((letter, index) => (
        <span key={index} className={letter === "É" ? "acadea-splash__accent" : undefined} style={{ "--i": index } as CSSProperties}>{letter}</span>
      ))}</p>
      <p className="acadea-splash__slogan">{ACADEA_SPLASH_SLOGAN}</p>
      <span className="acadea-splash__sr">{label}</span>
    </div>
  );
}
