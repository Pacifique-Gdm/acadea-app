// Petit lot 3 (11/12/2026) : « petit téléphone » = moins de 400 px de large (seuil commun aux écrans de ce lot).
import { useEffect, useState } from "react";
import { useLateralLayout } from "../utils/affichageLateral";

export const SMALL_PHONE_QUERY = "(max-width: 399px)";

/** Téléphone, quelle que soit sa taille : même seuil que les styles (moins de 640 px). */
export const PHONE_QUERY = "(max-width: 639px)";

/** Tablette à l'horizontale (1024 à 1279 px, demande de Pacifique du 18/12/2026) : barre du haut compacte, sur une ligne. */
export const TABLET_LANDSCAPE_QUERY = "(min-width: 1024px) and (max-width: 1279.98px)";

/** Vrai sur petit téléphone ; faux sur tablette, ordinateur et pendant le rendu côté serveur. */
export function useSmallPhone() {
  return useScreenMatches(SMALL_PHONE_QUERY);
}

/** Très petit téléphone (moins de 360 px) : deux boutons à 50/50 n'y tiennent pas toujours, ils passent l'un sous l'autre. */
export function useNarrowPhone() {
  return useScreenMatches("(max-width: 359px)");
}

/** Vrai sur téléphone ; faux sur tablette, ordinateur et pendant le rendu côté serveur.
 * Lot 5 (17/12/2026) : faux aussi à l'horizontale dès 600 px (affichage ordinateur, menu latéral). */
export function usePhone() {
  const narrow = useScreenMatches(PHONE_QUERY);
  const lateral = useLateralLayout();
  return narrow && !lateral;
}

/** Boutons et libellés compacts (icône + mot court) : au téléphone ET à l'horizontale (lot 5, 17/12/2026), pour que
 * les filtres d'un écran tiennent sur une ligne (deux au plus) à côté du menu latéral. Ordinateur inchangé. */
export function useCompactControls() {
  const narrow = useScreenMatches(PHONE_QUERY);
  const lateral = useLateralLayout();
  // 18/12/2026 (Pacifique) : aussi sur tablette à l'horizontale (1024 à 1279 px), pour que la barre du haut tienne sur
  // une ligne. Ordinateur (1280 px et plus) inchangé.
  const tablet = useScreenMatches(TABLET_LANDSCAPE_QUERY);
  if (tablet) return true;
  return narrow || lateral;
}

function useScreenMatches(screenQuery: string) {
  const [small, setSmall] = useState(() => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(screenQuery).matches);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return undefined;
    const query = window.matchMedia(screenQuery);
    const update = () => setSmall(query.matches);
    update();
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, [screenQuery]);
  return small;
}
