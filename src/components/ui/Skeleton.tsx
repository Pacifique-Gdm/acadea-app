/** Squelettes gris : ils gardent la place d'une donnée pas encore prête, pour
 * que la page ne saute pas quand la valeur arrive. Aucun texte visible. */

/** Remplace une valeur de carte (même hauteur qu'une ligne de chiffre en text-2xl). */
export function ValueSkeleton({ className = "w-32" }: { className?: string }) {
  return <span data-testid="value-skeleton" aria-hidden="true" className={`inline-block h-8 max-w-full animate-pulse rounded bg-slate-200 align-middle ${className}`} />;
}

/** Remplace un bloc entier (carte « Indicateurs financiers », bande, graphique). */
export function BlockSkeleton({ className = "h-24", label, height }: { className?: string; label?: string; height?: number }) {
  return <div data-testid="block-skeleton" aria-busy="true" aria-label={label} style={height ? { height } : undefined} className={`min-w-0 animate-pulse rounded border border-slate-200 bg-slate-100 ${className}`} />;
}

/** Place gardée pour la carte « Indicateurs financiers » : en-tête, barre, 6 indicateurs et 2 frais. */
export function FinancialKpiSkeleton() {
  return (
    <div data-testid="financial-kpi-skeleton" aria-busy="true" aria-label="Indicateurs financiers" className="min-w-0 animate-pulse rounded border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between gap-3"><span className="h-10 w-48 rounded bg-slate-200" /><span className="h-9 w-28 rounded bg-slate-200" /></div>
      <div className="mt-4 h-3 rounded bg-slate-200" />
      <div className="mt-4 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">{Array.from({ length: 6 }, (_, index) => <span key={index} className="h-14 rounded bg-slate-100" />)}</div>
      <div className="mt-5 grid gap-3">{Array.from({ length: 2 }, (_, index) => <span key={index} className="h-28 rounded bg-slate-100" />)}</div>
      <div className="mt-5 h-52 rounded bg-slate-100" />
    </div>
  );
}

/** Esthétique, point 2 : forme grise animée de l'écran attendu, à la place
 * du texte « Chargement… ». Le texte reste lu par les lecteurs d'écran
 * (caché à l'œil), la silhouette garde la place : jamais de page blanche.
 * - « rows » : lignes de liste ou de tableau ;
 * - « cards » : cartes (icône, titre, chiffre) ;
 * - « screen » : écran entier (titre, cartes, lignes) ;
 * - « line » : une seule ligne courte (solde, petit encadré). */
export type LoadingShape = "rows" | "cards" | "screen" | "line";

const bar = "block rounded bg-slate-200";

function SkeletonRows({ count }: { count: number }) {
  return <div className="grid gap-2">{Array.from({ length: count }, (_, index) => (
    <div key={index} className="flex min-w-0 items-center gap-3 rounded border border-slate-100 bg-white p-3">
      <span className="h-8 w-8 shrink-0 rounded-full bg-slate-200" />
      <span className="grid min-w-0 flex-1 gap-2"><span className={`${bar} h-3 w-2/5`} /><span className={`${bar} h-3 w-1/4 bg-slate-100`} /></span>
      <span className={`${bar} h-3 w-16 shrink-0`} />
    </div>
  ))}</div>;
}

function SkeletonCards({ count }: { count: number }) {
  return <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: count }, (_, index) => (
    <div key={index} className="grid min-w-0 gap-3 rounded border border-slate-100 bg-white p-4">
      <span className="h-9 w-9 rounded bg-slate-200" />
      <span className={`${bar} h-3 w-1/2`} />
      <span className={`${bar} h-7 w-2/3`} />
    </div>
  ))}</div>;
}

export function LoadingSkeleton({ label = "Chargement…", shape = "rows", count, className = "" }: { label?: string; shape?: LoadingShape; count?: number; className?: string }) {
  return (
    <div role="status" aria-live="polite" data-testid="loading-skeleton" data-shape={shape} className={`min-w-0 ${className}`}>
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className="acadea-shimmer min-w-0">
        {shape === "line" && <span className={`${bar} h-4 w-48 max-w-full`} />}
        {shape === "rows" && <SkeletonRows count={count ?? 4} />}
        {shape === "cards" && <SkeletonCards count={count ?? 3} />}
        {shape === "screen" && <div className="grid min-w-0 gap-4 p-3 sm:p-6">
          <span className={`${bar} h-7 w-56 max-w-full`} />
          <SkeletonCards count={count ?? 3} />
          <SkeletonRows count={4} />
        </div>}
      </div>
    </div>
  );
}
