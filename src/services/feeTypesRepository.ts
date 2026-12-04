import type { AppUser, AuditLog, FeeType } from "../types";
import { deleteFeeTypeOnServer } from "./feeTypeMutations";

export function canDeleteFeeType(user: AppUser, fee: FeeType) {
  return user.role === "school_admin" && user.status !== "inactive" && user.schoolId === fee.schoolId;
}

// Lot « Frais jamais baissés » : la suppression passe par le serveur, qui refuse
// un frais déjà payé par au moins un élève (les règles de la base l'interdisent au navigateur).
export async function deleteFeeType(user: AppUser, fee: FeeType): Promise<{ audit: AuditLog }> {
  if (!canDeleteFeeType(user, fee)) throw new Error("Suppression de ce type de frais non autorisée.");
  const { audit } = await deleteFeeTypeOnServer({ schoolYearId: fee.schoolYearId, requestId: `fee-delete-${crypto.randomUUID()}`, feeTypeId: fee.id });
  return { audit };
}
