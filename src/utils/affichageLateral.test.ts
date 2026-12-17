// Lot 5 (décision de Pacifique, 17/12/2026) : à l'horizontale, affichage ordinateur avec menu latéral ; le clavier à
// l'écran ne fait jamais basculer ; pivoter ne démonte rien (une classe sur <html>, rien d'autre).
import { readFileSync } from "node:fs";
import postcss from "postcss";
import { describe, expect, it } from "vitest";
import affichageLateral, { mediaKind, scopeSelector } from "../../postcss.affichageLateral.js";
import { isDeviceLandscape, isLateralLayout } from "./affichageLateral";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

describe("Règle de bascule", () => {
  it("menu latéral à l'horizontale dès 600 px, affichage téléphone sinon", () => {
    for (const width of [600, 640, 800, 915, 1023]) expect(isLateralLayout(width, true), `${width}`).toBe(true);
    expect(isLateralLayout(599, true)).toBe(false);
    // Vertical : jamais (téléphone en vertical, tablette 768×1024).
    for (const width of [320, 430, 768, 800]) expect(isLateralLayout(width, false)).toBe(false);
    // 1024 px et plus : les styles de l'ordinateur s'appliquent déjà par la largeur, aucune classe.
    expect(isLateralLayout(1024, true)).toBe(false);
  });

  it("suit la vraie orientation de l'appareil, pas la zone visible (clavier ouvert)", () => {
    // Tablette en vertical, clavier ouvert : zone visible 768×500, mais l'écran reste vertical.
    expect(isDeviceLandscape({ screen: { orientation: { type: "portrait-primary" }, width: 768, height: 1024 } })).toBe(false);
    expect(isDeviceLandscape({ screen: { orientation: { type: "landscape-primary" }, width: 915, height: 412 } })).toBe(true);
    // Anciens Safari : window.orientation.
    expect(isDeviceLandscape({ screen: { width: 390, height: 844 }, orientation: 90 })).toBe(true);
    expect(isDeviceLandscape({ screen: { width: 390, height: 844 }, orientation: 0 })).toBe(false);
    // Dernier recours : la taille de l'écran (jamais celle de la fenêtre).
    expect(isDeviceLandscape({ screen: { width: 1024, height: 768 } })).toBe(true);
  });

  it("est posée avant le premier rendu et ne change qu'une classe (aucun démontage)", () => {
    const main = read("main.tsx");
    expect(main.indexOf("startLateralLayout();")).toBeGreaterThan(-1);
    expect(main.indexOf("startLateralLayout();")).toBeLessThan(main.indexOf("createRoot("));
    expect(main).toContain('import "./styles/lateral.css";');
    const source = read("utils/affichageLateral.ts");
    expect(source).toContain("document.documentElement.classList.toggle(LATERAL_CLASS, next)");
    expect(source).not.toMatch(/innerHeight/);
    // Les écrans « téléphone » passent à l'affichage ordinateur à l'horizontale.
    expect(read("hooks/useSmallPhone.ts")).toContain("return narrow && !lateral;");
  });
});

describe("Styles de l'ordinateur à l'horizontale (module de construction)", () => {
  const run = (css: string) => postcss([affichageLateral()]).process(css, { from: undefined }).css.replace(/\s+/g, " ").trim();

  it("classe les blocs d'écran", () => {
    expect(mediaKind("(min-width: 1024px)")).toBe("desktop");
    expect(mediaKind("screen and (min-width: 640px)")).toBe("desktop");
    expect(mediaKind("(min-width: 1280px)")).toBeNull();
    expect(mediaKind("(max-width: 639px)")).toBe("narrow");
    expect(mediaKind("screen and (max-width: 639.98px)")).toBe("narrow");
    expect(mediaKind("screen and (min-width: 640px) and (max-width: 1023.98px)")).toBe("narrow");
    expect(mediaKind("not all and (min-width: 640px)")).toBe("narrow");
    expect(mediaKind("(max-width: 1365px)")).toBeNull();
    expect(mediaKind("(prefers-reduced-motion: reduce)")).toBeNull();
  });

  it("ajoute la classe devant chaque sélecteur", () => {
    expect(scopeSelector(".lg\\:flex", ".acadea-lateral")).toBe("html.acadea-lateral .lg\\:flex");
    expect(scopeSelector("html.dark .x", ".acadea-lateral")).toBe("html.acadea-lateral.dark .x");
    expect(scopeSelector("body:has(.a) main", ":not(.acadea-lateral)")).toBe("html:not(.acadea-lateral) body:has(.a) main");
  });

  it("recopie l'ordinateur sous la classe et coupe le téléphone à l'horizontale, sans rien changer sans la classe", () => {
    const out = run("@media (min-width: 1024px) { .a { color: red } } @media (max-width: 639px) { .b { color: blue } } .c { color: green }");
    expect(out).toBe("@media (min-width: 1024px) { .a { color: red } } html.acadea-lateral .a { color: red } @media (max-width: 639px) { html:not(.acadea-lateral) .b { color: blue } } .c { color: green }");
    // Grand écran (1280 px) : inchangé.
    expect(run("@media (min-width: 1280px) { .x { color: red } }")).toBe("@media (min-width: 1280px) { .x { color: red } }");
  });

  it("garde un bloc téléphone rangé dans un bloc ordinateur inactif à l'horizontale, et ne touche pas aux animations", () => {
    const out = run("@media (min-width: 640px) { @media (max-width: 1023px) { .t { color: red } } }");
    expect(out).toContain("html.acadea-lateral:not(.acadea-lateral) .t");
    expect(run("@media (min-width: 640px) { @keyframes k { from { opacity: 0 } to { opacity: 1 } } }")).toContain("@keyframes k { from { opacity: 0 } to { opacity: 1 } }");
  });

  it("est branché après Tailwind dans la configuration", () => {
    const config = readFileSync(new URL("../../postcss.config.js", import.meta.url), "utf8");
    expect(config.indexOf("tailwindcss()")).toBeLessThan(config.indexOf("affichageLateral()"));
    expect(config.indexOf("affichageLateral()")).toBeLessThan(config.indexOf("autoprefixer()"));
  });
});

