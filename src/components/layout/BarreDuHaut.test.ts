// 5/12/2026 — correction urgente « Onglets à gauche » : barre du haut d'une seule pièce avec le logo officiel,
// onglets plus grands, colonne intégrée, contenu proche de la colonne. Téléphone inchangé.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_OFFICIAL_LOGO, setOfficialLogoUrl } from "./officialLogo";

const component = readFileSync(new URL("./MobileBottomNavigation.tsx", import.meta.url), "utf8");
const app = readFileSync(new URL("../../App.tsx", import.meta.url), "utf8");
const loginLogo = readFileSync(new URL("./PlatformLogoSlot.tsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");
const desktop = styles.slice(styles.indexOf("@media screen and (min-width: 1024px)"));
const rule = (selector: string) => {
  const start = desktop.indexOf(`${selector} {`);
  expect(start, selector).toBeGreaterThanOrEqual(0);
  return desktop.slice(start, desktop.indexOf("}", start));
};

describe("barre du haut d'une seule pièce avec le logo officiel", () => {
  it("logo officiel : la même image que la page de connexion, publiée par App", () => {
    expect(app).toContain("setPlatformLogoUrl(officialLogoUrl);");
    expect(app).toContain("setOfficialLogoUrl(officialLogoUrl);");
    expect(loginLogo).toContain(`logoUrl || "${DEFAULT_OFFICIAL_LOGO}"`);
    expect(component).toContain("src={officialLogoUrl || DEFAULT_OFFICIAL_LOGO}");
    expect(component).toContain('alt="Acadéa"');
    expect(component).not.toContain('data-nav-brand>Acadéa</p>');
    expect(() => setOfficialLogoUrl("https://exemple.invalid/logo.png")).not.toThrow();
  });

  it("le bloc du logo a la hauteur de l'en-tête et le même trait du bas : les onglets commencent dessous", () => {
    expect(component).toContain('document.querySelector<HTMLElement>("header.sticky, header.fixed")');
    expect(component).toContain('"--acadea-top-bar-height"');
    const brand = rule(".mobile-bottom-navigation__brand");
    expect(brand).toContain("height: var(--acadea-top-bar-height, 5rem);");
    expect(brand).toContain("border-bottom: 1px solid #e2e8f0;");
    expect(rule(".mobile-bottom-navigation__logo")).toContain("object-fit: contain;");
    // Même éclaircissement que sur la page de connexion : aucun carré autour du logo.
    expect(loginLogo).toContain("brightness-[1.02]");
    expect(rule(".mobile-bottom-navigation__logo")).toContain("filter: brightness(1.02);");
  });

  it("en-tête : contenu du bord de la colonne au bord droit ; en-tête fixe du Super admin décalé", () => {
    expect(desktop).toContain("body:has(.mobile-bottom-navigation) header.fixed { left: 13rem; }");
    expect(desktop).toContain("body:has(.mobile-bottom-navigation) header.fixed > * { max-width: none; margin-left: 0; margin-right: 0; }");
  });

  it("onglets plus grands : texte 15 px, icônes 21 px, lignes de 44 px ; actif bleu plein, blanc", () => {
    const item = rule("  .mobile-bottom-navigation__item");
    expect(item).toContain("min-height: 2.75rem;");
    expect(item).toContain("font-size: 0.9375rem;");
    expect(desktop).toContain("width: 1.3125rem; height: 1.3125rem;");
    expect(desktop).toMatch(/\[aria-current="page"\]:hover \{ background-color: #1d4ed8; color: #ffffff; \}/);
    expect(desktop).toContain('.mobile-bottom-navigation__item[aria-current="page"] > svg { color: #ffffff; }');
  });

  it("colonne intégrée : fond blanc, fine ligne à droite, sans ombre", () => {
    const nav = rule("  .mobile-bottom-navigation");
    // Une seule barre : pas de ligne verticale dans la barre ; la ligne de la colonne commence sous la barre.
    expect(nav).toContain("border-right-width: 0;");
    const line = rule("  .mobile-bottom-navigation::after");
    expect(line).toContain("top: var(--acadea-top-bar-height, 5rem);");
    expect(line).toContain("width: 1px;");
    expect(line).toContain("background-color: #e2e8f0;");
    expect(nav).toContain("background-color: #ffffff;");
    expect(nav).toContain("box-shadow: none;");
  });

  it("contenu proche de la colonne, 1600 px au plus", () => {
    expect(desktop).toContain('body:has(.mobile-bottom-navigation) [data-testid="coordination-content"] { max-width: 100rem; margin-left: 0; margin-right: auto; }');
    expect(desktop).toContain("body:has(.mobile-bottom-navigation) main.mx-auto,");
    expect(desktop).toContain('body:has(.mobile-bottom-navigation) [role="region"][aria-label="Activer les notifications"] { max-width: 100rem; margin-left: 2rem; margin-right: 2rem; }');
  });

  it("téléphone inchangé : toutes ces règles sont dans la partie ordinateur seulement", () => {
    const phone = styles.slice(0, styles.indexOf("@media screen and (min-width: 1024px)"));
    expect(phone).not.toContain("--acadea-top-bar-height");
    expect(phone).not.toContain("#1d4ed8");
    expect(phone).toMatch(/\.mobile-bottom-navigation__brand \{\s*@apply hidden;/);
  });

  it("de 1024 à 1439 px, les filtres du tableau de bord passent sous le titre : rien ne dépasse", () => {
    const narrow = styles.slice(styles.indexOf("@media screen and (min-width: 1024px) and (max-width: 1439px)"));
    expect(narrow).toContain('body:has(.mobile-bottom-navigation) div:has(> [data-testid="dashboard-date-controls"]) { flex-direction: column; align-items: stretch; }');
    expect(narrow).toContain('body:has(.mobile-bottom-navigation) [data-testid="dashboard-date-controls"] { width: 100%; grid-template-columns: repeat(2, minmax(0, 1fr)); }');
    expect(readFileSync(new URL("../../modules/dashboard/Dashboard.tsx", import.meta.url), "utf8")).toContain('data-testid="dashboard-date-controls"');
  });
});
