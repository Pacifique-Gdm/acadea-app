import type { ButtonHTMLAttributes } from 'react';
import { ButtonLoading } from '../../components/ui/ButtonLoading';

/** Bouton d'action de la répartition : pendant l'action, le chargement officiel en petit (ButtonLoading)
 * se pose sur le libellé, qui garde sa place ; le bouton ne bouge donc jamais.
 * Description longue (« Génération du PDF… ») si elle tient en entier, sinon le mot court (« PDF… »),
 * sinon la pastille seule : jamais de mot coupé (17/12/2026). */
export function AllocationActionButton({ busy = false, busyLabel, busyShortLabel, children, disabled, className = 'secondary-button', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean; busyLabel: string; busyShortLabel: string; children: string }) {
  return <button {...props} type="button" disabled={disabled || busy} aria-busy={busy} aria-label={busy ? busyLabel : children} className={`${className} inline-grid grid-cols-[minmax(0,auto)] min-h-11 shrink-0 items-center whitespace-nowrap`}>
    <ButtonLoading busy={busy} label={busyLabel} shortLabel={busyShortLabel}>{children}</ButtonLoading>
  </button>;
}
