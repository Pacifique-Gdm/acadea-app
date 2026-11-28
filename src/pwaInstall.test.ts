import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LayoutDashboard } from "lucide-react";
import { MobileBottomNavigation } from "./components/layout/MobileBottomNavigation";
import { InstallPwaNavButton } from "./components/layout/InstallPwaNavButton";
import { InstallHelpDialog } from "./components/pwa/InstallHelpDialog";
import { InstallPwaProvider } from "./components/pwa/InstallPwaProvider";
import { installInstructions, isAppleMobileDevice, isStandaloneDisplayMode } from "./pwaInstall";
import { InstallPwaContext } from "./pwaInstallContext";

const windows = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)";
const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)";
const android = "Mozilla/5.0 (Linux; Android 14; SM-A546B)";
const chromium = "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0";

const browsers: [string, string, string, string][] = [
  ["Chrome ordinateur", `${windows} ${chromium} Safari/537.36`, "Chrome", "Caster, enregistrer et partager"],
  ["Edge ordinateur", `${windows} ${chromium} Safari/537.36 Edg/140.0.0.0`, "Edge", "Installer ce site en tant qu'application"],
  ["Opera ordinateur", `${windows} ${chromium} Safari/537.36 OPR/120.0.0.0`, "Opera", "icône d'installation"],
  ["Firefox ordinateur", `${windows.slice(0, -1)}; rv:143.0) Gecko/20100101 Firefox/143.0`, "Firefox", "Ajouter à la barre des tâches"],
  ["Safari Mac", `${mac} AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15`, "Safari", "Ajouter au Dock"],
  ["Navigateur inconnu", "NavigateurInconnu/1.0", "Autre navigateur", "Ouvrez Acadéa avec Chrome ou Edge."],
  ["Chrome Android", `${android} ${chromium} Mobile Safari/537.36`, "Chrome", "Installer l'application"],
  ["Samsung Internet", `${android} AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36`, "Samsung Internet", "Ajouter la page à"],
  ["Firefox Android", "Mozilla/5.0 (Android 14; Mobile; rv:143.0) Gecko/143.0 Firefox/143.0", "Firefox", "Ouvrez le menu ⋮ du navigateur."],
  ["Edge Android", `${android} ${chromium} Mobile Safari/537.36 EdgA/140.0.0.0`, "Edge", "Ajouter au téléphone"],
  ["Opera Android", `${android} ${chromium} Mobile Safari/537.36 OPR/90.0.0.0`, "Opera", "Ajouter au téléphone"],
  ["Navigateur intégré Android", `Mozilla/5.0 (Linux; Android 14; SM-A546B; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/140.0.0.0 Mobile Safari/537.36`, "Autre navigateur", "Ouvrez le menu du navigateur."],
];

const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const items = [{ id: "menu", label: "Menu", icon: LayoutDashboard }];
const navigation = (trailingItem?: ReturnType<typeof createElement>) => createElement(MobileBottomNavigation, { ariaLabel: "Navigation", items, activeId: "menu", onSelect: () => undefined, trailingItem });

function renderOnDevice(userAgent: string, { standalone = false, platform = "", maxTouchPoints = 0 } = {}) {
  const deviceNavigator = { userAgent, platform, maxTouchPoints };
  vi.stubGlobal("navigator", deviceNavigator);
  vi.stubGlobal("window", { navigator: deviceNavigator, matchMedia: () => ({ matches: standalone }) });
  return renderToStaticMarkup(createElement(InstallPwaProvider, null, navigation()));
}

afterEach(() => vi.unstubAllGlobals());

