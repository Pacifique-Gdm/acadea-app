// 17/12/2026 (lot A, point 3) : formulaire « Périodes & tranches horaires », tous les rôles qui l'ouvrent.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const module = readFileSync(new URL("./StudyPeriodsModule.tsx", import.meta.url), "utf8");
const choice = readFileSync(new URL("../../utils/allClassesChoice.ts", import.meta.url), "utf8");

describe("Périodes & tranches horaires : textes et boutons des classes", () => {
  it("titre « Classes et vacations par jour », plus aucun « Classe opérationnelle »", () => {
    expect(module).toContain(">Classes et vacations par jour</h3>");
    expect(module).not.toContain("Classe opérationnelle et vacations par jour");
  });
  it("« Toutes les classes », jamais « Toutes mes classes »", () => {
    expect(choice).not.toMatch(/return "Toutes mes classes"/);
    expect(module).not.toContain("Toutes mes classes");
  });
  it("les deux boutons sur une ligne, moitié-moitié, même à 320", () => {
    const row = module.match(/<ButtonBar className=\{`grid gap-2 \$\{allClassesLabel \? "grid-cols-2" : ""\}`\} data-period-class-choices>.*?Aucune classe<\/button><\/ButtonBar>/)?.[0];
    expect(row).toBeTruthy();
    expect(row).not.toMatch(/sm:grid-cols|flex-wrap/);
    expect(row?.match(/secondary-button min-w-0 justify-center/g)).toHaveLength(2);
  });
});
