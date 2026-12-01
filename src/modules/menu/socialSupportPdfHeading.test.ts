import { describe, expect, it } from "vitest";
import type { FeeType, Payment, Student } from "../../types";
import type { SupportDecision } from "../../services/socialSupport";
import { formatCurrencyMoney } from "../../utils/currency";
import { formatDateAtHour } from "../../utils/roleLabels";
import { beneficiariesPdfHeading, beneficiariesPdfTable, supportFeeRows, supportNatureLabel, supportNatures, supportResponsibleLabel, supportResponsiblePdfLabel, type SupportPerson } from "./socialSupportRows";

// 01/12/2026 (décision de Pacifique, 1.52.2) : PDF des Cas sociaux lisible. Affichage seulement, aucun montant ne change.
const NBSP = String.fromCharCode(0xa0);
const people: SupportPerson[] = [{ id: "t1", name: "Jonathan TOVU NGONGO", fonction: "Enseignant" }, { id: "s1", name: "MBALA Jean", fonction: "" }];
const lines = { min: { feeName: "Minerval annuel", officialMinor: 15000000, value: 50, reductionMinor: 7500000, commitmentMinor: 0 } };
const minerval = { id: "min", schoolId: "s", schoolYearId: "y", className: "5ème Primaire", name: "Minerval annuel", amount: 150000 } as unknown as FeeType;
const pupil = { id: "p1", schoolId: "s", schoolYearId: "y", nom: "TOVU", postnom: "MAKANDA", prenom: "Esther", className: "5ème Primaire", status: "ACTIVE",
  financialSupport: { d1: { id: "d1", schoolYearId: "y", lines } } } as unknown as Student;
const payments = [{ id: "pay", schoolId: "s", schoolYearId: "y", studentId: "p1", feeTypeId: "min", amount: 40000 }] as Payment[];
const decision = {
  id: "d1", schoolId: "s", schoolYearId: "y", studentId: "p1", studentName: "TOVU MAKANDA Esther", currency: "CDF", matricule: "", className: "5ème Primaire",
  reason: "personnel", nature: "percent", personnelId: "t1", thirdPartyName: "", observation: "", lines, status: "active", version: 1,
  validUntil: "2027-07-02", createdAt: "", updatedAt: "", history: [],
} as SupportDecision;
const data = { students: [pupil], feeTypes: [minerval], payments };

