// 7/12/2026 — slogan animé de l'écran de chargement : traits or, texte, puis reflet, en CSS seulement.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AcadeaSplash } from "./AcadeaSplash";
import { ACADEA_LOGO_SVG, ACADEA_SPLASH_LINE_HTML, ACADEA_TAGLINE_SVG } from "./acadeaWordmark";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const page = read("../../../index.html");
const keyframes = (name: string) => page.split("\n").find((line) => line.includes(`@keyframes ${name} `)) ?? "";

describe("slogan animé de l'écran de chargement", () => {
  it("même ligne animée avant et après le code ; ni la connexion ni les autres logos", () => {
    expect(page).toContain(ACADEA_SPLASH_LINE_HTML);
    expect(renderToStaticMarkup(createElement(AcadeaSplash))).toContain(ACADEA_SPLASH_LINE_HTML);
    expect(ACADEA_TAGLINE_SVG + ACADEA_LOGO_SVG).not.toContain("acadea-splash__");
  });

  it("traits (0,8 s), puis texte (0,6 s), puis reflet lent", () => {
    expect(page).toContain("animation: acadea-trait 0.8s ease-out backwards;");
    expect(page).toContain("animation: acadea-slogan 0.6s ease-out 0.75s backwards;");
    expect(page).toContain("animation: acadea-reflet 4.5s ease-in-out 2s infinite;");
  });

  it("seulement des transformations et de l'opacité ; sans animation, l'état final est complet", () => {
    for (const name of ["acadea-trait", "acadea-slogan", "acadea-reflet"]) {
      const properties = [...keyframes(name).matchAll(/([a-z-]+):/g)].map((found) => found[1]);
      expect(properties.length).toBeGreaterThan(0);
      expect(properties.filter((property) => !["transform", "opacity"].includes(property))).toEqual([]);
    }
    // Le cache du trait est replié et aucun état caché n'est écrit hors des animations.
    expect(page).toContain("fill: var(--splash-bg); transform: scaleX(0);");
  });

  it("moins d'animations : slogan complet tout de suite, sans reflet", () => {
    const reduced = page.slice(page.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduced).toContain(".acadea-splash__tagline use { animation: none; }");
    expect(reduced).toContain(".acadea-splash__traits { display: none; }");
  });

  it("aucun minuteur ; l'écran suivant reprend l'heure de départ de celui déjà affiché", () => {
    const source = read("./AcadeaSplash.tsx");
    expect(source).not.toMatch(/setTimeout|setInterval|requestAnimationFrame|await |animationend|onAnimation/);
    expect(source).toContain("animation.startTime = start;");
  });
});
