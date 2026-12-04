// 4/12/2026 — pourcentages à la française partout : « 30,0 % » (virgule, espace insécable) et plus jamais « 30.0% ».
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { formatPercentFr } from "./percentFr";

const NBSP = "\u00a0";
const read = (path: string) => readFileSync(path, "utf8");

describe("pourcentage écrit à la française", () => {
  it("virgule décimale et espace insécable avant %", () => {
    expect(formatPercentFr(30, 1)).toBe(`30,0${NBSP}%`);
    expect(formatPercentFr(12.345, 1)).toBe(`12,3${NBSP}%`);
    expect(formatPercentFr(45)).toBe(`45${NBSP}%`);
    expect(formatPercentFr(33.333)).toBe(`33,33${NBSP}%`);
    expect(formatPercentFr(Number.NaN)).toBe(`0${NBSP}%`);
    expect(formatPercentFr(30, 1)).not.toContain(".");
  });

  it("utilisé à chaque endroit corrigé (écran, Caissier, Coordination, PDF)", () => {
    const uses: Array<[string, string[]]> = [
      ["src/modules/dashboard/Dashboard.tsx", ["{formatPercentFr(row.percentage, 1)}</strong>", "{formatPercentFr(row.rate)}</span>", '{formatPercentFr(recoveryRate)}{" recouvr']],
      ["src/utils/dashboardPdf.ts", ["escapePdfHtml(formatPercentFr(row.rate))", "${formatPercentFr(row.percentage, 1)}`", "${formatPercentFr(recoveryRate)} recouvré"]],
      ["src/modules/control/ControlModule.tsx", ["{formatPercentFr(progress)} payé"]],
      ["src/components/personnel/StaffChildrenContent.tsx", ["{formatPercentFr(progress)} payé"]],
      ["src/modules/parent/ParentPortal.tsx", ["{formatPercentFr(progress)} payé"]],
      ["src/modules/coordination/CoordinationDashboard.tsx", ["{formatPercentFr(financial.recoveryRate)} recouvré", "{formatPercentFr(row.rate)}</span>"]],
      ["src/modules/coordination/CoordinationMenu.tsx", ["formatPercentFr(item.rate)", '["Recouvrement", formatPercentFr(group.recoveryRate)]']],
      ["src/modules/reports/ReportsModule.tsx", ["formatPercentFr(recovery)"]],
      ["src/utils/reportPdf.ts", ["formatPercentFr(recovery)"]],
      ["src/utils/studentPdf.ts", ["formatPercentFr(row.homogeneityRate)"]],
      ["src/modules/studies/StudyAiAssistant.tsx", ["stabilité ${formatPercentFr(optimized.metrics.stabilityScore)}.", "stabilité {formatPercentFr(result.stabilityScore)}."]],
    ];
    for (const [path, snippets] of uses) for (const snippet of snippets) expect(read(path), `${path} : ${snippet}`).toContain(snippet);
  });

  it("aucun pourcentage affiché à l'anglaise (« 30.0% », « 45% ») dans src/", () => {
    const files = execSync("git ls-files src", { encoding: "utf8" }).split("\n")
      .filter((file) => /\.(tsx?|js|mjs)$/.test(file) && !/\.(test|spec)\./.test(file));
    const english: string[] = [];
    for (const file of files) {
      const source = read(file);
      // Valeur calculée collée à « % » (ex. {row.rate}%, ${recovery}%, toFixed(1)}%, {x}{"% …"}), hors largeurs et dégradés.
      for (const match of source.matchAll(/(\}%|\}\{"%)/g)) {
        const before = source.slice(Math.max(0, match.index - 80), match.index);
        if (/(width|height|left|top|conic-gradient|translate|calc\(|style)/i.test(before)) continue;
        // Dégradé du camembert (« couleur 0% 30% ») et pourcentage déjà précédé de l'espace insécable.
        if (/\$\{(start|cursor|NBSP)$/.test(before)) continue;
        english.push(`${file} : …${before.slice(-40)}${match[0]}`);
      }
    }
    expect(english).toEqual([]);
  });
});
