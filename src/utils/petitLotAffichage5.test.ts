import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Petit lot d'affichage n° 5 (demande de Pacifique) : caissière, Contrôle › Enregistrer.
describe("« Inscrire un élève » de la caissière", () => {
  const control = readFileSync("src/modules/control/ControlModule.tsx", "utf8");
  const start = control.indexOf("data-enregistrer-boutons");
  const row = control.slice(start, control.indexOf("</ButtonBar>", start));

  it("50/50 s'ils tiennent, sinon une barre qui défile au téléphone (24/12/2026) ; jamais plus étroit que son texte", () => {
    expect(start).toBeGreaterThan(0);
    expect(control).toContain('<ButtonBar className="flex min-w-0 flex-wrap gap-2" data-enregistrer-boutons>');
    expect(row.match(/min-w-max flex-\[1_1_0%\]/g)).toHaveLength(2);
    expect(row.match(/whitespace-nowrap/g)).toHaveLength(2);
    // Bordure invisible sur « Enregistrer » : exactement la même largeur (50/50) et la même hauteur que « Inscrire un élève ».
    expect(row).toContain('className="primary-button min-w-max flex-[1_1_0%] justify-center whitespace-nowrap border border-transparent px-3"');
  });

  it("taille normale : plus de texte réduit à 13 px, et toujours les deux mêmes boutons", () => {
    expect(row).not.toContain("text-[13px]");
    expect(row).toContain("> Inscrire un élève</button>}");
    expect(row).toContain('{"Enregistrer"}');
    expect(row.match(/<button /g)).toHaveLength(2);
  });
});
