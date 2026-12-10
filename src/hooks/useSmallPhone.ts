// Petit lot 3 (11/12/2026) : « petit téléphone » = moins de 400 px de large (seuil commun aux écrans de ce lot).
import { useEffect, useState } from "react";

export const SMALL_PHONE_QUERY = "(max-width: 399px)";

/** Vrai sur petit téléphone ; faux sur tablette, ordinateur et pendant le rendu côté serveur. */
export function useSmallPhone() {
  const [small, setSmall] = useState(() => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(SMALL_PHONE_QUERY).matches);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return undefined;
    const query = window.matchMedia(SMALL_PHONE_QUERY);
    const update = () => setSmall(query.matches);
    update();
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);
  return small;
}
