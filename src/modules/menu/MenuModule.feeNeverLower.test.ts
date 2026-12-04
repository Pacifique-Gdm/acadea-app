import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isLowerFeeAmount } from "../../utils/feeAmountIncrease";
import { FEE_ONLY_INCREASE_MESSAGE, FEE_PAID_CLASS_MESSAGE, FEE_PAID_DELETE_MESSAGE } from "../../utils/feeIncreaseOnly";

// Lot « Frais jamais baissés » (décisions de Pacifique, 1/12/2026).
const source = readFileSync("src/modules/menu/MenuModule.tsx", "utf8");

describe("frais jamais baissés : écran Menu > Frais", () => {
  it("garde les phrases décidées par Pacifique", () => {
    expect(FEE_ONLY_INCREASE_MESSAGE).toBe("Ce frais a déjà été payé : son montant peut seulement être augmenté.");
    expect(FEE_PAID_DELETE_MESSAGE).toContain("ne peut pas être supprimé");
    expect(FEE_PAID_CLASS_MESSAGE).toContain("sa classe ne peut plus être changée");
  });

  it("compare au centime et ne bloque pas un ancien frais sans montant lisible", () => {
    expect(isLowerFeeAmount(100, 99.99)).toBe(true);
    expect(isLowerFeeAmount(100, 100)).toBe(false);
    expect(isLowerFeeAmount(100, 150)).toBe(false);
    expect(isLowerFeeAmount(null, 10)).toBe(false);
  });

  it("refuse la baisse et le changement de classe d'un frais payé AVANT la phrase de confirmation", () => {
    const lower = source.indexOf("if (editedFee && editingFeePaid && isLowerFeeAmount(editedFee.amount, amount)) { setFeeSaveError(FEE_ONLY_INCREASE_MESSAGE); return; }");
    const paidClass = source.indexOf("setFeeSaveError(FEE_PAID_CLASS_MESSAGE);");
    const confirmation = source.indexOf('if (editingFeeId && confirmation !== "MODIFIER CE FRAIS")');
    expect(lower).toBeGreaterThan(0);
    expect(paidClass).toBeGreaterThan(lower);
    expect(confirmation).toBeGreaterThan(paidClass);
  });

  it("affiche le montant actuel sous le champ pendant une modification", () => {
    expect(source).toContain('data-testid="fee-current-amount"');
    expect(source).toContain("frais déjà payé : il peut seulement être augmenté.");
    // Les paiements arrivent parfois après l'ouverture de l'écran : jamais affirmer « aucun paiement ».
    expect(source).toContain("dès le premier paiement reçu, il pourra seulement être augmenté.");
    expect(source).not.toContain("aucun paiement reçu");
  });

  it("laisse partir au serveur la baisse d'un frais sans paiement connu (aucune écriture directe)", () => {
    expect(source).toContain("const editingFeePaid = Boolean(editingFee && data.payments.some((payment) => payment.feeTypeId === editingFee.id));");
    expect(source).toContain("await saveFeeTypes(request);");
    expect(source).not.toMatch(/(updateDoc|setDoc)\([^)]*feeTypes/);
  });

  it("prend le journal de suppression du serveur au lieu d'en fabriquer un dans le navigateur", () => {
    expect(source).toContain("const { audit: feeAuditLog } = await deleteFeeType(user, fee);");
    expect(source).not.toContain("a supprimé le type de frais");
  });
});
