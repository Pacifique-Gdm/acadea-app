import { ACADEA_A_SVG, ACADEA_SLOGAN, ACADEA_SPLASH_TAGLINE_SVG, ACADEA_WORDMARK_SVG } from "./acadeaWordmark";

/** Écran de chargement d'Acadéa, aux couleurs du logo officiel (validé par Pacifique le 7/12/2026). Double anneau qui
 * tourne (bleu dehors, or dedans, sens contraires) autour du rond bleu « A », le mot du logo lettre par lettre.
 * En mode sombre, le même logo en bleu éclairci, sans fond. Le slogan, dessous, reste fixe et dépasse la largeur du mot.
 * Le style est dans index.html (même écran avant le chargement du code) ;
 * animations coupées si l'appareil demande de les réduire.
 * Réservé au démarrage et aux grands chargements d'écran : dans les drawers et
 * les cartes, ce sont les silhouettes grises (LoadingSkeleton). */

export function AcadeaSplash({ label = "Chargement d’Acadéa…", fullScreen = true }: { label?: string; fullScreen?: boolean }) {
  return (
    <div data-testid="acadea-splash" className={`acadea-splash${fullScreen ? " acadea-splash--full" : " rounded"}`} role="status" aria-live="polite">
      <div className="acadea-splash__mark" aria-hidden="true">
        <span className="acadea-splash__ring acadea-splash__ring--outer" />
        <span className="acadea-splash__ring acadea-splash__ring--inner" />
        <span className="acadea-splash__core" dangerouslySetInnerHTML={{ __html: ACADEA_A_SVG }} />
      </div>
      <div className="acadea-splash__name" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ACADEA_WORDMARK_SVG }} />
      <div className="acadea-splash__line" dangerouslySetInnerHTML={{ __html: ACADEA_SPLASH_TAGLINE_SVG }} />
      {/* Lu par les lecteurs d'écran ; le dessin ci-dessus est ce que l'on voit. */}
      <p className="acadea-splash__slogan">{ACADEA_SLOGAN}</p>
      <span className="acadea-splash__sr">{label}</span>
    </div>
  );
}
