import { useEffect, type RefObject } from "react";

/**
 * Grille commune des tiroirs (data-form-grid, 2 champs par ligne dès 1024 px) : un champ court resté seul sur sa
 * ligne laisserait un trou à côté. Il prend alors toute la largeur (demande de Pacifique, 9/12/2026).
 * Mise en page seulement : aucun champ, texte ni ordre n'est changé.
 */
export type GridItemKind = "half" | "full";

/** Positions des champs courts seuls sur leur ligne (même règle que la grille : un « full » occupe une ligne entière). */
export function loneHalfIndexes(kinds: GridItemKind[]) {
  const lone: number[] = [];
  let open: number | undefined;
  kinds.forEach((kind, index) => {
    if (kind === "full") { if (open !== undefined) lone.push(open); open = undefined; return; }
    if (open === undefined) open = index; else open = undefined;
  });
  if (open !== undefined) lone.push(open);
  return lone;
}

const isHalf = (element: Element) => element.tagName === "LABEL" && !element.querySelector("textarea") && !element.classList.contains("col-span-full");

/** Marque data-form-alone sur les champs seuls de chaque grille du tiroir ; les éléments cachés ne comptent pas. */
export function markLoneFormFields(root: ParentNode) {
  root.querySelectorAll("[data-form-grid]").forEach((grid) => {
    const visible = [...grid.children].filter((child) => !(child as HTMLElement).hidden && getComputedStyle(child).display !== "none");
    const lone = new Set(loneHalfIndexes(visible.map((child) => (isHalf(child) ? "half" : "full"))));
    visible.forEach((child, index) => {
      if (lone.has(index)) { if (!child.hasAttribute("data-form-alone")) child.setAttribute("data-form-alone", ""); }
      else if (child.hasAttribute("data-form-alone")) child.removeAttribute("data-form-alone");
    });
  });
}

/** Refait le repérage quand des champs apparaissent ou disparaissent (choix d'une liste, par exemple). */
export function useLoneFormFields(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const root = ref.current;
    if (!root || typeof MutationObserver === "undefined") return;
    let frame = 0;
    const run = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => markLoneFormFields(root)); };
    markLoneFormFields(root);
    const observer = new MutationObserver((records) => { if (records.some((record) => record.attributeName !== "data-form-alone")) run(); });
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "class", "style", "data-form-alone"] });
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [ref]);
}
