import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { historyDay } from "../../utils/auditLabels";
// 29/12/2026 (Pacifique) : un seul bouton « PDF » partagé (PdfButton), icône et mot « PDF », jamais « Télécharger ».

const source = readFileSync(new URL("./PersonnelPayrollHistory.tsx", import.meta.url), "utf8");
const coordination = readFileSync(new URL("../../modules/coordination/CoordinationControl.tsx", import.meta.url), "utf8");

describe("historique Salaire / Prime", () => {
  it("aligne les actions à droite sur une seule ligne pour Caissier et Administrateur", () => {
    expect(source).toContain("grid-cols-[minmax(0,1fr)_auto] items-center");
    expect(source).toContain("flex shrink-0 flex-nowrap items-center");
    expect(source).toContain('<PdfButton title="Bulletin PDF"');
    expect(source.indexOf('title="Modifier le paiement du personnel"')).toBeLessThan(source.indexOf('<PdfButton title="Bulletin PDF"'));
    expect(source).toContain("{allowEdit && <button");
  });
  it("préremplit les composantes et garde les avances déjà imputées en lecture seule", () => {
    for (const field of ["setCnss(String(payment.cnss", "setTax(String(payment.tax", "setDeduction(String(payment.deduction", "setPeriodMonth(payment.periodMonth", "setPaidAt(payment.paidAt"]) {
      expect(source).toContain(field);
    }
    expect(source).toContain("Les avances déjà imputées ne peuvent pas être modifiées");
    expect(source).toContain("MODIFIER CE SALAIRE");
    expect(source).toContain("MODIFIER CETTE PRIME");
  });
  it("écrit la date en jj/mm/aaaa, sans changer la date enregistrée", () => {
    expect(source).toContain('Date : {historyDay(payment.paidAt) || "Non renseignée"}');
    expect(historyDay("2026-12-25")).toBe("25/12/2026");
    expect(historyDay(undefined) || "Non renseignée").toBe("Non renseignée");
    expect(source).toContain("setPaidAt(payment.paidAt)");
  });
  it("au téléphone, place les boutons sous le texte ; dates affichées en jj/mm/aaaa dans les autres écrans de paie", () => {
    expect(source).toContain("max-sm:grid-cols-1");
    const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");
    expect(read("./PersonnelPaymentHistory.tsx")).toContain("Payé le {historyDay(payment.paidAt)}");
    const form = read("./PersonnelPaymentForm.tsx");
    expect(form).toContain("— {historyDay(advance.paidAt)} —");
    expect(form).toContain('<FrenchDateField value={paidAt} onChange={(value) => setPaidAt(value)} />');
  });
  it("renomme seulement Coordination et place l'export après Date fin", () => {
    expect(coordination).toContain('<option value="payroll">Salaire / Prime</option>');
    expect(coordination.indexOf('aria-label="Date fin historique"')).toBeLessThan(coordination.indexOf('runPdfExport(historyKind === "payroll" ? exportPayrollHistory : exportHistory)'));
    expect(coordination).toContain("startDate={historyStart} endDate={historyEnd}");
  });
});