describe("Menu latéral étroit (600 à 1023 px)", () => {
  const css = read("styles/lateral.css").replace(/\/\*[\s\S]*?\*\//g, "");
  it("plus étroit, fenêtres et en-tête à droite du menu, bande du site d'essai en fine ligne", () => {
    expect(css).toContain("html.acadea-lateral body:has(.mobile-bottom-navigation) { padding-left: 5.5rem; }");
    expect(css).toContain("html.acadea-lateral .mobile-bottom-navigation { width: 5.5rem;");
    expect(css).toContain("html.acadea-lateral body:has(.mobile-bottom-navigation) [data-drawer-overlay] { left: 5.5rem; }");
    expect(css).toContain("html.acadea-lateral [data-environment-banner] { height: 4px;");
    // Toutes les règles de la feuille dépendent de la classe : sans elle, rien ne change.
    for (const selector of css.split("}").map((block) => block.split("{")[0].trim()).filter(Boolean)) {
      // Virgules hors parenthèses seulement (« :is(a, b) » reste un seul sélecteur).
      for (const part of selector.split(/,(?![^(]*\))/)) expect(part.trim().startsWith("html.acadea-lateral"), part).toBe(true);
    }
    expect(css).not.toMatch(/Actualiser/);
  });
});

describe("Contenu en disposition ordinateur à l'horizontale (lot 5, 17/12/2026)", () => {
  const css = readFileSync(new URL("../styles/lateral.css", import.meta.url), "utf8");
  it("une barre de filtres commune : une ligne, deux au plus, boutons compacts, sans trou", () => {
    expect(css).toContain("html.acadea-lateral div[data-page-line] { display: flex; flex-wrap: wrap;");
    expect(css).toMatch(/html\.acadea-lateral div\[data-page-line\] > \* \{ flex: 1 1 5\.5rem; min-width: 0; height: 2\.25rem;/);
    expect(css).toMatch(/\[data-compact-hide\] \{ display: none; \}/);
    expect(css).toMatch(/svg\[data-compact-show\] \{ display: inline-block; \}/);
  });
  it("en-tête et titre de page compacts", () => {
    expect(css).toContain("html.acadea-lateral main [data-section-title] > h1 { font-size: 1.125rem;");
    expect(css).toContain("html.acadea-lateral [data-testid=\"compact-header\"] > button[aria-label=\"Fiche de l'école\"] { width: 2rem; height: 2rem; }");
  });
  it("boutons compacts au téléphone ET à l'horizontale, ordinateur inchangé", () => {
    const hook = readFileSync(new URL("../hooks/useSmallPhone.ts", import.meta.url), "utf8");
    expect(hook).toMatch(/export function useCompactControls\(\) \{[\s\S]*?return narrow \|\| lateral;/);
    const reset = readFileSync(new URL("../components/ui/ResetFiltersButton.tsx", import.meta.url), "utf8");
    expect(reset).toContain('className="h-4 w-4 sm:hidden" data-compact-show');
    expect(reset).toContain('<span className="hidden sm:inline" data-compact-hide>Réinitialiser</span>');
  });
});
