// 29/11/2026 — barre du bas à 320 de large : versions courtes validées, seulement si le libellé complet ne tient pas.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LayoutDashboard } from "lucide-react";
import { shortNavLabel } from "./navShortLabels";
import { MobileBottomNavigation } from "./MobileBottomNavigation";

describe("libellés courts de la barre du bas", () => {
  it("seulement les quatre versions validées", () => {
    expect(["Dashboard", "Mes cours", "Mon horaire", "Enseignants"].map(shortNavLabel)).toEqual(["Accueil", "Cours", "Horaire", "Profs"]);
    for (const label of ["Rapports", "Contrôle", "Élèves", "Menu"]) expect(shortNavLabel(label)).toBeUndefined();
  });
  it("par défaut le libellé complet, et le bouton garde ce nom pour les lecteurs d'écran", () => {
    const html = renderToStaticMarkup(createElement(MobileBottomNavigation, { ariaLabel: "Navigation", activeId: "a", onSelect: () => undefined,
      items: [{ id: "a", label: "Dashboard", icon: LayoutDashboard }, { id: "b", label: "Rapports", icon: LayoutDashboard }] }));
    expect(html).toContain('aria-label="Dashboard"');
    expect(html).not.toContain('aria-label="Rapports"');
    expect(html).not.toContain("Accueil");
    expect(html).toContain('data-full="Dashboard"');
  });
});
