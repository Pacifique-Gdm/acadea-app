// 7/12/2026 — lot « même logo partout + slogan » : un seul dessin, sans plaque en sombre, couleurs gardées même si une
// copie est cachée, slogan fixe sous le logo à la connexion et au chargement.
import { createElement } from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LOGIN_SLOGAN } from "../auth/LoginScreen";
import { PlatformLogoSlot } from "../layout/PlatformLogoSlot";
import { AcadeaLogo } from "./AcadeaLogo";
import { ACADEA_SLOGAN, ACADEA_WORDMARK_SVG } from "./acadeaWordmark";

vi.mock("./acadeaWordmark", async (original) => ({ ...(await original<typeof import("./acadeaWordmark")>()), isCurrentOfficialLogo: (url: string) => url === "officiel" }));

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const logo = (logoUrl: string) => renderToStaticMarkup(createElement(AcadeaLogo, { logoUrl, label: "Acadéa", children: createElement("img", { src: logoUrl || "/acadea-icon.png" }) }));
const slot = (logoUrl: string, slogan: boolean) => renderToStaticMarkup(createElement(PlatformLogoSlot, { logoUrl, slogan }));

describe("même logo partout", () => {
  it("logo officiel : le dessin seul, sans image", () => {
    expect(logo("officiel")).toContain('class="acadea-logo"');
    expect(logo("officiel")).not.toContain("<img");
  });

  it("aucun logo réglé : image de secours en clair, dessin en sombre (pas de fond blanc)", () => {
    expect(logo("")).toContain('<span class="contents dark:hidden"><img src="/acadea-icon.png"/></span>');
    expect(logo("")).toMatch(/class="hidden dark:block [^"]*"><svg class="acadea-logo"/);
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
  it("connexion : écrit sous le logo d'Acadéa, pas sous une autre image ni sur les autres écrans", () => {
    expect(ACADEA_SLOGAN).toBe(LOGIN_SLOGAN);
    expect(slot("officiel", true)).toContain(ACADEA_SLOGAN);
    expect(slot("", true)).toContain(ACADEA_SLOGAN);
    expect(slot("/autre.png", true)).not.toContain(ACADEA_SLOGAN);
    expect(slot("officiel", false)).not.toContain(ACADEA_SLOGAN);
    expect(read("../auth/LoginScreen.tsx")).toContain("<PlatformLogoSlot logoUrl={platformLogoUrl} shadow={false} slogan />");
  });

  it("chargement : au moins 17 px, foncé en clair, blanc en sombre, sans animation", () => {
    const page = read("../../../index.html");
    const rule = page.match(/\.acadea-splash__slogan \{[^}]*\}/)?.[0] ?? "";
    expect(rule).toContain("font-size: clamp(17px,");
    expect(rule).toContain("color: var(--splash-ink);");
    expect(rule).not.toMatch(/animation|opacity/);
    expect(page).toContain("--splash-ink: #0b1736;");
    expect(page.match(/--splash-ink: #ffffff;/g)).toHaveLength(2);
  });
});
