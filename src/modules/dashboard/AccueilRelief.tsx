import { useEffect, useLayoutEffect, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

/** « Accueil plat » (demande de Pacifique, 8/12/2026) : petites pièces communes à l'Accueil de
 * l'école et à celui de la Coordination. Le style est dans styles.css (classes « relief- »).
 * Aucun calcul ici : les montants arrivent déjà écrits. */

const MONEY = /^(.*\d)(\s)(FC|\$)$/;

/** Tailles essayées sur téléphone, de la plus lisible à la plus petite. Jamais sous 12 px (petit lot « Cotes », 14/12/2026 :
 * les montants en FC des vraies écoles, comme 12 500 000,00 FC, restaient illisibles à 8 px). */
const PHONE_AMOUNT_SIZES = [14, 13, 12];
/** Cartes par ligne essayées sur téléphone quand un montant ne tient pas à 12 px : 3, puis 2, puis 1. */
const PHONE_COLUMNS = [3, 2, 1];

/** Sur téléphone (cartes avec icônes, 3 par ligne) : la plus grande taille où chaque montant tient sur sa ligne,
 * la même pour les 6 cartes. Le montant entier (chiffre et monnaie) ne se coupe jamais. S'il ne tient pas à 12 px,
 * les cartes passent à 2 par ligne, puis à 1 par ligne ; jamais de montant coupé ni écrit sous 12 px. */
function fitPhoneAmounts(box: HTMLElement) {
  const values = [...box.querySelectorAll<HTMLElement>(".relief-case > p:last-child")];
  for (const value of values) value.style.fontSize = "";
  delete box.dataset.colonnes;
  if (typeof window.matchMedia !== "function" || !window.matchMedia("(max-width: 639px)").matches) return;
  // Lot 5 : à l'horizontale (menu latéral), affichage ordinateur.
  if (document.documentElement.classList.contains("acadea-lateral")) return;
  // On mesure toute la ligne (chiffre et monnaie), qui ne se coupe jamais.
  const fits = () => values.every((value) => value.scrollWidth <= value.clientWidth + 0.5);
  for (const columns of PHONE_COLUMNS) {
    if (columns === 3) delete box.dataset.colonnes; else box.dataset.colonnes = String(columns);
    for (const size of PHONE_AMOUNT_SIZES) {
      for (const value of values) value.style.fontSize = `${size}px`;
      if (fits()) return;
    }
  }
}

/** Les 6 montants : 3 par ligne sur ordinateur, où la taille suit le plus long montant ; un par ligne sur téléphone.
 * Avec des icônes (Accueil de l'école, 10/12/2026) : petit carré gris clair devant le nom, et 3 par ligne sur téléphone
 * aussi ; le chiffre n'est jamais coupé, la monnaie reste collée au chiffre (14/12/2026). Jamais de montant coupé.
 * phoneThree (Accueil de l'école, décision de Pacifique du 10/12/2026) : sans icône, mais toujours 3 par ligne sur téléphone. */
export function ReliefAmounts({ items, phoneThree = false }: { items: [label: string, value: string, icon?: LucideIcon][]; phoneThree?: boolean }) {
  const parts = items.map(([label, value, icon]) => ({ label, value, icon, match: MONEY.exec(value) }));
  const longestNumber = Math.max(...parts.map((item) => (item.match?.[1] ?? item.value).length));
  const longest = Math.max(9, longestNumber);
  // Style « 3 par ligne sur téléphone » : avec des icônes, ou quand l'écran le demande (phoneThree).
  const withIcons = phoneThree || parts.some((item) => item.icon);
  const boxRef = useRef<HTMLDivElement>(null);
  const shown = items.map(([, value]) => value).join("|");
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!withIcons || !box) return undefined;
    let active = true;
    const fit = () => { if (active) fitPhoneAmounts(box); };
    fit();
    void document.fonts?.ready.then(fit);
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(fit);
    observer?.observe(box);
    return () => { active = false; observer?.disconnect(); };
  }, [withIcons, shown]);
  return (
    <div ref={boxRef} className={withIcons ? "relief-montants relief-montants--icones" : "relief-montants"}>
      <div style={{ "--relief-total": longest + 3, "--relief-chiffres": Math.max(6, longestNumber) } as CSSProperties}>
        {parts.map(({ label, value, icon: Icon, match }) => (
          <div key={label} className="relief-case">
            <p className="text-slate-500">{Icon && <span className="relief-icone" aria-hidden="true"><Icon /></span>}<span>{label}</span></p>
            <p className="font-bold text-ink">{match ? <><span className="relief-chiffre">{match[1]}</span>{match[2]}<small>{match[3]}</small></> : value}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Bas visible de la zone qui défile de haut en bas autour du tableau (contenu d'un drawer), sinon rien. */
function scrollerBottom(el: HTMLElement) {
  for (let parent = el.parentElement; parent && parent !== document.body && parent.id !== "root"; parent = parent.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(parent).overflowY) && parent.scrollHeight > parent.clientHeight + 1) return parent.getBoundingClientRect().bottom;
  }
  return Infinity;
}

/** Premier fond plein derrière l'élément (fond de la page), pour la bande de la barre accrochée en haut. */
function pageBackground(el: HTMLElement) {
  for (let parent = el.parentElement; parent; parent = parent.parentElement) {
    const color = getComputedStyle(parent).backgroundColor;
    if (color && color !== "transparent" && !/rgba\(.*,\s*0\)$/.test(color)) return color;
  }
  return "";
}

/** Tableau plat. S'il est plus large que l'écran, sa barre de défilement est dessinée par l'application : elle reste
 * en bas de l'écran (ou du drawer) tant que le tableau y est, puis se range sous le tableau.
 * « simple » : la barre seulement, sans changer le style du tableau (revue à 320 px, 14/12/2026). */
export function ReliefTable({ children, simple = false, barreEnHautALHorizontale = false }: { children: ReactNode; simple?: boolean; barreEnHautALHorizontale?: boolean }) {
  const root = useRef<HTMLDivElement>(null), rail = useRef<HTMLDivElement>(null), thumb = useRef<HTMLDivElement>(null);
  const box = () => root.current?.querySelector<HTMLElement>(":scope > .overflow-x-auto") ?? null;

  useEffect(() => {
    const place = () => {
      const el = box(), bar = rail.current, handle = thumb.current;
      const slot = bar?.parentElement;
      if (!bar || !handle || !slot) return;
      slot.hidden = !el || el.scrollWidth <= el.clientWidth + 1;
      if (!el || slot.hidden) return;
      // Petit lot n° 5 (Pacifique) : téléphone à l'horizontale (écran très bas), la barre ne passe plus sur les lignes
      // en bas de l'écran : elle est AU-DESSUS du tableau et reste accrochée sous l'en-tête pendant le défilement.
      const enHaut = barreEnHautALHorizontale && document.documentElement.classList.contains("acadea-lateral");
      slot.style.top = enHaut ? `${Math.max(0, document.querySelector("header")?.getBoundingClientRect().bottom ?? 0)}px` : "";
      slot.style.backgroundColor = enHaut ? pageBackground(slot) : "";
      handle.style.width = `${(el.clientWidth / el.scrollWidth) * 100}%`;
      handle.style.left = `${(el.scrollLeft / el.scrollWidth) * 100}%`;
      bar.setAttribute("aria-valuenow", String(Math.round((100 * el.scrollLeft) / (el.scrollWidth - el.clientWidth))));
      // Sur téléphone, la barre reste au-dessus des onglets du bas.
      const tabs = document.querySelector(".mobile-bottom-navigation")?.getBoundingClientRect();
      const screenBottom = tabs && tabs.top > window.innerHeight / 2 ? tabs.top : window.innerHeight;
      const bottom = simple ? Math.min(screenBottom, scrollerBottom(el)) : screenBottom;
      const table = el.getBoundingClientRect();
      const floating = !enHaut && table.top < bottom - 90 && slot.getBoundingClientRect().bottom > bottom - 6;
      bar.classList.toggle("relief-barre--fixe", floating);
      bar.style.left = floating ? `${table.left}px` : "";
      bar.style.width = floating ? `${table.width}px` : "";
      bar.style.bottom = floating ? `${window.innerHeight - bottom + 6}px` : "";
      if (!simple || !floating) return;
      // Dans un drawer animé, « fixed » compte depuis le drawer et non depuis l'écran : on rattrape l'écart mesuré.
      const placed = bar.getBoundingClientRect();
      bar.style.left = `${2 * table.left - placed.left}px`;
      bar.style.bottom = `${window.innerHeight - bottom + 6 + (placed.bottom - (bottom - 6))}px`;
    };
    place();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    if (root.current) observer?.observe(root.current);
    const table = box()?.firstElementChild;
    if (table) observer?.observe(table);
    // « capture » : suit aussi le défilement du tableau lui-même.
    window.addEventListener("scroll", place, { passive: true, capture: true });
    window.addEventListener("resize", place);
    return () => {
      observer?.disconnect();
      window.removeEventListener("scroll", place, { capture: true });
      window.removeEventListener("resize", place);
    };
  });

  const slide = (event: ReactPointerEvent<HTMLDivElement>) => {
    const el = box(), bar = rail.current;
    if (!el || !bar || (event.type === "pointermove" && !bar.hasPointerCapture(event.pointerId))) return;
    if (event.type === "pointerdown") bar.setPointerCapture(event.pointerId);
    const rect = bar.getBoundingClientRect();
    el.scrollLeft = ((event.clientX - rect.left) / rect.width) * el.scrollWidth - el.clientWidth / 2;
  };

  return (
    <div ref={root} className={simple ? "barre-tableau min-w-0" : "relief-tableau min-w-0"} data-barre-au-dessus={barreEnHautALHorizontale ? "" : undefined}>
      {children}
      <div className="relief-barre-place" hidden>
        <div
          ref={rail} className="relief-barre" role="scrollbar" aria-orientation="horizontal" aria-label="Faire glisser le tableau"
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={0} tabIndex={0} onPointerDown={slide} onPointerMove={slide}
          onKeyDown={(event) => { const el = box(); if (el && event.key === "ArrowRight") el.scrollLeft += 80; if (el && event.key === "ArrowLeft") el.scrollLeft -= 80; }}
        >
          <div ref={thumb} />
        </div>
      </div>
    </div>
  );
}
