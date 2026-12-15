import { Check, ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";

export type ChoiceOption = { value: string; label: string };

/**
 * Liste à un seul choix qui montre TOUJOURS le nom entier (correction de Pacifique, 15/12/2026) :
 * la liste du téléphone coupe les noms longs, celle-ci les fait passer à la ligne.
 */
export function ChoiceList({ label, options, value, onChange, placeholder = "Choisir", disabled = false, className = "" }: { label: string; options: ChoiceOption[]; value: string; onChange: (value: string) => void; placeholder?: string; disabled?: boolean; className?: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const selected = options.find((option) => option.value === value);

  useEffect(() => {
    if (!open) return undefined;
    const current = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]') ?? listRef.current?.querySelector<HTMLElement>('[role="option"]');
    current?.focus();
    const closeOutside = (event: PointerEvent) => { if (!rootRef.current?.contains(event.target as Node)) setOpen(false); };
    // Échap ferme la liste, pas le tiroir qui la contient.
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key !== "Escape") return; event.preventDefault(); event.stopImmediatePropagation(); setOpen(false); triggerRef.current?.focus(); };
    document.addEventListener("pointerdown", closeOutside);
    window.addEventListener("keydown", closeOnEscape, true);
    return () => { document.removeEventListener("pointerdown", closeOutside); window.removeEventListener("keydown", closeOnEscape, true); };
  }, [open]);

  function moveFocus(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="option"]')];
    const index = items.indexOf(document.activeElement as HTMLElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : event.key === "ArrowDown" ? Math.min(items.length - 1, index + 1) : Math.max(0, index - 1);
    items[next]?.focus();
  }
  function choose(next: string) { setOpen(false); triggerRef.current?.focus(); if (next !== value) onChange(next); }

  return <div ref={rootRef} className={`relative grid min-w-0 content-start self-start gap-1 text-sm font-semibold ${className}`} data-choice-list="true" data-line="list">
    <span id={`${id}-label`}>{label}</span>
    <button ref={triggerRef} id={`${id}-value`} type="button" className="input flex items-center justify-between gap-2 text-left font-normal" aria-haspopup="listbox" aria-expanded={open} aria-labelledby={`${id}-label ${id}-value`} disabled={disabled} onClick={() => setOpen((current) => !current)}>
      <span className={`min-w-0 break-words ${selected ? "" : "text-slate-500"}`}>{selected?.label ?? placeholder}</span><ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
    </button>
    {open && <div ref={listRef} role="listbox" aria-labelledby={`${id}-label`} className="max-h-64 overflow-y-auto rounded border border-slate-200 bg-white p-1 font-normal shadow-lg" onKeyDown={moveFocus}>
      {options.map((option) => <button key={option.value} type="button" role="option" aria-selected={option.value === value} className="flex w-full items-center justify-between gap-2 rounded px-3 py-2 text-left hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-mint" onClick={() => choose(option.value)}><span className="min-w-0 break-words">{option.label}</span>{option.value === value && <Check className="h-4 w-4 shrink-0 text-blue-700" aria-hidden="true" />}</button>)}
      {options.length === 0 && <p className="p-3 text-slate-500">Aucun choix disponible.</p>}
    </div>}
  </div>;
}
