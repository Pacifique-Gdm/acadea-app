import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { allocationYearStatusLabel } from "./FeeAllocationDrawer";

const drawer = readFileSync("src/modules/menu/FeeAllocationDrawer.tsx", "utf8");
const sticky = readFileSync("src/modules/menu/StickyScrollTable.tsx", "utf8");
const css = readFileSync("src/styles.css", "utf8");

describe("1.73.1 : Répartition des frais, barre en bas, titres à la ligne, année", () => {
  it("le contenu occupe toute la hauteur visible et la barre est poussée en bas (tableau court ou long)", () => {
    expect(drawer).toContain('className="flex min-h-full min-w-0 flex-col gap-4 text-justify"');
    const bar = sticky.slice(sticky.indexOf("function GroupScrollBar"), sticky.indexOf("function SingleStickyScrollTable"));
    expect(bar).toMatch(/className="sticky bottom-0 [^"]* mt-auto"/);
  });
  it("les titres des colonnes passent à la ligne sur téléphone", () => {
    expect(css).toContain("[data-allocation-table] [data-scroll-table] table thead th { white-space: normal;");
  });
  it("l'année est affichée au lieu de « Active » seul", () => {
    expect(allocationYearStatusLabel("2026-2027", true)).toBe("Année 2026-2027 (en cours)");
    expect(allocationYearStatusLabel("2026-2027", false)).toBe("Année 2026-2027 : répartition en préparation");
    expect(drawer).not.toContain("'Active' : 'En préparation'");
  });
});
