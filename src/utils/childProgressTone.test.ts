import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { childProgressBarTone, childProgressLabelTone } from "./childProgressTone";

describe("onglet Enfants : étiquette « X % payé » de la couleur de la barre", () => {
  it.each([
    [0, "bg-red-500", "bg-red-100 text-red-700"],
    [43, "bg-red-500", "bg-red-100 text-red-700"],
    [49, "bg-red-500", "bg-red-100 text-red-700"],
    [50, "bg-amber-400", "bg-amber-100 text-amber-800"],
    [74, "bg-amber-400", "bg-amber-100 text-amber-800"],
    [75, "bg-lime-400", "bg-lime-100 text-lime-800"],
    [99, "bg-lime-400", "bg-lime-100 text-lime-800"],
    [100, "bg-mint", "bg-teal-100 text-teal-800"],
  ])("%i %%", (percent, bar, label) => {
    expect(childProgressBarTone(percent)).toBe(bar);
    expect(childProgressLabelTone(percent)).toBe(label);
  });

  it("est utilisée par le Parent et par le personnel", () => {
    for (const file of ["src/modules/parent/ParentPortal.tsx", "src/components/personnel/StaffChildrenContent.tsx"]) {
      const source = readFileSync(file, "utf8");
      expect(source).toContain("${childProgressLabelTone(progress)}");
      expect(source).toContain("childProgressBarTone(progress)");
    }
  });

  it("retire la bande « Mes enfants » du Parent et garde le titre pour les lecteurs d'écran", () => {
    const source = readFileSync("src/modules/parent/ParentPortal.tsx", "utf8");
    expect(source).not.toContain("Consultation limitée aux élèves");
    expect(source).toContain('<h1 className="sr-only">Mes enfants</h1>');
  });
});
