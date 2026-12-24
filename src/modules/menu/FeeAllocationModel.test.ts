// Lot 8 — écran « Utiliser le modèle », d'après la maquette validée.
import { createElement } from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AllocationModelCard, AllocationModelScreen } from "./FeeAllocationModel";
import { modelCardKind, type SchoolAllocationModel } from "../../services/feeAllocationModel";

const allocations = [{ rubricId: "f", basisPoints: 5000 }, { rubricId: "p", basisPoints: 2500 }, { rubricId: "b", basisPoints: 1000 }];
const template = { version: 3, name: "Modèle", feeTypes: [{ id: "minerval", label: "Minerval", allocations }], defaultAllocations: allocations,
  rubrics: [{ id: "f", name: "Fonctionnement", subRubrics: [{ id: "c", name: "Craies et papier", basisPoints: 3000 }] }, { id: "p", name: "Primes enseignants", subRubrics: [] }, { id: "b", name: "Bâtiment", subRubrics: [] }] };
const rubrics = (library: number) => [["r1", "Fonctionnement", 5000], ["r2", "Primes enseignants", 2000], ["r3", "Bibliothèque", library]]
  .map(([id, name, basisPoints]) => ({ id: id as string, name: name as string, mode: "percent" as const, basisPoints: basisPoints as number }));
const model = (extra: Partial<SchoolAllocationModel> = {}, library = 1000): SchoolAllocationModel => ({ schoolId: "s", schoolYearId: "y", currency: "USD", coordinationName: "Coordination de Kinshasa-Est",
  template, copy: null, active: false, lockedCount: 0, catalog: rubrics(library).map(({ id, name }) => ({ id, name })),
  fees: [{ id: "f1", name: "Minerval", label: "Minerval", className: "1ère primaire", amountMinor: 10000, draftRevision: 1, typeId: "minerval", rubrics: rubrics(library) },
    { id: "f2", name: "Frais de bulletin", label: "Frais de bulletin", className: "1ère primaire", amountMinor: 10000, draftRevision: 1, typeId: "default", rubrics: rubrics(library) }], ...extra });
const card = (value: SchoolAllocationModel) => renderToStaticMarkup(createElement(AllocationModelCard, { model: value, onUse: () => {}, onKept: () => {} }));
const screen = (value: SchoolAllocationModel) => renderToStaticMarkup(createElement(AllocationModelScreen, { model: value, onClose: () => {}, onSaved: () => {} }));
const copy = (version: number, extra = {}) => ({ version, snapshot: template, dismissedVersion: 0, pendingSubRubrics: false, ...extra });

describe("carte du modèle", () => {
  it("premier usage : un seul bouton, pleine largeur, textes de la maquette", () => {
    const html = card(model());
    expect(html).toContain("Coordination de Kinshasa-Est");
    expect(html).toContain("Modèle de votre coordination — version 3");
    expect(html).toContain("3 rubriques et 1 sous-rubrique, en pourcentages, plus « Non affecté ».");
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html).toMatch(/<button type="button" class="primary-button mt-2 w-full justify-center">Utiliser le modèle<\/button>/);
    expect(html).not.toContain("Actualiser");
  });
  it("copie à jour ou version ignorée : rien ; nouvelle version : différences pleine largeur, puis deux boutons à 50 %", () => {
    expect(card(model({ copy: copy(3) }))).toBe("");
    expect(card(model({ copy: copy(2, { dismissedVersion: 3 }) }))).toBe("");
    const html = card(model({ copy: copy(2) }));
    expect(html).toContain("Nouvelle version disponible");
    expect(html).toContain("Modèle — version 3");
    expect(html).toMatch(/class="secondary-button mt-2 w-full justify-center" aria-expanded="false">Voir les différences<\/button><div class="mt-2 grid w-full grid-cols-2 gap-2" data-button-bar="">/);
    expect(html.indexOf("Garder ma version")).toBeLessThan(html.indexOf("Appliquer à ma copie"));
  });
  it("sous-rubriques en attente : proposées seulement après l'activation", () => {
    expect(modelCardKind(model({ copy: copy(3, { pendingSubRubrics: true }) }))).toBeNull();
    expect(modelCardKind(model({ copy: copy(3, { pendingSubRubrics: true }), active: true }))).toBe("subRubrics");
    expect(modelCardKind(null)).toBeNull();
  });
});

