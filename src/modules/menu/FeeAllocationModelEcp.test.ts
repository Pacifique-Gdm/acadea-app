// « Modèle ECP » (30/11/2026) — version 2, écran « Utiliser le modèle » de l'école (maquette acceptée).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AllocationModelScreen } from "./FeeAllocationModel";
import type { SchoolAllocationModel } from "../../services/feeAllocationModel";

const fc = (amount: number) => ({ fixedCdfMinor: amount * 100 });
const template = {
  version: 1, name: "ECP Kinshasa 2026-2027",
  categories: [
    { id: "catmaternel", name: "Enseignement Maternel", section: "Maternelle" as const, options: [] },
    { id: "catnormal01", name: "Enseignement normal", section: "Secondaire" as const, options: [{ name: "Pédagogie générale", aliases: [] }] },
    { id: "catcommerce", name: "Ens. Sec. Technique Social, Commercial et assimilé", section: "Secondaire" as const, options: [{ name: "Commerciale et Gestion", aliases: ["COMM & GESTION"] }] },
  ],
  rubrics: [
    { id: "fonction001", name: "Fonctionnement", subRubrics: [] },
    { id: "ecc00000001", name: "Frais ECC", subRubrics: [{ id: "synodeprov1", name: "Synode provincial ECC / Kinshasa", basisPoints: 2000 }] },
    { id: "appui000001", name: "Appui aux besoins des enseignants", subRubrics: [{ id: "debout00001", name: "Enseignants debout", basisPoints: 9300 }, { id: "assis000001", name: "Assis", basisPoints: 700 }] },
  ],
  feeTypes: [{ id: "fraisscol01", label: "Frais scolaires", allocations: [
    { rubricId: "fonction001", mode: "category" as const, byCategory: { catmaternel: fc(21000), catnormal01: fc(50000), catcommerce: fc(58000) } },
    { rubricId: "ecc00000001", mode: "fixed" as const, ...fc(20000) },
    { rubricId: "appui000001", mode: "rest" as const },
  ] }],
  defaultAllocations: [],
};
const fee = (id: string, className: string, amount: number, option = "") => ({ id, name: "Frais scolaires", label: "Frais scolaires", amountMinor: amount * 100, draftRevision: 0, rubrics: [],
  className, classOptionKey: option ? `${className}::option::${option}` : null, typeId: className.includes("Primaire") ? "default" : "fraisscol01" });
const screen = (fees: ReturnType<typeof fee>[]) => renderToStaticMarkup(createElement(AllocationModelScreen, { onClose: () => {}, onSaved: () => {},
  model: { schoolId: "s", schoolYearId: "y", currency: "CDF", coordinationName: "Coordination", template, copy: null, active: false, lockedCount: 0, catalog: [], fees } as unknown as SchoolAllocationModel }))
  .replace(/[\u00a0\u202f]/g, " ");
const base = [fee("f1", "Maternelle 1", 150000), fee("f2", "4ème Primaire", 10000), fee("f3", "3ème Humanité", 300000, "COMM & GESTION")];

describe("écran « Utiliser le modèle » : modèle ECP", () => {
  it("vos classes et leur catégorie : montant, autre nom reconnu, Primaire en phrase claire (sans « aucun » seul)", () => {
    const html = screen(base);
    for (const text of ["Vos classes et leur catégorie", "Enseignement Maternel", "21 000,00 FC", "58 000,00 FC", "✓ reconnue (autre nom « COMM &amp; GESTION »)",
      "Primaire (gratuité) — non concernée", "Aucun montant fixe", "Votre choix est retenu pour la prochaine fois."]) expect(html).toContain(text);
    expect(html).not.toMatch(/>aucun</);
  });
  it("exemple de calcul juste au centime : 58 000 + 20 000 + 222 000 = 300 000,00 ; tout rempli, « Créer le brouillon » actif", () => {
    const html = screen(base);
    for (const text of ["Exemple : Frais scolaires 3ème Humanité — COMM &amp; GESTION, 300 000,00 FC", "222 000,00 FC", "↳ Enseignants debout (93 %)", "206 460,00 FC", "↳ Assis (7 %)", "15 540,00 FC", "300 000,00 FC ✓"]) expect(html).toContain(text);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*aria-label="Créer le brouillon"/);
    expect(html).not.toContain("data-model-todo");
  });
  it("« À choisir » obligatoire : bouton grisé et ligne « quoi compléter » juste au-dessus", () => {
    const html = screen([...base, fee("f4", "2ème Humanité", 300000, "Coiffure")]);
    expect(html).toContain("⚠ obligatoire");
    expect(html).toMatch(/<option value="" selected="">À choisir<\/option>/);
    expect(html).toMatch(/data-model-todo="true"><p role="alert"[^>]*>Choisissez la catégorie de « 2ème Humanité — Coiffure » pour continuer\.<\/p><\/div><div class="sticky bottom-0/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Créer le brouillon"/);
  });
  it("frais trop petit : ligne rouge courte, les autres continuent, jamais réduit", () => {
    const html = screen([...base, fee("f5", "2ème Humanité", 60000, "Pédagogie générale")]);
    expect(html).toContain("60 000 FC est plus petit que Fonctionnement + Frais ECC (70 000 FC). Corrigez le montant ou la catégorie.");
    expect(html).toContain("Ce frais ne peut pas être validé ; les autres continuent. Les montants fixes ne sont jamais réduits.");
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*aria-label="Créer le brouillon"/);
  });
});
