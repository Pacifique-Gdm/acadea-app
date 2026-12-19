import { readFileSync } from "node:fs";
import postcss from "postcss";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AcadeaSplash } from "./AcadeaSplash";
import { LoadingSkeleton } from "./Skeleton";

// Esthétique, point 2 : silhouettes grises animées à la place de « Chargement… ».
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("Esthétique 2 — silhouettes de chargement", () => {
  // 18/12/2026 (demande de Pacifique) : la brève description est maintenant visible sous la silhouette (plus cachée à l'œil).
  it("la silhouette est grise et animée ; la brève description est visible et lue par les lecteurs d'écran", () => {
    const html = renderToStaticMarkup(createElement(LoadingSkeleton, { label: "Chargement des élèves…" }));
    expect(html).toContain('role="status"');
    expect(html).toMatch(/<span data-testid="loading-caption" class="[^"]*">Chargement des élèves…<\/span>/);
    expect(html).not.toContain("sr-only");
    expect(html).toContain("acadea-shimmer");
    expect(html).toContain("bg-slate-200");
    expect(html).toContain('aria-hidden="true"');
  });

  it("forme de l'écran attendu : lignes de tableau, cartes, écran entier, ligne courte", () => {
    const rows = renderToStaticMarkup(createElement(LoadingSkeleton, { label: "Chargement des élèves…", shape: "rows", count: 5 }));
    expect(rows.match(/rounded-full/g)).toHaveLength(5);
    const cards = renderToStaticMarkup(createElement(LoadingSkeleton, { label: "Chargement des cartes…", shape: "cards", count: 6 }));
    expect(cards.match(/h-9 w-9/g)).toHaveLength(6);
    const screen = renderToStaticMarkup(createElement(LoadingSkeleton, { label: "Chargement de l'écran…", shape: "screen" }));
    expect(screen).toContain('data-shape="screen"');
    expect(screen.match(/h-9 w-9/g)).toHaveLength(3);
    expect(screen.match(/rounded-full/g)).toHaveLength(4);
    expect(renderToStaticMarkup(createElement(LoadingSkeleton, { label: "Chargement du solde…", shape: "line" }))).toContain("h-4 w-48");
  });

  it("reflet qui passe sur les silhouettes ; fixe si l'appareil demande moins d'animations ; discret sur fond sombre", () => {
    const css = read("../../styles.css");
    expect(css).toContain(".acadea-shimmer::after");
    expect(css).toContain("@keyframes acadea-shimmer");
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.acadea-shimmer::after \{ animation: none; display: none; \}/);
    expect(css).toContain("html.dark .acadea-shimmer::after");
  });

  it("styles.css reste un fichier valide (toutes les accolades fermées : la préversion se construit)", () => {
    expect(() => postcss.parse(read("../../styles.css"))).not.toThrow();
  });

  it("écran Acadéa : double anneau bleu/or autour du « A » du logo, et la phrase", () => {
    const html = renderToStaticMarkup(createElement(AcadeaSplash));
    expect(html).toContain("acadea-splash__ring--outer");
    expect(html).toContain("acadea-splash__ring--inner");
    expect(html).toContain('<span class="acadea-splash__core"><svg viewBox="13 29 212 195">');
    expect(html).toContain('<p class="acadea-splash__phrase">Chargement…</p>');
    expect(html).toContain('role="status"');
  });

  it("index.html montre le même écran avant le code, en CSS seulement, fixe si animations réduites, lisible en sombre", () => {
    const page = read("../../../index.html");
    const root = page.slice(page.indexOf('<div id="root">'), page.indexOf("</body>"));
    expect(root).toContain('class="acadea-splash acadea-splash--full"');
    expect(root).toContain('<path fill-rule="evenodd" fill="url(#acadea-A)"');
    expect(root).toContain('<p class="acadea-splash__phrase">Chargement…</p>');
    expect(page).not.toMatch(/<img|\.gif|lottie/i);
    expect(page).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.acadea-splash__ring, \.acadea-splash__phrase \{ animation: none; \}/);
    expect(page).toContain("html.dark .acadea-splash {");
    expect(page).toContain("@media (prefers-color-scheme: dark)");
    expect(page).toContain("--splash-blue: #034ecb; --splash-gold: #fea709;");
  });

  it("où : démarrage et grands chargements d'écran = écran Acadéa ; panneaux = silhouettes", () => {
    expect(read("../../main.tsx")).toContain("fallback={<AcadeaSplash />}");
    const app = read("../../App.tsx");
    expect(app.match(/<main><AcadeaSplash \/><\/main>/g)).toHaveLength(2);
    expect(app).toContain("publishLoadingPhrase(loadingPhrase({ route, role: user?.role, tab: activeTab,");
    // 18/12/2026 (chargement officiel partout) : description précise au lieu de « Chargement… ».
    expect(app).toContain('fallback={<LoadingSkeleton label="Chargement de l\'écran…" shape="screen" />}');
    expect(read("../../modules/teacher/TeacherPortal.tsx")).toContain('<AcadeaSplash label="Chargement de votre espace Enseignant…" fullScreen={false} />');
  });

  it("Élèves : silhouettes seulement quand la liste est encore vide (pas au-dessus d'une liste déjà affichée)", () => {
    expect(read("../../modules/students/StudentsModule.tsx")).toContain('{studentPage.loading && students.length === 0 && <LoadingSkeleton label="Chargement des élèves…" shape="rows" count={5} />}');
  });

  it("les listes et tableaux principaux n'affichent plus un simple texte « Chargement… »", () => {
    for (const [path, label] of [
      ["../../modules/students/StudentsModule.tsx", "Chargement des élèves…"],
      ["../../modules/control/ControlModule.tsx", "Chargement de l'historique…"],
      ["../../components/layout/Header.tsx", "Chargement des notifications…"],
      ["../../modules/coordination/CoordinationStudents.tsx", "Chargement des élèves…"],
      ["../../modules/menu/PersonnelDrawerContent.tsx", "Chargement des personnels…"],
      ["../../modules/platform/PlatformModule.tsx", "Chargement des données de cette école…"],
    ]) {
      const source = read(path);
      expect(source).toContain(`<LoadingSkeleton label="${label}"`);
      expect(source).not.toContain(`>${label}</p>`);
    }
  });
});
