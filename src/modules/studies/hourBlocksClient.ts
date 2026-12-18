import { useEffect, useState } from "react";
import { resolveApiUrl } from "../../config/apiUrl";
import { useLoadRetry } from "../../hooks/useLoadRetry";
import { getCurrentFirebaseIdToken } from "../../services/auth";
import { alreadyModifiedMessage } from "../../services/staffLabels";
import { userFacingError } from "../../utils/userFacingError";
import type { SchoolSection } from "../../types";
import { DEFAULT_FREE_HOUR_PLACEMENT, type FreeHourPlacement, type FreeHourPlacementSetting } from "./freeHourPlacement";
import type { BlockedHours } from "./studyTypes";

/** Heure réservée telle que le serveur la rend : `canManage` dit si ce compte peut la changer. */
export type ManagedBlockedHours = BlockedHours & { canManage: boolean };
/** Place des heures libres telle que le serveur la rend : seulement l'école et les sections de ce compte. */
export type ManagedFreeHourPlacement = FreeHourPlacementSetting & { canManageSchool: boolean; manageableSections: SchoolSection[] };
const DEFAULT_MANAGED_PLACEMENT: ManagedFreeHourPlacement = { ...DEFAULT_FREE_HOUR_PLACEMENT, canManageSchool: false, manageableSections: [] };
export type BlockedHoursDraft = Pick<BlockedHours, "label" | "section" | "vacation" | "days" | "ranges"> & { id?: string };

async function callHourPlan(body: Record<string, unknown>): Promise<{ blocks: ManagedBlockedHours[]; placement: ManagedFreeHourPlacement }> {
  const token = await getCurrentFirebaseIdToken();
  const response = await fetch(resolveApiUrl("/api/manage-teacher-grading"), {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const payload = await response.json() as { error?: string; code?: string; modifiedBy?: string; blocks?: ManagedBlockedHours[]; placement?: ManagedFreeHourPlacement };
  // 17/12/2026 : changement de l'autre (Directeur ou Préfet) jamais écrasé : « Déjà modifié par [nom, fonction], rechargez. ».
  if (response.status === 409 && payload.code === "schedule-conflict" && typeof body.schoolId === "string") throw new Error(await alreadyModifiedMessage(body.schoolId, payload.modifiedBy));
  if (!response.ok || !Array.isArray(payload.blocks)) throw new Error(payload.error ?? "Les heures réservées sont indisponibles.");
  return { blocks: payload.blocks, placement: payload.placement ?? DEFAULT_MANAGED_PLACEMENT };
}
const callHourBlocks = async (body: Record<string, unknown>) => (await callHourPlan(body)).blocks;

type Scope = { schoolId: string; schoolYearId: string };
export const listHourBlocks = (scope: Scope) => callHourBlocks({ action: "hour-blocks-list", ...scope });
export const saveHourBlock = (scope: Scope, block: BlockedHoursDraft, expectedUpdatedAt?: string) => callHourBlocks({ action: "hour-blocks-save", ...scope, block, expectedUpdatedAt });
export const removeHourBlock = (scope: Scope, block: BlockedHours) => callHourBlocks({ action: "hour-blocks-remove", ...scope, blockId: block.id, expectedUpdatedAt: block.updatedAt });
/** Section absente = toute l'école. Pour une section, « school » lui fait reprendre le choix de l'école. */
export const saveFreeHourPlacement = async (scope: Scope, input: { section?: SchoolSection; placement: FreeHourPlacement | "school"; expectedUpdatedAt?: string }) =>
  (await callHourPlan({ action: "hour-blocks-placement-save", ...scope, ...input })).placement;

/** Une lecture à l'ouverture de l'écran Horaires, puis à chaque flèche ronde de l'en-tête. */
export function useHourBlocks({ schoolId, schoolYearId, userId, refreshToken = 0 }: Scope & { userId: string; refreshToken?: number }) {
  const scope = `${userId}:${schoolId}:${schoolYearId}`;
  const empty = { scope, blocks: [], placement: DEFAULT_MANAGED_PLACEMENT, ready: false, error: "" };
  const [state, setState] = useState<{ scope: string; blocks: ManagedBlockedHours[]; placement: ManagedFreeHourPlacement; ready: boolean; error: string }>(empty);
  const current = state.scope === scope ? state : empty;
  const { token } = useLoadRetry(Boolean(current.error));
  useEffect(() => {
    let active = true;
    callHourPlan({ action: "hour-blocks-list", schoolId, schoolYearId })
      .then(({ blocks, placement }) => { if (active) setState({ scope, blocks, placement, ready: true, error: "" }); })
      .catch((cause) => { if (active) setState((previous) => ({ scope, blocks: previous.scope === scope ? previous.blocks : [], placement: previous.scope === scope ? previous.placement : DEFAULT_MANAGED_PLACEMENT, ready: false, error: userFacingError(cause, "Les heures réservées n’ont pas pu être chargées.") })); });
    return () => { active = false; };
  }, [refreshToken, schoolId, schoolYearId, scope, token]);
  return { ...current,
    setBlocks: (blocks: ManagedBlockedHours[]) => setState((previous) => ({ ...current, ...(previous.scope === scope ? { placement: previous.placement } : {}), scope, blocks, ready: true, error: "" })),
    setPlacement: (placement: ManagedFreeHourPlacement) => setState((previous) => ({ ...current, ...(previous.scope === scope ? { blocks: previous.blocks } : {}), scope, placement, ready: true, error: "" })) };
}
