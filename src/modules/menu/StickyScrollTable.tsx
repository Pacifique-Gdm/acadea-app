import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";

/**
 * Petit lot d'affichage 1.53.2 (« Répartition des frais ») : le tableau défile de côté, et sa barre de défilement est
 * toujours visible, fixée en bas du drawer tant que le tableau est à l'écran. On la fait glisser (souris ou doigt) ou on
 * touche la piste pour aller à cet endroit. Elle est dessinée par l'application : elle ne disparaît pas sur téléphone.
 * Petit lot 1.53.3 : une seule barre, celle qui est collée en bas du drawer ; jamais de barre au milieu du formulaire
 * (sous un tableau dont la fin est à l'écran, la barre est cachée : on fait glisser le tableau au doigt).
 */
export function StickyScrollTable({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null), track = useRef<HTMLDivElement>(null), dock = useRef<HTMLDivElement>(null);
  const [docked, setDocked] = useState(false);
  const [size, setSize] = useState({ visible: 1, total: 1, left: 0, track: 1 });
  const measure = useCallback(() => {
    const el = box.current; if (!el) return;
    setSize({ visible: el.clientWidth, total: el.scrollWidth, left: el.scrollLeft, track: track.current?.clientWidth ?? el.clientWidth });
  }, []);
  useEffect(() => {
    const el = box.current; if (!el) return;
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(el); if (el.firstElementChild) observer?.observe(el.firstElementChild);
    window.addEventListener("resize", measure);
    return () => { observer?.disconnect(); window.removeEventListener("resize", measure); };
  }, [measure]);
  const overflow = size.total > size.visible + 1;
  useEffect(() => { if (overflow) measure(); }, [overflow, measure]);
  useEffect(() => {
    if (!overflow) return;
    let parent: HTMLElement | null = dock.current?.parentElement ?? null;
    while (parent && !/(auto|scroll)/.test(getComputedStyle(parent).overflowY)) parent = parent.parentElement;
    const check = () => {
      const el = dock.current; if (!el) return;
      const bottom = el.getBoundingClientRect().bottom, limit = parent ? parent.getBoundingClientRect().bottom - parseFloat(getComputedStyle(parent).paddingBottom || "0") : window.innerHeight;
      setDocked(Math.abs(bottom - limit) <= 2);
    };
    check();
    const target: HTMLElement | Window = parent ?? window;
    target.addEventListener("scroll", check, { passive: true }); window.addEventListener("resize", check);
    const observer = typeof ResizeObserver === "undefined" || !parent ? null : new ResizeObserver(check); observer?.observe(parent as HTMLElement);
    return () => { target.removeEventListener("scroll", check); window.removeEventListener("resize", check); observer?.disconnect(); };
  }, [overflow]);
  const thumb = Math.max(40, Math.round(size.track * size.visible / Math.max(size.total, 1)));
  const room = Math.max(size.track - thumb, 1), maxScroll = Math.max(size.total - size.visible, 1);
  const thumbLeft = Math.round(room * size.left / maxScroll);
  const scrollToThumb = (thumbX: number) => { if (box.current) box.current.scrollLeft = Math.min(Math.max(thumbX, 0), room) / room * maxScroll; };
  const drag = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const start = event.clientX, from = event.target === event.currentTarget ? null : thumbLeft;
    const rect = event.currentTarget.getBoundingClientRect();
    if (from === null) scrollToThumb(event.clientX - rect.left - thumb / 2);
    const base = from ?? Math.min(Math.max(event.clientX - rect.left - thumb / 2, 0), room);
    const move = (e: PointerEvent) => scrollToThumb(base + e.clientX - start);
    const stop = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", stop); window.removeEventListener("pointercancel", stop); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", stop); window.addEventListener("pointercancel", stop);
  };
  return <>
    <div ref={box} onScroll={measure} className="min-w-0 max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" data-scroll-table>{children}</div>
    {overflow && <div ref={dock} className="sticky bottom-0 z-10 h-0" data-sticky-scrollbar {...(docked ? { "data-docked": "" } : {})}>
      <div className={`absolute inset-x-0 bottom-0 -mx-1 bg-white/95 px-1 py-1.5 ${docked ? "" : "invisible"}`} data-scrollbar-bar>
      <div ref={track} role="scrollbar" aria-orientation="horizontal" aria-valuemin={0} aria-valuemax={100}
        aria-valuenow={Math.round(100 * size.left / maxScroll)} aria-label="Faire glisser le tableau" tabIndex={0}
        onKeyDown={(event) => { if (!box.current) return; if (event.key === "ArrowRight") box.current.scrollLeft += 80; if (event.key === "ArrowLeft") box.current.scrollLeft -= 80; }}
        onPointerDown={drag} className="relative h-3.5 cursor-pointer touch-none rounded-full bg-slate-200">
        <div className="absolute inset-y-0 rounded-full bg-slate-500 hover:bg-slate-600" style={{ width: thumb, left: thumbLeft }} />
      </div>
      </div>
    </div>}
  </>;
}
