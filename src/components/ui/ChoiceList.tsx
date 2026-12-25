import { Check, ChevronDown } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { usePhone } from "../../hooks/useSmallPhone";
import { calculateDropdownPosition, type FloatingDropdownPosition } from "./dropdownPosition";

export type ChoiceOption = { value: string; label: string };

/**
 * Liste à un seul choix qui montre TOUJOURS le nom entier (correction de Pacifique, 15/12/2026) :
 * la liste du téléphone coupe les noms longs, celle-ci les fait passer à la ligne.
 * `floating` : au téléphone, la liste s'ouvre dans la page, hors de la barre de boutons qui la couperait (24/12/2026).
 */
export function ChoiceList({ label, options, value, onChange, placeholder = "Choisir", disabled = false, className = "", floating = false }: { label: string; options: ChoiceOption[]; value: string; onChange: (value: string) => void; placeholder?: string; disabled?: boolean; className?: string; floating?: boolean }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<FloatingDropdownPosition>();
  const float = usePhone() && floating;
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const selected = options.find((option) => option.value === value);

  useLayoutEffect(() => {
    if (!open || !float) return undefined;
    const update = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (rect) setPosition(calculateDropdownPosition(rect, window.innerWidth, window.innerHeight));
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => { window.removeEventListener("resize", update); window.removeEventListener("scroll", update, true); };
  }, [float, open]);

  const shown = open && (!float || Boolean(position));
  useEffect(() => {
    if (!shown) return undefined;
    const current = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]') ?? listRef.current?.querySelector<HTMLElement>('[role="option"]');
    current?.focus({ preventScroll: float });
    const closeOutside = (event: PointerEvent) => { const target = event.target as Node; if (!rootRef.current?.contains(target) && !listRef.current?.contains(target)) setOpen(false); };
    // Échap ferme la liste, pas le tiroir qui la contient.
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key !== "Escape") return; event.preventDefault(); event.stopImmediatePropagation(); setOpen(false); triggerRef.current?.focus(); };
    document.addEventListener("pointerdown", closeOutside);
    window.addEventListener("keydown", closeOnEscape, true);
    return () => { document.removeEventListener("pointerdown", closeOutside); window.removeEventListener("keydown", closeOnEscape, true); };
  }, [float, shown]);

  function moveFocus(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="option"]')];
    const index = items.indexOf(document.activeElement as HTMLElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : event.key === "ArrowDown" ? Math.min(items.length - 1, index + 1) : Math.max(0, index - 1);
    items[next]?.focus();
  }
  function choose(next: string) { setOpen(false); triggerRef.current?.focus(); if (next !== value) onChange(next); }

  const list = shown && <div ref={listRef} role="listbox" aria-labelledby={`${id}-label`} className={`${float ? "fixed z-[60] text-sm" : "max-h-64"} overflow-y-auto rounded border border-slate-200 bg-white p-1 font-normal shadow-lg`} style={float && position ? { left: position.left, top: position.placement === "below" ? position.top : undefined, bottom: position.placement === "above" ? position.bottom : undefined, width: position.width, maxHeight: position.maxHeight } : undefined} onKeyDown={moveFocus}>
      {options.map((option) => <button key={option.value} type="button" role="option" aria-selected={option.value === value} className="flex w-full items-center justify-between gap-2 rounded px-3 py-2 text-left hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-mint" onClick={() => choose(option.value)}><span className="min-w-0 break-words">{option.label}</span>{option.value === value && <Check className="h-4 w-4 shrink-0 text-blue-700" aria-hidden="true" />}</button>)}
      {options.length === 0 && <p className="p-3 text-slate-500">Aucun choix disponible.</p>}
    </div>;
  return <div ref={rootRef} className={`relative grid min-w-0 content-start self-start gap-1 text-sm font-semibold ${className}`} data-choice-list="true" data-line="list">
    <span id={`${id}-label`}>{label}</span>
    <button ref={triggerRef} id={`${id}-value`} type="button" className="input flex items-center justify-between gap-2 text-left font-normal" aria-haspopup="listbox" aria-expanded={open} aria-labelledby={`${id}-label ${id}-value`} disabled={disabled} onClick={() => setOpen((current) => !current)}>
      <span className={`min-w-0 break-words ${selected ? "" : "text-slate-500"}`}>{selected?.label ?? placeholder}</span><ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
    </button>
    {float ? list && createPortal(list, document.body) : list}
  </div>;
}
