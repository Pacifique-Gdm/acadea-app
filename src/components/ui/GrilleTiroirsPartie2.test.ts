import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Zoom 100 %, partie 2 (9/12/2026) : les champs courts des tiroirs côte à côte sur ordinateur,
// avec la grille commune data-form-grid. Le téléphone ne change pas (règle seulement dès 1024 px).
const lire = (fichier: string) => readFileSync(new URL(`../../${fichier}`, import.meta.url), "utf8");

const tiroirs = [
  "components/finance/OtherCashInflowForm.tsx",
  "components/personnel/PersonnelPaymentForm.tsx",
  "components/personnel/ServicePersonnelForm.tsx",
  "components/platform/AdCampaignsDrawer.tsx",
  "components/valves/ValvesDrawerContent.tsx",
  "modules/advisors/ClassVisitsContent.tsx",
  "modules/advisors/OrientationNotesContent.tsx",
  "modules/platform/CoordinationAdminActions.tsx",
  "modules/platform/CoordinationCreateDrawer.tsx",
  "modules/platform/SchoolInformationEditDrawer.tsx",
];

describe("Tiroirs sur ordinateur : grille commune, partie 2", () => {
  it("la règle commune vaut pour tout bloc marqué (formulaire, bloc ou groupe de champs), seulement dès 1024 px", () => {
    const css = lire("styles.css").replace(/\r\n/g, "\n");
    const bloc = css.slice(css.indexOf("@media screen and (min-width: 1024px) {\n  [data-drawer-panel] [data-form-grid]"));
    expect(css.indexOf("@media screen and (min-width: 1024px) {\n  [data-drawer-panel] [data-form-grid]")).toBeGreaterThan(-1);
    expect(bloc).toContain("[data-drawer-panel] [data-form-grid] { grid-template-columns: repeat(2, minmax(0, 1fr));");
    expect(bloc).toContain("[data-drawer-panel] [data-form-grid] > label:has(textarea) { grid-column: 1 / -1; }");
  });

  it.each(tiroirs)("%s utilise la grille commune", (fichier) => {
    expect(lire(fichier)).toContain("data-form-grid");
  });

  it("les adresses restent sur toute la largeur", () => {
    expect(lire("modules/platform/CoordinationCreateDrawer.tsx")).toContain('className="col-span-full grid gap-1 text-sm font-medium">Adresse');
    expect(lire("modules/platform/CoordinationAdminActions.tsx")).toContain('key === "address" ? " col-span-full" : ""');
    expect(lire("modules/platform/SchoolInformationEditDrawer.tsx")).toContain('<div className="min-w-0"><Field label="Adresse"');
  });

  it("le paiement du Caissier (Type de frais, Montant) n'est pas touché", () => {
    expect(lire("modules/control/ControlModule.tsx")).not.toContain("data-form-grid");
  });
});
