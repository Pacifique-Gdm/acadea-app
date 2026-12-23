// 10/12/2026 (demande de Pacifique) : Menu du Super admin au style d'« Apparence », « uploads » traduit,
// « Coordinations » en entier dans la barre du bas, 6 cartes de l'Accueil 3 par ligne sans lignes d'explication.
import { createElement } from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Building2, LayoutDashboard, Menu, MessageSquare, UsersRound } from "lucide-react";
import { MobileBottomNavigation } from "../../components/layout/MobileBottomNavigation";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").split("\r\n").join("\n");
const platform = read("./PlatformModule.tsx");
const menu = platform.slice(platform.indexOf('<KeptTab id="menu"'), platform.indexOf("<OwnPasswordEntry email={user.email} />"));

describe("Super admin : affichage du Menu, de la barre du bas et de l'Accueil", () => {
  it("8 outils du Menu au style d'« Apparence » : icône à gauche dans un carré gris clair, plus rien à droite", () => {
    // 22/12/2026 : + « Passages des terminaux » et « Terminaux et appareils » (Super admin, oui de Pacifique).
    expect(menu.match(/<PlatformMenuTool /g)).toHaveLength(8);
    expect(menu).not.toContain("justify-between");
    expect(menu).not.toContain("group-hover:text-blue-700");
    const tool = platform.slice(platform.indexOf("function PlatformMenuTool"), platform.indexOf("function StatusPill"));
    expect(tool).toContain('<span className="flex size-10 shrink-0 items-center justify-center rounded bg-slate-100 text-ink"><Icon className="h-5 w-5" /></span>');
    expect(tool.indexOf("<Icon")).toBeLessThan(tool.indexOf("{title}"));
  });

  it("plus le mot anglais « uploads »", () => {
    expect(platform).not.toContain("uploads Valves");
    expect(menu).toContain("Suspendre ou réactiver les nouveaux envois de fichiers dans les Valves.");
  });

  it("barre du bas : chaque case au moins aussi large que son nom, seulement chez le Super admin", () => {
    expect(platform).toMatch(/<MobileBottomNavigation ariaLabel="Navigation Super Administrateur"[^\n]* fitLabels /);
    const items = [["dashboard", "Accueil", LayoutDashboard], ["students", "Écoles", Building2], ["coordinations", "Coordinations", UsersRound], ["messages", "Messages", MessageSquare], ["menu", "Menu", Menu]] as const;
    const props = { ariaLabel: "Navigation", activeId: "dashboard", onSelect: () => undefined, items: items.map(([id, label, icon]) => ({ id, label, icon })) };
    expect(renderToStaticMarkup(createElement(MobileBottomNavigation, { ...props, fitLabels: true }))).toContain("grid-template-columns:repeat(5, minmax(max-content, 1fr))");
    expect(renderToStaticMarkup(createElement(MobileBottomNavigation, props))).toContain("grid-template-columns:repeat(5, minmax(0, 1fr))");
  });

  it("Accueil : 6 cartes sans ligne d'explication, 3 par ligne sur téléphone aussi", () => {
    const start = platform.indexOf('<div className="sphere-trois"><SphereGrid items={[');
    const cards = platform.slice(start, platform.indexOf("]} /></div>", start));
    expect(start).toBeGreaterThan(0);
    expect(cards.match(/\{ label: "/g)).toHaveLength(6);
    expect(cards).not.toContain("detail:");
    for (const gone of ["Chiffre agrégé", "Comptes rattachés aux écoles", "Comptes administrateurs école", "Toutes les Coordinations", "suspendues"]) expect(platform).not.toContain(gone);
    const styles = read("../../styles.css");
    const phone = styles.slice(styles.indexOf("/* Accueil du Super admin (10/12/2026"));
    expect(phone).toContain(".sphere-trois .sphere-grid { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr); gap: 6px; }");
  });
});
