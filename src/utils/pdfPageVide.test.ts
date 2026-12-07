// 7/12/2026 — aucun PDF ne finit par une page vide ; au moindre trait, la page est gardée.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isPdfAreaBlank } from "./pdf";

const WIDTH = 1500;

/** Image blanche de 40 lignes, avec quelques points de couleur : [x, y, gris]. */
function sheet(points: Array<[number, number, number]> = [], alpha = 255) {
  return {
    getImageData: (_x: number, y: number, width: number) => {
      const data = new Uint8ClampedArray(width * 4).fill(255);
      for (let index = 3; index < data.length; index += 4) data[index] = alpha;
      for (const [x, row, gray] of points) if (row === y) data.fill(gray, x * 4, x * 4 + 3);
      return { data };
    },
  } as unknown as CanvasRenderingContext2D;
}

describe("dernière page vide des PDF", () => {
  it("vide : blanc pur partout, ou transparent", () => {
    expect(isPdfAreaBlank(sheet(), WIDTH, 0, 40)).toBe(true);
    expect(isPdfAreaBlank(sheet([], 0), WIDTH, 0, 40)).toBe(true);
  });

  it("gardée : un seul point, même très clair, en première ou en dernière ligne, à n'importe quel endroit", () => {
    for (const [x, y] of [[0, 10], [1, 10], [WIDTH - 1, 10], [701, 39]]) {
      expect(isPdfAreaBlank(sheet([[x, y, 254]]), WIDTH, 10, 40)).toBe(false);
    }
  });

  it("ne regarde que ce qui reste à dessiner : la page précédente ne compte pas", () => {
    expect(isPdfAreaBlank(sheet([[5, 9, 0]]), WIDTH, 10, 40)).toBe(true);
  });

  it("un seul endroit pour tous les PDF : vérifié jusqu'à la fin du document, avant d'ajouter la page et de numéroter", () => {
    const source = readFileSync(new URL("./pdf.ts", import.meta.url), "utf8");
    const check = source.indexOf("if (pageIndex > 0 && isPdfAreaBlank(sourceContext, source.width, sourceY, sourceContentEnd)) break;");
    expect(check).toBeGreaterThan(0);
    expect(source.indexOf("doc.addPage()")).toBeGreaterThan(check);
    expect(source.match(/doc.addPage()/g)).toHaveLength(1);
    expect(source.indexOf("renderPdfCanvasPages(doc, element")).toBeLessThan(source.indexOf("addPdfFooters(doc, generatedAtLabel"));
  });
});
