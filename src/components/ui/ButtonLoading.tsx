import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/** Chargement officiel en petit, à l'intérieur d'un bouton (décision de Pacifique, 17/12/2026).
 * Même reflet que l'écran de chargement (LoadingSkeleton), sur une pastille de la couleur du texte,
 * avec une brève description de l'action.
 *
 * Règles (choix C de Pacifique) :
 * - le bouton garde EXACTEMENT sa taille : son contenu normal reste en place, invisible, et le
 *   chargement se pose par-dessus ;
 * - AUCUN MOT COUPÉ : on mesure la place et on montre la description longue (« Chargement des
 *   paiements… ») si elle tient en entier, sinon la courte (« PDF… »), sinon la pastille seule ;
 * - jamais de « … » de coupure (pas de text-overflow) ;
 * - la description longue est toujours lue par les lecteurs d'écran : elle devient le nom du bouton
 *   (pas de zone « status » dans un bouton : les navigateurs l'ignorent pour le nom, 18/12/2026). */
export type ButtonLoadingMode = "long" | "short" | "dot";

/** Largeur de la pastille (w-5) et de l'espace qui la suit (gap-1.5), en pixels. */
export const BUTTON_LOADING_PILL = 20;
export const BUTTON_LOADING_GAP = 6;

/** Choix sûr : la description longue, puis la courte, puis la pastille seule. */
export function chooseButtonLoadingMode(available: number, longWidth: number, shortWidth: number): ButtonLoadingMode {
  const fits = (text: number) => text > 0 && BUTTON_LOADING_PILL + BUTTON_LOADING_GAP + text <= available + 0.5;
  if (fits(longWidth)) return "long";
  if (fits(shortWidth)) return "short";
  return "dot";
}

type Props = {
  /** Vrai pendant l'action : sinon le contenu normal est affiché tel quel. */
  busy?: boolean;
  /** Description complète (« Chargement des paiements… »), lue par les lecteurs d'écran. */
  label: string;
  /** Mot court pour un bouton étroit (« PDF… », « Envoi… »). */
  shortLabel: string;
  /** Contenu normal du bouton : il garde la place pendant le chargement. */
  children: ReactNode;
};

export function ButtonLoading({ busy = true, label, shortLabel, children }: Props) {
  const wrapRef = useRef<HTMLSpanElement>(null);
  const longRef = useRef<HTMLSpanElement>(null);
  const shortRef = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState<{ mode: ButtonLoadingMode; left: number; width: number } | null>(null);

  useLayoutEffect(() => {
    if (!busy) return;
    const wrap = wrapRef.current;
    if (!wrap) return;
    const host = (wrap.closest("[data-loading-box], button, a, [role=button]") as HTMLElement | null) ?? wrap.parentElement ?? wrap;
    const measure = () => {
      const style = getComputedStyle(host);
      const hostRect = host.getBoundingClientRect();
      const wrapRect = wrap.getBoundingClientRect();
      const innerLeft = hostRect.left + (parseFloat(style.borderLeftWidth) || 0) + (parseFloat(style.paddingLeft) || 0);
      const width = Math.max(0, host.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0));
      const mode = chooseButtonLoadingMode(width, longRef.current?.getBoundingClientRect().width ?? 0, shortRef.current?.getBoundingClientRect().width ?? 0);
      setBox((old) => (old && old.mode === mode && Math.abs(old.left - (innerLeft - wrapRect.left)) < 0.5 && Math.abs(old.width - width) < 0.5 ? old : { mode, left: innerLeft - wrapRect.left, width }));
    };
    // L'icône ou le texte posés à côté dans le bouton sont cachés aussi (ils gardent leur place).
    const parent = wrap.parentElement;
    parent?.setAttribute("data-button-loading-host", "");
    measure();
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    observer?.observe(host);
    return () => { observer?.disconnect(); parent?.removeAttribute("data-button-loading-host"); };
  }, [busy, label, shortLabel]);

  if (!busy) return <>{children}</>;
  const mode = box?.mode ?? "dot";
  const text = mode === "long" ? label : mode === "short" ? shortLabel : "";
  return (
    <span ref={wrapRef} data-testid="button-loading" data-mode={mode} className="relative inline-flex min-w-0 max-w-full items-center justify-center [gap:inherit]">
      <span aria-hidden="true" className="invisible inline-flex min-w-0 max-w-full items-center justify-center [gap:inherit]">{children}</span>
      <span aria-hidden="true" className="pointer-events-none invisible absolute left-0 top-0 h-0 w-0 overflow-hidden whitespace-nowrap"><span ref={longRef} className="inline-block">{label}</span><span ref={shortRef} className="inline-block">{shortLabel}</span></span>
      <span data-button-loading-text="" className="absolute inset-y-0 flex items-center justify-center gap-1.5 whitespace-nowrap" style={box ? { left: box.left, width: box.width } : { left: 0, right: 0 }}>
        <span className="sr-only">{label}</span>
        <LoadingPill />
        {text && <span aria-hidden="true">{text}</span>}
      </span>
    </span>
  );
}

const pillColor = { backgroundColor: "color-mix(in srgb, currentColor 22%, transparent)" };

/** La pastille animée, avec le reflet de l'écran de chargement officiel. */
function LoadingPill() {
  return <span aria-hidden="true" className="acadea-shimmer inline-block h-2.5 w-5 shrink-0 rounded-full" style={pillColor} />;
}

/** Message d'une action en cours HORS d'un bouton (« Préparation du reçu PDF… », « Chargement des horaires… ») :
 * même pastille animée, suivie de la description EN ENTIER (elle peut passer à la ligne, jamais coupée). */
export function StatusLoading({ label, inline = false, className = "" }: { label: string; inline?: boolean; className?: string }) {
  const content = <><LoadingPill /><span className="min-w-0 [overflow-wrap:anywhere]">{label}</span></>;
  return inline
    ? <span role="status" aria-live="polite" data-testid="status-loading" className={`inline-flex max-w-full items-center gap-1.5 align-middle ${className}`}>{content}</span>
    : <p role="status" aria-live="polite" data-testid="status-loading" className={`flex max-w-full items-center gap-1.5 ${className}`}>{content}</p>;
}

/** Montant ou valeur pas encore prêts (monnaie en attente) : même pastille, dans une petite case de
 * largeur fixe, avec le mot court s'il tient en entier (« Monnaie… »), sinon la pastille seule. */
export function ValueLoading({ label, shortLabel }: { label: string; shortLabel: string }) {
  return <span data-testid="value-skeleton" data-loading-box="" className="inline-flex w-24 max-w-full items-center justify-end align-middle">
    <ButtonLoading label={label} shortLabel={shortLabel}><span className="inline-block h-5 w-24 max-w-full" /></ButtonLoading>
  </span>;
}
