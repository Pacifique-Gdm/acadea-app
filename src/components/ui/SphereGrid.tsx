// Cartes de l'Accueil, pour tous les rôles : plates depuis le 8/12/2026 (demande de Pacifique), comme l'onglet Élèves.
// - 3 par ligne sur ordinateur, une par ligne sur téléphone : le nom en gris, le chiffre sombre, sans couleur (styles.css) ;
// - petit texte : dans la carte sur ordinateur, en liste sous les cartes sur téléphone (un seul des deux est affiché et lu) ;
// - chiffre pas encore arrivé (value absent) : le dernier chiffre connu (sphereMemory), sinon un trait gris, jamais un faux 0.
// - icône (10/12/2026, Accueil de l'école) : petit carré gris clair devant le nom, comme les outils du Menu ;
//   dès qu'une carte a une icône, les cartes restent 3 par ligne sur téléphone aussi (styles.css, « sphere-block--icones »).
import type { LucideIcon } from "lucide-react";
import { formatCount } from "../../utils/numberFormat";
import type { SphereTone } from "../../utils/sphereTones";
import { rememberedSphereValue } from "./sphereMemory";

export type SphereItem = {
  label: string;
  /** undefined : chiffre en cours de chargement ; « — » : aucun chiffre à afficher. */
  value: number | string | undefined;
  /** Affiché si la lecture a échoué et qu'aucun chiffre n'est connu (« — »). */
  missing?: string;
  /** Ancienne couleur de la sphère : n'est plus affichée. */
  tone: SphereTone;
  /** Mot écrit en petit à côté du chiffre. */
  unit?: string;
  detail?: string;
  onClick?: () => void;
  /** Petite icône devant le nom (affichage seulement). */
  icon?: LucideIcon;
};

/** `memory` : ce que montrent les cartes (compte, école, année, filtre) ; leurs chiffres connus restent affichés pendant une relecture. */
export function SphereGrid({ items: given, memory }: { items: readonly SphereItem[]; memory: string }) {
  const items = given.map((item) => ({ ...item, value: rememberedSphereValue(memory, item.label, item.value) ?? item.missing }));
  const details = items.filter((item) => item.detail && item.value !== undefined);
  const withIcons = items.some((item) => item.icon);
  return (
    <div className={withIcons ? "sphere-block sphere-block--icones" : "sphere-block"} data-testid="sphere-grid">
      <ul className="sphere-grid">
        {items.map((item) => {
          const { label, value, unit, detail, onClick, icon: Icon } = item;
          const waiting = value === undefined;
          const content = <>
            <span className="sphere-label">{Icon && <span className="sphere-icone" aria-hidden="true"><Icon /></span>}<span>{label}</span></span>
            {waiting
              ? <><span className="sphere-wait" data-testid="value-skeleton" aria-hidden="true" /><span className="sr-only">{`Chargement : ${label}…`}</span></>
              : <span className="sphere-value">{typeof value === "number" ? formatCount(value) : value}{unit && <small>{unit}</small>}</span>}
            {detail && !waiting && <span className="sphere-detail">{detail}</span>}
          </>;
          return (
            <li key={label} className="sphere-item" data-waiting={waiting ? "true" : undefined}>
              {onClick ? <button type="button" onClick={onClick} aria-label={`${label} : ouvrir`} className="sphere-content">{content}</button> : <div className="sphere-content">{content}</div>}
            </li>
          );
        })}
      </ul>
      {details.length > 0 && <ul className="sphere-notes">{details.map((item) => (
        <li key={item.label}><b>{item.label}</b> : {item.detail}</li>
      ))}</ul>}
    </div>
  );
}
