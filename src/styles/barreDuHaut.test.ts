import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { mediaKind } from "../../postcss.affichageLateral.js";

// Demande de Pacifique (29/12/2026) : sur ordinateur, une seule ligne sous le logo, l'en-tête et le titre des tiroirs.
// L'écart de 0 px est mesuré dans la vraie application, compte par compte, par e2e/captures-entete-une-ligne.local.spec.ts.
const src = fileURLToPath(new URL("..", import.meta.url));
const read = (path: string) => readFileSync(join(src, path), "utf8");
const css = read("styles/barreDuHaut.css").replace(/\/\*[\s\S]*?\*\//g, "");
const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? files(path) : name.endsWith(".tsx") && !name.includes(".test.") ? [path] : [];
});

describe("Une seule ligne en haut sur ordinateur (29/12/2026)", () => {
  it("une seule hauteur, 56 px, pour le logo, l'en-tête et le titre des tiroirs", () => {
    expect(css.match(/3\.5rem/g)).toHaveLength(1);
    expect(css).toContain("--acadea-barre-du-haut: 3.5rem; --acadea-top-bar-height: var(--acadea-barre-du-haut);");
    expect(css).toMatch(/:is\(header\.sticky, header\.fixed\):not\([^{]*\{[^}]*\bheight: var\(--acadea-barre-du-haut\);/);
    expect(css).toMatch(/\[data-drawer-head\] \{[^}]*min-height: var\(--acadea-barre-du-haut\);/);
  });

  it("ordinateur seulement : jamais recopiée au téléphone couché", () => {
    const medias = [...css.matchAll(/@media ([^{]+)\{/g)].map((m) => m[1].trim());
    expect(medias).toEqual(["only screen and (min-width: 1024px)", "screen and (min-width: 1280px)"]);
    for (const media of medias) expect(mediaKind(media)).toBeNull();
  });

  it("chargée après les autres feuilles qui règlent l'en-tête et les tiroirs", () => {
    const main = read("main.tsx");
    for (const before of ["./styles.css", "./styles/lateral.css", "./styles/titres.css"]) expect(main.indexOf(`"./styles/barreDuHaut.css"`)).toBeGreaterThan(main.indexOf(`"${before}"`));
  });

  it("tous les en-têtes de l'application sont reconnus par la règle commune", () => {
    const headers = files(src).flatMap((path) => [...readFileSync(path, "utf8").matchAll(/<header\b[^\n]*/g)].map((m) => ({ path, tag: m[0] })))
      .filter(({ tag }) => !tag.includes("rounded border")); // la carte d'un élève (Coordination) est dans la page, pas en haut
    expect(headers.length).toBeGreaterThanOrEqual(3);
    for (const { path, tag } of headers) expect(tag, path).toMatch(/className=(?:"|\{`)(?:sticky|fixed)\b/);
  });

  it("en-tête arrivé après la colonne : mesuré quand même (publicité)", () => {
    const nav = read("components/layout/MobileBottomNavigation.tsx");
    expect(nav).toContain("new MutationObserver(follow)");
    expect(nav).toContain('nav.style.removeProperty("--acadea-top-bar-height")');
  });
});
