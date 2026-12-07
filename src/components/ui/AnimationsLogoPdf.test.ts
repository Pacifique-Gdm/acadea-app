// 7/12/2026 — lot « animations » : l'écran de chargement d'Acadéa pendant la fabrication de tous les PDF, et le dessin
// officiel du logo dès l'ouverture de la page de connexion (sans attendre les réglages).
import { createElement } from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PlatformLogoSlot } from "../layout/PlatformLogoSlot";
import { AcadeaLogo } from "./AcadeaLogo";
import { AcadeaSplash } from "./AcadeaSplash";
import { ACADEA_A_SVG, ACADEA_SPLASH_LINE_HTML, ACADEA_TAGLINE_SVG, ACADEA_WORDMARK_SVG } from "./acadeaWordmark";
import { pdfLoadingSplashHtml } from "../../utils/pdf";

vi.mock("./acadeaWordmark", async (original) => ({ ...(await original<typeof import("./acadeaWordmark")>()), isCurrentOfficialLogo: (url: string) => url === "officiel" }));

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const pdf = read("../../utils/pdf.ts");
const page = read("../../../index.html");
const slot = (logoUrl: string, slogan = true) => renderToStaticMarkup(createElement(PlatformLogoSlot, { logoUrl, slogan }));

describe("aperçu des PDF : écran de chargement d'Acadéa", () => {
  it("anneaux, logo et slogan animé, faits des mêmes dessins que l'écran de chargement, avec « Préparation du document… »", () => {
    const html = pdfLoadingSplashHtml();
    for (const part of ["acadea-splash__ring--outer", "acadea-splash__ring--inner", ACADEA_A_SVG, ACADEA_WORDMARK_SVG, ACADEA_SPLASH_LINE_HTML]) expect(html).toContain(part);
    expect(html).toContain('<p class="acadea-pdf-viewer__step">Préparation du document…</p>');
    // Même écran que celui du démarrage (AcadeaSplash), sans copie du dessin.
    const splash = renderToStaticMarkup(createElement(AcadeaSplash));
    for (const part of ["acadea-splash__mark", "acadea-splash__name", "acadea-splash__line", ACADEA_SPLASH_LINE_HTML]) expect(splash).toContain(part);
  });

  it("remplace « Génération du PDF… », centré dans la zone du document, mêmes couleurs en clair et en sombre", () => {
    expect(pdf).not.toContain("Génération du PDF");
    expect(pdf).toContain('<div class="acadea-pdf-viewer__loading acadea-splash" data-pdf-loading role="status" aria-live="polite">${pdfLoadingSplashHtml()}</div>');
    // Les couleurs viennent des règles de l'écran de chargement (index.html), y compris en sombre.
    expect(page).toContain("html.dark .acadea-splash { --splash-blue: #6ea0ff; --splash-bg: #0f172a;");
    expect(pdf).toMatch(/\.acadea-pdf-viewer__loading\.acadea-splash \{\s*min-height: calc\(100vh - 96px\);/);
  });

  it("téléphone : l'aperçu garde la largeur de l'écran pendant la fabrication", () => {
    expect(pdf).toMatch(/\.acadea-pdf-viewer \{\s*position: fixed;\s*inset: 0;[^}]*right: auto;\s*width: min\(100%, 100vw\);/);
  });

  it("la petite ligne bouge en opacité seulement ; immobile si l'appareil demande moins d'animations", () => {
    expect(pdf).toContain("@keyframes acadea-pdf-step { 50% { opacity: 0.35; } }");
    expect(pdf).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.acadea-pdf-viewer__step \{ animation: none; \}/);
    expect(page).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.acadea-splash__ring, \.acadea-splash__word g \{ animation: none;/);
  });

  it("échec : message clair à la place du chargement, jamais un chargement sans fin", () => {
    const start = pdf.indexOf("export async function renderAcadPdfPreview");
    const body = pdf.slice(start, pdf.indexOf("\n}\n", start));
    // Toute la fabrication, du logo de l'école jusqu'au fichier, est dans le bloc protégé.
    expect(body.indexOf("  try {")).toBeLessThan(body.indexOf("loadLogoDataUrl(await loadSchoolLogo(school))"));
    expect(body.indexOf("  try {")).toBeGreaterThan(body.indexOf("openPdfViewerShell"));
    expect(body).toContain('showPdfError(viewer, "La génération du PDF a échoué.")');
    const error = pdf.slice(pdf.indexOf("function showPdfError"), pdf.indexOf("function isMobilePdfDevice"));
    expect(error).toContain('setAttribute("data-pdf-error", "")');
    expect(error).toContain("replaceChildren()");
    expect(error).toContain("Fermez cet aperçu puis réessayez.");
  });

  it("aperçu fermé pendant la fabrication : rien n'est affiché, le PDF est libéré", () => {
    const show = pdf.slice(pdf.indexOf("function showPdfInViewer"), pdf.indexOf("function pdfLoadingSplashHtml"));
    expect(show).toMatch(/if \(!viewer\.overlay\.isConnected\) \{\s*URL\.revokeObjectURL\(url\);\s*return;/);
  });
});

describe("connexion : le bon logo dès l'ouverture", () => {
  it("réglages pas encore arrivés : le dessin officiel et le slogan, exactement comme le logo officiel", () => {
    expect(slot("")).toBe(slot("officiel"));
    expect(slot("")).toContain(ACADEA_TAGLINE_SVG);
    expect(slot("")).not.toContain("<img");
    expect(slot("", false)).toBe(slot("officiel", false));
  });

  it("logo et slogan à la même largeur (250 px sur ordinateur), plus de cadre de 240 px", () => {
    expect(slot("")).toContain("lg:max-w-[250px]");
    expect(slot("")).not.toContain("max-w-[240px]");
  });

  it("autre image du Super administrateur : affichée telle quelle quand elle arrive, sans slogan ajouté", () => {
    expect(slot("/autre.png")).toContain('src="/autre.png"');
    expect(slot("/autre.png")).not.toContain("acadea-tagline");
  });

  it("image illisible : le dessin officiel à la place, en clair et en sombre", () => {
    const logoSource = read("./AcadeaLogo.tsx");
    expect(logoSource).toContain('if (official || !logoUrl || failed) return drawing("block");');
    expect(read("../layout/PlatformLogoSlot.tsx")).toContain("onError={() => setBroken(true)}");
    expect(read("../layout/PlatformLogoSlot.tsx")).toContain('<AcadeaLogo logoUrl={broken ? "" : logoUrl}');
    expect(renderToStaticMarkup(createElement(AcadeaLogo, { logoUrl: "", children: createElement("img", { src: "/x.png" }) }))).not.toContain("dark:hidden");
  });

  it("aucune lecture ni attente ajoutée : les réglages sont lus une seule fois, comme avant", () => {
    const app = read("../../App.tsx");
    expect(app.match(/loadPlatformSettings\(\)/g)).toHaveLength(1);
  });
});
