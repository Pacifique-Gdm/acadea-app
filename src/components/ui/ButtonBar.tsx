import { createElement, useLayoutEffect, useRef, type HTMLAttributes } from "react";
import { usePhone } from "../../hooks/useSmallPhone";

/** Rangée de boutons et de filtres (listes, dates, champs) commune à tous les écrans (demande de Pacifique, 24/12/2026).
 *
 * Au téléphone seulement (styles.css, « Barre de boutons ») :
 * - une seule ligne, un texte jamais à la ligne, une seule taille de police (--button-text-size) ;
 * - les boutons se partagent la largeur (50/50 à deux) quand leur texte tient en entier ;
 * - sinon la rangée défile au doigt, avec un fondu au bord où il reste des boutons ;
 * - la barre se place toute seule pour montrer le bouton choisi, l'élément atteint au clavier ou la liste ouverte.
 * Une barre qui défile coupe ce qui dépasse d'elle : une liste ouverte est dessinée dans la page (createPortal, comme
 * MultiSelectDropdown et PaidAmountDropdown) ou par le téléphone (select, date), jamais en « absolute » dans la barre.
 * Tablette et ordinateur : seules les classes de `className` comptent, comme un simple <div>. */
type Props = HTMLAttributes<HTMLElement> & {
  as?: "div" | "span";
  /** La rangée n'existe qu'au téléphone ; ailleurs les boutons restent directement dans leur parent, comme avant. */
  phoneOnly?: boolean;
};

const CHOSEN = '[aria-pressed="true"], [aria-selected="true"], [aria-checked="true"]';

const OPENED = '[aria-expanded="true"]';

export type BarEdges = { left: number; right: number };

/** Côtés où il reste des boutons à voir (« left », « right », « left right » ou rien). */
export function hiddenSides(scrollLeft: number, visibleWidth: number, fullWidth: number) {
  const sides: string[] = [];
  if (scrollLeft > 1) sides.push("left");
  if (scrollLeft + visibleWidth < fullWidth - 1) sides.push("right");
  return sides.join(" ");
}

/** Déplacement à faire pour voir un bouton en entier, hors du fondu ; 0 s'il est déjà visible. */
export function scrollToShow(bar: BarEdges, item: BarEdges, fade: number) {
  if (item.left - fade < bar.left) return item.left - fade - bar.left;
  if (item.right + fade > bar.right) return Math.min(item.right + fade - bar.right, item.left - fade - bar.left);
  return 0;
}

export function ButtonBar({ as = "div", phoneOnly = false, children, ...rest }: Props) {
  const ref = useRef<HTMLElement>(null);
  const phone = usePhone();
  const plain = phoneOnly && !phone;

  useLayoutEffect(() => {
    const bar = ref.current;
    if (!bar || !phone) return undefined;
    const mark = () => {
      const sides = hiddenSides(bar.scrollLeft, bar.clientWidth, bar.scrollWidth);
      if (bar.getAttribute("data-more") !== sides) bar.setAttribute("data-more", sides);
    };
    const show = (item: Element | null) => {
      if (item && bar.scrollWidth > bar.clientWidth + 1) {
        const fade = 2 * parseFloat(getComputedStyle(document.documentElement).fontSize);
        bar.scrollLeft += scrollToShow(bar.getBoundingClientRect(), item.getBoundingClientRect(), fade);
      }
      mark();
    };
    const firstChosen = () => show(bar.querySelector(CHOSEN));
    firstChosen();
    bar.addEventListener("scroll", mark, { passive: true });
    const sizes = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(firstChosen);
    const watchSizes = () => { sizes?.disconnect(); sizes?.observe(bar); for (const child of bar.children) sizes?.observe(child); };
    watchSizes();
    const changes = typeof MutationObserver === "undefined" ? undefined : new MutationObserver((records) => {
      if (records.some((record) => record.type === "childList")) watchSizes();
      const chosen = records.find(({ type, target }) => type === "attributes" && (target as Element).matches(`${CHOSEN}, ${OPENED}`))?.target;
      if (chosen) show(chosen as Element); else mark();
    });
    changes?.observe(bar, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-pressed", "aria-selected", "aria-checked", "aria-expanded"] });
    const focused = (event: FocusEvent) => { if ((event.target as Element).matches(":focus-visible")) show(event.target as Element); };
    bar.addEventListener("focusin", focused);
    return () => { bar.removeEventListener("scroll", mark); bar.removeEventListener("focusin", focused); sizes?.disconnect(); changes?.disconnect(); bar.removeAttribute("data-more"); };
  }, [phone, plain]);

  if (plain) return <>{children}</>;
  return createElement(as, { ...rest, ref, "data-button-bar": "" }, children);
}
