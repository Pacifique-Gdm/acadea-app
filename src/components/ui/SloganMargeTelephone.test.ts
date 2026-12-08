// 8/12/2026 — écran de chargement sur téléphone : le slogan garde au moins 24 px de marge de chaque côté.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = readFileSync(new URL("../../../index.html", import.meta.url), "utf8").replaceAll("\r\n", "\n");
const pdf = readFileSync(new URL("../../utils/pdf.ts", import.meta.url), "utf8");
const rule = "@media (max-width: 540px) { .acadea-splash__line { max-width: min(100%, calc(100vw - 48px)); margin: 0; } }";

describe("slogan de l'écran de chargement sur téléphone", () => {
  it("24 px libres de chaque côté, règle placée après la largeur de base pour s'appliquer", () => {
    expect(page.split(rule)).toHaveLength(2);
    expect(page.indexOf(rule)).toBeGreaterThan(page.indexOf(".acadea-splash__line { width: 480px;"));
  });

  it("toujours plus large que le logo, même à 320", () => {
    const logo = Number(page.match(/\.acadea-splash__name \{ width: (\d+)px/)![1]);
    expect(320 - 48).toBeGreaterThan(logo);
  });

  it("l'aperçu des PDF suit la même règle, sans largeur à lui", () => {
    expect(pdf).toContain('<div class="acadea-splash__line" aria-hidden="true">');
    expect(pdf).not.toMatch(/\.acadea-splash__line\s*\{/);
  });
});
