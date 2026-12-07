// Cartes de l'Accueil en sphères (maquette validée par Pacifique le 7/12/2026), pour tous les rôles.
// - 3 par ligne partout, sans cadre : le nom en haut, le chiffre dans une sphère en relief ;
// - un reflet passe lentement (une fois toutes les 7 secondes), décalé d'une sphère à l'autre ; tout est en CSS (styles.css) ;
// - il s'arrête quand l'onglet est caché ; rien ne bouge si l'appareil demande moins d'animations ;
// - petit texte : sous la sphère sur ordinateur, en liste sous les sphères sur téléphone (un seul des deux est affiché et lu) ;
// - chiffre pas encore arrivé (value absent) : sphère pâle avec un trait, jamais un faux 0.
import { useEffect, useState, type CSSProperties } from "react";
import { formatCount } from "../../utils/numberFormat";
import { SPHERE_TONES, type SphereTone } from "../../utils/sphereTones";

export type SphereItem = {
  label: string;
  /** undefined : chiffre en cours de chargement ; « — » : aucun chiffre à afficher. */
  value: number | string | undefined;
  tone: SphereTone;
  /** Mot écrit en petit sous le chiffre, dans la sphère. */
  unit?: string;
  detail?: string;
  onClick?: () => void;
};

export const SPHERE_REFLECTION_SECONDS = 7;

/** Départ du reflet : décalé de 2,7 secondes d'une sphère à la suivante, dans le cycle de 7 secondes. */
export function sphereReflectionDelay(index: number) {
  return `${-((index * 2.7) % SPHERE_REFLECTION_SECONDS).toFixed(1)}s`;
}

function usePageHidden() {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const update = () => setHidden(document.hidden);
    update();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  return hidden;
}

function sphereStyle(tone: SphereTone, index: number) {
  const [light, base, edge] = SPHERE_TONES[tone];
  return { "--sphere-light": light, "--sphere-base": base, "--sphere-edge": edge, "--sphere-delay": sphereReflectionDelay(index) } as CSSProperties;
}

export function SphereGrid({ items }: { items: readonly SphereItem[] }) {
  const hidden = usePageHidden();
  const details = items.filter((item) => item.detail && item.value !== undefined);
  return (
    <div className="sphere-block" data-testid="sphere-grid" data-paused={hidden ? "true" : "false"}>
      <ul className="sphere-grid">
        {items.map((item, index) => {
          const { label, value, tone, unit, detail, onClick } = item;
          const waiting = value === undefined;
          const content = <>
            <span className="sphere-label"><span>{label}</span></span>
            <span className="sphere-ball"><span className="sphere-face">
              <span className="sphere-reflection" aria-hidden="true" />
              {waiting
                ? <><span className="sphere-wait" data-testid="value-skeleton" aria-hidden="true" /><span className="sr-only">Chargement…</span></>
                : <span className="sphere-value">{typeof value === "number" ? formatCount(value) : value}{unit && <small>{unit}</small>}</span>}
            </span></span>
            {detail && !waiting && <span className="sphere-detail">{detail}</span>}
          </>;
          return (
            <li key={label} className="sphere-item" data-waiting={waiting ? "true" : undefined} style={sphereStyle(tone, index)}>
              {onClick ? <button type="button" onClick={onClick} aria-label={`${label} : ouvrir`} className="sphere-content">{content}</button> : <div className="sphere-content">{content}</div>}
            </li>
          );
        })}
      </ul>
      {details.length > 0 && <ul className="sphere-notes">{details.map((item) => (
        <li key={item.label}><i aria-hidden="true" style={{ backgroundColor: SPHERE_TONES[item.tone][1] }} /><span><b>{item.label}</b> : {item.detail}</span></li>
      ))}</ul>}
    </div>
  );
}
