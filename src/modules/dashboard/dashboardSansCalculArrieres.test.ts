import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Décision du 30/11/2026 : l'ouverture du Dashboard (école, Coordination, Sous-coordination) et
// son export PDF ne lancent plus jamais le calcul des arriérés (60 000 à 80 000 lectures pour
// 19 écoles). Le calcul reste disponible pour l'onglet Contrôle et la fiche de l'élève.
const here = dirname(fileURLToPath(import.meta.url));
const src = resolve(here, "../..");
const entries = [
  "modules/dashboard/Dashboard.tsx",
  "modules/coordination/CoordinationDashboard.tsx",
  "utils/dashboardPdf.ts",
  "modules/coordination/coordinationDashboardPdf.ts",
].map((file) => resolve(src, file));

/** Tous les fichiers du projet atteints par les imports relatifs, à partir des écrans du Dashboard. */
function reachableFiles(starts: string[]) {
  const seen = new Set<string>();
  const queue = [...starts];
  while (queue.length) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(/(?:import|export)\s[^;]*?from\s+["'](\.[^"']+)["']/g)) {
      const base = resolve(dirname(file), match[1]);
      const target = [base, `${base}.ts`, `${base}.tsx`, resolve(base, "index.ts"), resolve(base, "index.tsx")]
        .find((candidate) => /\.tsx?$/.test(candidate) && existsSync(candidate) && statSync(candidate).isFile());
      if (target) queue.push(target);
    }
  }
  return [...seen];
}

describe("Dashboard : aucun calcul des arriérés à l'ouverture ni pour le PDF", () => {
  const files = reachableFiles(entries);
  const relative = files.map((file) => file.slice(src.length + 1).replace(/\\/g, "/"));

  it("suit bien les imports des écrans (garde-fou du test lui-même)", () => {
    expect(relative).toContain("modules/dashboard/Dashboard.tsx");
    expect(relative).toContain("utils/dashboardStats.ts");
    expect(relative.length).toBeGreaterThan(20);
  });

  it("n'atteint ni le calcul des arriérés du Dashboard ni sa mémoire", () => {
    expect(relative).not.toContain("hooks/useDashboardArrears.ts");
    expect(relative).not.toContain("services/dashboardArrearsCache.ts");
    expect(relative).not.toContain("components/financial/DashboardArrearsValue.tsx");
    // 16/12/2026 : le calcul des arriérés du Contrôle (mémoire par élève) n'est jamais atteint depuis l'Accueil.
    expect(relative).not.toContain("services/controlArrearsTotals.ts");
  });

  it("lien Accueil ↔ arriérés coupé : l'ancien calcul et sa mémoire n'existent plus (16/12/2026)", () => {
    for (const file of ["hooks/useDashboardArrears.ts", "services/dashboardArrearsCache.ts"]) expect(existsSync(resolve(src, file))).toBe(false);
  });

  it("n'appelle aucune lecture d'arriérés du serveur (école ou Coordination)", () => {
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      for (const name of ["useDashboardArrears(", "refreshStaleArrears(", "loadControlArrearsTotals(", "peekControlArrearsTotals(", "loadStudentArrearsBatch(", "loadCoordinationStudentArrearsBatch(", "loadCoordinationStudentArrearsDetailsBatch(", "read-student-arrears", "list-student-arrears"]) {
        const definition = new RegExp(`export (async )?function ${name.replace("(", "")}\\(`).test(source);
        if (!definition) expect({ file, uses: source.includes(name) }).toEqual({ file, uses: false });
      }
    }
  });

  it("les deux PDF du Dashboard n'impriment plus les dettes des années antérieures", () => {
    for (const pdf of ["utils/dashboardPdf.ts", "modules/coordination/coordinationDashboardPdf.ts"]) {
      const source = readFileSync(resolve(src, pdf), "utf8");
      expect(source).not.toContain("Arriérés des années antérieures");
      expect(source).not.toContain("historicalArrears");
      // La bande « Arriérés encaissés » (argent déjà reçu, aucune lecture en plus) est gardée.
      expect(source).toContain("arrearsCollections");
    }
  });

  it("le bouton PDF n'attend plus les arriérés", () => {
    const school = readFileSync(resolve(src, "modules/dashboard/Dashboard.tsx"), "utf8");
    const coordination = readFileSync(resolve(src, "modules/coordination/CoordinationDashboard.tsx"), "utf8");
    expect(school).toContain("const pdfExportBlocked = financialExportBlocked || refreshing || Boolean(refreshError);");
    // 17/12/2026 (lot A) : seule attente ajoutée, le nombre « Parents actifs » du serveur (aucune lecture d'arriérés).
    expect(coordination).toContain('const pdfExportBlocked = financialExportBlocked || noCountedSchool || typeof activeParentsTotal !== "number";');
    expect(school).not.toContain("les arriérés historiques ne sont pas vérifiés");
    expect(coordination).not.toContain("les arriérés historiques ne sont pas vérifiés");
  });

  it("Coordination : l'onglet Contrôle (qui calcule les arriérés) ne se monte qu'après avoir été ouvert", () => {
    const portal = readFileSync(resolve(src, "modules/coordination/CoordinationPortal.tsx"), "utf8");
    const keptTab = readFileSync(resolve(src, "components/layout/KeptTab.tsx"), "utf8");
    expect(portal).toMatch(/<KeptTab id="control" active=\{tab\} visited=\{visitedTabs\}>\s*<CoordinationControl/);
    expect(keptTab).toContain("if (!visited.includes(id)) return null;");
  });
});
