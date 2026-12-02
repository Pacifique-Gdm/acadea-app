// Petit lot d'affichage 1.53.2 (« Répartition des frais ») : tableau en colonnes partout, barre de défilement fixée en bas,
// colonne « Rubrique » plus large, noms à gauche, espace des milliers visible, plus de texte technique sous le nom.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StickyScrollTable } from "./StickyScrollTable";

const drawer = readFileSync(new URL("./FeeAllocationDrawer.tsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");

describe("Répartition des frais 1.53.2", () => {
  it("le tableau est dans la zone qui défile ; la barre native est cachée (la barre fixe la remplace)", () => {
    const html = renderToStaticMarkup(createElement(StickyScrollTable, null, createElement("table")));
    expect(html).toContain("data-scroll-table");
    expect(html).toContain("overflow-x-auto [scrollbar-width:none]");
    expect(drawer).toContain("<StickyScrollTable><table");
    expect(drawer).toContain("</tfoot></table></StickyScrollTable>");
  });
  it("la barre est fixée en bas du drawer (sticky) et se fait glisser au doigt", () => {
    const source = readFileSync(new URL("./StickyScrollTable.tsx", import.meta.url), "utf8");
    expect(source).toContain('className="sticky bottom-0 z-10');
    expect(source).toContain("touch-none");
    expect(source).toContain('role="scrollbar"');
  });
  it("même format sur téléphone : plus de fiches empilées ; colonne « Rubrique » large, alignée à gauche", () => {
    expect(styles).not.toContain("table[data-allocation-tree] td { display: flex");
    expect(styles).not.toContain("table[data-allocation-tree] thead { display: none; }");
    expect(styles).toContain("[data-allocation-table] [data-scroll-table] table td:first-child { min-width: 18rem; text-align: left; }");
    expect(drawer).toContain('<h3 className="text-left text-sm font-bold text-ink">{title}</h3>');
  });
  it("sur ordinateur (1280 px et plus) : colonnes de montants resserrées pour tenir sans barre, « Rubrique » toujours large", () => {
    const desktop = styles.slice(styles.indexOf("@media (min-width: 1280px)"));
    expect(desktop).toContain("table td { padding-left: 4px; padding-right: 4px; }");
    expect(desktop).toContain("table thead th { font-size: 11px; line-height: 1.25; }");
    expect(desktop).toContain("table td:first-child { min-width: 16rem; }");
  });
  it("montants avec l'espace des milliers visible, et plus de « CDF », « v0 », « Frais du périmètre » sous le nom", () => {
    expect(drawer).toContain('const wideSpaces = (text: string) => text.replace(/\\u202f/g, "\\u00a0");');
    expect("889\u202f497,00 FC".replace(/\u202f/g, "\u00a0")).toBe("889\u00a0497,00 FC");
    expect(drawer).toContain('row.schoolName + " · " + row.yearName + " · " + treeCurrencyLabel(row.currency)');
    expect(drawer).not.toContain("· v${row.config.draftRevision}");
    expect(drawer).not.toContain('" · " + row.currency');
  });
});
