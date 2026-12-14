import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StudentDetailPage } from "./StudentDetailPage";

// 14/12/2026 : les Directeurs et le Préfet ne chargent ni frais, ni paiements, ni parents.
// Leur fiche élève affichait de faux « 0,00 », « Aucun paiement enregistré » et « Parent : Non renseigné ».
const student = { id: "e1", schoolId: "s", schoolYearId: "y", nom: "KABEYA", postnom: "ILUNGA", prenom: "Marie", sexe: "F", className: "1ère Humanité", matricule: "M-1", status: "ACTIVE", parentId: "p1" };
const render = (extra: Record<string, unknown>) => renderToStaticMarkup(createElement(StudentDetailPage, {
  studentId: "e1", user: { id: "u", role: "study_director", schoolId: "s" }, data: { students: [student], parents: [], feeTypes: [], payments: [], schools: [], schoolYears: [] },
  yearData: { students: [student], parents: [], feeTypes: [], payments: [], auditLogs: [] }, year: { id: "y", schoolId: "s", name: "2026-2027", status: "active" }, school: { id: "s", name: "École fictive" },
  updateData: () => undefined, onBack: () => undefined, createId: () => "x", formatArchiveDate: () => "", canLinkParent: false, ...extra,
} as never));

describe("fiche élève sans données financières chargées", () => {
  it("n'affiche aucun montant, aucun historique de paiements et aucun faux parent", () => {
    const html = render({ showPayments: false, showParent: false });
    expect(html).toContain("KABEYA");
    expect(html).toContain("Informations générales");
    for (const hidden of ["Total frais", "Total payé", "Solde", "0,00", "Paiements", "Historique des paiements", "Aucun paiement", "Parent"]) expect(html).not.toContain(hidden);
  });

  it("garde les paiements et le parent par défaut pour les autres rôles", () => {
    const html = render({});
    for (const shown of ["Total frais", "Historique des paiements", "Parent"]) expect(html).toContain(shown);
  });

  it("est utilisée ainsi par le portail des Directeurs et du Préfet", () => {
    expect(readFileSync("src/modules/studies/StudyDirectorPortal.tsx", "utf8")).toContain("canLinkParent={false} showPayments={false} showParent={false}");
  });
});
