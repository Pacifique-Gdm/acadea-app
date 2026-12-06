import { describe, expect, it } from "vitest";
import type { FeeType, Payment, Student } from "../../types";
import type { SupportDecision } from "../../services/socialSupport";
import { supportBalance } from "../../../api/_lib/socialSupportMath.js";
import { formatCurrencyMoney } from "../../utils/currency";
import { beneficiariesPdfTable, supportFeeRows, supportNatureLabel, supportReasonLabel, supportResponsibleLabel, supportSectionLabel, type SupportPerson } from "./socialSupportRows";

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
  // 01/12/2026 (accord de Pacifique, 1.52.2) : mots affichés décidés le 01/12 ; la liste déroulante garde les siens.
  it("nomme les natures avec les mots affichés décidés le 01/12, sans changer les valeurs enregistrées", () => {
    expect(supportNatureLabel({ nature: "full", lines: {} })).toBe("Exonération totale");
    expect(supportNatureLabel({ nature: "percent", lines: { a: { ...josueLines.min, value: 50 } } }).replaceAll(String.fromCharCode(0xa0), " ")).toBe("Exonération partielle (50 %)");
    expect(supportNatureLabel({ nature: "fixed", lines: josueLines })).toBe("Montant unique");
    expect(supportNatureLabel({ nature: "", lines: {} } as unknown as SupportDecision)).toBe("Non renseignée");
  });
  // 01/12/2026 (accord de Pacifique) : plus de « Non renseigné » ; un responsable écrit à la main n'est plus affiché.
  it("écrit le motif « Autre » ; une ancienne décision sans responsable affiche la section, un responsable écrit n'est plus affiché", () => {
    expect(supportReasonLabel({ reason: "other", otherReasonText: "Enfant orphelin" })).toBe("Autre motif : Enfant orphelin");
    expect(supportReasonLabel({ reason: "social" })).toBe("Cas social");
    expect(supportResponsibleLabel({ reason: "social", personnelId: null, className: "5ème Primaire" }, [])).toBe("Section primaire");
    const written = { reason: "social", personnelId: null, className: "5ème Primaire", responsibleName: "Paroisse" };
    expect(supportResponsibleLabel(written, [])).toBe("Section primaire");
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
  const html = beneficiariesPdfTable([{ ...decision, className: "5ème Primaire" }, { ...decision, id: "d2", className: "5ème Primaire", responsibleName: "Paroisse Saint-Joseph" }], data);
  // 01/12/2026 (accord de Pacifique) : colonne Motif ajoutée, responsable calculé (plus de « Non renseigné »).
  it("a les colonnes revues : Motif ajouté ; plus d'Année, de Statut, de Devise ni de Frais / officiel / réduction", () => {
    const headers = [...html.matchAll(/<th><span class="cell-inner">([^<]*)<\/span><\/th>/g)].map((match) => match[1]);
    expect(headers).toEqual(["Élève / classe", "Motif", "Nature de l’avantage", "Responsable", "Encaissé et soldes"]);
    expect(html).toContain("Montant unique");
    expect(html).toContain("Cas social");
    expect(html).not.toContain("Non renseigné");
    expect(html).not.toContain("Paroisse Saint-Joseph");
    expect(html.match(/Section primaire/g)).toHaveLength(2);
  });
  // 01/12/2026 : chaque mot dans le même bloc que son montant (« officiel$200,00 » vu dans le PDF).
  it("aucun montant ne peut être coupé ni collé à un mot : nom du frais sur sa ligne, puis chaque mot avec son montant", () => {
    const amount = formatCurrencyMoney(45000, "CDF");
    expect(html).toContain(`<span class="support-amount" style="display:inline-block;white-space:nowrap;overflow-wrap:normal;word-break:keep-all;margin-right:12px">Officiel ${amount}</span>`);
    const firstCell = html.split("<tr>")[2].split("</td>").at(-2)!;
    expect(firstCell.match(/<strong class="support-fee-name"/g)).toHaveLength(2);
    expect(firstCell).toMatch(/Minerval annuel<\/strong><span[^>]*>Officiel 180.000,00.FC<\/span> <span[^>]*>Réduction 60.000,00.FC<\/span> <span[^>]*>Encaissé 30.000,00.FC<\/span> <span[^>]*>Solde 90.000,00.FC<\/span><strong[^>]*>Frais de fonctionnement<\/strong><span[^>]*>Officiel 45.000,00.FC<\/span> <span[^>]*>Réduction 0,00.FC<\/span> <span[^>]*>Encaissé 0,00.FC<\/span> <span[^>]*>Solde 45.000,00.FC<\/span>/s);
    // Tous les chiffres hors des blocs insécables : aucun. Le mot et son montant restent dans le même bloc ;
    // entre deux blocs, une seule espace (passage à la ligne permis), l'écart visible venant de la marge.
    expect(firstCell.replace(/<span class="support-amount"[^>]*>[^<]*<\/span>/g, "")).not.toMatch(/\d/);
    expect(firstCell).not.toMatch(/<\/span>\s{2,}<span/);
    expect(firstCell).not.toMatch(/(Officiel|Réduction|Encaissé|Solde)<\/span>/);
  });
  it("ajoute l'établissement pour la Coordination", () => {
    expect(beneficiariesPdfTable([decision], data, () => "École B")).toContain("<th><span class=\"cell-inner\">Établissement</span></th>");
  });
});

