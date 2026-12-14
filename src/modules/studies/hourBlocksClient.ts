import { useEffect, useState } from "react";
import { resolveApiUrl } from "../../config/apiUrl";
import { useLoadRetry } from "../../hooks/useLoadRetry";
import { getCurrentFirebaseIdToken } from "../../services/auth";
import { userFacingError } from "../../utils/userFacingError";
import type { BlockedHours } from "./studyTypes";

/** Heure bloquée telle que le serveur la rend : `canManage` dit si ce compte peut la changer. */
export type ManagedBlockedHours = BlockedHours & { canManage: boolean };
export type BlockedHoursDraft = Pick<BlockedHours, "label" | "section" | "vacation" | "days" | "ranges"> & { id?: string };

async function callHourBlocks(body: Record<string, unknown>): Promise<ManagedBlockedHours[]> {
  const token = await getCurrentFirebaseIdToken();
  const response = await fetch(resolveApiUrl("/api/manage-teacher-grading"), {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const payload = await response.json() as { error?: string; blocks?: ManagedBlockedHours[] };
  if (!response.ok || !Array.isArray(payload.blocks)) throw new Error(payload.error ?? "Les heures bloquées sont indisponibles.");
  return payload.blocks;
}

type Scope = { schoolId: string; schoolYearId: string };
export const listHourBlocks = (scope: Scope) => callHourBlocks({ action: "hour-blocks-list", ...scope });
export const saveHourBlock = (scope: Scope, block: BlockedHoursDraft, expectedUpdatedAt?: string) => callHourBlocks({ action: "hour-blocks-save", ...scope, block, expectedUpdatedAt });
export const removeHourBlock = (scope: Scope, block: BlockedHours) => callHourBlocks({ action: "hour-blocks-remove", ...scope, blockId: block.id, expectedUpdatedAt: block.updatedAt });

/** Une lecture à l'ouverture de l'écran Horaires, puis à chaque flèche ronde de l'en-tête. */
export function useHourBlocks({ schoolId, schoolYearId, userId, refreshToken = 0 }: Scope & { userId: string; refreshToken?: number }) {
  const scope = `${userId}:${schoolId}:${schoolYearId}`;
  const [state, setState] = useState<{ scope: string; blocks: ManagedBlockedHours[]; ready: boolean; error: string }>({ scope, blocks: [], ready: false, error: "" });
  const current = state.scope === scope ? state : { scope, blocks: [], ready: false, error: "" };
  const { token } = useLoadRetry(Boolean(current.error));
  useEffect(() => {
    let active = true;
    listHourBlocks({ schoolId, schoolYearId })
      .then((blocks) => { if (active) setState({ scope, blocks, ready: true, error: "" }); })
      .catch((cause) => { if (active) setState((previous) => ({ scope, blocks: previous.scope === scope ? previous.blocks : [], ready: false, error: userFacingError(cause, "Les heures bloquées n’ont pas pu être chargées.") })); });
    return () => { active = false; };
  }, [refreshToken, schoolId, schoolYearId, scope, token]);
  return { ...current, setBlocks: (blocks: ManagedBlockedHours[]) => setState({ scope, blocks, ready: true, error: "" }) };
}
