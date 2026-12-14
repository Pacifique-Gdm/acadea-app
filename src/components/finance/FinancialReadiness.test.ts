import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { StudentDetailPage } from "../students/StudentDetailPage";
import { EMPTY_FINANCIAL_RECEIPT, FINANCIAL_KEYS, FinancialGate, financialDataReady, financialScope, markFinancialReceipt, waitsForFinancialData } from "./FinancialReadiness";

// 14/12/2026 : pendant la lecture des paiements, l'Accueil, le Contrôle et la fiche élève
// affichaient des montants calculés sans les paiements (« Solde 215,00 $ » au lieu de 35,00 $).
describe("signal unique « paiements + frais + élèves reçus »", () => {
  const scope = financialScope("ecole-a", "annee-1");

  it("n'est vrai qu'avec les trois lectures de cette école et de cette année", () => {
    let receipt = markFinancialReceipt(EMPTY_FINANCIAL_RECEIPT, scope, ["students", "feeTypes"]);
    expect(financialDataReady(receipt, scope)).toBe(false);
    receipt = markFinancialReceipt(receipt, scope, ["payments"]);
    expect(financialDataReady(receipt, scope)).toBe(true);
  });

  it("ne compte jamais les lectures d'une autre école ou d'une autre année", () => {
    const autreAnnee = markFinancialReceipt(EMPTY_FINANCIAL_RECEIPT, financialScope("ecole-a", "annee-0"), FINANCIAL_KEYS);
    expect(financialDataReady(autreAnnee, scope)).toBe(false);
    const autreEcole = markFinancialReceipt(EMPTY_FINANCIAL_RECEIPT, financialScope("ecole-b", "annee-1"), FINANCIAL_KEYS);
    expect(financialDataReady(autreEcole, scope)).toBe(false);
    // Changement d'année : on repart de zéro, même si l'année d'avant était complète.
    const changement = markFinancialReceipt(markFinancialReceipt(EMPTY_FINANCIAL_RECEIPT, scope, FINANCIAL_KEYS), financialScope("ecole-a", "annee-2"), ["payments"]);
    expect(financialDataReady(changement, financialScope("ecole-a", "annee-2"))).toBe(false);
  });

  it("reste vrai une fois tout reçu (actualisation, hors ligne)", () => {
    const complet = markFinancialReceipt(EMPTY_FINANCIAL_RECEIPT, scope, FINANCIAL_KEYS);
    expect(markFinancialReceipt(complet, scope, ["payments"])).toBe(complet);
    expect(financialDataReady(complet, scope)).toBe(true);
  });

  it("sans école ou sans année, rien n'est jamais prêt", () => {
    expect(financialScope("", "annee-1")).toBe("");
    expect(financialDataReady(markFinancialReceipt(EMPTY_FINANCIAL_RECEIPT, "", FINANCIAL_KEYS), "")).toBe(false);
  });

  it("concerne l'Administrateur, le Caissier et la Secrétaire", () => {
    expect(["school_admin", "cashier", "secretary"].every((role) => waitsForFinancialData(role as never))).toBe(true);
    expect(["parent", "teacher", "study_director", "super_admin"].some((role) => waitsForFinancialData(role as never))).toBe(false);
  });
});

describe("attente à la place des montants", () => {
  const montants = createElement("p", null, "Solde 215,00 $");

  it("montre une attente, jamais un montant, pendant la lecture", () => {
    const html = renderToStaticMarkup(createElement(FinancialGate, { readiness: { pending: true, error: "" } }, montants));
    expect(html).toContain("Chargement des paiements…");
    expect(html).not.toMatch(/Solde|0,00|\$/);
  });

  it("montre un message avec la consigne ↻, sans bouton, si la lecture échoue", () => {
    const html = renderToStaticMarkup(createElement(FinancialGate, { readiness: { pending: true, error: "Connexion impossible.", retry: vi.fn() } }, montants));
    expect(html).toContain("Appuyez sur ↻ en haut pour réessayer");
    expect(html).not.toContain("Réessayer</button>");
    expect(html).not.toMatch(/Solde|215/);
  });

  it("montre l'écran dès que tout est reçu", () => {
    expect(renderToStaticMarkup(createElement(FinancialGate, { readiness: { pending: false, error: "" } }, montants))).toContain("Solde 215,00 $");
  });
});

describe("fiche élève de l'Administrateur et de la Secrétaire pendant la lecture", () => {
  const student = { id: "e1", schoolId: "s", schoolYearId: "y", nom: "KABEYA", postnom: "ILUNGA", prenom: "Marie", sexe: "F", className: "1ère Humanité", classId: "c1", matricule: "M-1", status: "ACTIVE" };
  const fee = { id: "f1", schoolId: "s", schoolYearId: "y", name: "Minerval", amount: 215, classIds: ["c1"] };
  const render = (role: string, extra: Record<string, unknown>) => renderToStaticMarkup(createElement(StudentDetailPage, {
    studentId: "e1", user: { id: "u", role, schoolId: "s" }, data: { students: [student], parents: [], feeTypes: [fee], payments: [], schools: [], schoolYears: [] },
    yearData: { students: [student], parents: [], feeTypes: [fee], payments: [], auditLogs: [] }, year: { id: "y", schoolId: "s", name: "2026-2027", status: "active" }, school: { id: "s", name: "École fictive" },
    updateData: () => undefined, onBack: () => undefined, createId: () => "x", formatArchiveDate: () => "", canLinkParent: false, ...extra,
  } as never));

  for (const role of ["school_admin", "secretary"]) {
    it(`${role} : ni solde ni historique vide pendant l'attente`, () => {
      const html = render(role, { financialLoading: true });
      expect(html).toContain("Chargement des paiements…");
      for (const hidden of ["Total frais", "Total payé", "Solde", "0,00", "215", "Historique des paiements", "Aucun paiement"]) expect(html).not.toContain(hidden);
    });

    it(`${role} : échec de lecture = message avec la consigne ↻, sans montant`, () => {
      const html = render(role, { financialError: "Connexion impossible.", onFinancialRetry: () => undefined });
      expect(html).toContain("Appuyez sur ↻ en haut pour réessayer");
    expect(html).not.toContain("Réessayer</button>");
      for (const hidden of ["Solde", "0,00", "215", "Aucun paiement"]) expect(html).not.toContain(hidden);
    });
  }
});

describe("branchement dans l'application", () => {
  const app = readFileSync("src/App.tsx", "utf8");

  it("Accueil, Contrôle, Rapports et Rapport financier attendent le signal", () => {
    for (const screen of ["<Dashboard ", "<ControlModule", "<ReportsModule ", "<FinancialReportPage"]) {
      expect(app).toMatch(new RegExp(`<FinancialGate readiness=\\{financialReadiness\\}>${screen}`));
    }
  });

  it("les deux fiches élève (Administrateur, Secrétaire) reçoivent l'attente et « Réessayer »", () => {
    expect(app.match(/financialLoading=\{financialReadiness\.pending && !financialReadiness\.error\}/g)).toHaveLength(2);
    expect(app.match(/onFinancialRetry=\{financialReadiness\.retry\}/g)).toHaveLength(2);
  });

  it("les cas sociaux attendent aussi les paiements avant de montrer un solde", () => {
    expect(readFileSync("src/modules/menu/SocialSupportDrawer.tsx", "utf8")).toContain("if (financialReadiness.pending || financialReadiness.error) return <FinancialWaiting");
  });
});
