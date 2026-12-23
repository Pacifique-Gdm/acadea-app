// 8/12/2026 — tous les PDF (reçus, listes, rapports…) dessinent leurs textes à la vraie hauteur, plus seulement l'Accueil.
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { School } from "../types";
import { renderAcadPdfPreview } from "./pdf";

const { drawn, styles } = vi.hoisted(() => ({ drawn: [] as string[][], styles: [] as { textContent: string }[] }));

// Le dessin s'arrête ici : on relève seulement les règles de style présentes à ce moment précis.
vi.mock("html2canvas", () => ({
  default: async () => {
    drawn.push(styles.map((style) => style.textContent));
    throw new Error("dessin arrêté par le test");
  },
}));

vi.mock("../services/schoolLogo", () => ({ loadSchoolLogo: async () => "" }));

/** Faux élément de page : accepte tout ce que la fabrication du PDF lui demande. */
function fakeElement(): Record<string, unknown> {
  const element: Record<string, unknown> = {
    style: {}, dataset: {}, classList: { add: () => undefined, remove: () => undefined }, textContent: "", innerHTML: "", scrollHeight: 1000,
    setAttribute: () => undefined, hasAttribute: () => false, addEventListener: () => undefined, appendChild: () => undefined, append: () => undefined,
    replaceChildren: () => undefined, focus: () => undefined, querySelector: () => fakeElement(), querySelectorAll: () => [],
    getBoundingClientRect: () => ({ top: 0, bottom: 0, left: 0, width: 794, height: 1000 }),
  };
  element.remove = () => { const index = styles.indexOf(element as { textContent: string }); if (index >= 0) styles.splice(index, 1); };
  return element;
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); drawn.length = 0; styles.length = 0; });

describe("hauteur du texte dans tous les PDF", () => {
  // Gain 3 : jspdf est chargé à la demande ; on le charge ici avant les faux document/window du test.
  beforeAll(async () => { await import("jspdf"); }, 30_000); // premier chargement de jspdf : lent sur un PC chargé
  it.each([["plusieurs pages", false], ["une seule page", true]])("un PDF ordinaire est dessiné avec la hauteur exacte, sans rien demander (%s)", async (_label, singlePageFit) => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.stubGlobal("document", {
      createElement: () => ({ ...fakeElement(), textContent: "contenu" }),
      head: { appendChild: (style: { textContent: string; remove: () => void }) => { style.remove = () => { styles.splice(styles.indexOf(style), 1); }; styles.push(style); } },
      body: fakeElement(), documentElement: fakeElement(), addEventListener: () => undefined, removeEventListener: () => undefined, querySelector: () => null, getElementById: () => null,
    });
    vi.stubGlobal("window", { addEventListener: () => undefined, removeEventListener: () => undefined, matchMedia: () => ({ matches: false }), innerWidth: 1440, setTimeout, clearTimeout });

    await expect(renderAcadPdfPreview({
      filename: "x.pdf", title: "Liste fictive", school: { id: "s", name: "École fictive" } as School, sections: ["<p>x</p>"], throwOnError: true, singlePageFit,
    })).rejects.toThrow("dessin arrêté par le test");

    expect(drawn).toHaveLength(1);
    expect(drawn[0]).toContain('body > div > img[width="1"][height="1"] { display: inline !important; }');
    expect(styles).toHaveLength(0);
  });

  it("aucun PDF ne revient à l'ancienne hauteur", () => {
    const files = (readdirSync("src", { recursive: true }) as string[]).filter((file) => /\.tsx?$/.test(file) && !/\.test\./.test(file));
    expect(files.filter((file) => /exactTextBaseline\s*[:=]\s*false/.test(readFileSync(`src/${file}`, "utf8")))).toEqual([]);
  }, 30_000); // relit tous les fichiers : lent sur un PC chargé
});