describe("écran de confirmation", () => {
  it("tableau de la maquette, « Garder le mien » par défaut, « Reste » sans flèche, rien d'écrit avant « Créer le brouillon »", () => {
    const html = screen(model());
    expect(html).toContain("Utiliser le modèle (version 3)");
    expect(html).toContain("Rien n&#x27;est enregistré avant « Créer le brouillon ».");
    for (const text of ["déjà là", "à choisir", "nouvelle", "gardée", "↳ Craies et papier", "↳ Reste"]) expect(html).toContain(text);
    expect(html.match(/data-model-group/g)).toHaveLength(1);
    expect(html).toMatch(/<tr class="italic text-slate-600" data-model-rest="true"><td[^>]*>Non affecté<\/td>/);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Garder le mien<\/button>/);
    expect(html).toMatch(/aria-pressed="false"[^>]*>Prendre celui du modèle<\/button>/);
    expect(html).toContain('aria-label="Pourcentage de Bibliothèque"');
    expect(html).toContain("votre école a 20 %, le modèle propose 25 %.");
    expect(html).toContain("Vos frais et leur type");
    expect(html).toContain("Vaut pour les paiements suivants seulement.");
    expect(html).toContain("Les sous-rubriques seront proposées après l&#x27;activation.");
    expect(html).not.toContain('role="alert"');
    expect(html).toMatch(/<button[^>]*aria-label="Créer le brouillon"[^>]*class="primary-button/);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*aria-label="Créer le brouillon"/);
    expect(html).toMatch(/grid-cols-2 gap-2[^"]*" data-model-actions/);
    expect(html).not.toContain("Actualiser");
  });
  it("total au-dessus de 100 % : bouton grisé et ligne rouge précise", () => {
    const html = screen(model({}, 3000));
    expect(html).toMatch(/<p role="alert" class="text-\[13px\] font-semibold text-red-700">Total : 110 %, soit 10 % de trop\. Mettez 20 % ou moins dans la case de Bibliothèque\.<\/p>/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Créer le brouillon"/);
  });
  it("répartition activée avec de nouvelles sous-rubriques : phrase demandée, bouton grisé tant qu'elle manque", () => {
    const html = screen(model({ active: true }));
    expect(html).toContain("ENREGISTRER LES SOUS-RUBRIQUES");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Créer le brouillon"/);
  });
  it("frais déjà en service : une ligne courte avec leur nombre réel, au singulier ou au pluriel ; rien s'il n'y en a pas", () => {
    expect(screen(model({ active: true, lockedCount: 3 }))).toContain(">3 frais déjà en service ne changent pas.</p>");
    expect(screen(model({ active: true, lockedCount: 1 }))).toContain(">1 frais déjà en service ne change pas.</p>");
    expect(screen(model())).not.toContain("en service");
  });
  it("le panneau ne demande et n'affiche le modèle que pour l'Administrateur de l'école", () => {
    const drawer = readFileSync(new URL("./FeeAllocationDrawer.tsx", import.meta.url), "utf8");
    expect(drawer).toContain('const configurable = user.role === "school_admin" && workspaces.length === 1 && workspaces[0].canConfigure;');
    expect(drawer).toContain('useAllocationModel(configurable ? workspaces[0].school.id : "")');
    expect(drawer).toContain("{configurable && model && <AllocationModelCard ");
    expect(drawer).toContain("if (configurable && model && useModel) return <AllocationModelScreen ");
  });
});
