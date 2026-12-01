// Lot lectures 3, étape 3 : journal des vrais changements reçus par l'écoute de la Coordination,
// transmis à la grille du Contrôle. Sans école ou sans genre connu (schoolIds ou collections
// absents) : au moindre doute, la grille recharge tout, comme avant.
export type ControlChange = { seq: number; schoolIds?: string[]; collections?: string[] };
export const CONTROL_CHANGE_LOG_SIZE = 50;

export function appendControlChange(log: readonly ControlChange[], change: Omit<ControlChange, "seq">): ControlChange[] {
  const seq = (log.at(-1)?.seq ?? 0) + 1;
  return [...log, { seq, ...change }].slice(-CONTROL_CHANGE_LOG_SIZE);
}

// Ces changements ne touchent pas les frais prévus ni la liste des élèves : seuls les paiements
// changent un solde ; dépenses et autres entrées n'apparaissent pas dans la grille.
const LIGHT_COLLECTIONS = new Set(["payments", "expenses", "cashInflows"]);

export type ControlChangePlan = { kind: "none" } | { kind: "full" } | { kind: "payments"; schoolIds: string[] };

/** Que faire des changements arrivés depuis `seenSeq` ?
 * - « full » : relecture complète (comme avant) si un changement n'est pas un paiement, une
 *   dépense ou une entrée, si l'école est inconnue, si des changements ont été perdus, ou si un
 *   filtre de montant ou d'arriérés est actif (la ligne pourrait sortir du filtre) ;
 * - « payments » : relire seulement les paiements des élèves affichés de ces écoles ;
 * - « none » : rien à relire. */
export function planControlChanges(log: readonly ControlChange[], seenSeq: number, filtersActive: boolean): ControlChangePlan {
  const fresh = log.filter((change) => change.seq > seenSeq);
  if (!fresh.length) return { kind: "none" };
  if (fresh[0].seq !== seenSeq + 1) return { kind: "full" };
  const schools = new Set<string>();
  for (const change of fresh) {
    if (!change.schoolIds?.length || !change.collections?.length || change.collections.some((name) => !LIGHT_COLLECTIONS.has(name))) return { kind: "full" };
    if (change.collections.includes("payments")) change.schoolIds.forEach((schoolId) => schools.add(schoolId));
  }
  if (!schools.size) return { kind: "none" };
  if (filtersActive) return { kind: "full" };
  return { kind: "payments", schoolIds: [...schools] };
}
