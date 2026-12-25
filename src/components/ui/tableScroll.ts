import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";

/**
 * Règle unique des tableaux qui défilent de côté (demande de Pacifique, 25/12/2026) :
 * 1. le tableau suit le doigt : pendant un geste, l'application ne lui écrit jamais une position ;
 * 2. ses colonnes gardent la même largeur du début à la fin (largeurs calculées une fois, recalculées seulement au repos) ;
 * 3. la barre suit le tableau, et ne le fait bouger que si le doigt, la souris ou le clavier est sur elle.
 */
export type ScrollBox = Pick<HTMLElement, "scrollLeft" | "scrollWidth" | "clientWidth">;
/** Filet : un doigt dont la levée n'a pas été annoncée (élément retiré de la page) ne bloque pas le recalcul. */
const HELD_MAX_MS = 2000;
/** Sans mouvement depuis ce délai, le geste (élan compris) est fini. */
const REST_MS = 150;

/** Place des boîtes à la même position, bornée à ce que chacune peut faire. */
export function syncGroupScroll(boxes: Iterable<ScrollBox>, left: number) {
  for (const box of boxes) {
    const value = Math.min(Math.max(left, 0), Math.max(box.scrollWidth - box.clientWidth, 0));
    if (Math.abs(box.scrollLeft - value) >= 1) box.scrollLeft = value;
  }
}

/**
 * Lie des boîtes (tableaux d'un même tiroir, barre du pied). Celle que l'on fait glisser mène, les autres suivent.
 * Le navigateur annonce aussi le mouvement des suiveuses, parfois une image plus tard (iPhone) : cet écho est reconnu
 * et n'est jamais renvoyé à celle qui mène. C'est lui qui ramenait le tableau en arrière.
 */
export function createScrollLink<T extends ScrollBox>(now: () => number = () => performance.now()) {
  const boxes = new Set<T>(), written = new Map<T, number>();
  let leader: T | null = null, touched: T | null = null, movingUntil = 0;
  const write = (targets: Iterable<T>, left: number) => { for (const box of targets) { syncGroupScroll([box], left); written.set(box, box.scrollLeft); } };
  return {
    boxes,
    add(box: T) { boxes.add(box); written.set(box, box.scrollLeft); },
    remove(box: T) { boxes.delete(box); written.delete(box); if (leader === box) leader = null; if (touched === box) touched = null; },
    /** Le doigt, la souris ou le clavier est sur cette boîte : elle peut prendre la main. */
    touch(box: T) { touched = box; },
    /** À appeler quand une boîte a défilé. Rend « true » si elle mène (les autres ont suivi). */
    moved(box: T) {
      const last = written.get(box);
      if (last !== undefined && Math.abs(box.scrollLeft - last) < 1) return false;
      if (leader && leader !== box && now() < movingUntil && touched !== box) return false;
      written.delete(box); leader = box; movingUntil = now() + REST_MS;
      write([...boxes].filter((other) => other !== box), box.scrollLeft);
      return true;
    },
    /** Aligne une boîte qui vient d'arriver ou de changer de taille, sans toucher à celle qui la guide. */
    align(box: T, guide: T) { if (box !== guide) write([box], guide.scrollLeft); },
    /** Barre dessinée : place toutes les boîtes. */
    moveAll(left: number) { leader = null; write(boxes, left); },
  };
}

/** Taille et course de la poignée d'une barre dessinée par l'application. */
export function railSize(el: ScrollBox, track: number) {
  const thumb = Math.min(track, Math.max(40, track * el.clientWidth / Math.max(el.scrollWidth, 1)));
  return { thumb, room: Math.max(track - thumb, 1), max: Math.max(el.scrollWidth - el.clientWidth, 1) };
}
/** Dessine la poignée à la place du tableau. Lecture seule pour le tableau. */
export function paintRail(rail: HTMLElement, el: ScrollBox) {
  const handle = rail.firstElementChild as HTMLElement | null, { thumb, room, max } = railSize(el, rail.clientWidth);
  // Bornée : sur iPhone, le tableau dépasse un instant ses bouts (effet élastique).
  const part = Math.min(Math.max(el.scrollLeft / max, 0), 1);
  if (handle) { handle.style.width = `${thumb}px`; handle.style.transform = `translate3d(${room * part}px, 0, 0)`; }
  rail.setAttribute("aria-valuenow", String(Math.round(100 * part)));
}
/** La poignée suit le doigt depuis l'endroit touché, sans saut ; toucher la piste amène le tableau à cet endroit. */
export function dragRail(event: ReactPointerEvent<HTMLElement>, el: ScrollBox | null, scrollTo: (left: number) => void) {
  if (!el) return;
  event.preventDefault();
  const { thumb, room, max } = railSize(el, event.currentTarget.clientWidth), start = event.clientX, onRail = event.target === event.currentTarget;
  const go = (x: number) => scrollTo(Math.min(Math.max(x, 0), room) / room * max);
  const base = onRail ? Math.min(Math.max(start - event.currentTarget.getBoundingClientRect().left - thumb / 2, 0), room) : room * Math.min(Math.max(el.scrollLeft / max, 0), 1);
  if (onRail) go(base);
  const move = (e: PointerEvent) => go(base + e.clientX - start);
  const stop = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", stop); window.removeEventListener("pointercancel", stop); };
  window.addEventListener("pointermove", move); window.addEventListener("pointerup", stop); window.addEventListener("pointercancel", stop);
}

