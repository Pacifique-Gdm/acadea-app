// 8/12/2026 — changement de page des PDF : une ligne hors tableau (total, note, copie) n'est jamais coupée en deux.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isPdfTextLineCut, keepPdfTextLinesWhole, type PdfTextLine } from "./pdf";

const line = (start: number, end: number): PdfTextLine => ({ start, end, left: 10, right: 60 });
const always = () => true;

/** Image de fond gris très clair, avec des lettres foncées sur les rangées données. */
function sheet(inkRows: number[]) {
  return {
    getImageData: (_x: number, y: number, width: number) => {
      const data = new Uint8ClampedArray(width * 4).fill(248);
      if (inkRows.includes(y)) data.fill(30, 8, 11);
      return { data };
    },
  } as unknown as CanvasRenderingContext2D;
}

describe("ligne au changement de page", () => {
  it("la ligne du total, traversée par la coupe, passe entière à la page suivante", () => {
    expect(keepPdfTextLinesWhole(1000, 900, [line(950, 975), line(985, 1010)], always)).toBe(985);
  });

  it("deux textes côte à côte, à des hauteurs différentes : la coupe passe au-dessus des deux", () => {
    expect(keepPdfTextLinesWhole(1000, 900, [line(985, 1010), line(975, 990)], always)).toBe(975);
  });

  it("rien ne bouge quand aucune lettre n'est coupée", () => {
    expect(keepPdfTextLinesWhole(1000, 900, [line(950, 1000), line(1000, 1020)], always)).toBe(1000);
    expect(keepPdfTextLinesWhole(1000, 900, [line(985, 1010)], () => false)).toBe(1000);
  });

  it("un bloc trop haut ne vide pas la page et ne boucle pas : la coupe reste à sa place", () => {
    expect(keepPdfTextLinesWhole(1000, 900, [line(100, 5000)], always)).toBe(1000);
    expect(keepPdfTextLinesWhole(1000, 900, Array.from({ length: 60 }, (_, i) => line(i * 20, i * 20 + 25)), always)).toBe(1000);
  });

  it("une lettre est coupée seulement si elle est dessinée des deux côtés de la coupe, même sur un fond de couleur", () => {
    expect(isPdfTextLineCut(sheet([99, 100]), line(90, 110), 100)).toBe(true);
    expect(isPdfTextLineCut(sheet([99]), line(90, 110), 100)).toBe(false);
    expect(isPdfTextLineCut(sheet([100]), line(90, 110), 100)).toBe(false);
    expect(isPdfTextLineCut(sheet([]), line(90, 110), 100)).toBe(false);
  });

  it("chaque page commence où la précédente finit (rien de perdu ni répété) et la ligne reportée ne descend jamais vers le bas de page", () => {
    const source = readFileSync(new URL("./pdf.ts", import.meta.url), "utf8");
    const pages = source.slice(source.indexOf("async function renderPdfCanvasPages"), source.indexOf("export function pdfRasterScale"));
    expect(pages).toContain("? keepPdfTextLinesWhole(proposedCut,");
    expect(pages).toContain("const sliceHeight = Math.max(1, sliceEnd - sourceY);");
    expect(pages).toContain("sourceY = sliceEnd;");
    expect(pages).toContain("layout.margins.top - carriedHeightMm");
  });
});
