import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { mediaKind } from "../../postcss.affichageLateral.js";

// Demande de Pacifique (25/12/2026) : sur ordinateur, le même espace entre la colonne des onglets et le cadre, partout.
const src = fileURLToPath(new URL("..", import.meta.url));
const read = (path: string) => readFileSync(join(src, path), "utf8");
const css = read("styles/espaceGauche.css").replace(/\/\*[\s\S]*?\*\//g, "");
const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? files(path) : name.endsWith(".tsx") && !name.includes(".test.") ? [path] : [];
});

describe("Même espace à gauche partout sur ordinateur (25/12/2026)", () => {
  it("une seule valeur, 32 px, écrite à un seul endroit", () => {
    expect(css.match(/--acadea-espace-gauche:\s*2rem;/g)).toHaveLength(1);
    // Toutes les marges de la feuille viennent de cette valeur : aucun autre nombre.
    expect(css).not.toMatch(/(?:padding|margin)-right/);
    for (const [, value] of css.matchAll(/(?:padding|margin)-left:\s*([^;]+);/g)) expect(value).toContain("var(--acadea-espace-gauche)");
  });

  it("ordinateur seulement : rien au téléphone, couché ou debout", () => {
    expect(css.match(/@media/g)).toHaveLength(1);
    expect(css.trim().startsWith("@media screen and (min-width: 1280px) {")).toBe(true);
    expect(mediaKind("screen and (min-width: 1280px)")).toBeNull();
  });

  it("chargée en dernier, pour passer après les marges d'avant", () => {
    const styles = [...read("main.tsx").matchAll(/import "(\.\/styles[^"]*\.css)";/g)].map((m) => m[1]);
    expect(styles.at(-1)).toBe("./styles/espaceGauche.css");
  });

  it("tous les tiroirs, même ouverts depuis un autre tiroir, touchent la colonne et gardent l'espace", () => {
    expect(css).toMatch(/\[data-drawer-panel\] \{ padding-left: calc\(var\(--acadea-espace-gauche\) - 1px\);/);
    expect(css).toMatch(/\[data-drawer-overlay\] \[data-drawer-overlay\] \{ left: 0; top: 0; \}/);
    // Un seul composant de tiroir dans l'application : aucun écran ne fabrique le sien avec une autre marge.
    expect(files(src).filter((path) => /\bdata-drawer-panel\b(?!\])/.test(readFileSync(path, "utf8")) && /className=[^\n]*\n[^<]*data-drawer-panel/.test(readFileSync(path, "utf8"))).map((path) => path.replace(/\\/g, "/").split("/").pop())).toEqual(["AdminDrawer.tsx"]);
  });

  it("chaque écran avec la colonne des onglets suit la valeur partagée", () => {
    const portals = files(src).filter((path) => !path.replace(/\\/g, "/").includes("/components/layout/") && /<\w*BottomNavigation\b/.test(readFileSync(path, "utf8")));
    expect(portals.length).toBeGreaterThan(5);
    for (const path of portals) expect(readFileSync(path, "utf8"), path).toMatch(/<main className=[^>]*lg:px-8|data-testid="coordination-content"/);
  });
});
