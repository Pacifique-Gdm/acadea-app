import { describe, expect, it } from "vitest";
import type { FeeType, Payment, Student } from "../../types";
import type { SupportDecision } from "../../services/socialSupport";
import { supportBalance } from "../../../api/_lib/socialSupportMath.js";
import { formatCurrencyMoney } from "../../utils/currency";
import { beneficiariesPdfTable, supportFeeRows, supportNatureLabel, supportReasonLabel, supportResponsibleName } from "./socialSupportRows";

// 30/11/2026 (accord de l'utilisateur) : natures renommées, chiffres écrits une seule fois,
// PDF « Liste des bénéficiaires » sans montant coupé et avec tous les frais de l'élève.
const minerval = { id: "min", schoolId: "s", schoolYearId: "y", className: "3ème A", name: "Minerval annuel", amount: 180000 } as unknown as FeeType;
const fonctionnement = { id: "fon", schoolId: "s", schoolYearId: "y", className: "3ème A", name: "Frais de fonctionnement", amount: 45000 } as unknown as FeeType;
const autreClasse = { id: "aut", schoolId: "s", schoolYearId: "y", className: "6ème B", name: "Frais d'examen", amount: 60000 } as unknown as FeeType;
const josueLines = { min: { feeName: "Minerval annuel", officialMinor: 18000000, value: 60000, reductionMinor: 6000000, commitmentMinor: 0 } };
const josue = {
  id: "j", schoolId: "s", schoolYearId: "y", nom: "ILUNGA", postnom: "TSHIBANGU", prenom: "Josué", className: "3ème A", status: "ACTIVE", matricule: "ECP-0203",
  financialSupport: { d1: { id: "d1", schoolYearId: "y", lines: josueLines } },
} as unknown as Student;
const payments = [{ id: "pay", schoolId: "s", schoolYearId: "y", studentId: "j", feeTypeId: "min", amount: 30000 }] as Payment[];
const decision = {
  id: "d1", schoolId: "s", schoolYearId: "y", studentId: "j", studentName: "ILUNGA TSHIBANGU Josué", currency: "CDF", matricule: "ECP-0203", className: "3ème A",
  reason: "social", nature: "fixed", personnelId: null, thirdPartyName: "", observation: "", lines: josueLines, status: "active", version: 1,
  validUntil: "2027-07-02", createdAt: "", updatedAt: "", history: [],
} as SupportDecision;
const data = { students: [josue], feeTypes: [minerval, fonctionnement, autreClasse], payments };

describe("libellés des prises en charge", () => {
  it("nomme les natures comme la liste déroulante de la 1.46.4 (décision du 30/11), sans changer les valeurs enregistrées", () => {
    expect(supportNatureLabel({ nature: "full", lines: {} })).toBe("Exonération totale");
    expect(supportNatureLabel({ nature: "percent", lines: { a: { ...josueLines.min, value: 50 } } })).toBe("Réduction en pourcentage (50 %)");
    expect(supportNatureLabel({ nature: "fixed", lines: josueLines })).toBe("Réduction en montant fixe");
    expect(supportNatureLabel({ nature: "", lines: {} } as unknown as SupportDecision)).toBe("Non renseignée");
  });
  it("écrit le motif « Autre » et laisse « Non renseigné » aux anciennes décisions sans responsable", () => {
    expect(supportReasonLabel({ reason: "other", otherReasonText: "Enfant orphelin" })).toBe("Autre motif : Enfant orphelin");
    expect(supportReasonLabel({ reason: "social" })).toBe("Cas social");
    expect(supportResponsibleName({})).toBe("");
    expect(supportResponsibleName({ responsibleName: " Paroisse " })).toBe("Paroisse");
  });
});

describe("chiffres d'un bénéficiaire, une seule fois", () => {
  it("reprend exactement les montants de l'ancien « Encaissé et soldes » (même calcul, au centime)", () => {
    const rows = supportFeeRows(decision, data);
    const b = supportBalance(josue, minerval, payments);
    expect(rows).toEqual([{ id: "min", name: "Minerval annuel", official: b.official, reduction: b.reduction, paid: b.paid, remaining: b.remaining }]);
    expect(rows[0]).toMatchObject({ official: 180000, reduction: 60000, paid: 30000, remaining: 90000 });
  });
  it("élève indisponible : montants enregistrés de la décision, sans inventer l'encaissé", () => {
    expect(supportFeeRows(decision, { ...data, students: [] })).toEqual([{ id: "min", name: "Minerval annuel", official: 180000, reduction: 60000, paid: null, remaining: null }]);
  });
  it("le PDF montre tous les frais de l'élève, même sans réduction, pour des soldes justes", () => {
    const rows = supportFeeRows(decision, data, { allFees: true });
    expect(rows.map((row) => row.name)).toEqual(["Minerval annuel", "Frais de fonctionnement"]);
    expect(rows[1]).toMatchObject({ official: 45000, reduction: 0, paid: 0, remaining: 45000 });
  });
});

describe("PDF « Liste des bénéficiaires »", () => {
  const html = beneficiariesPdfTable([decision, { ...decision, id: "d2", responsibleName: "Paroisse Saint-Joseph" }], data);
  it("a les colonnes revues : plus d'Année, de Statut, de Devise ni de Frais / officiel / réduction", () => {
    const headers = [...html.matchAll(/<th><span class="cell-inner">([^<]*)<\/span><\/th>/g)].map((match) => match[1]);
    expect(headers).toEqual(["Élève / classe", "Nature de l’avantage", "Responsable", "Encaissé et soldes"]);
    expect(html).toContain("Réduction en montant fixe");
    expect(html).toContain("<em>Non renseigné</em>");
    expect(html).toContain("Paroisse Saint-Joseph");
  });
  it("aucun montant ne peut être coupé sur deux lignes, une ligne par frais", () => {
    const amount = formatCurrencyMoney(45000, "CDF");
    expect(html).toContain(`<span class="support-amount" style="white-space:nowrap;overflow-wrap:normal;word-break:keep-all">${amount}</span>`);
    const firstCell = html.split("<tr>")[2].split("</td>").at(-2)!;
    expect(firstCell.split("<br />")).toHaveLength(2);
    expect(firstCell).toMatch(/^.*Minerval annuel : officiel <span[^>]*>180.000,00 FC<\/span> · réduction <span[^>]*>60.000,00 FC<\/span> · encaissé <span[^>]*>30.000,00 FC<\/span> · solde <span[^>]*>90.000,00 FC<\/span><br \/>Frais de fonctionnement : officiel <span[^>]*>45.000,00 FC<\/span> · réduction <span[^>]*>0,00 FC<\/span> · encaissé <span[^>]*>0,00 FC<\/span> · solde <span[^>]*>45.000,00 FC<\/span>/s);
    // Tous les chiffres hors des blocs insécables : aucun.
    expect(firstCell.replace(/<span class="support-amount"[^>]*>[^<]*<\/span>/g, "")).not.toMatch(/\d/);
  });
  it("ajoute l'établissement pour la Coordination", () => {
    expect(beneficiariesPdfTable([decision], data, () => "École B")).toContain("<th><span class=\"cell-inner\">Établissement</span></th>");
  });
});
