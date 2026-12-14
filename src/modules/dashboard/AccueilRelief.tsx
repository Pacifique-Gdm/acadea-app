import { Fragment, useEffect, useLayoutEffect, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { SMALL_PHONE_QUERY } from "../../hooks/useSmallPhone";

/** « Accueil plat » (demande de Pacifique, 8/12/2026) : petites pièces communes à l'Accueil de
 * l'école et à celui de la Coordination. Le style est dans styles.css (classes « relief- »).
 * Aucun calcul ici : les montants arrivent déjà écrits. */

const MONEY = /^(.*\d)(\s)(FC|\$)$/;

/** Petit lot 3 (11/12/2026) : tailles essayées sur téléphone, de la plus lisible à la plus petite. */
const PHONE_AMOUNT_SIZES = [14, 13, 12, 11, 10, 9, 8];

/** Petit lot 3 (accord de Pacifique, 11/12/2026) : coupure possible entre deux groupes de milliers (après l'espace fine),
 * jamais au milieu d'un groupe. Elle n'agit que sur petit téléphone (styles.css) ; ailleurs le chiffre reste sur une ligne. */
function thousandGroups(number: string) {
  const groups = number.split("\u202f");
  return groups.map((group, index) => index < groups.length - 1 ? <Fragment key={index}>{group}{"\u202f"}<wbr /></Fragment> : <Fragment key={index}>{group}</Fragment>);
}

/** Sur téléphone (cartes avec icônes, 3 par ligne) : la plus grande taille où chaque chiffre tient sur sa ligne,
 * la même pour les 6 cartes. La monnaie passe à la ligne en dessous si besoin ; rien ne déborde. */
function fitPhoneAmounts(box: HTMLElement) {
  const values = [...box.querySelectorAll<HTMLElement>(".relief-case > p:last-child")];
  for (const value of values) value.style.fontSize = "";
  if (typeof window.matchMedia !== "function" || !window.matchMedia("(max-width: 639px)").matches) return;
  // Petit téléphone (moins de 400 px) : le chiffre peut passer sur 2 lignes entre les milliers ; il suffit que rien ne déborde.
  const smallPhone = window.matchMedia(SMALL_PHONE_QUERY).matches;
  const fits = () => values.every((value) => smallPhone
    ? value.scrollWidth <= value.clientWidth + 0.5
    : (value.querySelector<HTMLElement>(".relief-chiffre") ?? value).getBoundingClientRect().width <= value.clientWidth + 0.5);
  for (const size of PHONE_AMOUNT_SIZES) {
    for (const value of values) value.style.fontSize = `${size}px`;
    if (fits()) return;
  }
}

/** Les 6 montants : 3 par ligne sur ordinateur, où la taille suit le plus long montant ; un par ligne sur téléphone.
 * Avec des icônes (Accueil de l'école, 10/12/2026) : petit carré gris clair devant le nom, et 3 par ligne sur téléphone
 * aussi ; le chiffre n'est jamais coupé, la monnaie peut passer à la ligne en dessous. Jamais de montant coupé.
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
            <p className="font-bold text-ink">{match ? <><span className="relief-chiffre">{thousandGroups(match[1])}</span>{match[2]}<wbr /><small>{match[3]}</small></> : value}</p>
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

/** Tableau plat. S'il est plus large que l'écran, sa barre de défilement est dessinée par l'application : elle reste
 * en bas de l'écran (ou du drawer) tant que le tableau y est, puis se range sous le tableau.
 * « simple » : la barre seulement, sans changer le style du tableau (revue à 320 px, 14/12/2026). */
export function ReliefTable({ children, simple = false }: { children: ReactNode; simple?: boolean }) {
  const root = useRef<HTMLDivElement>(null), rail = useRef<HTMLDivElement>(null), thumb = useRef<HTMLDivElement>(null);
  const box = () => root.current?.querySelector<HTMLElement>(":scope > .overflow-x-auto") ?? null;

  useEffect(() => {
    const place = () => {
      const el = box(), bar = rail.current, handle = thumb.current;
      const slot = bar?.parentElement;
      if (!bar || !handle || !slot) return;
      slot.hidden = !el || el.scrollWidth <= el.clientWidth + 1;
      if (!el || slot.hidden) return;
      handle.style.width = `${(el.clientWidth / el.scrollWidth) * 100}%`;
      handle.style.left = `${(el.scrollLeft / el.scrollWidth) * 100}%`;
      bar.setAttribute("aria-valuenow", String(Math.round((100 * el.scrollLeft) / (el.scrollWidth - el.clientWidth))));
      // Sur téléphone, la barre reste au-dessus des onglets du bas.
      const tabs = document.querySelector(".mobile-bottom-navigation")?.getBoundingClientRect();
      const screenBottom = tabs && tabs.top > window.innerHeight / 2 ? tabs.top : window.innerHeight;
      const bottom = simple ? Math.min(screenBottom, scrollerBottom(el)) : screenBottom;
      const table = el.getBoundingClientRect();
      const floating = table.top < bottom - 90 && slot.getBoundingClientRect().bottom > bottom - 6;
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
    <div ref={root} className={simple ? "barre-tableau min-w-0" : "relief-tableau min-w-0"}>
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
