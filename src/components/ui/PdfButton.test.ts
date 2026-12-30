import { readdirSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { hintRoom, pdfAtEnd } from "./buttonBarScroll";
import { PdfButton } from "./PdfButton";

// Décision de Pacifique du 29/12/2026 : tout bouton qui donne un PDF s'appelle « PDF », avec la petite icône de téléchargement.
const ecrans = (readdirSync("src", { recursive: true }) as string[]).map((path) => path.replace(/\\/g, "/"))
  .filter((path) => path.endsWith(".tsx") && !path.includes(".test.") && path !== "components/ui/PdfButton.tsx").map((path) => [path, readFileSync(`src/${path}`, "utf8")] as const);

describe("un seul bouton « PDF »", () => {
  it("icône et mot « PDF », jamais « Télécharger »", () => {
    const html = renderToStaticMarkup(createElement(PdfButton));
    expect(html).toMatch(/^<button[^>]*class="pdf-export-button" type="button"><svg[^]*<\/svg> PDF<\/button>$/);
    expect(html).not.toContain("Télécharger");
  });
  it("pendant la préparation : bloqué, avec le chargement officiel", () => {
    const html = renderToStaticMarkup(createElement(PdfButton, { busy: true }));
    expect(html).toMatch(/^<button disabled=""/);
    expect(html).toContain("Génération du PDF…");
  });
  it("icône seule : « PDF » lu par les lecteurs d'écran et dans l'info-bulle", () => {
    const html = renderToStaticMarkup(createElement(PdfButton, { iconOnly: true }));
    expect(html).toContain('title="PDF" aria-label="PDF"');
    expect(html).toMatch(/<\/svg> <\/button>$/); // aucun mot dans le bouton, même caché (Pacifique, 29/12/2026)
  });
  it("reste à droite d'une barre qui défile s'il la termine, sauf en icône seule", () => {
    const bouton = (pdf: boolean) => ({ hasAttribute: (name: string) => pdf && name === "data-pdf-a-droite" }) as unknown as Element;
    const filtre = bouton(false), pdf = bouton(true);
    expect(pdfAtEnd([filtre, pdf])).toBe(pdf);
    expect(pdfAtEnd([pdf, filtre])).toBeUndefined();
    expect(pdfAtEnd([])).toBeUndefined();
    expect(renderToStaticMarkup(createElement(PdfButton))).toContain('data-pdf-a-droite=""');
    expect(renderToStaticMarkup(createElement(PdfButton, { iconOnly: true }))).not.toContain("data-pdf-a-droite");
    expect(readFileSync("src/styles/pdfADroite.css", "utf8")).toMatch(/\[data-pdf-fixe\] \[data-pdf-a-droite\] \{[^}]*position: sticky; right: 0;/);
  });
  it("à côté de « PDF » fixé, un filtre seul est élargi pour que le bord le coupe : on voit que la barre défile", () => {
    const dates = [{ left: 0, right: 133 }, { left: 141, right: 274 }];
    expect(hintRoom(138, dates, 16)).toBe(0);
    expect(133 + 2 * hintRoom(138, dates, 16, 1)).toBeGreaterThan(138 + 8);
  });
  it("icône seule partout, téléphone compris : plus aucun mot caché ni réaffiché (Pacifique, 29/12/2026)", () => {
    const styles = (readdirSync("src", { recursive: true }) as string[]).filter((path) => path.endsWith(".css")).map((path) => readFileSync(`src/${path}`, "utf8")).join("\n");
    expect(styles).not.toContain("pdf-word");
    expect(ecrans.filter(([, code]) => code.includes("pdf-word")).map(([path]) => path)).toEqual([]);
  });
  it("icône seule à deux endroits seulement : filtres d'Élèves et fiche d'élève de Contrôle", () => {
    expect(ecrans.flatMap(([path, code]) => (code.match(/<PdfButton\b[^\n]*\biconOnly\b/g) ?? []).map(() => path)).sort()).toEqual(["modules/control/ControlModule.tsx", "modules/students/StudentsModule.tsx"]);
  });
  it("aucun écran ne dessine son propre bouton PDF ni n'écrit « Télécharger » pour un PDF", () => {
    expect(ecrans.filter(([, code]) => /<button[^>]*pdf-export-button/.test(code)).map(([path]) => path)).toEqual([]);
    expect(ecrans.filter(([, code]) => /Télécharger (le|les|la)[^"<{]*\b(PDF|bulletin|reçu)\b/.test(code)).map(([path]) => path)).toEqual([]);
  });
  it("aperçu : « PDF » et ✕, sans « Télécharger » ; ✕ garde son nom lu", () => {
    const apercu = readFileSync("src/utils/pdf.ts", "utf8");
    expect(apercu).not.toContain("Télécharger");
    expect(apercu).toMatch(/data-pdf-close[^>]*aria-label="Fermer"|aria-label="Fermer"[^>]*data-pdf-close/);
  });
});
