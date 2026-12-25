// Demande de Pacifique (23/12/2026) « Super admin en vertical » : tous les formulaires, fiches et tiroirs du
// Super admin affichent UN élément par ligne, en pleine largeur, sur ordinateur ET téléphone, à toutes les tailles.
// Seules restent côte à côte : les rangées de boutons (onglets, actions, Annuler | Enregistrer) et, sur l'Accueil,
// les deux graphiques de répartition (ce n'est ni un formulaire, ni une fiche, ni un tiroir).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");
const responsiveColumns = (source: string) => source.match(/\b(?:sm|md|lg|xl|2xl|min-\[\d+px\]):grid-cols-[^\s"'`]+/g) ?? [];

const superAdminFiles = [
  "src/modules/platform/PlatformModule.tsx",
  "src/modules/platform/TerminalSyncPanel.tsx",
  "src/modules/platform/SchoolInformationEditDrawer.tsx",
  "src/modules/platform/CoordinationManagement.tsx",
  "src/modules/platform/CoordinationAdminActions.tsx",
  "src/modules/platform/CoordinationCreateDrawer.tsx",
  "src/modules/platform/PlatformTerminalScreens.tsx",
  "src/modules/platform/SchoolAcronymEditDrawer.tsx",
  "src/components/platform/AdCampaignsDrawer.tsx",
  "src/components/platform/LoginImageDrawer.tsx",
  "src/components/platform/BillingControlsDrawer.tsx",
  "src/components/account/SchoolAccountsDrawer.tsx",
  "src/components/account/UserAccountDrawer.tsx",
];

describe("Super admin en vertical : un élément par ligne", () => {
  it("aucune colonne qui apparaît selon la largeur, sauf les rangées de boutons et les graphiques de l'Accueil", () => {
    const allowed: Record<string, string[]> = {
      // Accueil : deux graphiques de répartition côte à côte sur grand écran.
      // Tiroir d'une école : les 4 onglets puis les 4 boutons sur une ligne (data-drawer-line).
      "src/modules/platform/PlatformModule.tsx": ["lg:grid-cols-2", "sm:grid-cols-4", "sm:grid-cols-4"],
    };
    for (const path of superAdminFiles) expect(responsiveColumns(read(path)), path).toEqual(allowed[path] ?? []);
  });

  it("plus aucun bloc étalé sur deux colonnes", () => {
    for (const path of superAdminFiles) expect(read(path), path).not.toMatch(/\b(?:sm:|md:|lg:)?col-span-2\b/);
  });

  it("les formulaires du Super admin utilisent la grille à une colonne, à toutes les tailles", () => {
    for (const path of superAdminFiles) {
      const source = read(path);
      expect(source, path).not.toMatch(/data-form-grid(?!="single")/);
    }
    expect(read("src/modules/platform/SchoolInformationEditDrawer.tsx")).toContain('data-form-grid="single"');
    expect(read("src/modules/platform/CoordinationCreateDrawer.tsx")).toContain('data-form-grid="single"');
    expect(read("src/modules/platform/CoordinationAdminActions.tsx").match(/data-form-grid="single"/g)).toHaveLength(2);
    expect(read("src/components/platform/AdCampaignsDrawer.tsx")).toContain('data-form-grid="single"');
    // La grille à une colonne existe bien dans la feuille de style (règle des tiroirs, dès 1024 px).
    expect(read("src/styles.css")).toContain('[data-drawer-panel] [data-form-grid="single"] { grid-template-columns: minmax(0, 1fr); }');
  });

  it("fiche du terminal : chaque renseignement sur sa ligne, puis Acadéa Sync et Vérification exigée l'un sous l'autre", () => {
    const platform = read("src/modules/platform/PlatformModule.tsx");
    expect(platform).toContain('<div className="mt-4 grid gap-3" data-terminal-fields>');
    expect(platform).toContain('<div className="grid gap-3" data-terminal-form-fields>');
    const sync = read("src/modules/platform/TerminalSyncPanel.tsx");
    expect(sync).toContain('<div className="mt-4 grid min-w-0 gap-3" data-terminal-sync={terminal.id}>');
    // Boutons d'un appareil : côte à côte à parts égales, qu'il y en ait un ou deux (jamais de trou).
    expect(sync).toContain('<ButtonBar className="grid auto-cols-fr grid-flow-col gap-2" data-terminal-device-actions>');
    // Vérification exigée : chaque choix sur sa ligne.
    expect(sync).toContain('<div className="grid gap-2" role="radiogroup" aria-label="Vérification exigée">');
  });

  it("fiche « Informations » et « Aperçu » de l'école : un bloc par ligne", () => {
    const platform = read("src/modules/platform/PlatformModule.tsx");
    expect(platform).toContain('<div className="grid gap-3" data-school-info-fields>');
    expect(platform).toContain('<div className="grid gap-3" data-school-overview-stats>');
  });

  it("formulaire « Modifier les informations de l'école » : Annuler | Enregistrer côte à côte, 50/50", () => {
    const drawer = read("src/modules/platform/SchoolInformationEditDrawer.tsx");
    expect(drawer).toContain('<ButtonBar className="grid min-w-0 grid-cols-2 gap-2">');
  });

  it("deux boutons ensemble restent côte à côte, même sur téléphone (jamais un bouton seul sur sa ligne)", () => {
    for (const path of superAdminFiles) expect(read(path), path).not.toContain("grid-cols-1 gap-2 sm:grid-cols-2");
    expect(read("src/components/platform/AdCampaignsDrawer.tsx")).toContain('<ButtonBar className="grid grid-cols-3 gap-2 border-t border-slate-200 pt-3" data-ad-form-actions>');
    expect(read("src/modules/platform/CoordinationAdminActions.tsx")).toContain('<ButtonBar className="grid min-w-0 grid-cols-3 gap-2" data-coordinator-actions>');
  });
});
