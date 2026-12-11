import { feeCarriesArrears } from "../../utils/feeArrearsCarry.js";
import type { FeeType } from "../../types";

// Lot « Arriérés par type de frais » : un frais sans réglage (créé avant l'interrupteur) affiche « Arriéré : oui ».
/** Étiquette de la liste des types de frais. Jamais de montant : seulement oui / non. */
export function FeeArrearsTag({ fee }: { fee: Pick<FeeType, "carryArrears"> }) {
  const carry = feeCarriesArrears(fee);
  return <span data-testid="fee-arrears-tag" className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-bold ${carry ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-300 bg-slate-100 text-slate-600"}`}>Arriéré : {carry ? "oui" : "non"}</span>;
}
