import { createElement } from "react";
import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ParentPortal } from "./ParentPortal";

// Valeurs posées par Vite au moment de la construction.
vi.hoisted(() => Object.assign(globalThis, { __ACADEA_BUILD_ID__: "essai", __ACADEA_APP_VERSION__: "0.0.0" }));

const CLASSE = "4ème Primaire";
const enfant = { id: "e", schoolId: "s", schoolYearId: "y", parentId: "p", nom: "FICTIF", postnom: "ENFANT", prenom: "Un", className: CLASSE, section: "Primaire", status: "ACTIVE" };
const frais = (id: string, name: string, amount: number, className = CLASSE) => ({ id, schoolId: "s", schoolYearId: "y", name, amount, className });

function ecran(feeTypes: unknown[], payments: unknown[] = []) {
  const data = { students: [enfant], parents: [{ id: "p", schoolId: "s", fullName: "Parent Fictif", studentIds: ["e"] }], feeTypes, payments, notifications: [], messages: [], auditLogs: [], valves: [], users: [], expenses: [] };
  const props = {
    user: { id: "u", role: "parent", parentId: "p", schoolId: "s", name: "Parent Fictif", status: "active" },
    data, yearData: data, school: { id: "s", name: "École fictive", currency: "USD" }, year: { id: "y", schoolId: "s", name: "2026-2027", status: "active" },
    updateData: () => undefined, onLogout: () => undefined, renderEnvironmentBanner: () => null, renderHeader: () => null,
    renderBottomNavigation: () => null, renderActivityHistory: () => null, createId: () => "x", maxValveDocumentBytes: 1, childrenUnconfirmed: false,
  } as unknown as ComponentProps<typeof ParentPortal>;
  return renderToStaticMarkup(createElement(ParentPortal, props));
}

const AUCUN = "Aucun frais défini pour cette classe.";
const DETAIL = "Progression par type de frais";
const CARTES = ["Total frais", "Total payé", "Solde"];

describe("Parent : frais affichés selon le nombre de types de la classe", () => {
  it("aucun type : une seule ligne grise, sans pourcentage ni cartes", () => {
    for (const html of [ecran([]), ecran([frais("autre", "Minerval", 200, "6ème Primaire")])]) {
      expect(html).toContain(`<p class="mt-4 text-sm text-slate-500">${AUCUN}</p>`);
      expect(html).not.toContain("data-child-progress");
      for (const text of [DETAIL, ...CARTES]) expect(html).not.toContain(text);
    }
  });

  it("un seul type : pourcentage et cartes, sans le détail en double", () => {
    const html = ecran([frais("f1", "Minerval", 200)], [{ id: "r1", schoolId: "s", schoolYearId: "y", studentId: "e", feeTypeId: "f1", amount: 50, paidAt: "2026-10-01" }]);
    expect(html).toContain('data-child-progress="25"');
    for (const text of CARTES) expect(html).toContain(text);
    for (const text of [DETAIL, AUCUN]) expect(html).not.toContain(text);
  });

  it("deux types : le détail reste affiché", () => {
    const html = ecran([frais("f1", "Minerval", 200), frais("f2", "Frais de construction", 100)]);
    expect(html).toContain('data-child-progress="0"');
    for (const text of [DETAIL, ...CARTES, "Minerval", "Frais de construction"]) expect(html).toContain(text);
    expect(html).not.toContain(AUCUN);
  });
});
