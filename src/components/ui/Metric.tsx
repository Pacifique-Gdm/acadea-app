/** « compact » : case basse (fiche d'élève, 30/12/2026) ; « wide » : toute la largeur d'une grille à deux colonnes. */
export function Metric({ label, value, compact = false, wide = false }: { label: string; value: string; compact?: boolean; wide?: boolean }) {
  return (
    <div className={`min-w-0 rounded bg-slate-50 ${compact ? "px-2 py-1.5" : "p-2"} ${wide ? "col-span-2" : ""}`.trim()}>
      <p className="break-words text-xs text-slate-500">{label}</p>
      <p className={`break-words font-bold text-ink ${compact ? "text-sm" : ""}`.trim()}>{value}</p>
    </div>
  );
}
