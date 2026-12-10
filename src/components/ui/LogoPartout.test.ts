// 7/12/2026 — lot « même logo partout + slogan » : un seul dessin, sans plaque en sombre, couleurs gardées même si une
// copie est cachée, slogan fixe sous le logo à la connexion et au chargement.
import { createElement } from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LOGIN_SLOGAN } from "../auth/LoginScreen";
import { PlatformLogoSlot } from "../layout/PlatformLogoSlot";
import { AcadeaLogo } from "./AcadeaLogo";
import { AcadeaSplash } from "./AcadeaSplash";
import { ACADEA_SLOGAN, ACADEA_TAGLINE_SVG, ACADEA_WORDMARK_SVG } from "./acadeaWordmark";

vi.mock("./acadeaWordmark", async (original) => ({ ...(await original<typeof import("./acadeaWordmark")>()), isCurrentOfficialLogo: (url: string) => url === "officiel" }));

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const logo = (logoUrl: string) => renderToStaticMarkup(createElement(AcadeaLogo, { logoUrl, label: "Acadéa", children: createElement("img", { src: logoUrl || "/acadea-icon.png" }) }));
const slot = (logoUrl: string, slogan: boolean) => renderToStaticMarkup(createElement(PlatformLogoSlot, { logoUrl, slogan }));

describe("même logo partout", () => {
  it("logo officiel : le dessin seul, sans image", () => {
    expect(logo("officiel")).toContain('class="acadea-logo"');
    expect(logo("officiel")).not.toContain("<img");
  });

  it("aucun logo connu (réglages pas encore arrivés ou aucun logo réglé) : le dessin officiel tout de suite, en clair et en sombre", () => {
    expect(logo("")).not.toContain("<img");
    expect(logo("")).toMatch(/class="block [^"]*"><svg class="acadea-logo"/);
  });

  it("autre image du Super administrateur : affichée telle quelle", () => {
    expect(logo("/autre.png")).toContain('<span class="contents"><img src="/autre.png"/></span>');
    expect(logo("/autre.png")).not.toContain("<svg");
  });

  it("chaque endroit du logo passe par AcadeaLogo", () => {
    for (const path of ["../layout/MobileBottomNavigation.tsx", "../layout/PlatformLogoSlot.tsx", "../platform/LoginImageDrawer.tsx", "../../modules/platform/PlatformModule.tsx"]) expect(read(path)).toContain("<AcadeaLogo ");
  });

  it("aucune plaque blanche derrière le logo en sombre", () => {
    expect(read("../../styles.css")).not.toMatch(/html\.dark \.mobile-bottom-navigation__(logo|drawing)[^}]*background/);
  });

  it("les couleurs du logo sont dans index.html, avant toute copie qui peut être cachée, et identiques au dessin", () => {
    const page = read("../../../index.html");
    const colors = ACADEA_WORDMARK_SVG.match(/<defs>.*<\/defs>/s)?.[0] ?? "absent";
    const shared = page.indexOf("<svg data-acadea-couleurs");
    expect(shared).toBeGreaterThan(0);
    expect(shared).toBeLessThan(page.indexOf('<div id="root">'));
    const block = page.slice(shared, page.indexOf("</svg>", shared));
    expect(block).toContain(colors);
    expect(block).not.toMatch(/display:\s*none| hidden[ >]/);
  });
});

describe("slogan sous le logo", () => {
  it("connexion : dessiné sous le logo d'Acadéa, pas sous une autre image ni sur les autres écrans", () => {
    expect(ACADEA_SLOGAN).toBe(LOGIN_SLOGAN);
    expect(slot("officiel", true)).toContain(ACADEA_TAGLINE_SVG);
    expect(slot("", true)).toContain(ACADEA_TAGLINE_SVG);
    expect(slot("/autre.png", true)).not.toContain("acadea-tagline");
    expect(slot("officiel", false)).not.toContain("acadea-tagline");
    expect(read("../auth/LoginScreen.tsx")).toContain("<PlatformLogoSlot logoUrl={platformLogoUrl} shadow={false} slogan />");
  });

  it("connexion : avec ses deux traits or, le slogan va du bord du « A » au bord du dernier « a »", () => {
    // Le mot va de 13,4 à 683,7 dans un cadre de 678 qui commence à 10 (mesuré dans le navigateur).
    const [left, , width] = ACADEA_TAGLINE_SVG.match(/viewBox="([^"]*)"/)![1].split(" ").map(Number);
    expect((177 - left) / width).toBeCloseTo((13.4 - 10) / 678, 3);
    expect((1854 - left) / width).toBeCloseTo((683.7 - 10) / 678, 3);
    expect(ACADEA_TAGLINE_SVG).toContain('fill="#fea709" d="M177 691.5h192v9.5H177zM1672 691.5h182v9.5h-182z"');
  });

  it("chargement : plus de slogan, ni avant ni après le code ; slogan de la connexion sans animation", () => {
    const page = read("../../../index.html");
    expect(page.slice(page.indexOf('<div id="root">'))).not.toContain("acadea-tagline");
    expect(renderToStaticMarkup(createElement(AcadeaSplash))).not.toContain("acadea-tagline");
    // Entier à 320 : la colonne ne s'élargit pas.
    expect(page).toContain("display: grid; grid-template-columns: minmax(0, 1fr);");
    expect(page.match(/[^\n]*\.acadea-tagline[^\n]*\{[^}]*\}/g)!.join()).not.toMatch(/animation|opacity/);
  });

  it("lettres dessinées une seule fois, sans police ; bleu foncé en clair, bleu éclairci en sombre", () => {
    const page = read("../../../index.html");
    expect(page.match(/<path id="acadea-slogan"/g)).toHaveLength(1);
    expect(page.indexOf('<path id="acadea-slogan"')).toBeLessThan(page.indexOf('<div id="root">'));
    expect(ACADEA_TAGLINE_SVG).not.toContain("<text");
    expect(page).toContain("height: auto; fill: #0c2e7e; }");
    expect(page.match(/\.acadea-tagline \{ fill: #6ea0ff; \}/g)).toHaveLength(2);
  });
});

describe("corrections du 7/12/2026", () => {
  it("Super admin sur ordinateur : un seul logo, celui du menu de gauche", () => {
    expect(read("../../modules/platform/PlatformModule.tsx")).toMatch(/items-center lg:hidden">\s*<AcadeaLogo logoUrl=\{platformLogoUrl\} className="w-20 sm:w-28">/);
  });

  it("image choisie : texte court", () => {
    expect(read("./ImageUploadField.tsx")).toContain(">Image sélectionnée.</p>");
  });
});
