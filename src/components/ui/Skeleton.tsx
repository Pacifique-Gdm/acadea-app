/** Places gardées pour une donnée pas encore prête, pour que la page ne saute pas quand la valeur arrive.
 * 18/12/2026 (demande de Pacifique, « chargement officiel partout ») : plus de rectangle gris qui clignote ;
 * même reflet que l'écran de chargement officiel (LoadingSkeleton), description lue par les lecteurs d'écran. */

const blockBar = "block rounded bg-slate-200";
const DEFAULT_BLOCK_LABEL = "Chargement des données…";

/** Remplace un bloc entier (bande des arriérés encaissés, graphique, tableau). */
export function BlockSkeleton({ className = "h-24", label, height }: { className?: string; label?: string; height?: number }) {
  return <div role="status" aria-live="polite" data-testid="block-skeleton" aria-busy="true" style={height ? { height } : undefined} className={`min-w-0 overflow-hidden rounded border border-slate-200 bg-white ${className}`}>
    <span className="sr-only">{loadingDescription(label)}</span>
    <div aria-hidden="true" className="acadea-shimmer grid h-full min-w-0 content-start gap-2 p-3">
      <span className={`${blockBar} h-4 w-48 max-w-full`} />
      <span className={`${blockBar} h-3 w-2/3`} />
      <span className={`${blockBar} h-3 w-1/2`} />
    </div>
  </div>;
}

/** « Élèves par classe » → « Chargement : Élèves par classe… » ; une description déjà complète reste telle quelle. */
function loadingDescription(label?: string) {
  if (!label) return DEFAULT_BLOCK_LABEL;
  if (/^(?:Chargement|Recherche|Vérification|Préparation)\b/.test(label)) return label.endsWith("…") ? label : `${label}…`;
  return `Chargement : ${label}…`;
}

/** Place gardée pour les blocs « Indicateurs financiers » (en-tête, barre, 6 montants) et camemberts de l'Accueil. */
export function FinancialKpiSkeleton() {
  return (<>
    <div role="status" aria-live="polite" data-testid="financial-kpi-skeleton" aria-busy="true" className="relief-bloc">
      <span className="sr-only">Chargement des indicateurs financiers…</span>
      <div aria-hidden="true" className="acadea-shimmer min-w-0">
        <div className="flex items-center justify-between gap-3"><span className="h-10 w-48 max-w-[60%] rounded bg-slate-200" /><span className="h-9 w-28 max-w-[35%] rounded bg-slate-200" /></div>
        <div className="mt-4 h-2.5 rounded-full bg-slate-200" />
        <div className="mt-4 grid grid-cols-3 gap-2 sm:gap-4">{Array.from({ length: 6 }, (_, index) => <span key={index} className="h-16 rounded bg-slate-200" />)}</div>
      </div>
    </div>
    <div aria-hidden="true" className="relief-camemberts">{[0, 1].map((index) => <div key={index} className="relief-bloc"><div className="acadea-shimmer h-72 rounded bg-slate-200" /></div>)}</div>
  </>);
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

/** Historique des paiements : blocs gris flous, avec un léger reflet, à la forme du cadre des arriérés. */
export function ArrearsSkeleton() {
  return (
    <div role="status" data-testid="arrears-skeleton" className="mb-4 min-w-0">
      <span className="sr-only">Recherche d'arriérés…</span>
      <div aria-hidden="true" className="acadea-shimmer min-w-0 rounded border border-slate-200 bg-slate-50 p-3">
        <span className={`${bar} h-5 w-56 max-w-full blur-[2px]`} />
        <div className="mt-2 grid gap-2 rounded bg-white p-3">
          <span className={`${bar} h-3.5 w-1/2 blur-[2px]`} />
          <span className={`${bar} h-3.5 w-4/5 blur-[2px]`} />
        </div>
      </div>
    </div>
  );
}

/** Liste des paiements en cours de chargement : mêmes blocs, à la forme des lignes (montant, frais, date, bouton PDF). */
export function PaymentListSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div role="status" data-testid="payment-list-skeleton" className="min-w-0">
      <span className="sr-only">Chargement de l'historique des paiements…</span>
      <div aria-hidden="true" className="acadea-shimmer grid min-w-0 gap-2">{Array.from({ length: count }, (_, index) => (
        <div key={index} className="flex min-w-0 flex-col gap-2 rounded bg-slate-50 p-3 sm:flex-row sm:items-center sm:justify-between">
          <span className={`${bar} h-4 w-3/5 blur-[2px] sm:w-64`} />
          <span className={`${bar} h-8 w-full blur-[2px] sm:w-20`} />
        </div>
      ))}</div>
    </div>
  );
}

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

export function LoadingSkeleton({ label, shape = "rows", count, className = "" }: { label: string; shape?: LoadingShape; count?: number; className?: string }) {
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

