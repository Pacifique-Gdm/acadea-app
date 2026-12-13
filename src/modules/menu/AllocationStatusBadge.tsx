// 1.73.2 (Pacifique) : l'état de la Répartition dans l'école, en petite étiquette, pour tous les rôles.
// « ACTIVE » et l'ancien état « PAUSED » (traité comme actif depuis le lot 27a) = « Répartition active » (verte) ;
// « EN_PREPARATION » ou rien d'activé = « Répartition inactive » (grise). Aucun montant ni calcul ici.
export const allocationIsActive = (status?: string | null) => status === "ACTIVE" || status === "PAUSED";
export const allocationStatusLabel = (active: boolean) => active ? "Répartition active" : "Répartition inactive";

export function AllocationStatusBadge({ active, prefix }: { active: boolean; prefix?: string }) {
  return <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${active ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-600"}`} data-allocation-status={active ? "active" : "inactive"}>
    <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${active ? "bg-emerald-600" : "bg-slate-400"}`} />{prefix ? `${prefix} : ` : ""}{allocationStatusLabel(active)}
  </span>;
}
