// 1.58.4 : « Historique du contrôle » coupé à droite à 320 px sans aucune barre de défilement (capture du site d'essai).
// Barre horizontale toujours visible (celle de la « Répartition des frais ») et barre verticale visible pour la liste.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DrawerVerticalScrollBar } from "../../components/ui/DrawerVerticalScrollBar";

const coordination = readFileSync(new URL("./CoordinationControl.tsx", import.meta.url), "utf8");
const school = readFileSync(new URL("../control/ControlModule.tsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");

describe("Historique du Contrôle : barres de défilement visibles", () => {
  it("Coordination et Sous-coordination : les tableaux (Paiements, Dépenses, Autres entrées) ont la barre de la Répartition des frais", () => {
    const table = coordination.slice(coordination.indexOf("function ReadOnlyTable"));
    expect(table).toContain("<StickyScrollGroup><StickyScrollTable><table");
    expect(table).not.toContain("overflow-x-auto");
    expect(coordination.match(/<ReadOnlyTable headers=/g)).toHaveLength(3);
  });
  it("Coordination, Sous-coordination et école : la barre verticale est le premier enfant du drawer de l'historique", () => {
    expect(coordination).toMatch(/title="Historique du contrôle"[^\n]*\n\s*<DrawerVerticalScrollBar \/>/);
    expect(school).toMatch(/<AdminDrawer title="Historique" [^\n]*\n\s*<DrawerVerticalScrollBar \/>/);
  });
  it("la barre verticale est dessinée par l'application, se fait glisser au doigt, et remplace celle du navigateur", () => {
    const html = renderToStaticMarkup(createElement(DrawerVerticalScrollBar));
    expect(html).toContain("data-vertical-scrollbar");
    expect(html).toContain("sticky top-0");
    const source = readFileSync(new URL("../../components/ui/DrawerVerticalScrollBar.tsx", import.meta.url), "utf8");
    expect(source).toContain('role="scrollbar" aria-orientation="vertical"');
    expect(source).toContain("touch-none");
    expect(styles).toContain(".scrollbar-thin:has(> [data-vertical-scrollbar]) {\n  scrollbar-width: none;");
  });
});
