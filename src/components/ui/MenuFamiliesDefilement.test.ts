// Petit lot 10/12/2026 : ouvrir une famille du Menu fait défiler l'écran jusqu'à elle (doux, ou immédiat
// si le système demande de réduire les animations). Depuis le 11/12/2026 (Pacifique) : plus aucun espace vide ajouté en bas,
// la famille monte seulement autant que la page le permet.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Building2 } from "lucide-react";
import { MenuFamilies, menuScrollBehavior } from "./MenuFamilies";

afterEach(() => vi.unstubAllGlobals());

const reduce = (value: boolean) => vi.stubGlobal("window", { matchMedia: (query: string) => ({ matches: value && query.includes("reduce") }) });

describe("Menu : défilement vers la famille ouverte", () => {
  it("doux par défaut, immédiat si « réduire les animations »", () => {
    reduce(false);
    expect(menuScrollBehavior()).toBe("smooth");
    reduce(true);
    expect(menuScrollBehavior()).toBe("auto");
  });

  it("au départ, aucun espace en plus en bas de la liste", () => {
    const html = renderToStaticMarkup(createElement(MenuFamilies, { families: [{ id: "ecole", title: "École et organisation", subtitle: "Réglages.", icon: Building2, colorClass: "bg-ink", tools: [] }] }));
    expect(html).toContain('<div class="grid min-w-0 gap-2.5" data-menu-family-list="true">');
  });

  it("liste pas encore connue : « Déconnexion » n'est pas montré à une place qui changerait, il arrive avec les familles", () => {
    const show = (ready: boolean) => renderToStaticMarkup(createElement(MenuFamilies, { ready, footer: "Déconnexion", families: [{ id: "ecole", title: "École et organisation", subtitle: "Réglages.", icon: Building2, colorClass: "bg-ink", tools: [] }] }));
    expect(show(false)).toContain("Chargement du Menu…");
    expect(show(false)).not.toContain("Déconnexion");
    expect(show(true)).toMatch(/data-menu-family="ecole".*data-menu-footer="true">Déconnexion/);
  });
});
