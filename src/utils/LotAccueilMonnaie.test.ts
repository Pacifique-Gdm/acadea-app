// 5/12/2026 — lot « Accueil » : « Dashboard » devient « Accueil » partout (onglets, titres, PDF, nom du fichier) ;
// signe de la monnaie de l'école APRÈS le nombre (« 98 400,00 $ », « 1 250 000,00 FC ») ; un seul titre
// « Indicateurs financiers » dans le PDF.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { formatCurrencyMoney, formatSchoolMoney, formatSignedCurrencyMoney } from "./currency";
import { money } from "./pdf";
import { accueilPdfFilename } from "./accueilPdfFilename";
import { dashboardPdfKpi } from "./dashboardPdf";
import { appearanceQuestion } from "../components/ui/AppearanceSettings";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const nbsp = "\u00a0";
const plain = (value: string) => value.replace(/[\u00a0\u202f]/g, " ");

describe("monnaie de l'école, signe après le nombre", () => {
  it("dollar et franc congolais, espace insécable avant le signe", () => {
    expect(plain(formatCurrencyMoney(98400, "USD"))).toBe("98 400,00 $");
    expect(plain(formatCurrencyMoney(1250000, "CDF"))).toBe("1 250 000,00 FC");
    expect(formatCurrencyMoney(12.5, "USD")).toBe(`12,50${nbsp}$`);
    expect(formatCurrencyMoney(12.5, "CDF")).toBe(`12,50${nbsp}FC`);
    expect(plain(formatSignedCurrencyMoney(-16.67, "USD"))).toBe("−16,67 $");
  });

  it("la monnaie suit l'école : même montant, signe différent", () => {
    expect(plain(formatSchoolMoney(1500, { currency: "USD" }))).toBe("1 500,00 $");
    expect(plain(formatSchoolMoney(1500, { currency: "CDF" }))).toBe("1 500,00 FC");
    expect(plain(money(1500, "CDF"))).toBe("1 500,00 FC");
    expect(plain(money(1500))).toBe("1 500,00 $");
  });

  it("plus aucun « $ » écrit en dur devant un montant", () => {
    for (const path of ["./pdf.ts", "./activityHistory.ts", "../components/students/StudentDetailPage.tsx"]) {
      expect(read(path), path).not.toMatch(/`\$\$\{/);
      expect(read(path), path).not.toContain(": $${");
    }
  });
});

describe("« Dashboard » devient « Accueil »", () => {
  it("onglets (colonne de gauche et Menu du téléphone) de tous les rôles", () => {
    for (const path of [
      "../components/layout/BottomNavigation.tsx",
      "../components/layout/studyDirectorNavigation.ts",
      "../components/layout/teacherNavigation.ts",
      "../modules/advisors/advisorNavigation.ts",
      "../modules/coordination/CoordinationPortal.tsx",
      "../modules/platform/PlatformModule.tsx",
    ]) {
      const source = read(path);
      expect(source, path).not.toContain('label: "Dashboard"');
      expect(source, path).toContain('label: "Accueil"');
    }
  });

  it("titres des écrans", () => {
    for (const path of ["../modules/dashboard/Dashboard.tsx", "../modules/coordination/CoordinationDashboard.tsx", "../modules/teacher/TeacherPortal.tsx"]) {
      const source = read(path);
      expect(source, path).not.toMatch(/>Dashboard( Enseignant)?<\/h1>/);
      expect(source, path).toContain(">Accueil</h1>");
    }
    expect(read("../modules/studies/SchoolCalendarDrawer.tsx")).not.toContain("Dashboard Enseignant");
  });

  it("PDF : titre « Accueil – Résumé … » et nom de fichier « Accueil – [école] – [date] »", () => {
    expect(read("./dashboardPdf.ts")).toContain("title: \"Accueil – Résumé de l'école\"");
    expect(read("../modules/coordination/coordinationDashboardPdf.ts")).toContain('title: "Accueil – Résumé de la Coordination"');
    const date = new Date(2026, 11, 5);
    expect(accueilPdfFilename("Complexe scolaire Les Anges", date)).toBe("Accueil – Complexe scolaire Les Anges – 05-12-2026.pdf");
    expect(accueilPdfFilename('École "A/B" : test?', date)).toBe("Accueil – École A B test – 05-12-2026.pdf");
    expect(accueilPdfFilename("  ", date)).toBe("Accueil – École – 05-12-2026.pdf");
  });
});

describe("PDF : un seul titre « Indicateurs financiers »", () => {
  it("la carte sans titre ne répète pas le titre du bloc", () => {
    const html = dashboardPdfKpi({ title: "", recoveryRate: 50, currency: "CDF", official: 2000, reduction: 0, expected: 2000, paid: 1000, expenses: 0, remaining: 1000 });
    expect(html).not.toContain("<strong></strong>");
    expect(html).not.toContain("Indicateurs financiers");
    expect(plain(html)).toContain("1 000,00 FC");
  });
});

describe("drawer « Apparence » : interrupteurs, et ligne avant-dernière du Menu", () => {
  it("chaque mode : icône à gauche, petite phrase, interrupteur à droite ; question Annuler / Confirmer ; l'allumé ne pose aucune question", () => {
    const source = read("../components/ui/AppearanceSettings.tsx");
    expect(source).toContain('role="radiogroup"');
    expect(source).toContain('role="radio" aria-checked={selected}');
    expect(source).toContain("onClick={() => { if (!selected) setAsked(value); }}");
    expect(source).toContain("onConfirm={() => { setAppearance(asked); setAsked(null); }}");
    expect(source).toContain("onCancel={() => setAsked(null)}");
    expect(source).toContain("grid grid-cols-2 gap-3");
    expect(source).toContain(">Annuler</button>");
    expect(source).toContain(">Confirmer</button>");
    expect(appearanceQuestion("dark")).toBe("Passer en mode Sombre ?");
    expect(appearanceQuestion("light")).toBe("Passer en mode Clair ?");
    expect(appearanceQuestion("auto")).toBe("Passer en mode Automatique ?");
    expect(source).toContain('data-appearance-switch={selected ? "on" : "off"}');
    expect(source).not.toContain("bg-blue-700 text-white");
    const styles = read("../styles.css").split("\r\n").join("\n");
    expect(styles).toContain('.appearance-switch[data-appearance-switch="on"] { background-color: #1d4ed8; }');
    expect(styles).toContain("html.dark .appearance-switch:not(.acadea-pdf *) { background-color: #64748b; }");
  });

  it("« Apparence » juste avant « Déconnexion » dans le Menu de chaque rôle, plus ailleurs", () => {
    const menus: Array<[string, RegExp]> = [
      ["../modules/platform/PlatformModule.tsx", /<AppearanceSettings \/>\s*<div className="mt-2 border-t border-slate-200 pt-4" aria-label="Session Super Administrateur">/],
    ];
    for (const [path, pattern] of menus) {
      const source = read(path);
      expect(source, path).toMatch(pattern);
      expect(source.match(/<AppearanceSettings \/>/g), path).toHaveLength(1);
    }
    // 14/12/2026 : Menu en familles pour tous les rôles. « Apparence » est le dernier outil de « Mon espace »
    // (modèle commun RoleMenuFamilies), puis Déconnexion juste après la dernière famille.
    const roleMenu = read("../modules/menu/RoleMenuFamilies.tsx");
    expect(roleMenu).toMatch(/<AppearanceSettings trigger=\{trigger\} \/> \},\s*\]\);/);
    expect(roleMenu.indexOf("<LogoutButton onClick={onLogout} />")).toBeGreaterThan(roleMenu.indexOf("<MenuFamilies "));
    for (const path of ["../modules/menu/MenuModule.tsx", "../modules/coordination/CoordinationMenu.tsx", "../modules/discipline/DisciplinePortal.tsx", "../modules/parent/ParentPortal.tsx",
      "../modules/advisors/OrientationAdvisorPortal.tsx", "../modules/advisors/PedagogicalAdvisorPortal.tsx", "../modules/studies/StudyDirectorPortal.tsx", "../modules/teacher/TeacherPortal.tsx"]) {
      const source = read(path);
      expect(source, path).toContain("<RoleMenuFamilies ");
      expect(source, path).toContain("myOwnSpaceFamily(");
      expect(source, path).not.toContain("<AppearanceSettings />");
    }
    // Secrétaire (Menu en familles, 12/12/2026) : « Apparence » est le dernier outil de la dernière famille, puis Déconnexion.
    const secretary = read("../modules/secretary/SecretaryMenuModule.tsx");
    expect(secretary).toMatch(/<AppearanceSettings trigger=\{trigger\} \/> \},\s*\] \},\s*\];/);
    expect(secretary.match(/<AppearanceSettings /g)).toHaveLength(1);
    expect(secretary.indexOf("<LogoutButton onClick={onLogout} />")).toBeGreaterThan(secretary.indexOf("<AppearanceSettings "));
    expect(read("../components/notifications/PushNotificationPrompt.tsx")).not.toContain("<AppearanceSettings");
  });
});
