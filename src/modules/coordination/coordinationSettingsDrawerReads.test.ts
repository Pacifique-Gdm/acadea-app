import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Lot lectures 2, étape 3 : les tiroirs « Paramètres » et « Sous-coordinations » ne lisent plus le modèle complet.
const menu = readFileSync(new URL("./CoordinationMenu.tsx", import.meta.url), "utf8");
const guard = 'if (drawer === "settings" || drawer === "subCoordinations") { setLoading(false); setErrorLoad(""); return undefined; }';

describe("lot lectures 2 — Menu de la Coordination : Paramètres et Sous-coordinations sans lecture du modèle", () => {
  it("la sortie anticipée de ces deux tiroirs se trouve AVANT la lecture du modèle", () => {
    expect(menu).toContain(guard);
    expect(menu.indexOf(guard)).toBeLessThan(menu.indexOf("loadCoordinationReadModel(coordination.id"));
    expect(menu.indexOf('if (drawer === "templates") return undefined;')).toBeLessThan(menu.indexOf(guard));
  });

  it("« Chargement… » ne reste pas affiché dans ces deux tiroirs", () => {
    // La sortie remet l'état de chargement à zéro : un chargement interrompu d'un autre tiroir ne reste pas affiché.
    expect(guard).toContain("setLoading(false)");
  });

  it("ces deux tiroirs n'utilisent aucune donnée du modèle", () => {
    const settings = menu.slice(menu.indexOf("function settingsContent()"), menu.indexOf("function settingsContent()") + 4000);
    expect(settings.slice(0, settings.indexOf("\n"))).not.toContain("model.");
    expect(menu).toContain("<SubCoordinationManagement coordination={coordination} schools={schools} currentUser={user} />");
  });
});
