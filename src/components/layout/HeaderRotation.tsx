// Lot Accueil (5/12/2026, décision de Pacifique) : informations de l'en-tête compact en ALTERNANCE, à côté du logo.
// 1. « Bonjour, [Prénom NOM] » · rôle ; 2. école (ou Coordination) · devise ; 3. adresse seule ; 4. téléphone(s) seuls.
// - chaque information reste 10 secondes, puis fondu croisé très doux d'environ 1 seconde (7/12/2026) ;
// - l'alternance s'arrête quand la souris est posée dessus ;
// - appareil réglé sur « moins d'animations » : les informations changent quand même, d'un coup, sans fondu (styles.css) ;
// - une information absente est sautée, jamais affichée vide ;
// - hauteur fixe (deux lignes réservées) : l'en-tête ne bouge pas d'un pixel ;
// - chaque information tient sur UNE ligne, terminée par « … » si elle est trop longue, adresse comprise
//   (11/12/2026, Pacifique : plus d'adresse sur 2 lignes ni de téléphone sur une 3e ligne) ;
// - lecteurs d'écran : tout le texte est lu une fois, sans annoncer chaque changement (aria-live off) ;
// - texte coupé par « … » : le texte complet s'affiche au survol (petit lot n° 2, 22/12/2026).
import { useEffect, useState } from "react";

export type HeaderRotationItem = { primary?: string | null; secondary?: string | null };

export const HEADER_ROTATION_DELAY_MS = 10_000;

/** Garde seulement les informations présentes ; une ligne seule devient la ligne principale. */
export function visibleHeaderRotationItems(items: HeaderRotationItem[]) {
  return items
    .map(({ primary, secondary }) => ({ primary: primary?.trim() || "", secondary: secondary?.trim() || "" }))
    .filter(({ primary, secondary }) => primary || secondary)
    .map(({ primary, secondary }) => (primary ? { primary, secondary } : { primary: secondary, secondary: "" }));
}

/** Passe à l'information suivante toutes les 10 secondes. Rend la fonction qui arrête la minuterie ; une seule information : aucune minuterie. */
export function startHeaderRotation(count: number, onNext: () => void) {
  if (count < 2) return undefined;
  const timer = globalThis.setInterval(onNext, HEADER_ROTATION_DELAY_MS);
  return () => globalThis.clearInterval(timer);
}

export function HeaderRotation({ items, primaryClassName = "text-sm lg:text-base" }: { items: HeaderRotationItem[]; primaryClassName?: string }) {
  const visible = visibleHeaderRotationItems(items);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const count = visible.length;
  const current = count ? index % count : 0;
  useEffect(() => {
    if (paused) return undefined;
    return startHeaderRotation(count, () => setIndex((value) => (value + 1) % count));
  }, [paused, count]);
  const spoken = visible.map(({ primary, secondary }) => (secondary ? `${primary} · ${secondary}` : primary)).join(". ");
  return (
    <div className="relative h-9 min-w-0 flex-1" data-header-rotation data-header-rotation-count={count}
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <p className="sr-only" aria-live="off">{spoken}</p>
      {visible.map(({ primary, secondary }, position) => (
        <div key={`${position}-${primary}`} aria-hidden="true" title={secondary ? `${primary} · ${secondary}` : primary} data-header-info={position + 1} data-header-info-current={position === current ? "true" : "false"}
          className={`header-rotation-item absolute inset-0 flex min-w-0 flex-col justify-center ${position === current ? "opacity-100" : "pointer-events-none opacity-0"}`}>
          <p className={`truncate font-bold leading-5 text-ink ${primaryClassName}`}>{primary}</p>
          {secondary ? <p className="truncate text-xs leading-4 text-slate-500">{secondary}</p> : null}
        </div>
      ))}
    </div>
  );
}
