import { createElement, useLayoutEffect, useRef, type HTMLAttributes } from "react";
import { usePhone } from "../../hooks/useSmallPhone";
import { followBar } from "./buttonBarScroll";


/** Rangée de boutons et de filtres (listes, dates, champs) commune à tous les écrans (demande de Pacifique, 24/12/2026).
 *
 * Au téléphone seulement (styles.css, « Barre de boutons ») :
 * - une seule ligne, un texte jamais à la ligne, une seule taille de police (--button-text-size) ;
 * - les boutons se partagent la largeur (50/50 à deux) quand leur texte tient en entier ;
 * - sinon la rangée défile au doigt ; le bouton coupé par le bord montre qu'il y a une suite, sans fondu ni bouton fixé (30/12/2026) ;
 * - la barre reste au début tant qu'on ne la fait pas défiler, et rien n'y bouge quand les données arrivent (Pacifique, 25/12/2026) :
 *   une liste dont le texte change après coup dit la place à garder avec « data-reserve » ; un nombre dans un bouton, avec <Reserved>.
 * Une barre qui défile coupe ce qui dépasse d'elle : une liste ouverte est dessinée dans la page (createPortal, comme
 * MultiSelectDropdown et PaidAmountDropdown) ou par le téléphone (select, date), jamais en « absolute » dans la barre.
 * Tablette et ordinateur : les classes de `className` comptent ; une barre « flex » couvre toute la largeur, et défile si la place manque. */
type Props = HTMLAttributes<HTMLElement> & {
  as?: "div" | "span";
  /** La rangée n'existe qu'au téléphone ; ailleurs les boutons restent directement dans leur parent, comme avant. */
  phoneOnly?: boolean;
};

/** Groupe de boutons dans une barre (onglets, filtres…) : au téléphone il s'efface (styles.css), tous les boutons sont sur la même
 * ligne qui défile ; ailleurs, un simple <div>. Jamais deux barres l'une sous l'autre au téléphone (Pacifique, 25/12/2026). */
export function BarGroup(props: HTMLAttributes<HTMLDivElement>) {
  return <div {...props} data-bar-group="" />;
}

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
