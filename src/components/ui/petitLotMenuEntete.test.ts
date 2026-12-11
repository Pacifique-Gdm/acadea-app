// Petit lot du 11/12/2026 (Pacifique) : Déconnexion juste après la dernière famille du Menu, chaque information de
// l'en-tête sur une seule ligne, pas de logo dans l'en-tête du Super admin sur téléphone.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Building2 } from "lucide-react";
import { describe, expect, it } from "vitest";
import { MenuFamilies } from "./MenuFamilies";
import { HeaderRotation } from "../layout/HeaderRotation";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8").split("\r\n").join("\n");

describe("petit lot Menu / en-tête du 11/12/2026", () => {
  it("a. Menu : Déconnexion juste après la dernière famille, aucun espace ajouté nulle part", () => {
    const html = renderToStaticMarkup(createElement(MenuFamilies, {
      families: [{ id: "moi", title: "Mon espace", subtitle: "Pour vous.", icon: Building2, colorClass: "bg-ink", tools: [] }],
      footer: createElement("button", { type: "button" }, "Déconnexion"),
    }));
    const list = html.indexOf("data-menu-family-list");
    const logout = html.indexOf("Déconnexion");
    expect(list).toBeGreaterThan(-1);
    expect(logout).toBeGreaterThan(list);
    // Plus aucun espace ajouté pour le défilement : la famille ouverte monte seulement autant que possible.
    const families = read("components/ui/MenuFamilies.tsx");
    expect(families).not.toContain("paddingBottom");
    expect(families).not.toContain("spacer");
    expect(families).toContain("const top = Math.min(wantedTop, Math.max(0, scroller.scrollHeight - scroller.clientHeight));");
    const menu = read("modules/menu/MenuModule.tsx");
    expect(menu).toContain("<MenuFamilies families={adminMenuFamilies.filter((family) => family.tools.length > 0)} footer={");
  });

  it("b. en-tête : chaque information sur une seule ligne, terminée par « … », adresse comprise", () => {
    const html = renderToStaticMarkup(createElement(HeaderRotation, { items: [
      { primary: "Bonjour, Compte secrétaire ESSAI", secondary: "Secrétaire · 2026-2027" },
      { primary: "12, avenue des Écoles, quartier Kenya, commune de Lubumbashi", secondary: "+243 900 000 000" },
    ] }));
    expect(html.match(/<p class="truncate /g)).toHaveLength(4);
    expect(html).not.toContain("break-words");
    expect(read("components/layout/HeaderRotation.tsx")).not.toContain("HeaderAddress");
    // L'adresse seule sur une étape, le(s) téléphone(s) seuls sur une autre.
    const school = read("components/layout/Header.tsx");
    expect(school).toContain("{ primary: school.address },");
    expect(school).toContain("{ primary: school.phone },");
  });

  it("c. Super admin : logo de l'en-tête caché sur téléphone, visible de 640 à 1023 px", () => {
    expect(read("modules/platform/PlatformModule.tsx")).toContain('<div className="hidden h-10 shrink-0 sm:flex items-center lg:hidden">');
  });
});
