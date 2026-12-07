// 7/12/2026 — PDF de l'Accueil : chiffre au centre des sphères, titre jamais séparé de son tableau.
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { paginateStandardPdfTables, withExactPdfTextBaseline } from "./pdf";

afterEach(() => { vi.unstubAllGlobals(); });

describe("hauteur du texte dans le PDF", () => {
  function fakeHead() {
    const styles: { textContent: string; remove: () => void }[] = [];
    vi.stubGlobal("document", {
      createElement: () => { const style = { textContent: "", remove: () => { styles.splice(styles.indexOf(style), 1); } }; return style; },
      head: { appendChild: (style: (typeof styles)[number]) => styles.push(style) },
    });
    return styles;
  }

  it("l'image de mesure reste sur la ligne pendant le dessin, puis la règle est retirée", async () => {
    const styles = fakeHead();
    const result = await withExactPdfTextBaseline(async () => {
      expect(styles.map((style) => style.textContent)).toEqual(['body > div > img[width="1"][height="1"] { display: inline !important; }']);
      return "dessiné";
    });
    expect(result).toBe("dessiné");
    expect(styles).toHaveLength(0);
  });

  it("la règle est retirée aussi quand le dessin échoue", async () => {
    const styles = fakeHead();
    await expect(withExactPdfTextBaseline(async () => { throw new Error("échec"); })).rejects.toThrow("échec");
    expect(styles).toHaveLength(0);
  });

  it("html2canvas mesure toujours avec cette image de 1 px, placée dans un bloc du corps de la page", () => {
    const library = readFileSync("node_modules/html2canvas/dist/html2canvas.js", "utf8");
    const measure = library.slice(library.indexOf("FontMetrics.prototype.parseMetrics"), library.indexOf("FontMetrics.prototype.getMetrics"));
    for (const step of ["body.appendChild(container)", "img.width = 1;", "img.height = 1;", "container.appendChild(img)"]) expect(measure).toContain(step);
  });

  it("les deux PDF de l'Accueil demandent la hauteur exacte", () => {
    for (const file of ["src/utils/dashboardPdf.ts", "src/modules/coordination/coordinationDashboardPdf.ts"]) expect(readFileSync(file, "utf8")).toContain("exactTextBaseline: true,");
  });
});

describe("titre et tableau sur la même page", () => {
  /** Une section (titre, puis tableau d'une ligne) dans des pages de 1000 px ; `accueil` : section de l'Accueil. */
  function paginate(titleTop: number, rowTop: number, accueil = true) {
    let added = 0;
    const box = (top: number, height: number) => ({ getBoundingClientRect: () => ({ top: top + added, bottom: top + added + height }) });
    const title = box(titleTop, 20), row = box(rowTop, 16);
    const spacer = { className: "", setAttribute: () => undefined, getBoundingClientRect: () => ({ top: titleTop, bottom: titleTop }),
      style: { set height(value: string) { added = parseFloat(value); } } };
    vi.stubGlobal("document", { createElement: () => spacer });
    const table = { tHead: {}, tBodies: [{ rows: [row] }], previousElementSibling: title, matches: () => accueil,
      closest: (selector: string) => selector === ".pdf-section" ? section : null };
    const section = { querySelector: () => table, before: () => undefined };
    const element = { getBoundingClientRect: () => ({ top: 0 }), querySelectorAll: () => [table] };
    paginateStandardPdfTables(element as unknown as HTMLElement, 1000);
    return { title: titleTop + added, row: rowTop + added };
  }

  it("titre en bas de page, première ligne sur la page suivante : les deux passent à la page suivante", () => {
    expect(paginate(970, 1010)).toEqual({ title: 1000, row: 1040 });
  });

  it("rien ne bouge quand le titre et la première ligne sont déjà sur la même page", () => {
    expect(paginate(900, 940)).toEqual({ title: 900, row: 940 });
    expect(paginate(1000, 1040)).toEqual({ title: 1000, row: 1040 });
  });

  it("les autres PDF gardent leur mise en page", () => {
    expect(paginate(970, 1010, false)).toEqual({ title: 970, row: 1010 });
  });
});
