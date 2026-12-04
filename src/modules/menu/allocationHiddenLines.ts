import type { AllocationRow, AllocationSubLine } from "../../utils/feeAllocationView";

/**
 * Petit lot 1.53.5 — décision de Pacifique (4/12/2026), AFFICHAGE SEUL du drawer « Répartition des frais » :
 * 1. une ligne « ↳ » ou « ↳↳ » dont TOUT vaut 0 (prévu, encaissé, ouverture, reçu, dépensé, disponible) est cachée ;
 *    une ligne avec un prévu mais sans argent reste visible ;
 * 2. un « Reste » à 0 % (ses sœurs en pourcentage font 100 %) est toujours caché, même s'il garde quelques centimes
 *    d'arrondi. Ces centimes restent comptés dans la ligne parente et dans le total : aucun total ne change.
 * Garde-fou : si le « Reste » a un vrai prévu (au moins 0,01 % du prévu de sa ligne parente, par exemple une
 * sous-rubrique retirée pour les cas sociaux), il n'est pas « à 0 % » et reste visible.
 * Rien n'est recalculé : les lignes sont seulement retirées de l'écran (le PDF ne change pas).
 * Une rubrique (1er niveau) n'est jamais cachée ici : la cacher changerait le total affiché.
 */
const isRest = (line: AllocationSubLine) => line.id === "UNALLOCATED" || line.id.endsWith("/UNALLOCATED");

const allZero = (line: AllocationSubLine) => [line.plannedMinor ?? 0, line.receivedMinor ?? 0, line.openingMinor ?? 0, line.cumulativeReceivedMinor,
  line.cumulativeSpentMinor, line.availableMinor].every((value) => value === 0);

/** Pourcentage d'une ligne en points de base (« 65 % » → 6500), ou null si ce n'est pas un pourcentage (montant fixe). */
export function shareBasisPoints(share: string | undefined): number | null {
  const match = share?.replace(/[\s\u00a0\u202f]/g, "").match(/^(\d+(?:,\d+)?)%$/);
  return match ? Math.round(Number(match[1].replace(",", ".")) * 100) : null;
}

/** Les sœurs du « Reste » sont toutes en pourcentage et font exactement 100 %. */
const fullGroup = (siblings: AllocationSubLine[]) => {
  if (!siblings.length) return false;
  const points = siblings.map((line) => shareBasisPoints(line.tree?.share));
  return points.every((value) => value !== null) && points.reduce<number>((n, value) => n + (value ?? 0), 0) === 10000;
};

const restAtZeroPercent = (rest: AllocationSubLine, siblings: AllocationSubLine[], parentPlanned: number | null | undefined) => {
  if (!fullGroup(siblings)) return false;
  const planned = rest.plannedMinor;
  if (planned === null || planned === undefined || !parentPlanned) return true;
  return Math.abs(planned) * 10000 < Math.abs(parentPlanned);
};

/** Lignes « ↳ » et « ↳↳ » visibles d'une rubrique (l'ordre est gardé). */
export function visibleTreeLines(lines: AllocationSubLine[], rubricPlanned: number): AllocationSubLine[] {
  const subs = lines.filter((line) => line.level !== 3 && !isRest(line));
  return lines.filter((line) => {
    if (allZero(line)) return false;
    if (!isRest(line)) return true;
    if (line.level !== 3) return !restAtZeroPercent(line, subs, rubricPlanned);
    const parent = lines.find((item) => item.id === line.parentId);
    const children = lines.filter((item) => item.level === 3 && item.parentId === line.parentId && !isRest(item));
    return !restAtZeroPercent(line, children, parent?.plannedMinor);
  });
}

/** Applique la règle à chaque tableau du drawer ; les rubriques et leurs montants ne changent pas. */
export function withHiddenZeroLines<T extends Record<string, AllocationRow[]>>(tables: T): T {
  return Object.fromEntries(Object.entries(tables).map(([name, rows]) => [name, rows.map((row) => row.financial && row.subLines?.length
    ? { ...row, subLines: visibleTreeLines(row.subLines, row.amountMinor) } : row)])) as T;
}