// 01/12/2026 (décision de Pacifique) : responsable calculé à l'affichage, jamais écrit.
describe("responsable calculé", () => {
  const people: SupportPerson[] = [
    { id: "t1", name: "KALALA MUJINGA Thérèse", fonction: "Enseignant" },
    { id: "srv", name: "MBALA Jean", fonction: "Sentinelle" },
  ];
  it("section lue dans la classe : maternelle, primaire, secondaire - CTEB, secondaire - Humanité, non déterminée", () => {
    expect(supportSectionLabel("Maternelle 2")).toBe("Section maternelle");
    expect(supportSectionLabel("1ère Primaire")).toBe("Section primaire");
    expect(supportSectionLabel("5ème Primaire B")).toBe("Section primaire");
    expect(supportSectionLabel("7ème CTEB")).toBe("Section secondaire - CTEB");
    expect(supportSectionLabel("8ème CETB")).toBe("Section secondaire - CTEB");
    expect(supportSectionLabel("2ème Humanité")).toBe("Section secondaire - Humanité");
    expect(supportSectionLabel("4ème Commerciale et Gestion")).toBe("Section secondaire - Humanité");
    expect(supportSectionLabel("3ème Scientifique")).toBe("Section secondaire - Humanité");
    expect(supportSectionLabel("")).toBe("Section non déterminée");
    expect(supportSectionLabel(undefined)).toBe("Section non déterminée");
    expect(supportSectionLabel("Classe spéciale")).toBe("Section non déterminée");
  });
  it("Personnel de l'école : enfant du membre choisi, avec sa fonction ; membre parti : introuvable", () => {
    const base = { reason: "personnel", className: "2ème Maternelle" };
    expect(supportResponsibleLabel({ ...base, personnelId: "t1" }, people)).toBe("Personnel de l’école : enfant de KALALA MUJINGA Thérèse, Enseignant");
    expect(supportResponsibleLabel({ ...base, personnelId: "srv" }, people)).toBe("Personnel de l’école : enfant de MBALA Jean, Sentinelle");
    expect(supportResponsibleLabel({ ...base, personnelId: "parti" }, people)).toBe("Personnel de l’école (membre introuvable)");
    expect(supportResponsibleLabel({ ...base, personnelId: null }, people)).toBe("Personnel de l’école (membre introuvable)");
    // Liste du personnel non disponible pour ce compte (Coordination) : rien d'inventé.
    expect(supportResponsibleLabel({ ...base, personnelId: "t1" }, null)).toBe("Personnel de l’école");
  });
  it("tous les autres motifs : la section, même si un membre du personnel ou un responsable écrit existe", () => {
    for (const reason of ["social", "scholarship", "direction", "other"]) {
      expect(supportResponsibleLabel({ reason, personnelId: "t1", className: "7ème CTEB", responsibleName: "ONG Espoir" } as never, people)).toBe("Section secondaire - CTEB");
    }
  });
  it("année passée : la classe enregistrée dans la décision, pas la classe actuelle de l'élève", () => {
    const past = { ...decision, schoolYearId: "y0", className: "6ème Primaire" };
    const promoted = { ...josue, className: "7ème CTEB" } as Student;
    expect(supportResponsibleLabel(past, people)).toBe("Section primaire");
    expect(beneficiariesPdfTable([past], { ...data, students: [promoted] })).toContain("Section primaire");
  });
  it("ne lit ni n'écrit rien dans la décision : décision et montants identiques au centime avant et après", () => {
    const old = { ...decision, className: "5ème Primaire", responsibleName: "Paroisse" };
    const frozen = JSON.stringify(old);
    const rowsBefore = JSON.stringify(supportFeeRows(old, data, { allFees: true }));
    supportResponsibleLabel(old, people);
    const html = beneficiariesPdfTable([old], data, undefined, people);
    expect(JSON.stringify(old)).toBe(frozen);
    expect(JSON.stringify(supportFeeRows(old, data, { allFees: true }))).toBe(rowsBefore);
    // Les montants du PDF sont exactement ceux du calcul habituel.
    for (const row of supportFeeRows(old, data, { allFees: true })) {
      expect(html).toContain(`Officiel ${formatCurrencyMoney(row.official, "CDF")}`);
      expect(html).toContain(`Réduction ${formatCurrencyMoney(row.reduction, "CDF")}`);
      expect(html).toContain(`Encaissé ${formatCurrencyMoney(row.paid!, "CDF")}`);
      expect(html).toContain(`Solde ${formatCurrencyMoney(row.remaining!, "CDF")}`);
    }
  });
});
