import { useLayoutEffect, useRef, useState } from "react";
import { shortNavLabel } from "./navShortLabels";

/** Libellé d'une case de la barre du bas : version courte validée seulement si le libellé complet ne tient pas. */
export function NavItemLabel({ label, className }: { label: string; className: string }) {
  const short = shortNavLabel(label);
  const box = useRef<HTMLSpanElement>(null);
  const full = useRef<HTMLSpanElement>(null);
  const [useShort, setUseShort] = useState(false);
  useLayoutEffect(() => {
    const container = box.current;
    if (!short || !container) return;
    let alive = true;
    const measure = () => { if (alive && full.current) setUseShort(full.current.offsetWidth > container.clientWidth + 0.5); };
    measure();
    void document.fonts?.ready.then(measure);
    if (typeof ResizeObserver === "undefined") return () => { alive = false; };
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => { alive = false; observer.disconnect(); };
  }, [short]);
  if (!short) return <span className={className}>{label}</span>;
  return (
    <span ref={box} className={`${className} relative`} data-nav-label>
      {/* Mesure invisible du libellé complet (dessinée par le style : le texte n'est pas répété dans la page). */}
      <span ref={full} className="invisible absolute left-0 top-0 whitespace-nowrap before:content-[attr(data-full)]" data-full={label} aria-hidden="true" />
      {useShort ? short : label}
    </span>
  );
}
