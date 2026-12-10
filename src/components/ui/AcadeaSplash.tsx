import { useLayoutEffect, useRef, useState } from "react";
import { readLoadingPhrase } from "../../utils/loadingPhrase";
import { ACADEA_SPLASH_A_SVG } from "./acadeaWordmark";

/** Écran de chargement d'Acadéa (demande de Pacifique, 8/12/2026) : la boule et ses deux anneaux (bleu dehors, or dedans,
 * sens contraires), le premier « A » du logo officiel au centre, en vraies couleurs en clair comme en sombre, et une
 * petite phrase en fondu doux qui dit ce qui va s'afficher (utils/loadingPhrase.ts).
 * Le style est dans index.html (même écran avant le chargement du code) ;
 * animations coupées si l'appareil demande de les réduire.
 * Réservé au démarrage et aux grands chargements d'écran : dans les drawers et
 * les cartes, ce sont les silhouettes grises (LoadingSkeleton). */

/** Heure de départ des animations de l'écran de chargement déjà affiché (celui d'index.html ou un autre), s'il y en a un. */
function shownSplashStart() {
  if (typeof document === "undefined") return null;
  const ring = document.querySelector(".acadea-splash__ring--outer");
  return ring?.getAnimations?.()[0]?.startTime ?? null;
}

export function AcadeaSplash({ label = readLoadingPhrase(), fullScreen = true }: { label?: string; fullScreen?: boolean }) {
  // Cet écran remplace souvent le même, déjà affiché : ses animations continuent au même point, sans repartir de zéro.
  // Aucun minuteur ni attente : l'écran disparaît dès que l'application est prête.
  const splash = useRef<HTMLDivElement>(null);
  const [start] = useState(shownSplashStart);
  useLayoutEffect(() => {
    if (start === null) return;
    for (const animation of splash.current?.getAnimations?.({ subtree: true }) ?? []) animation.startTime = start;
  }, [start]);

  return (
    <div ref={splash} data-testid="acadea-splash" className={`acadea-splash${fullScreen ? " acadea-splash--full" : " rounded"}`} role="status" aria-live="polite">
      <div className="acadea-splash__mark" aria-hidden="true">
        <span className="acadea-splash__ring acadea-splash__ring--outer" />
        <span className="acadea-splash__ring acadea-splash__ring--inner" />
        <span className="acadea-splash__core" dangerouslySetInnerHTML={{ __html: ACADEA_SPLASH_A_SVG }} />
      </div>
      <p className="acadea-splash__phrase">{label}</p>
    </div>
  );
}
