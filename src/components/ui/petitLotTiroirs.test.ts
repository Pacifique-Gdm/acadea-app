import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loneHalfIndexes } from "./formGridLoneFields";

// Petit lot tiroirs (demande de Pacifique, 9/12/2026) : aucun champ seul à moitié avec un trou à côté ;
// Cas sociaux sur une ligne sur ordinateur. Mise en page seulement.
const lire = (fichier: string) => readFileSync(new URL(`../../${fichier}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

describe("champ court seul sur sa ligne : toute la largeur", () => {
  it("repère le champ seul avant un bloc pleine largeur et à la fin", () => {
    expect(loneHalfIndexes(["half", "half", "half", "full", "half"])).toEqual([2, 4]);
    expect(loneHalfIndexes(["full", "half", "half", "full"])).toEqual([]);
    expect(loneHalfIndexes(["half", "full", "half", "half", "half", "half"])).toEqual([0]);
    expect(loneHalfIndexes([])).toEqual([]);
  });

  it("la règle vaut pour tous les tiroirs, seulement dès 1024 px", () => {
    const css = lire("styles.css");
    const bloc = css.slice(css.indexOf("@media screen and (min-width: 1024px) {\n  [data-drawer-panel] [data-form-grid]"));
    expect(bloc).toContain("[data-drawer-panel] [data-form-grid] > [data-form-alone] { grid-column: 1 / -1; }");
    expect(lire("components/ui/AdminDrawer.tsx")).toContain("useLoneFormFields(drawerRef);");
  });

  it("le paiement du Caissier n'est pas touché", () => {
    expect(lire("modules/control/ControlModule.tsx")).not.toContain("data-form-grid");
  });
});

describe("Valves : un champ par ligne sur ordinateur", () => {
  it("le formulaire « Ajouter une publication » est sur une seule colonne, Publier sur toute la largeur", () => {
    expect(lire("components/valves/ValvesDrawerContent.tsx")).toContain('data-form-grid="single"');
    expect(lire("styles.css")).toContain('[data-drawer-panel] [data-form-grid="single"] { grid-template-columns: minmax(0, 1fr); }');
    expect(lire("components/valves/ValvesDrawerContent.tsx")).toContain('className="primary-button w-full justify-center disabled:opacity-50"');
  });
});

describe("Cas sociaux et prises en charge : une seule ligne sur ordinateur", () => {
  it("onglets et filtres côte à côte dès 1024 px, téléphone inchangé", () => {
    const tiroir = lire("modules/menu/SocialSupportDrawer.tsx");
    expect(tiroir).toContain('<div className="grid min-w-0 gap-4" data-social-line>');
    expect(tiroir).toContain('<ButtonBar role="tablist" data-social-tabs');
    expect(tiroir).toContain("<div data-social-filters className=");
    const css = lire("styles.css");
    const bloc = css.slice(css.indexOf("@media screen and (min-width: 1024px) {\n  [data-drawer-panel]:has([data-social-line])"));
    expect(bloc).toContain("[data-social-line] > [data-social-tabs] { grid-column: 1; grid-row: 1; }");
    expect(bloc).toContain("[data-social-line] > [data-social-filters] { grid-column: 2; grid-row: 1; }");
    expect(bloc).toContain("[data-drawer-panel]:has([data-social-line]) { max-width: min(56rem, calc(100vw - 1.5rem)); }");
  });
});
