// 8/12/2026 — petit lot « la croix partout pour revenir en arrière » (demande de Pacifique).
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sources = readdirSync("src", { recursive: true, encoding: "utf8" }).map((path) => `src/${path.split("\\").join("/")}`)
  .filter((path) => path.endsWith(".tsx") && !path.includes(".test."));

describe("retour : la croix des tiroirs partout", () => {
  it("aucune flèche de retour dans les écrans", () => {
    for (const path of sources) {
      const source = readFileSync(path, "utf8");
      expect(source, path).not.toContain("<ArrowLeft");
      expect(source, path).not.toContain("← Retour");
    }
  });

  it.each([
    ["src/modules/control/ControlModule.tsx", "Retour au contrôle", "onClick={askCloseHistoryStudent}"],
    ["src/modules/coordination/CoordinationStudentRecord.tsx", "Retour au contrôle", "onClick={onBack}"],
    ["src/modules/parent/ParentPortal.tsx", "Retour aux enfants", "setSelectedParentChildId(null)"],
    ["src/modules/reports/FinancialReportPage.tsx", "Retour au menu", "onClick={onBack}"],
  ])("%s : même croix, même destination, bulle et nom lu « %s »", (path, label, destination) => {
    const source = readFileSync(path, "utf8");
    const at = source.indexOf(`aria-label="${label}"`);
    expect(at).toBeGreaterThan(-1);
    const button = source.slice(source.lastIndexOf("<button", at), source.indexOf("</button>", at));
    expect(button).toContain(`title="${label}"`);
    expect(button).toMatch(/className=\{closeButtonClass\}|\$\{closeButtonClass\}/);
    expect(button).toContain('<X className="h-4 w-4" />');
    expect(button).toContain(destination);
  });
});
