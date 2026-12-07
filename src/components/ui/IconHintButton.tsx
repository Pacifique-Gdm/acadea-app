import { useEffect, useRef, useState, type ReactNode } from "react";

const LONG_PRESS_MS = 450;
const HINT_AFTER_TOUCH_MS = 1800;

/**
 * Bouton fait d'une icône seule, avec une petite bulle qui dit son nom : au survol, au clavier et à l'appui long.
 * L'appui long montre la bulle sans lancer l'action. Pas d'attribut « title » : le navigateur ajouterait une seconde bulle.
 */
export function IconHintButton({ label, disabled = false, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  const [visible, setVisible] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const longPressed = useRef(false);
  const clear = () => window.clearTimeout(timer.current);
  useEffect(() => clear, []);

  function release() {
    clear();
    if (!longPressed.current) return;
    timer.current = window.setTimeout(() => { longPressed.current = false; setVisible(false); }, HINT_AFTER_TOUCH_MS);
  }

  return (
    <span
      className={`relative inline-flex shrink-0 touch-manipulation select-none [-webkit-touch-callout:none] ${disabled ? "cursor-not-allowed" : ""}`}
      onPointerEnter={(event) => { if (event.pointerType !== "touch") setVisible(true); }}
      onPointerLeave={(event) => { if (event.pointerType !== "touch") setVisible(false); else release(); }}
      onPointerDown={(event) => {
        if (event.pointerType !== "touch") return;
        clear();
        longPressed.current = false;
        setVisible(false);
        timer.current = window.setTimeout(() => { longPressed.current = true; setVisible(true); }, LONG_PRESS_MS);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onContextMenu={(event) => { if (longPressed.current) event.preventDefault(); }}
      onFocus={(event) => { if (event.target.matches(":focus-visible")) setVisible(true); }}
      onBlur={() => setVisible(false)}
      onKeyDown={(event) => { if (event.key === "Escape" && visible) { event.stopPropagation(); setVisible(false); } }}
    >
      <button
        type="button"
        aria-label={label}
        disabled={disabled}
        className="inline-flex h-9 w-9 items-center justify-center rounded-md bg-slate-100 text-slate-700 transition hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50"
        onClick={() => {
          // Fin d'un appui long : la bulle seulement, jamais l'action.
          if (longPressed.current) return;
          setVisible(false);
          onClick();
        }}
      >
        {children}
      </button>
      {visible && <span aria-hidden="true" data-testid="icon-hint" className="pointer-events-none absolute bottom-full right-0 z-10 mb-2 whitespace-nowrap rounded border border-slate-600 bg-slate-900 px-2 py-1 text-xs font-semibold text-white shadow-lg">{label}</span>}
    </span>
  );
}

/** Une flèche qui revient vers un « 0 » : remise à zéro, à ne pas confondre avec la flèche ronde qui actualise. */
export function BackToZeroIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <ellipse cx="6" cy="12" rx="4" ry="7" />
      <path d="M22 19v-3a4 4 0 0 0-4-4h-4" />
      <path d="m17.5 8-4 4 4 4" />
    </svg>
  );
}
