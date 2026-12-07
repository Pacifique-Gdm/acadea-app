// 7/12/2026 — cartes de l'Accueil en sphères (maquette validée par Pacifique).
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { formatCount } from "../../utils/numberFormat";
import { SPHERE_TONES } from "../../utils/sphereTones";
import { SPHERE_REFLECTION_SECONDS, SphereGrid, sphereReflectionDelay, type SphereItem } from "./SphereGrid";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").split("\r\n").join("\n");
const show = (items: SphereItem[]) => renderToStaticMarkup(createElement(SphereGrid, { items }));
const styles = read("../../styles.css");
const spheres = styles.slice(styles.indexOf("/* Sphères de l Accueil"));

/** Contraste entre le chiffre blanc et la couleur de la sphère (règle d'accessibilité : 3 au moins pour un grand chiffre gras). */
function contrastWithWhite(hex: string) {
  const [r, g, b] = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255).map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}

describe("sphères de l'Accueil", () => {
  it("affiche le nom puis le même chiffre, avec l'espace des milliers ; un vrai 0 reste 0", () => {
    const html = show([{ label: "Nombre total d'élèves", value: 18642, tone: "bleu" }, { label: "Caissiers", value: 0, tone: "ciel" }]);
    expect(html).toContain(`<span class="sphere-value">${formatCount(18642)}</span>`);
    expect(html).toContain('<span class="sphere-value">0</span>');
    expect(html.indexOf("Nombre total d")).toBeLessThan(html.indexOf(formatCount(18642)));
    expect(html).not.toContain("value-skeleton");
  });

  it("chiffre pas encore arrivé : sphère d'attente, jamais un faux 0, et pas de petit texte", () => {
    const html = show([{ label: "Écoles", value: undefined, tone: "turquoise", detail: "198 actives" }]);
    expect(html).toContain('data-waiting="true"');
    expect(html).toContain("Chargement…");
    expect(html).not.toContain("sphere-value");
    expect(html).not.toContain("198 actives");
  });

  it("petit texte et mot dans la sphère ; « — » quand il n'y a pas de chiffre", () => {
    const html = show([{ label: "Charge hebdomadaire", value: 28, unit: "périodes", tone: "ambre" }, { label: "Présence aujourd'hui", value: "—", tone: "vert", detail: "Aucune présence enregistrée" }]);
    expect(html).toContain("28<small>périodes</small>");
    expect(html).toContain('<span class="sphere-value">—</span>');
    expect(html).toContain('<span class="sphere-detail">Aucune présence enregistrée</span>');
    expect(html.match(/<ul class="sphere-notes">/g)).toHaveLength(1);
    // Un seul des deux textes est affiché (et lu) : la liste sur téléphone, le texte sous la sphère sur ordinateur.
    expect(spheres).toContain(".sphere-detail { display: none; }");
    expect(spheres.slice(spheres.indexOf("@media (min-width: 640px)"))).toContain(".sphere-notes { display: none; }");
  });

  it("une sphère qui s'ouvre est un vrai bouton ; les autres n'en sont pas", () => {
    const html = show([{ label: "Visites de classe", value: 14, tone: "turquoise", onClick: vi.fn() }, { label: "Enseignants", value: 48, tone: "indigo" }]);
    expect(html.match(/<button type="button"/g)).toHaveLength(1);
    expect(html).toContain('aria-label="Visites de classe : ouvrir"');
  });

  it("3 par ligne partout, téléphone compris ; le reflet est en CSS, avec transform et opacity seulement", () => {
    expect(spheres.match(/grid-template-columns: repeat\(/g)).toHaveLength(1);
    expect(spheres).toContain("grid-template-columns: repeat(3, minmax(0, 1fr))");
    expect(spheres).toContain(`animation: sphere-reflection ${SPHERE_REFLECTION_SECONDS}s ease-in-out infinite`);
    const frames = spheres.slice(spheres.indexOf("@keyframes sphere-reflection"), spheres.indexOf(".sphere-value {"));
    expect([...frames.matchAll(/([a-z-]+):/g)].map((match) => match[1]).every((name) => name === "transform" || name === "opacity")).toBe(true);
  });

  it("les reflets ne partent pas tous ensemble ; pause onglet caché ; rien ne bouge avec moins d'animations", () => {
    const delays = Array.from({ length: 9 }, (_, index) => sphereReflectionDelay(index));
    expect(new Set(delays).size).toBe(9);
    expect(read("./SphereGrid.tsx")).toContain('document.removeEventListener("visibilitychange", update)');
    expect(spheres).toContain('.sphere-block[data-paused="true"] .sphere-reflection');
    const reduced = spheres.slice(spheres.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduced).toContain(".sphere-reflection { display: none; animation: none; }");
    expect(reduced).toContain(".sphere-wait { animation: none; }");
  });

  it("chaque couleur laisse le chiffre blanc lisible", () => {
    for (const [name, [, base]] of Object.entries(SPHERE_TONES)) expect(contrastWithWhite(base), name).toBeGreaterThan(3.5);
  });
});

describe("sphères : chaque Accueil, lignes pleines", () => {
  const source = (path: string) => read(`../../modules/${path}`);
  const itemsIn = (text: string) => (text.match(/\{ label: "/g) ?? []).length;

  it("Super admin : 6 sphères ; les 2 nouvelles utilisent des chiffres déjà lus", () => {
    const platform = source("platform/PlatformModule.tsx");
    const block = platform.slice(platform.indexOf("<SphereGrid items={["), platform.indexOf("]} />", platform.indexOf("<SphereGrid items={[")));
    expect(itemsIn(block)).toBe(6);
    expect(block).toContain('label: "Coordinations", value: coordinationsLoaded ? coordinations.length');
    expect(block).toContain("platformStats?.schools.active");
    expect(platform.match(/useRealtimeCoordinations\(\)/g)).toHaveLength(1);
  });

  it("Enseignant : 3 sphères, puis les 2 cartes de texte", () => {
    const teacher = source("teacher/TeacherPortal.tsx");
    const start = teacher.indexOf("<SphereGrid items={[");
    expect(itemsIn(teacher.slice(start, teacher.indexOf("]} />", start)))).toBe(3);
    expect(teacher.match(/<DashboardCard /g)).toHaveLength(2);
    expect(teacher.indexOf("<DashboardCard ")).toBeGreaterThan(start);
  });

  it("école, Coordination, études, Préfet et conseillers : un multiple de 3", () => {
    const list = (path: string, start: string, end: string) => { const text = source(path); const from = text.indexOf(start); return text.slice(from, text.indexOf(end, from)); };
    expect(itemsIn(list("dashboard/Dashboard.tsx", "const cards: SphereItem[] = [", "];"))).toBe(6);
    expect(itemsIn(list("coordination/CoordinationDashboard.tsx", "const cards: SphereItem[] = [", "];"))).toBe(6);
    expect(itemsIn(list("studies/PrefectDashboardSection.tsx", "<SphereGrid items={[", "]} />"))).toBe(6);
    expect(itemsIn(list("advisors/OrientationAdvisorPortal.tsx", "<SphereGrid items={[", "]} />"))).toBe(6);
    expect((list("studies/StudyDirectorPortal.tsx", "const dashboardCards = [", "] as const").match(/^\s*\["/gm) ?? [])).toHaveLength(9);
    expect((list("advisors/PedagogicalAdvisorPortal.tsx", "const cards = [", "] as const").match(/^\s*\["/gm) ?? [])).toHaveLength(5);
  });

  it("PDF de l'école et de la Coordination : mêmes sphères, sans animation", () => {
    const school = read("../../utils/dashboardPdf.ts");
    for (const text of [school, source("coordination/coordinationDashboardPdf.ts")]) expect(text).toContain('dashboardPdfBlock("Indicateurs", dashboardPdfSpheres([');
    expect(school).toContain('["bleu", "vert", "violet", "orange", "ciel", "corail"]');
    expect(school).not.toContain("animation:");
  });
});
