import { resolveApiUrl } from "../config/apiUrl";
import { getCurrentFirebaseIdToken } from "./auth";
import type { AuditLog, FeeType } from "../types";

export type FeeTypeSaveRequest = { schoolYearId: string; requestId: string; editingFeeId?: string; fees: Pick<FeeType, "id" | "name" | "amount" | "className" | "classOptionKey">[] };
export type FeeTypeSaveResult = { fees: FeeType[]; audit: AuditLog; idempotent: boolean };
export type FeeKindAddRequest = { schoolYearId: string; requestId: string; name: string };
export type FeeKindAddResult = { name: string; customFeeKindChoices: string[]; idempotent: boolean };
export type FeeTypeDeleteRequest = { schoolYearId: string; requestId: string; feeTypeId: string };
export type FeeTypeDeleteResult = { feeTypeId: string; audit: AuditLog; idempotent: boolean };
export type FeeArrearsCarryRequest = { schoolYearId: string; requestId: string; feeTypeId: string; carryArrears: boolean; confirmation: string };
export type FeeArrearsHistoryEntry = { kind?: "creation" | "change"; previous: boolean; carryArrears: boolean; actorName: string; createdAt: string };
export type FeeArrearsCarryResult = { feeTypeId: string; carryArrears: boolean; entry: FeeArrearsHistoryEntry | null; idempotent: boolean };
export type FeeArrearsHistoryResult = { feeTypeId: string; carryArrears: boolean; entries: FeeArrearsHistoryEntry[] };

export class FeeTypeSaveError extends Error {
  constructor(message: string, readonly confirmed: boolean, readonly status?: number, readonly code?: string) { super(message); }
}

async function sendFeeRequest(action: "save-fee-types" | "add-fee-kind" | "delete-fee-type" | "set-fee-arrears" | "list-fee-arrears-history", request: FeeTypeSaveRequest | FeeKindAddRequest | FeeTypeDeleteRequest | FeeArrearsCarryRequest | { feeTypeId: string }) {
  const token = await getCurrentFirebaseIdToken();
  const response = await fetch(resolveApiUrl("/api/manage-financial-transaction"), {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ action, ...request }),
  });
  const payload = await response.json().catch(() => ({})) as Partial<FeeTypeSaveResult & FeeKindAddResult & FeeTypeDeleteResult & FeeArrearsCarryResult & FeeArrearsHistoryResult> & { error?: string; code?: string };
  if (!response.ok) {
    const confirmed = [400, 401, 403, 409, 429].includes(response.status);
    throw new FeeTypeSaveError(payload.error ?? "Enregistrement du type de frais non confirmé.", confirmed, response.status, payload.code);
  }
  return payload;
}

export async function addFeeKind(request: FeeKindAddRequest): Promise<FeeKindAddResult> {
  const payload = await sendFeeRequest("add-fee-kind", request);
  if (typeof payload.name !== "string" || !Array.isArray(payload.customFeeKindChoices) || payload.customFeeKindChoices.some(item => typeof item !== "string")) throw new FeeTypeSaveError("Réponse serveur incomplète. Vérifiez la même demande avant de recréer ce libellé.", false);
  return payload as FeeKindAddResult;
}

export async function saveFeeTypes(request: FeeTypeSaveRequest): Promise<FeeTypeSaveResult> {
  const payload = await sendFeeRequest("save-fee-types", request);
  if (!Array.isArray(payload.fees) || !payload.audit) throw new FeeTypeSaveError("Réponse serveur incomplète. Vérifiez l'enregistrement avant toute nouvelle saisie.", false);
  return payload as FeeTypeSaveResult;
}

export async function deleteFeeTypeOnServer(request: FeeTypeDeleteRequest): Promise<FeeTypeDeleteResult> {
  const payload = await sendFeeRequest("delete-fee-type", request);
  if (payload.feeTypeId !== request.feeTypeId || !payload.audit) throw new FeeTypeSaveError("Réponse serveur incomplète. Actualisez la liste avant de supprimer de nouveau ce frais.", false);
  return payload as FeeTypeDeleteResult;
}

/** Interrupteur « Arriéré : oui / non » d'un frais : le serveur vérifie la phrase tapée et garde l'historique. */
export async function setFeeArrearsCarryOnServer(request: FeeArrearsCarryRequest): Promise<FeeArrearsCarryResult> {
  const payload = await sendFeeRequest("set-fee-arrears", request);
  if (payload.feeTypeId !== request.feeTypeId || payload.carryArrears !== request.carryArrears) throw new FeeTypeSaveError("Réponse serveur incomplète. Rechargez avec la flèche de l'en-tête avant de recommencer.", false);
  return payload as FeeArrearsCarryResult;
}

export async function loadFeeArrearsHistory(feeTypeId: string): Promise<FeeArrearsHistoryResult> {
  const payload = await sendFeeRequest("list-fee-arrears-history", { feeTypeId });
  if (payload.feeTypeId !== feeTypeId || !Array.isArray(payload.entries)) throw new FeeTypeSaveError("Historique indisponible.", false);
  return payload as FeeArrearsHistoryResult;
}
