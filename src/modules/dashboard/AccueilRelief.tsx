import { useEffect, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

/** « Accueil plat » (demande de Pacifique, 8/12/2026) : petites pièces communes à l'Accueil de
 * l'école et à celui de la Coordination. Le style est dans styles.css (classes « relief- »).
 * Aucun calcul ici : les montants arrivent déjà écrits. */

const MONEY = /^(.*\d)(\s)(FC|\$)$/;

/** Les 6 montants : 3 par ligne sur ordinateur, où la taille suit le plus long montant ; un par ligne sur téléphone.
 * Avec des icônes (Accueil de l'école, 10/12/2026) : petit carré gris clair devant le nom, et 3 par ligne sur téléphone
 * aussi ; le chiffre n'est jamais coupé, la monnaie peut passer à la ligne en dessous. Jamais de montant coupé. */
export function ReliefAmounts({ items }: { items: [label: string, value: string, icon?: LucideIcon][] }) {
  const parts = items.map(([label, value, icon]) => ({ label, value, icon, match: MONEY.exec(value) }));
  const longestNumber = Math.max(...parts.map((item) => (item.match?.[1] ?? item.value).length));
  const longest = Math.max(9, longestNumber);
  const withIcons = parts.some((item) => item.icon);
  return (
    <div className={withIcons ? "relief-montants relief-montants--icones" : "relief-montants"}>
      <div style={{ "--relief-total": longest + 3, "--relief-chiffres": Math.max(6, longestNumber) } as CSSProperties}>
        {parts.map(({ label, value, icon: Icon, match }) => (
          <div key={label} className="relief-case">
            <p className="text-slate-500">{Icon && <span className="relief-icone" aria-hidden="true"><Icon /></span>}<span>{label}</span></p>
            <p className="font-bold text-ink">{match ? <><span className="relief-chiffre">{match[1]}</span>{match[2]}<wbr /><small>{match[3]}</small></> : value}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Tableau plat. S'il est plus large que l'écran, sa barre de défilement est dessinée par l'application : elle reste
 * en bas de l'écran tant que le tableau y est, puis se range sous le tableau. */
export function ReliefTable({ children }: { children: ReactNode }) {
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
      const bottom = tabs && tabs.top > window.innerHeight / 2 ? tabs.top : window.innerHeight;
      const table = el.getBoundingClientRect();
      const floating = table.top < bottom - 90 && slot.getBoundingClientRect().bottom > bottom - 6;
      bar.classList.toggle("relief-barre--fixe", floating);
      bar.style.left = floating ? `${table.left}px` : "";
      bar.style.width = floating ? `${table.width}px` : "";
      bar.style.bottom = floating ? `${window.innerHeight - bottom + 6}px` : "";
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
    <div ref={root} className="relief-tableau min-w-0">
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
