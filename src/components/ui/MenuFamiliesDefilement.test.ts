// Petit lot 10/12/2026 : ouvrir une famille du Menu fait défiler l'écran jusqu'à elle (doux, ou immédiat
// si le système demande de réduire les animations) ; un espace vide en bas, calculé au plus juste,
// permet à une famille du bas de monter sous l'en-tête, et évite que l'écran bouge quand on ferme.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Building2 } from "lucide-react";
import { MenuFamilies, menuScrollBehavior, menuSpacerNeeded } from "./MenuFamilies";

afterEach(() => vi.unstubAllGlobals());

const reduce = (value: boolean) => vi.stubGlobal("window", { matchMedia: (query: string) => ({ matches: value && query.includes("reduce") }) });

describe("Menu : défilement vers la famille ouverte", () => {
  it("doux par défaut, immédiat si « réduire les animations »", () => {
    reduce(false);
    expect(menuScrollBehavior()).toBe("smooth");
    reduce(true);
    expect(menuScrollBehavior()).toBe("auto");
  });

  it("espace du bas : juste ce qu'il faut, jamais négatif", () => {
    // Contenu 1000, vue 700 : on peut défiler jusqu'à 300. Pour aller à 430, il manque 130.
    expect(menuSpacerNeeded(430, 1000, 700)).toBe(130);
    expect(menuSpacerNeeded(200, 1000, 700)).toBe(0);
    // Fermer une famille : le contenu passe à 800 alors que l'écran est à 154 → il faut 54 pour ne pas bouger.
    expect(menuSpacerNeeded(154, 800, 700)).toBe(54);
  });

  it("au départ, aucun espace en plus en bas de la liste", () => {
    const html = renderToStaticMarkup(createElement(MenuFamilies, { families: [{ id: "ecole", title: "École et organisation", subtitle: "Réglages.", icon: Building2, colorClass: "bg-ink", tools: [] }] }));
    expect(html).toContain('<div class="grid min-w-0 gap-2.5" data-menu-family-list="true">');
  });
});