const shown = (row: HTMLTableRowElement) => [...row.cells].filter((cell) => cell.offsetWidth > 0);
/** Largeur de chaque colonne telle que le navigateur vient de la calculer (ligne sans cellule fusionnée). */
function columnWidths(table: HTMLTableElement) {
  const rows = [...table.rows].slice(0, 60).map(shown);
  const count = Math.max(0, ...rows.map((cells) => cells.reduce((sum, cell) => sum + cell.colSpan, 0)));
  const row = rows.find((cells) => cells.length === count && cells.every((cell) => cell.colSpan === 1));
  if (!count || !row) return null;
  // Un tiroir qui s'ouvre peut être agrandi par son animation : on garde la vraie taille.
  const width = table.getBoundingClientRect().width, ratio = width ? table.offsetWidth / width : 1, scale = Math.abs(ratio - 1) > 0.01 ? ratio : 1;
  return { total: width * scale, columns: row.map((cell) => cell.getBoundingClientRect().width * scale) };
}

/**
 * Fige les largeurs des colonnes d'un tableau plus large que sa boîte : exactement celles que le navigateur a choisies,
 * donc rien ne change à l'œil. Recalcul quand les données ou la taille changent, jamais pendant un geste (il attend la fin).
 */
export function keepColumnWidths(box: HTMLElement) {
  let fixed: { table: HTMLTableElement; cols: HTMLElement } | null = null, width = -1, height = -1, cells = -1;
  let held = false, moving = false, pending = false, left = box.scrollLeft, timer: ReturnType<typeof setTimeout> | undefined, late: ReturnType<typeof setTimeout> | undefined, stopped = false, watched: HTMLTableElement | null = null;
  const release = () => { if (!fixed) return; fixed.cols.remove(); fixed.table.style.tableLayout = ""; fixed.table.style.width = ""; fixed = null; };
  const current = () => box.querySelector<HTMLTableElement>(":scope > table");
  const apply = () => {
    pending = false;
    const before = box.scrollLeft, table = current();
    release();
    if (table && box.clientWidth > 0 && box.scrollWidth > box.clientWidth + 1 && getComputedStyle(table).tableLayout !== "fixed") {
      const natural = columnWidths(table);
      if (natural) {
        const cols = document.createElement("colgroup");
        cols.dataset.largeursFixes = "";
        for (const value of natural.columns) { const col = document.createElement("col"); col.style.width = `${value}px`; cols.append(col); }
        table.prepend(cols); table.style.width = `${natural.total}px`; table.style.tableLayout = "fixed";
        fixed = { table, cols };
      }
    }
    if (Math.abs(box.scrollLeft - before) >= 1) box.scrollLeft = before;
    if (table && table !== watched) { if (watched) sizes?.unobserve(watched); watched = table; sizes?.observe(table); }
    width = box.clientWidth; height = table?.offsetHeight ?? -1; cells = table?.rows[0]?.cells.length ?? -1;
    mutations.takeRecords();
  };
  const request = () => {
    if (stopped) return;
    // Une colonne ajoutée ou retirée ne peut pas attendre ; tout le reste attend la fin du geste.
    if ((held || moving) && current()?.rows[0]?.cells.length === cells) { pending = true; clearTimeout(late); late = setTimeout(() => { if (pending && !moving) apply(); }, HELD_MAX_MS); }
    else apply();
  };
  const rest = () => { clearTimeout(timer); timer = setTimeout(() => { moving = false; if (pending && !held) apply(); }, REST_MS); };
  const onScroll = () => { if (box.scrollLeft === left) return; left = box.scrollLeft; moving = true; rest(); };
  const hold = () => { held = true; }, drop = (event: TouchEvent) => { if (event.touches.length) return; held = false; rest(); };
  const mutations = new MutationObserver(request);
  mutations.observe(box, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ["class", "colspan", "hidden"] });
  const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => { if (box.clientWidth !== width || (current()?.offsetHeight ?? -1) !== height) request(); });
  sizes?.observe(box);
  box.addEventListener("scroll", onScroll, { passive: true });
  // Écoute toute la page : dans un tiroir à plusieurs tableaux, le doigt est posé sur un seul mais ils glissent ensemble.
  const listen = { passive: true, capture: true };
  window.addEventListener("touchstart", hold, listen); window.addEventListener("touchend", drop, listen); window.addEventListener("touchcancel", drop, listen);
  apply();
  void document.fonts?.ready.then(request);
  return () => {
    stopped = true; clearTimeout(timer); clearTimeout(late); mutations.disconnect(); sizes?.disconnect(); release();
    box.removeEventListener("scroll", onScroll);
    window.removeEventListener("touchstart", hold, listen); window.removeEventListener("touchend", drop, listen); window.removeEventListener("touchcancel", drop, listen);
  };
}

/** Largeurs fixes pour le tableau de cette boîte ; suit la boîte si elle est remplacée (chargement, filtre…). */
export function useFixedColumns(find: () => HTMLElement | null, enabled = true) {
  const kept = useRef<{ box: HTMLElement; stop: () => void } | null>(null);
  useEffect(() => {
    const box = enabled ? find() : null;
    if (kept.current?.box === box) return;
    kept.current?.stop();
    kept.current = box ? { box, stop: keepColumnWidths(box) } : null;
  });
  useEffect(() => () => { kept.current?.stop(); kept.current = null; }, []);
}
