// 4/12/2026 — petit lot « Onglets à gauche » : sur ordinateur (1024 px et plus), la barre du bas devient une colonne à gauche.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { InstallPwaNavButton } from "./InstallPwaNavButton";

const component = readFileSync(new URL("./MobileBottomNavigation.tsx", import.meta.url), "utf8");
const banner = readFileSync(new URL("./EnvironmentBanner.tsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");
const desktop = styles.slice(styles.indexOf("@media screen and (min-width: 1024px)"));

describe("onglets à gauche sur ordinateur", () => {
  it("bascule à 1024 px, écran seulement (l'impression ne change pas)", () => {
    expect(styles).toContain("@media screen and (min-width: 1024px)");
    expect(desktop).toContain("body:has(.mobile-bottom-navigation) { padding-left: 13rem; }");
    expect(desktop).toMatch(/\.mobile-bottom-navigation \{[^}]*top: 0;[^}]*bottom: 0;[^}]*left: 0;[^}]*width: 13rem;/);
  });

  it("« Acadéa » en haut de la colonne, caché sur téléphone", () => {
    expect(component).toContain('<p className="mobile-bottom-navigation__brand" data-nav-brand>Acadéa</p>');
    expect(component.indexOf("data-nav-brand")).toBeLessThan(component.indexOf("mobile-bottom-navigation__grid"));
    expect(styles).toMatch(/\.mobile-bottom-navigation__brand \{\s*@apply hidden;/);
    expect(desktop).toMatch(/\.mobile-bottom-navigation__brand \{[^}]*display: block;/);
  });

  it("onglets en ligne (icône + nom en entier, jamais coupé)", () => {
    expect(desktop).toMatch(/\.mobile-bottom-navigation__item \{[^}]*flex-direction: row;/);
    expect(desktop).toMatch(/\.mobile-bottom-navigation__label \{[^}]*white-space: normal;[^}]*text-overflow: clip;/);
  });

  it("« Installer Acadéa » tout en bas de la colonne", () => {
    const html = renderToStaticMarkup(createElement(InstallPwaNavButton, { onInstall: () => undefined }));
    expect(html).toContain("data-install-pwa");
    expect(desktop).toContain(".mobile-bottom-navigation [data-install-pwa] { margin-top: auto; }");
  });

  it("la bande du site d'essai reste visible au-dessus de la colonne", () => {
    expect(banner).toContain("data-environment-banner");
    expect(desktop).toContain("body:has([data-environment-banner]) .mobile-bottom-navigation { top: 2.5rem; }");
  });

  it("plus d'espace vide en bas de page sur ordinateur ; la marge reste sur téléphone", () => {
    const pages = [
      "../../App.tsx",
      "../../modules/advisors/OrientationAdvisorPortal.tsx",
      "../../modules/advisors/PedagogicalAdvisorPortal.tsx",
      "../../modules/discipline/DisciplinePortal.tsx",
      "../../modules/parent/ParentPortal.tsx",
      "../../modules/secretary/SecretaryPortal.tsx",
      "../../modules/studies/StudyDirectorPortal.tsx",
      "../../modules/teacher/TeacherPortal.tsx",
    ].map((path) => readFileSync(new URL(path, import.meta.url), "utf8"));
    // Chaque page garde sa marge du bas (téléphone) sur la balise <main> visée par la règle d'ordinateur.
    for (const page of pages) expect(page).toMatch(/<main className=[^>]*pb-28 sm:px-6 sm:pb-32/);
    expect(readFileSync(new URL("../../modules/coordination/CoordinationPortal.tsx", import.meta.url), "utf8")).toMatch(/<main className="h-screen[^"]*pb-24/);
    expect(readFileSync(new URL("../../modules/platform/PlatformModule.tsx", import.meta.url), "utf8")).toMatch(/<div className="min-h-screen[^"]*pb-24/);
    expect(desktop).toContain("body:has(.mobile-bottom-navigation) main.pb-28,");
    expect(desktop).toContain("body:has(.mobile-bottom-navigation) main.pb-24,");
    expect(desktop).toContain("body:has(.mobile-bottom-navigation) div.min-h-screen.pb-24 { padding-bottom: 1.25rem; }");
    // La règle est seulement dans la partie ordinateur (1024 px et plus).
    expect(styles.indexOf("main.pb-28")).toBeGreaterThan(styles.indexOf("@media screen and (min-width: 1024px)"));
  });
});