describe("PDF des Cas sociaux : titre, année, filtres, nom du fichier", () => {
  it("titre et année scolaire en cours ; aucun filtre écrit s'il n'est pas choisi", () => {
    const heading = beneficiariesPdfHeading({ schoolName: "Complexe scolaire Les Bambins", yearNames: ["2026-2027"], filters: [
      { label: "Recherche", value: "" }, { label: "Classe", value: "" }, { label: "Frais", value: undefined }, { label: "Motif", value: undefined }, { label: "Statut", value: "" },
    ] });
    expect(heading.title).toBe("Liste des cas sociaux et prises en charge");
    expect(heading.subtitle).toBe("Année scolaire 2026-2027");
    expect(heading.filename).toBe("Cas-sociaux-Complexe-scolaire-Les-Bambins-2026-2027.pdf");
  });
  it("l'année vient de l'école (pas un texte figé) ; seuls les filtres choisis sont écrits", () => {
    const heading = beneficiariesPdfHeading({ schoolName: "École La Grâce", yearNames: ["2027-2028"], filters: [
      { label: "Recherche", value: "  " }, { label: "Classe", value: "5ème Primaire" }, { label: "Motif", value: "Cas social" }, { label: "Statut", value: "" },
    ] });
    expect(heading.subtitle).toBe("Année scolaire 2027-2028 · Classe : 5ème Primaire · Motif : Cas social");
    expect(heading.filename).toBe("Cas-sociaux-École-La-Grâce-2027-2028.pdf");
  });
  it("nom de fichier sans caractère interdit, sans code ; plusieurs écoles d'une coordination", () => {
    const heading = beneficiariesPdfHeading({ schoolName: "C.S. « Bon/Berger » : Kin?", yearNames: ["2026-2027", "2026-2027"], filters: [] });
    expect(heading.filename).toBe("Cas-sociaux-C.S.-«-Bon-Berger-»-Kin-2026-2027.pdf");
    expect(heading.filename).not.toMatch(/[\\/:*?"<>|]/);
    expect(beneficiariesPdfHeading({ schoolName: "Établissements de la coordination", yearNames: ["2026-2027", "2025-2026"], filters: [] }).subtitle)
      .toBe("Année scolaire 2026-2027 / 2025-2026");
  });
  it("date de génération sans les secondes : « 01/12/2026 à 18 h 54 »", () => {
    expect(formatDateAtHour(new Date(2026, 11, 1, 18, 54, 37)).replaceAll(NBSP, " ")).toBe("01/12/2026 à 18 h 54");
  });
});

describe("PDF des Cas sociaux : responsable et nature", () => {
  it("Personnel de l'école : seulement « NOM, Fonction » dans le PDF ; l'écran garde son texte", () => {
    expect(supportResponsiblePdfLabel(decision, people)).toBe("Jonathan TOVU NGONGO, Enseignant");
    expect(supportResponsiblePdfLabel({ ...decision, personnelId: "s1" }, people)).toBe("MBALA Jean");
    expect(supportResponsiblePdfLabel({ ...decision, personnelId: "parti" }, people)).toBe("Personnel de l’école (membre introuvable)");
    expect(supportResponsiblePdfLabel(decision, null)).toBe("Personnel de l’école");
    expect(supportResponsibleLabel(decision, people)).toBe("Personnel de l’école : enfant de Jonathan TOVU NGONGO, Enseignant");
  });
  it("décisions de la direction et autres motifs : la section, comme avant", () => {
    expect(supportResponsiblePdfLabel({ ...decision, reason: "direction", className: "Maternelle 2" }, people)).toBe("Section maternelle");
    expect(supportResponsiblePdfLabel({ ...decision, reason: "social", className: "5ème Primaire" }, people)).toBe("Section primaire");
  });
  it("nature : Exonération totale, Exonération partielle (pourcentage réel), Montant unique ; formulaire inchangé", () => {
    expect(supportNatureLabel({ nature: "full", lines: {} })).toBe("Exonération totale");
    expect(supportNatureLabel({ nature: "percent", lines }).replaceAll(NBSP, " ")).toBe("Exonération partielle (50 %)");
    expect(supportNatureLabel({ nature: "percent", lines: { a: { ...lines.min, value: 30 } } }).replaceAll(NBSP, " ")).toBe("Exonération partielle (30 %)");
    expect(supportNatureLabel({ nature: "fixed", lines })).toBe("Montant unique");
    expect(supportNatures).toEqual({ fixed: "Réduction en montant fixe", percent: "Réduction en pourcentage", full: "Exonération totale" });
  });
  it("le tableau du PDF montre ces mots et garde les montants au centime, chacun avec son mot", () => {
    const html = beneficiariesPdfTable([decision], data, undefined, people);
    expect(html).toContain("Jonathan TOVU NGONGO, Enseignant");
    expect(html).not.toContain("enfant de");
    expect(html.replaceAll(NBSP, " ")).toContain("Exonération partielle (50 %)");
    for (const row of supportFeeRows(decision, data, { allFees: true })) {
      for (const [word, value] of [["Officiel", row.official], ["Réduction", row.reduction], ["Encaissé", row.paid!], ["Solde", row.remaining!]] as const) {
        expect(html).toContain(`>${word} ${formatCurrencyMoney(value, "CDF")}</span>`);
      }
    }
    expect(supportFeeRows(decision, data)[0]).toMatchObject({ official: 150000, reduction: 75000, paid: 40000, remaining: 35000 });
  });
});
