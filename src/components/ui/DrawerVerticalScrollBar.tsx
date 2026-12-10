import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

/**
 * Barre de défilement VERTICALE toujours visible d'un drawer (ordinateur et téléphone), comme la barre horizontale
 * de la « Répartition des frais ». Elle est dessinée par l'application : sur téléphone, la barre du navigateur
 * disparaît, celle-ci reste. À placer en PREMIER enfant du drawer : elle suit la zone qui défile.
 * La barre du navigateur de ce drawer est alors cachée (styles.css), pour ne jamais en montrer deux.
 * Largeur 4 px, dans la marge droite du drawer (pr-1) : elle ne touche jamais un bouton ni un tableau.
 */
export function DrawerVerticalScrollBar() {
  const anchor = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLElement | null>(null);
  const [size, setSize] = useState({ visible: 0, total: 0, top: 0 });
  useEffect(() => {
    let parent: HTMLElement | null = anchor.current?.parentElement ?? null;
    while (parent && !/(auto|scroll)/.test(getComputedStyle(parent).overflowY)) parent = parent.parentElement;
    if (!parent) return;
    const el = parent; scroller.current = el;
    const measure = () => setSize({ visible: el.clientHeight, total: el.scrollHeight, top: el.scrollTop });
    measure();
    el.addEventListener("scroll", measure, { passive: true }); window.addEventListener("resize", measure);
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    resize?.observe(el);
    const mutation = typeof MutationObserver === "undefined" ? null : new MutationObserver(() => { measure(); [...el.children].forEach((child) => resize?.observe(child)); });
    [...el.children].forEach((child) => resize?.observe(child));
    mutation?.observe(el, { childList: true, subtree: true });
    return () => { el.removeEventListener("scroll", measure); window.removeEventListener("resize", measure); resize?.disconnect(); mutation?.disconnect(); };
  }, []);
  const overflow = size.total > size.visible + 1;
  const thumb = Math.max(32, Math.round(size.visible * size.visible / Math.max(size.total, 1)));
  const room = Math.max(size.visible - thumb, 1), maxScroll = Math.max(size.total - size.visible, 1);
  const thumbTop = Math.round(room * size.top / maxScroll);
  const scrollToThumb = (thumbY: number) => { if (scroller.current) scroller.current.scrollTop = Math.min(Math.max(thumbY, 0), room) / room * maxScroll; };
  const drag = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const start = event.clientY, from = event.target === event.currentTarget ? null : thumbTop;
    const rect = event.currentTarget.getBoundingClientRect();
    if (from === null) scrollToThumb(event.clientY - rect.top - thumb / 2);
    const base = from ?? Math.min(Math.max(event.clientY - rect.top - thumb / 2, 0), room);
    const move = (e: PointerEvent) => scrollToThumb(base + e.clientY - start);
    const stop = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", stop); window.removeEventListener("pointercancel", stop); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", stop); window.addEventListener("pointercancel", stop);
  };
  return <div ref={anchor} className="pointer-events-none sticky top-0 z-20 h-0 [&+*]:!mt-0" data-vertical-scrollbar aria-hidden={!overflow}>
    {overflow && <div role="scrollbar" aria-orientation="vertical" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(100 * size.top / maxScroll)}
      aria-label="Faire défiler la liste" tabIndex={0}
      onKeyDown={(event) => { if (!scroller.current) return; if (event.key === "ArrowDown") scroller.current.scrollTop += 80; if (event.key === "ArrowUp") scroller.current.scrollTop -= 80; }}
      onPointerDown={drag} className="pointer-events-auto absolute -right-1 top-0 w-1 cursor-pointer touch-none rounded-full bg-slate-200" style={{ height: size.visible }}>
      <div className="absolute inset-x-0 rounded-full bg-slate-500 hover:bg-slate-600" style={{ height: thumb, top: thumbTop }} />
    </div>}
  </div>;
}
