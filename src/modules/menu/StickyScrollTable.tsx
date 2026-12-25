import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createScrollLink, dragRail, paintRail, useFixedColumns } from "../../components/ui/tableScroll";

export { syncGroupScroll } from "../../components/ui/tableScroll";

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
type ScrollGroup = { link: ReturnType<typeof createScrollLink<HTMLDivElement>>; listeners: Set<() => void> };
const ScrollGroupContext = createContext<ScrollGroup | null>(null);
const notify = (group: ScrollGroup) => group.listeners.forEach((listener) => listener());
/** La boîte qui dépasse le plus guide la barre. */
const leaderOf = (group: ScrollGroup) => [...group.link.boxes].reduce<HTMLDivElement | null>((best, el) => !best || el.scrollWidth - el.clientWidth > best.scrollWidth - best.clientWidth ? el : best, null);

function GroupedScrollBox({ group, children }: { group: ScrollGroup; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useFixedColumns(() => box.current);
  useEffect(() => {
    const el = box.current; if (!el) return;
    group.link.add(el); notify(group);
    const leader = leaderOf(group); if (leader) group.link.align(el, leader);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => notify(group));
    observer?.observe(el); if (el.firstElementChild) observer?.observe(el.firstElementChild);
    return () => { group.link.remove(el); observer?.disconnect(); notify(group); };
  }, [group]);
  const touch = () => { if (box.current) group.link.touch(box.current); };
  const onScroll = () => { if (box.current) { group.link.moved(box.current); notify(group); } };
  return <div ref={box} onScroll={onScroll} onPointerDown={touch} onTouchStart={touch} onWheel={touch} onKeyDown={touch} className="min-w-0 max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" data-scroll-table>{children}</div>;
}

/** Groupe de tableaux du drawer : les tableaux d'abord, puis la barre unique, placée à la fin du parent du drawer. */
export function StickyScrollGroup({ children }: { children: ReactNode }) {
  const [group] = useState<ScrollGroup>(() => ({ link: createScrollLink<HTMLDivElement>(), listeners: new Set() }));
  return <ScrollGroupContext.Provider value={group}>{children}<GroupScrollBar group={group} /></ScrollGroupContext.Provider>;
}

function GroupScrollBar({ group }: { group: ScrollGroup }) {
  const track = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  useEffect(() => {
    const measure = () => {
      const el = leaderOf(group);
      setOverflow(Boolean(el && el.scrollWidth > el.clientWidth + 1));
      if (el && track.current) paintRail(track.current, el);
    };
    group.listeners.add(measure); measure(); window.addEventListener("resize", measure);
    return () => { group.listeners.delete(measure); window.removeEventListener("resize", measure); };
  }, [group]);
  useEffect(() => { if (overflow) notify(group); }, [overflow, group]);
  const scrollAll = (left: number) => { group.link.moveAll(left); notify(group); };
  if (!overflow) return null;
  // Toujours visible : collée en bas du drawer pendant tout le défilement (jamais cachée).
  // 1.73.1 : « mt-auto » la pousse au bas de la partie visible même quand le tableau est court (contenu en colonne
  // sur toute la hauteur du drawer) : jamais juste sous le tableau avec du vide en dessous.
  return <div className="sticky bottom-0 z-10 -mx-1 bg-white/95 px-1 py-1.5 shadow-[0_-1px_0_rgb(226_232_240)] mt-auto" data-group-scrollbar data-sticky-scrollbar>
    <div ref={track} role="scrollbar" aria-orientation="horizontal" aria-valuemin={0} aria-valuemax={100}
      aria-valuenow={0} aria-label="Faire glisser les tableaux" tabIndex={0}
      onKeyDown={(event) => { const left = leaderOf(group)?.scrollLeft ?? 0; if (event.key === "ArrowRight") scrollAll(left + 80); if (event.key === "ArrowLeft") scrollAll(left - 80); }}
      onPointerDown={(event) => dragRail(event, leaderOf(group), scrollAll)} className="relative h-3.5 cursor-pointer touch-none rounded-full bg-slate-200">
      <div className="absolute inset-y-0 left-0 rounded-full bg-slate-500 hover:bg-slate-600" />
    </div>
  </div>;
}

function SingleStickyScrollTable({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null), track = useRef<HTMLDivElement>(null), dock = useRef<HTMLDivElement>(null);
  const [docked, setDocked] = useState(false);
  const [overflow, setOverflow] = useState(false);
  useFixedColumns(() => box.current);
  const measure = useCallback(() => {
    const el = box.current; if (!el) return;
    setOverflow(el.scrollWidth > el.clientWidth + 1);
    if (track.current) paintRail(track.current, el);
  }, []);
  useEffect(() => {
    const el = box.current; if (!el) return;
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(el); if (el.firstElementChild) observer?.observe(el.firstElementChild);
    window.addEventListener("resize", measure);
    return () => { observer?.disconnect(); window.removeEventListener("resize", measure); };
  }, [measure]);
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
  return <>
    <div ref={box} onScroll={measure} className="min-w-0 max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" data-scroll-table>{children}</div>
    {overflow && <div ref={dock} className="sticky bottom-0 z-10 h-0" data-sticky-scrollbar {...(docked ? { "data-docked": "" } : {})}>
      <div className={`absolute inset-x-0 bottom-0 -mx-1 bg-white/95 px-1 py-1.5 ${docked ? "" : "invisible"}`} data-scrollbar-bar>
      <div ref={track} role="scrollbar" aria-orientation="horizontal" aria-valuemin={0} aria-valuemax={100}
        aria-valuenow={0} aria-label="Faire glisser le tableau" tabIndex={0}
        onKeyDown={(event) => { if (!box.current) return; if (event.key === "ArrowRight") box.current.scrollLeft += 80; if (event.key === "ArrowLeft") box.current.scrollLeft -= 80; }}
        onPointerDown={(event) => dragRail(event, box.current, (left) => { if (box.current) box.current.scrollLeft = left; })} className="relative h-3.5 cursor-pointer touch-none rounded-full bg-slate-200">
        <div className="absolute inset-y-0 left-0 rounded-full bg-slate-500 hover:bg-slate-600" />
      </div>
      </div>
    </div>}
  </>;
}
