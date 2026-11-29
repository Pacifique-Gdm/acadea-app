// 1.44.1 (28/11/2026) — école dont tous les frais sont déjà en service : aucun brouillon à créer, le bouton dit « Ajouter les sous-rubriques ».
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AllocationModelScreen } from "./FeeAllocationModel";
import type { SchoolAllocationModel } from "../../services/feeAllocationModel";

const allocations = [{ rubricId: "f", basisPoints: 5000 }];
const template = { version: 1, name: "Modèle", feeTypes: [{ id: "minerval", label: "Minerval", allocations }], defaultAllocations: allocations,
  rubrics: [{ id: "f", name: "Fonctionnement", subRubrics: [{ id: "c", name: "Craies et papier", basisPoints: 3000 }] }] };
const fee = { id: "f1", name: "Minerval", label: "Minerval", className: "1ère primaire", amountMinor: 10000, draftRevision: 1, typeId: "minerval", rubrics: [] };
const screen = (lockedCount: number, fees: SchoolAllocationModel["fees"]) => renderToStaticMarkup(createElement(AllocationModelScreen, { onClose: () => {}, onSaved: () => {},
  model: { schoolId: "s", schoolYearId: "y", currency: "USD", coordinationName: "Coordination", template, copy: null, active: lockedCount > 0, lockedCount, catalog: [{ id: "r1", name: "Fonctionnement" }], fees } as SchoolAllocationModel }));

describe("bouton de l'écran du modèle", () => {
  it("tous les frais en service : « Ajouter les sous-rubriques », aussi dans la ligne d'explication", () => {
    const html = screen(2, []);
    expect(html).toMatch(/<button[^>]*aria-label="Ajouter les sous-rubriques"/);
    expect(html).toContain("Rien n&#x27;est enregistré avant « Ajouter les sous-rubriques ».");
    expect(html).not.toContain("Créer le brouillon");
    expect(html).toContain("2 frais déjà en service ne changent pas.");
  });
  it("au moins un frais à préparer : « Créer le brouillon » comme avant", () => {
    for (const lockedCount of [0, 2]) {
      const html = screen(lockedCount, [fee]);
      expect(html).toMatch(/<button[^>]*aria-label="Créer le brouillon"/);
      expect(html).not.toContain("Ajouter les sous-rubriques");
    }
  });
  it("école sans aucun frais (rien en service) : inchangé", () => {
    expect(screen(0, [])).toMatch(/<button[^>]*aria-label="Créer le brouillon"/);
  });
  it("deux boutons : 50/50 par défaut, le texte le plus long prend plus de place, chacun sur une seule ligne", () => {
    const html = screen(2, []);
    expect(html).toMatch(/grid-cols-2 gap-2[^"]*" data-model-actions="true" style="grid-template-columns:repeat\(2, minmax\(max-content, 1fr\)\)"/);
    expect(html).toMatch(/<button[^>]*aria-label="Ajouter les sous-rubriques"[^>]*class="[^"]*whitespace-nowrap/);
    expect(html).not.toContain("whitespace-normal");
  });
});
