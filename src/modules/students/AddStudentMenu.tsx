// Bouton « Ajouter » de l'écran Élèves (22/12/2026, demande de Pacifique) : un seul bouton noir avec une petite flèche ;
// au clic, une courte liste « Inscrire un élève » / « Importer les élèves ».
// Seulement pour qui peut inscrire (Administrateur, Secrétaire) : la caissière garde son propre « Inscrire un élève »
// dans l'écran Contrôle, sans aucun changement.
// Fermeture : Échap (le bouton reprend la main), clic à côté, ou Tab. Clavier : flèches haut et bas, Début, Fin.
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { ChevronDown, Plus, Upload } from "lucide-react";

export function AddStudentMenu({ onEnroll, onImport }: { onEnroll: () => void; onImport: () => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const focusOnOpen = useRef<"first" | "last" | null>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    if (focusOnOpen.current) items.current[focusOnOpen.current === "first" ? 0 : items.current.length - 1]?.focus();
    focusOnOpen.current = null;
    return () => { document.removeEventListener("pointerdown", closeOutside); document.removeEventListener("keydown", closeOnEscape); };
  }, [open]);

  function openWith(focus: "first" | "last" | null) { focusOnOpen.current = focus; setOpen(true); }

  function onTriggerKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      openWith(event.key === "ArrowDown" ? "first" : "last");
    }
  }

  function onMenuKey(event: KeyboardEvent<HTMLDivElement>) {
    const list = items.current.filter(Boolean) as HTMLButtonElement[];
    const index = list.indexOf(document.activeElement as HTMLButtonElement);
    const move = (next: number) => { event.preventDefault(); list[(next + list.length) % list.length]?.focus(); };
    if (event.key === "ArrowDown") move(index + 1);
    else if (event.key === "ArrowUp") move(index - 1);
    else if (event.key === "Home") move(0);
    else if (event.key === "End") move(list.length - 1);
    else if (event.key === "Tab") setOpen(false);
  }

  function choose(action: () => void) { setOpen(false); action(); }

  return (
    <div ref={root} className="relative min-w-0" data-ajouter>
      <button
        ref={trigger}
        type="button"
        className="primary-button w-full min-w-0 justify-center whitespace-nowrap"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => (open ? setOpen(false) : openWith("first"))}
        onKeyDown={onTriggerKey}
      >
        <Plus className="h-4 w-4 shrink-0" aria-hidden="true" /> Ajouter <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {/* Toujours dans la page, cachée quand elle est fermée : la liste s'ouvre sous le bouton, jamais hors de l'écran. */}
      <div
        id={menuId}
        role="menu"
        aria-label="Ajouter des élèves"
        hidden={!open}
        onKeyDown={onMenuKey}
        className="absolute left-0 top-full z-40 mt-1 grid min-w-full gap-0.5 rounded border border-slate-200 bg-white p-1 text-ink shadow-lg"
        data-ajouter-liste
      >
        <button ref={(element) => { items.current[0] = element; }} role="menuitem" type="button" tabIndex={-1} aria-label="Inscrire un élève" className="flex min-h-10 items-center gap-2 whitespace-nowrap rounded px-3 text-left text-sm font-semibold" onClick={() => choose(onEnroll)}>
          <Plus className="h-4 w-4 shrink-0" aria-hidden="true" /> Inscrire un élève
        </button>
        <button ref={(element) => { items.current[1] = element; }} role="menuitem" type="button" tabIndex={-1} aria-label="Importer les élèves" className="flex min-h-10 items-center gap-2 whitespace-nowrap rounded px-3 text-left text-sm font-semibold" onClick={() => choose(onImport)}>
          <Upload className="h-4 w-4 shrink-0" aria-hidden="true" /> Importer les élèves
        </button>
      </div>
    </div>
  );
}
