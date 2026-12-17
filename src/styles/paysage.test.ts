// Lot 5 (revue de Pacifique, point 5, 17/12/2026) : règle d'affichage définitive pour le téléphone couché.
// Une seule règle commune (paysage.css), chargée par main.tsx, limitée au « paysage bas » : le téléphone en vertical,
// la tablette et l'ordinateur ne changent pas.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const css = read("styles/paysage.css");
const PAYSAGE = "@media screen and (orientation: landscape) and (max-height: 500px) {";
/** Le CSS sans commentaires, pour ne vérifier que les vraies règles. */
const rules = css.replace(/\/\*[\s\S]*?\*\//g, "");

describe("Rotation horizontale : règle commune", () => {
  it("est chargée par l'application, après les feuilles communes", () => {
    const main = read("main.tsx");
    const common = main.indexOf('import "./styles.css";');
    const lot2 = main.indexOf('import "./styles/lot2-fenetres.css";');
    const paysage = main.indexOf('import "./styles/paysage.css";');
    expect(common).toBeGreaterThan(-1);
    expect(paysage).toBeGreaterThan(Math.max(common, lot2));
  });

  it("ne s'applique qu'au paysage bas : un seul bloc d'écran, rien en dehors", () => {
    expect(rules.trim().startsWith(PAYSAGE)).toBe(true);
    // Toute la feuille est dans ce bloc : aucune règle ne touche le vertical ni l'ordinateur.
    expect(rules.trim().endsWith("}")).toBe(true);
    expect(rules.split("@media").length - 1).toBe(3);
    expect(rules).toContain("@media (max-width: 1023.98px) {");
    expect(rules).toContain("@media (min-width: 640px) and (max-width: 1023.98px) {");
    expect(rules).not.toMatch(/min-width:\s*1024px/);
  });

  it("réduit l'en-tête, la bande du site d'essai et la barre du bas", () => {
    expect(rules).toContain('header.sticky > div:has(> [data-testid="compact-header"])');
    expect(rules).toContain("[data-environment-banner] + div { height: 1.5rem; }");
    expect(rules).toMatch(/\.mobile-bottom-navigation \{ padding-top: 0\.25rem; padding-bottom: max\(0\.25rem, env\(safe-area-inset-bottom\)\); \}/);
    expect(rules).toContain(".mobile-bottom-navigation .mobile-bottom-navigation__item {");
    // La marge du bas du contenu laisse toujours la place de la barre compacte.
    expect(rules).toContain("body main.pb-28 { padding-top: 0.75rem; padding-bottom: 4.5rem; }");
  });

  it("met les filtres 3 par rangée, sans trou", () => {
    expect(rules).toContain("grid-template-columns: repeat(3, minmax(0, 1fr));");
    expect(rules).toContain("div[data-page-line] > :last-child:nth-child(3n + 1)");
    expect(rules).toContain("div[data-accueil-filtres] > :last-child:nth-child(3n + 2)");
    // Le PDF n'est plus forcé dans la 2e colonne (sinon trou à gauche et à droite).
    expect(rules).toContain("div[data-page-line] > .pdf-export-button,\n    div[data-accueil-filtres] > .pdf-export-button { grid-column: auto; }");
  });

  it("garde les fenêtres lisibles : marges réduites, jamais sous la bande du site d'essai", () => {
    expect(rules).toContain("body:has([data-environment-banner]) [data-drawer-overlay] { top: 1.5rem; }");
    for (const part of ["data-drawer-head", "data-drawer-toolbar", "data-drawer-body", "data-drawer-foot"]) {
      expect(rules).toContain(`[data-drawer-panel] > [${part}]`);
    }
    const drawer = readFileSync(new URL("../components/ui/AdminDrawer.tsx", import.meta.url), "utf8");
    for (const part of ["data-drawer-head", "data-drawer-toolbar", "data-drawer-body", "data-drawer-foot"]) expect(drawer).toContain(`<div ${part} `);
    // Le contenu de la fenêtre défile toujours.
    expect(drawer).toMatch(/data-drawer-body className=\{`min-h-0 min-w-0 flex-1 space-y-3 overflow-x-hidden overflow-y-auto/);
    expect(readFileSync(new URL("../components/ui/SectionTitle.tsx", import.meta.url), "utf8")).toContain("data-section-title");
  });

  it("n'ajoute aucun bouton Actualiser et reste en français", () => {
    expect(css).not.toMatch(/Actualiser/);
    expect(css).toContain("RÈGLE D'AFFICHAGE DÉFINITIVE");
  });
});
