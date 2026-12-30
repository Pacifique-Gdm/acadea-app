import { readdirSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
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
  it("défile avec les autres boutons : jamais fixé à droite, sur aucun écran (Pacifique, 30/12/2026)", () => {
    expect(renderToStaticMarkup(createElement(PdfButton))).not.toContain("data-pdf-a-droite");
    const communs = ["src/styles.css", "src/main.tsx", "src/components/ui/PdfButton.tsx", "src/components/ui/buttonBarScroll.ts", "src/utils/pdf.ts"].map((path) => [path, readFileSync(path, "utf8")] as const);
    expect([...ecrans, ...communs].filter(([, code]) => code.includes("data-pdf-a-droite") || code.includes("data-pdf-fixe") || code.includes("pdfADroite")).map(([path]) => path)).toEqual([]);
    expect(ecrans.filter(([, code]) => code.split("<PdfButton").slice(1).some((suite) => /\b(sticky|fixed|absolute)\b/.test(suite.match(/^[^>]*?className="([^"]*)"/)?.[1] ?? ""))).map(([path]) => path)).toEqual([]);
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
