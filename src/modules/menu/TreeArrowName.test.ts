// Petit lot d'affichage 1.53.1 : flèches « ↳ » nettes, noms non étirés (vue du personnel et fenêtre « Partager »).
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TreeArrowName } from "./TreeArrowName";

describe("TreeArrowName", () => {
  it("chaque « ↳ » et « ↳↳ » est dessiné, le texte reste le même (sans virgule)", () => {
    const html = renderToStaticMarkup(createElement(TreeArrowName, { text: "Frais de l'ECC ↳ Coordination Communautaire ↳↳ Hiérarchie" }));
    expect(html.match(/data-tree-arrow/g)).toHaveLength(2);
    expect(html).toContain(">↳</span>");
    expect(html).toContain(">↳↳</span>");
    expect(html.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'")).toBe("Frais de l'ECC ↳ Coordination Communautaire ↳↳ Hiérarchie");
    expect(html.replace(/<[^>]+>/g, "")).not.toContain(",");
  });
  it("vue du personnel et « Partager » : flèches dessinées et texte aligné à gauche (plus de nom étiré)", () => {
    const drawer = readFileSync(new URL("./FeeAllocationDrawer.tsx", import.meta.url), "utf8");
    expect(drawer).toContain('<span className="font-medium"><TreeArrowName text={row.rubricName} /></span>');
    expect(drawer).toContain("<table className={`w-full text-left ");
    const sharing = readFileSync(new URL("./FeeAllocationSharing.tsx", import.meta.url), "utf8");
    expect(sharing).toContain('<span className="min-w-0 break-words text-left">');
    expect(sharing).toContain("<TreeArrowName text={`${line.depth === 1 ? \"↳\" : \"↳↳\"} ${line.name}`} />");
  });
});
