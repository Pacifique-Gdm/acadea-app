// 5/12/2026 — Esthétique points 4 et 5 : couleur des icônes par famille ; ligne « Apparence » du Menu qui ouvre un drawer (Clair / Sombre / Automatique).
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppearanceSettings } from "../components/ui/AppearanceSettings";
import { APPEARANCE_STORAGE_KEY, applyAppearance, readAppearance, setAppearance } from "./appearance";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const styles = read("../styles.css");

function fakePage(stored: string | null, deviceDark = false) {
  const classes = new Set<string>();
  const store = new Map<string, string>(stored === null ? [] : [[APPEARANCE_STORAGE_KEY, stored]]);
  vi.stubGlobal("localStorage", { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value) });
  vi.stubGlobal("matchMedia", () => ({ matches: deviceDark, addEventListener: () => undefined }));
  vi.stubGlobal("document", {
    documentElement: { classList: { toggle: (name: string, on: boolean) => { if (on) classes.add(name); else classes.delete(name); } }, style: {} },
    querySelector: () => null,
  });
  return { classes, store };
}

afterEach(() => vi.unstubAllGlobals());

describe("Esthétique 5 — apparence", () => {
  it("« Automatique » par défaut ; le choix est gardé sur l'appareil", () => {
    const page = fakePage(null);
    expect(readAppearance()).toBe("auto");
    setAppearance("dark");
    expect(page.store.get(APPEARANCE_STORAGE_KEY)).toBe("dark");
    expect(readAppearance()).toBe("dark");
    expect(page.classes.has("dark")).toBe(true);
    setAppearance("light");
    expect([...page.classes]).toEqual(["light"]);
  });

  it("« Automatique » suit l'appareil (sombre ou clair)", async () => {
    const { initAppearance } = await import("./appearance");
    const dark = fakePage("auto", true);
    initAppearance();
    expect(dark.classes.has("dark")).toBe(true);
    const lightPage = fakePage("auto", false);
    initAppearance();
    applyAppearance("auto");
    expect(lightPage.classes.has("dark")).toBe(false);
  });

  it("ligne « Apparence » du Menu qui ouvre un drawer (trois choix, case choisie visible) ; dans chaque Menu", () => {
    const html = renderToStaticMarkup(createElement(AppearanceSettings));
    expect(html).toContain("data-appearance-entry");
    expect(html).toContain("Apparence");
    expect(html).toContain("Actuellement : Automatique.");
    expect(html).not.toContain("data-appearance-settings");
    const source = read("../components/ui/AppearanceSettings.tsx");
    expect(source).toContain(`<AdminDrawer title="Apparence" closeLabel="Fermer l'apparence" onClose={() => setOpen(false)}>`);
    expect(source).toContain('role="radio" aria-checked={selected}');
    expect(source).toContain('data-appearance-switch={selected ? "on" : "off"}');
    const prompt = read("../components/notifications/PushNotificationPrompt.tsx");
    expect(prompt).toContain("if (!pushSettingsVisible(status)) return null;");
    expect(prompt).toContain("return <><section aria-label=\"Notifications\"");
    // 14/12/2026 : Menu en familles ; « Apparence » vient de « Mon espace » (modèle commun) pour le Préfet aussi.
    expect(read("../modules/discipline/DisciplinePortal.tsx")).toContain("myOwnSpaceFamily(");
    expect(read("../modules/menu/RoleMenuFamilies.tsx")).toContain("<AppearanceSettings trigger={trigger} />");
  });

  it("appliquée avant le premier affichage, et les classes dark: suivent le choix", () => {
    expect(read("../../index.html")).toContain('<script src="/apparence.js"></script>');
    expect(read("../../public/apparence.js")).toContain('localStorage.getItem("acadea-apparence")');
    expect(read("../main.tsx")).toContain("initAppearance();");
    expect(read("../../tailwind.config.js")).toContain('darkMode: ["selector", "html.dark"]');
  });

  it("mode sombre : couleurs sombres lisibles, PDF toujours clairs", () => {
    const dark = styles.slice(styles.indexOf("/* Esthétique 5 : mode sombre"));
    expect(dark).toContain("html.dark .bg-white:not(.acadea-pdf *)");
    expect(dark).toContain("html.dark .text-ink:not(.acadea-pdf *)");
    expect(dark).toContain(".acadea-pdf { color: #14213d; background-color: #ffffff; color-scheme: light; }");
    expect(dark).toContain("html.dark .input:not(.acadea-pdf *)");
  });
});

describe("Esthétique 4 — couleur des icônes par famille", () => {
  const families = styles.slice(styles.indexOf("/* Esthétique 4 : couleur des icônes par famille"));
  it.each([
    ["banknote", "#15803d"],
    ["graduation-cap", "#1d4ed8"],
    ["shield-alert", "#c2410c"],
    ["message-square", "#6d28d9"],
    ["book-open", "#0f766e"],
  ])("%s a la couleur de sa famille", (icon, color) => {
    const start = families.indexOf(`.h-10.w-10:has(> svg.lucide-${icon})`);
    expect(start).toBeGreaterThan(0);
    expect(families.slice(start, families.indexOf("}", start))).toContain(`color: ${color};`);
    expect(families).toContain(`.mobile-bottom-navigation__item:not([aria-current="page"]) > svg.lucide-${icon}`);
  });

  it("le reste en gris ; l'onglet actif garde ses couleurs", () => {
    expect(families).toContain(".h-10.w-10:has(> svg.lucide) { background-color: #f1f5f9; color: #475569; }");
    expect(families).not.toContain('[aria-current="page"] > svg.lucide-');
  });
});

describe("Esthétique 5 — colonne de gauche en sombre", () => {
  it("onglet actif bleu plein et logo sur plaque blanche", () => {
    const dark = styles.slice(styles.indexOf("/* Esthétique 5 : mode sombre"));
    expect(dark).toContain('html.dark .mobile-bottom-navigation .mobile-bottom-navigation__item[aria-current="page"]:not(.acadea-pdf *),');
    expect(dark).toContain("html.dark .mobile-bottom-navigation__logo { filter: none; }");
  });
});
