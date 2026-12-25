import { createElement, useLayoutEffect, useRef, type HTMLAttributes } from "react";
import { usePhone } from "../../hooks/useSmallPhone";
import { followBar } from "./buttonBarScroll";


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

export function ButtonBar({ as = "div", phoneOnly = false, children, ...rest }: Props) {
  const ref = useRef<HTMLElement>(null);
  const phone = usePhone();
  const plain = phoneOnly && !phone;

  useLayoutEffect(() => {
    const bar = ref.current;
    if (!bar || !phone) return undefined;
    return followBar(bar);
  }, [phone, plain]);

  if (plain) return <>{children}</>;
  return createElement(as, { ...rest, ref, "data-button-bar": "" }, children);
}
