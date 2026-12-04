// Petit lot 1.53.3 (« Répartition des frais ») : colonne « Rubrique » fixe sur téléphone, une seule barre (collée en bas
// du drawer), légende « ↳ / ↳↳ » alignée à gauche.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const styles = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");
const sticky = readFileSync(new URL("./StickyScrollTable.tsx", import.meta.url), "utf8");
const drawer = readFileSync(new URL("./FeeAllocationDrawer.tsx", import.meta.url), "utf8");

describe("Répartition des frais 1.53.3", () => {
  it("téléphone : « Rubrique » de largeur fixe, noms sur plusieurs lignes, tableau à la largeur de ses colonnes", () => {
    const phone = styles.slice(styles.indexOf("Petit lot 1.53.3"));
    expect(phone).toContain("@media (max-width: 639px)");
    expect(phone).toContain("table { width: max-content; min-width: 0 !important; }");
    expect(phone).toContain("td:first-child { width: 11rem; min-width: 11rem; max-width: 11rem; white-space: normal; overflow-wrap: anywhere; }");
    expect(phone).not.toContain("position: sticky");
  });
  it("une seule barre : visible seulement quand elle est collée en bas du drawer, sinon cachée et sans place prise", () => {
    expect(sticky).toContain('className="sticky bottom-0 z-10 h-0"');
    expect(sticky).toContain('${docked ? "" : "invisible"}');
    expect(sticky).toContain("setDocked(Math.abs(bottom - limit) <= 2);");
    expect(sticky).toContain("paddingBottom");
  });
  it("légende « ↳ / ↳↳ » alignée à gauche", () => {
    expect(styles).toContain("[data-allocation-table] [data-sub-lines-legend],\n[data-allocation-table] [data-child-lines-legend] { text-align: left; }");
  });
  it("arbre de l'école : flèches « ↳ » et « ↳↳ » dessinées nettes (comme la vue du personnel et « Partager »)", () => {
    expect(drawer).toContain('<td className="border-b p-2 pl-6"><TreeArrowName text="↳" /> {treeLabel(sub, rows)}');
    expect(drawer).toContain('pl-10"><TreeArrowName text="↳↳" /> {treeLabel(sub, rows)}');
  });
});