describe("bouton « Installer Acadéa » — textes par navigateur", () => {
  it.each(browsers)("%s : nom du navigateur et deux lignes", (_label, userAgent, browserName, expected) => {
    const instructions = installInstructions(userAgent);
    expect(instructions.browserName).toBe(browserName);
    expect(instructions.steps).toHaveLength(2);
    expect(instructions.steps.join(" ").replaceAll(" ", " ")).toContain(expected);
  });

  it("la fenêtre montre le seul nom du navigateur, deux lignes et un seul bouton « Compris » pleine largeur", () => {
    const html = renderToStaticMarkup(createElement(InstallHelpDialog, { instructions: installInstructions(browsers[0][1]), onClose: () => undefined }));
    expect(html).toContain(">Chrome</p>");
    expect(html).not.toContain("seulement si");
    expect(html.match(/<li\b/g)).toHaveLength(2);
    expect(html.match(/<button\b/g)).toHaveLength(1);
    expect(html).toContain('class="primary-button w-full"');
    expect(html).toContain(">Compris</button>");
    expect(html).toContain('role="dialog"');
  });
});

describe("bouton « Installer Acadéa » — quand il s'affiche", () => {
  it.each(browsers)("%s : affiché, même sans proposition du navigateur", (_label, userAgent) => {
    expect(renderOnDevice(userAgent)).toContain("Installer Acadéa");
  });

  it("caché sur iPhone, et sur iPad même présenté comme un Mac", () => {
    expect(renderOnDevice(iphone, { platform: "iPhone", maxTouchPoints: 5 })).not.toContain("Installer Acadéa");
    expect(renderOnDevice(iphone.replace("(iPhone; CPU iPhone OS", "(iPad; CPU OS"))).not.toContain("Installer Acadéa");
    expect(renderOnDevice(browsers[4][1], { platform: "MacIntel", maxTouchPoints: 5 })).not.toContain("Installer Acadéa");
    expect(isAppleMobileDevice({ userAgent: browsers[4][1], platform: "MacIntel", maxTouchPoints: 0 })).toBe(false);
  });

  it("caché quand Acadéa est déjà ouvert comme application", () => {
    expect(renderOnDevice(browsers[6][1], { standalone: true })).not.toContain("Installer Acadéa");
    expect(isStandaloneDisplayMode()).toBe(true);
  });
});

describe("bouton « Installer Acadéa » — tous les rôles", () => {
  const shown = { showInstallButton: true, installPwa: () => undefined };
  const render = (trailingItem?: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(InstallPwaContext.Provider, { value: shown }, navigation(trailingItem)));

  it("la barre commune l'ajoute dans sa propre colonne, sans doublon pour les rôles qui le fournissaient déjà", () => {
    const added = render();
    expect(added.match(/Installer Acadéa/g)).toHaveLength(1);
    expect(added).toContain("repeat(2, minmax(0, 1fr))");
    const provided = render(createElement(InstallPwaNavButton, { onInstall: () => undefined }));
    expect(provided.match(/Installer Acadéa/g)).toHaveLength(1);
    expect(provided).toContain("repeat(2, minmax(0, 1fr))");
  });

  it.each([
    ["Administrateur d'école et Caissier", "./components/layout/BottomNavigation.tsx"],
    ["Directeur de discipline", "./components/layout/DisciplineBottomNavigation.tsx"],
    ["Secrétaire", "./components/layout/SecretaryBottomNavigation.tsx"],
    ["Parent", "./components/layout/ParentBottomNavigation.tsx"],
    ["Super Administrateur", "./modules/platform/PlatformModule.tsx"],
    ["Coordinateur et Sous-coordinateur", "./modules/coordination/CoordinationPortal.tsx"],
    ["Directeur des études", "./components/layout/StudyDirectorBottomNavigation.tsx"],
    ["Enseignant", "./components/layout/TeacherBottomNavigation.tsx"],
    ["Conseiller pédagogique", "./modules/advisors/PedagogicalAdvisorPortal.tsx"],
    ["Conseiller d'orientation", "./modules/advisors/OrientationAdvisorPortal.tsx"],
  ])("%s : utilise la barre commune", (_role, path) => {
    expect(readFileSync(new URL(path, import.meta.url), "utf8")).toContain("<MobileBottomNavigation");
  });

  it("toute l'application reçoit le bouton", () => {
    expect(readFileSync(new URL("./main.tsx", import.meta.url), "utf8")).toMatch(/<InstallPwaProvider>[\s\S]*<App \/>[\s\S]*<\/InstallPwaProvider>/);
  });
});
