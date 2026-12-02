import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";

/**
 * Petit lot d'affichage 1.53.2 (« Répartition des frais ») : le tableau défile de côté, et sa barre de défilement est
 * toujours visible, fixée en bas du drawer tant que le tableau est à l'écran. On la fait glisser (souris ou doigt) ou on
 * touche la piste pour aller à cet endroit. Elle est dessinée par l'application : elle ne disparaît pas sur téléphone.
 */
export function StickyScrollTable({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null), track = useRef<HTMLDivElement>(null);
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
    {overflow && <div className="sticky bottom-0 z-10 -mx-1 bg-white/95 px-1 py-1.5" data-sticky-scrollbar>
      <div ref={track} role="scrollbar" aria-orientation="horizontal" aria-valuemin={0} aria-valuemax={100}
        aria-valuenow={Math.round(100 * size.left / maxScroll)} aria-label="Faire glisser le tableau" tabIndex={0}
        onKeyDown={(event) => { if (!box.current) return; if (event.key === "ArrowRight") box.current.scrollLeft += 80; if (event.key === "ArrowLeft") box.current.scrollLeft -= 80; }}
        onPointerDown={drag} className="relative h-3.5 cursor-pointer touch-none rounded-full bg-slate-200">
        <div className="absolute inset-y-0 rounded-full bg-slate-500 hover:bg-slate-600" style={{ width: thumb, left: thumbLeft }} />
      </div>
    </div>}
  </>;
}
