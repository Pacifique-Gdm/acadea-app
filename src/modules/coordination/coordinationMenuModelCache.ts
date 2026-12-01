import type { CoordinationReadModel, CoordinationReadPart } from "../../services/coordinationReadModel";

/** Lot lectures 3, étape 2 : parties du modèle déjà lues pendant la session du Menu Coordination.
 * La clé (coordination, écoles, Sous-coordination, refreshToken) change à chaque actualisation :
 * tout est alors relu. Avec la même clé, rouvrir un tiroir ne relit rien. */
export type CoordinationMenuModelCache = { scope: string; model: CoordinationReadModel; parts: ReadonlySet<CoordinationReadPart> };

export const emptyCoordinationMenuModelCache = (model: CoordinationReadModel): CoordinationMenuModelCache => ({ scope: "", model, parts: new Set() });

/** Parties encore à lire pour un tiroir. Une autre clé repart d'un modèle vide. */
export function coordinationMenuMissingParts(cache: CoordinationMenuModelCache, scope: string, needed: readonly CoordinationReadPart[], empty: CoordinationReadModel) {
  const base = cache.scope === scope ? cache : { scope, model: empty, parts: new Set<CoordinationReadPart>() };
  return { base, missing: needed.filter((part) => !base.parts.has(part)) };
}

/** Ajoute au modèle les parties qui viennent d'être lues ; les autres restent telles quelles. */
export function mergeCoordinationMenuParts(base: CoordinationMenuModelCache, fresh: CoordinationReadModel, read: readonly CoordinationReadPart[]): CoordinationMenuModelCache {
  const model = { ...base.model } as Record<CoordinationReadPart, unknown>;
  for (const part of read) model[part] = fresh[part] ?? [];
  return { scope: base.scope, model: model as CoordinationReadModel, parts: new Set([...base.parts, ...read]) };
}
