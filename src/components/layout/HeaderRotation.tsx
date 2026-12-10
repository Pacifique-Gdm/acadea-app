// Lot Accueil (5/12/2026, décision de Pacifique) : informations de l'en-tête compact en ALTERNANCE, à côté du logo.
// 1. « Bonjour, [Prénom NOM] » · rôle ; 2. école (ou Coordination) · devise ; 3. adresse · téléphone.
// - chaque information reste 10 secondes, puis fondu croisé très doux d'environ 1 seconde (7/12/2026) ;
// - l'alternance s'arrête quand la souris est posée dessus ;
// - appareil réglé sur « moins d'animations » : les informations changent quand même, d'un coup, sans fondu (styles.css) ;
// - une information absente est sautée, jamais affichée vide ;
// - hauteur fixe (deux lignes réservées) : l'en-tête ne bouge pas d'un pixel ;
// - texte trop long terminé par « … » (rien ne déborde à 320), sauf l'adresse de l'école (8/12/2026) : trop longue,
//   elle passe sur plusieurs lignes en plus petit, dans la marge de l'en-tête, dont la hauteur ne change pas ;
// - lecteurs d'écran : tout le texte est lu une fois, sans annoncer chaque changement (aria-live off).
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useSmallPhone } from "../../hooks/useSmallPhone";

export type HeaderRotationItem = { primary?: string | null; secondary?: string | null };

/** Petit lot 3 (11/12/2026) : nom seul affiché sur petit téléphone (moins de 400 px), donné par l'écran qui entoure l'en-tête. */
const HeaderPhoneNameContext = createContext<string | null | undefined>(undefined);
export function HeaderPhoneName({ name, children }: { name?: string | null; children: ReactNode }) {
  return <HeaderPhoneNameContext.Provider value={name}>{children}</HeaderPhoneNameContext.Provider>;
}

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

/** Tailles essayées quand l'adresse ne tient pas sur une ligne (2 lignes, puis 3, puis 4) : [texte, interligne], en pixels. */
const ADDRESS_SIZES = [[12, 14], [11, 12], [10, 11], [9, 9.5]] as const;

/** Adresse entière : une ligne à la taille normale si elle tient, sinon la plus grande taille qui tient dans la place réservée. */
function HeaderAddress({ address, secondary, primaryClassName }: { address: string; secondary: string; primaryClassName: string }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const box = boxRef.current;
    const text = textRef.current;
    if (!box || !text) return undefined;
    let active = true;
    const fit = () => {
      if (!active) return;
      const phone = text.nextElementSibling as HTMLElement | null;
      Object.assign(text.style, { whiteSpace: "nowrap", fontSize: "", lineHeight: "", fontWeight: "" });
      if (phone) Object.assign(phone.style, { fontSize: "", lineHeight: "" });
      if (text.scrollWidth <= text.clientWidth) return;
      Object.assign(text.style, { whiteSpace: "normal", fontWeight: "600" });
      for (const [size, line] of ADDRESS_SIZES) {
        Object.assign(text.style, { fontSize: `${size}px`, lineHeight: `${line}px` });
        if (phone) Object.assign(phone.style, { fontSize: `${size}px`, lineHeight: `${line}px` });
        if (text.offsetHeight + (phone?.offsetHeight ?? 0) <= box.clientHeight) return;
      }
    };
    fit();
    void document.fonts?.ready.then(fit);
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(fit);
    observer?.observe(box);
    return () => { active = false; observer?.disconnect(); };
  }, [address, secondary, primaryClassName]);
  return (
    <div ref={boxRef} className="absolute inset-x-0 -inset-y-1.5 flex min-w-0 flex-col justify-center">
      <p ref={textRef} className={`shrink-0 break-words font-bold leading-5 text-ink ${primaryClassName}`}>{address}</p>
      {secondary ? <p className="shrink-0 truncate text-xs leading-4 text-slate-500">{secondary}</p> : null}
    </div>
  );
}

export function HeaderRotation({ items, primaryClassName = "text-sm lg:text-base", address }: { items: HeaderRotationItem[]; primaryClassName?: string; /** Texte principal à ne jamais couper par « … ». */ address?: string | null }) {
  // Petit lot 3 : sur petit téléphone (moins de 400 px), seul le nom donné par HeaderPhoneName s'affiche, sans alternance ni fondu.
  const nameOnPhone = useContext(HeaderPhoneNameContext);
  const nameOnly = useSmallPhone() && Boolean(nameOnPhone?.trim());
  const visible = nameOnly ? [{ primary: nameOnPhone!.trim(), secondary: "" }] : visibleHeaderRotationItems(items);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const count = visible.length;
  const current = count ? index % count : 0;
  useEffect(() => {
    if (paused) return undefined;
    return startHeaderRotation(count, () => setIndex((value) => (value + 1) % count));
  }, [paused, count]);
  if (nameOnly) {
    // Nom entier, sur deux lignes au plus, dans la même hauteur que l'alternance : l'en-tête ne bouge pas.
    return (
      <div className="relative flex h-9 min-w-0 flex-1 items-center" data-header-rotation data-header-rotation-count={1} data-header-name-only>
        <p className="line-clamp-2 break-words text-sm font-bold leading-[18px] text-ink">{visible[0].primary}</p>
      </div>
    );
  }
  const spoken = visible.map(({ primary, secondary }) => (secondary ? `${primary} · ${secondary}` : primary)).join(". ");
  return (
    <div className="relative h-9 min-w-0 flex-1" data-header-rotation data-header-rotation-count={count}
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <p className="sr-only" aria-live="off">{spoken}</p>
      {visible.map(({ primary, secondary }, position) => (
        <div key={`${position}-${primary}`} aria-hidden="true" data-header-info={position + 1} data-header-info-current={position === current ? "true" : "false"}
          className={`header-rotation-item absolute inset-0 flex min-w-0 flex-col justify-center ${position === current ? "opacity-100" : "pointer-events-none opacity-0"}`}>
          {primary === address?.trim() ? <HeaderAddress address={primary} secondary={secondary} primaryClassName={primaryClassName} /> : <>
            <p className={`truncate font-bold leading-5 text-ink ${primaryClassName}`}>{primary}</p>
            {secondary ? <p className="truncate text-xs leading-4 text-slate-500">{secondary}</p> : null}
          </>}
        </div>
      ))}
    </div>
  );
}
