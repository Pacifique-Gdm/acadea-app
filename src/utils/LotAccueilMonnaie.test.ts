// 5/12/2026 — lot « Accueil » : « Dashboard » devient « Accueil » partout (onglets, titres, PDF, nom du fichier) ;
// signe de la monnaie de l'école APRÈS le nombre (« 98 400,00 $ », « 1 250 000,00 FC ») ; un seul titre
// « Indicateurs financiers » dans le PDF.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { formatCurrencyMoney, formatSchoolMoney, formatSignedCurrencyMoney } from "./currency";
import { money } from "./pdf";
import { accueilPdfFilename } from "./accueilPdfFilename";
import { dashboardPdfKpi } from "./dashboardPdf";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const nbsp = " ";
const plain = (value: string) => value.replace(/[  ]/g, " ");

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
