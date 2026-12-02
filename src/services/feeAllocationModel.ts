import { allocationRequest, AllocationApiError } from "./feeAllocation";
import type { ModelCatalogEntry, ModelChoices, ModelFee, ModelSnapshot } from "../../api/_lib/feeAllocationModelPlan.js";

/** Lot 8 — « Utiliser le modèle » de la coordination (Administrateur de l'école, serveur uniquement). */
export type SchoolAllocationModel = {
  schoolId: string; schoolYearId: string; currency: "USD" | "CDF"; coordinationName: string;
  template: ModelSnapshot & { version: number; name: string };
  copy: null | { version: number; snapshot: ModelSnapshot | null; dismissedVersion: number; pendingSubRubrics: boolean; classCategories?: Record<string, string> };
  active: boolean; lockedCount: number; catalog: ModelCatalogEntry[]; fees: ModelFee[];
  /** Lot « Arbre complet » : lignes que la nouvelle version renomme (l'école n'avait pas changé leur nom). */
  renames?: { from: string; to: string }[];
  /** Cas BUMBU : sous-rubriques en attente ajoutées sans phrase (aucune rubrique n'a encore de sous-rubrique). */
  subRubricsWithoutPhrase?: boolean;
};

/** `null` : aucun modèle pour cette école (rien n'est affiché). */
export async function loadSchoolAllocationModel(schoolId: string): Promise<SchoolAllocationModel | null> {
  const result = await allocationRequest<SchoolAllocationModel & { available: boolean }>("get-model", { schoolId });
  if (result.available !== true) return null;
  if (result.schoolId !== schoolId || !result.template || !Array.isArray(result.fees) || !Array.isArray(result.catalog)) throw new AllocationApiError("Modèle de la coordination non confirmé.");
  return result;
}

export type ApplyModelRequest = { requestId: string; version: number; schoolYearId: string; choices: ModelChoices; revisions: Record<string, number>; confirmation?: string };
export const applyAllocationModel = (request: ApplyModelRequest) =>
  allocationRequest<{ version: number; draftCount: number; createdRubrics: string[]; subRubricsUpdated: number; pendingSubRubrics: boolean; skippedCount?: number; renamedRubrics?: number }>("apply-model", request);
export const keepAllocationModelVersion = (request: { requestId: string; version: number; schoolYearId: string }) =>
  allocationRequest<{ dismissedVersion: number }>("keep-model-version", request);

/** Carte à afficher en haut du panneau, ou rien. */
export function modelCardKind(model: SchoolAllocationModel | null): "first" | "update" | "subRubrics" | null {
  if (!model) return null;
  const { version } = model.template, copy = model.copy;
  if (!copy || !copy.version) return copy && copy.dismissedVersion >= version ? null : "first";
  if (version > copy.version) return version > copy.dismissedVersion ? "update" : null;
  return copy.pendingSubRubrics && model.active ? "subRubrics" : null;
}
