import { createContext, useCallback, useContext, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";

/**
 * Petit lot d'affichage 1.53.2 (« Répartition des frais ») : le tableau défile de côté, et sa barre de défilement est
 * toujours visible, fixée en bas du drawer tant que le tableau est à l'écran. On la fait glisser (souris ou doigt) ou on
 * touche la piste pour aller à cet endroit. Elle est dessinée par l'application : elle ne disparaît pas sur téléphone.
 * Petit lot 1.53.3 : une seule barre, celle qui est collée en bas du drawer ; jamais de barre au milieu du formulaire
 * (sous un tableau dont la fin est à l'écran, la barre est cachée : on fait glisser le tableau au doigt).
 */
export function StickyScrollTable({ children }: { children: ReactNode }) {
  const group = useContext(ScrollGroupContext);
  return group ? <GroupedScrollBox group={group}>{children}</GroupedScrollBox> : <SingleStickyScrollTable>{children}</SingleStickyScrollTable>;
}

/**
 * Petit lot 1.53.5 : la barre de chaque tableau ne restait collée en bas que dans la boîte de son tableau ; entre deux
 * tableaux, ou quand la fin d'un tableau était à l'écran, elle disparaissait. Désormais, dans le drawer « Répartition des
 * frais », UNE seule barre est placée à la fin du drawer (même parent que tout le contenu) : elle reste collée en bas
 * pendant tout le défilement vertical, et elle fait glisser tous les tableaux ensemble (les colonnes restent alignées).
 */
type ScrollGroup = { boxes: Set<HTMLDivElement>; listeners: Set<() => void>; expected: WeakMap<HTMLDivElement, number> };
const ScrollGroupContext = createContext<ScrollGroup | null>(null);
const notify = (group: ScrollGroup) => group.listeners.forEach((listener) => listener());
/** La boîte qui dépasse le plus guide la barre. */
const leaderOf = (group: ScrollGroup) => [...group.boxes].reduce<HTMLDivElement | null>((best, el) => !best || el.scrollWidth - el.clientWidth > best.scrollWidth - best.clientWidth ? el : best, null);
/** Fait glisser toutes les boîtes du groupe à la même position (bornée à ce que chacune peut faire). */
export function syncGroupScroll(boxes: Iterable<{ scrollLeft: number; scrollWidth: number; clientWidth: number }>, left: number, expected?: (box: { scrollLeft: number }, value: number) => void) {
  for (const box of boxes) {
    const value = Math.min(Math.max(left, 0), Math.max(box.scrollWidth - box.clientWidth, 0));
    if (Math.abs(box.scrollLeft - value) < 1) continue;
    expected?.(box, value); box.scrollLeft = value;
  }
}

function GroupedScrollBox({ group, children }: { group: ScrollGroup; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current; if (!el) return;
    group.boxes.add(el); notify(group);
    const leader = leaderOf(group); if (leader && leader !== el) syncGroupScroll([el], leader.scrollLeft);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => notify(group));
    observer?.observe(el); if (el.firstElementChild) observer?.observe(el.firstElementChild);
    return () => { group.boxes.delete(el); observer?.disconnect(); notify(group); };
  }, [group]);
  const onScroll = () => {
    const el = box.current; if (!el) return;
    const wanted = group.expected.get(el);
    // Défilement provoqué par la synchronisation : rien à propager.
    if (wanted !== undefined && Math.abs(el.scrollLeft - wanted) < 1) { group.expected.delete(el); notify(group); return; }
    group.expected.delete(el);
    syncGroupScroll([...group.boxes].filter((other) => other !== el), el.scrollLeft, (other, value) => group.expected.set(other as HTMLDivElement, value));
    notify(group);
  };
  return <div ref={box} onScroll={onScroll} className="min-w-0 max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" data-scroll-table>{children}</div>;
}

/** Groupe de tableaux du drawer : les tableaux d'abord, puis la barre unique, placée à la fin du parent du drawer. */
export function StickyScrollGroup({ children }: { children: ReactNode }) {
  const [group] = useState<ScrollGroup>(() => ({ boxes: new Set(), listeners: new Set(), expected: new WeakMap() }));
  return <ScrollGroupContext.Provider value={group}>{children}<GroupScrollBar group={group} /></ScrollGroupContext.Provider>;
}

function GroupScrollBar({ group }: { group: ScrollGroup }) {
  const track = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ visible: 1, total: 1, left: 0, track: 1 });
  useEffect(() => {
    const measure = () => {
      const el = leaderOf(group);
      setSize(el ? { visible: el.clientWidth, total: el.scrollWidth, left: el.scrollLeft, track: track.current?.clientWidth ?? el.clientWidth } : { visible: 1, total: 1, left: 0, track: 1 });
    };
    group.listeners.add(measure); measure(); window.addEventListener("resize", measure);
    return () => { group.listeners.delete(measure); window.removeEventListener("resize", measure); };
  }, [group]);
  const overflow = size.total > size.visible + 1;
  useEffect(() => { if (overflow) notify(group); }, [overflow, group]);
  const thumb = Math.max(40, Math.round(size.track * size.visible / Math.max(size.total, 1)));
  const room = Math.max(size.track - thumb, 1), maxScroll = Math.max(size.total - size.visible, 1);
  const thumbLeft = Math.round(room * size.left / maxScroll);
  const scrollAll = (left: number) => { syncGroupScroll(group.boxes, left); notify(group); };
  const scrollToThumb = (thumbX: number) => scrollAll(Math.min(Math.max(thumbX, 0), room) / room * maxScroll);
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
  if (!overflow) return null;
  // Toujours visible : collée en bas du drawer pendant tout le défilement (jamais cachée).
  // 1.73.1 : « mt-auto » la pousse au bas de la partie visible même quand le tableau est court (contenu en colonne
  // sur toute la hauteur du drawer) : jamais juste sous le tableau avec du vide en dessous.
  return <div className="sticky bottom-0 z-10 -mx-1 bg-white/95 px-1 py-1.5 shadow-[0_-1px_0_rgb(226_232_240)] mt-auto" data-group-scrollbar data-sticky-scrollbar>
    <div ref={track} role="scrollbar" aria-orientation="horizontal" aria-valuemin={0} aria-valuemax={100}
      aria-valuenow={Math.round(100 * size.left / maxScroll)} aria-label="Faire glisser les tableaux" tabIndex={0}
      onKeyDown={(event) => { if (event.key === "ArrowRight") scrollAll(size.left + 80); if (event.key === "ArrowLeft") scrollAll(size.left - 80); }}
      onPointerDown={drag} className="relative h-3.5 cursor-pointer touch-none rounded-full bg-slate-200">
      <div className="absolute inset-y-0 rounded-full bg-slate-500 hover:bg-slate-600" style={{ width: thumb, left: thumbLeft }} />
    </div>
  </div>;
}

function SingleStickyScrollTable({ children }: { children: ReactNode }) {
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
