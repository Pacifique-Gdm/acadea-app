import { FunnelX } from "lucide-react";

/** Bouton « Réinitialiser » des filtres, commun à l'Accueil (1.79.4) et au Contrôle (demande de Pacifique, 16/12/2026) :
 * au téléphone l'icône « filtre barré » seule (le nom reste lu par les lecteurs d'écran et affiché au survol),
 * à partir de 640 px le mot « Réinitialiser ». `className` ajoute seulement la place dans une grille. */
export function ResetFiltersButton({ onClick, className = "", accueil = false }: { onClick: () => void; className?: string; accueil?: boolean }) {
  return (
    <button onClick={onClick} type="button" aria-label="Réinitialiser" title="Réinitialiser" data-accueil-reinitialiser={accueil || undefined} className={`inline-flex items-center justify-center rounded border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-600 transition hover:border-mint hover:text-mint${className ? ` ${className}` : ""}`}>
      <FunnelX aria-hidden="true" className="h-4 w-4 sm:hidden" data-compact-show />
      <span className="hidden sm:inline" data-compact-hide>Réinitialiser</span>
    </button>
  );
}
