import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { AllocationWorkspace } from "../services/feeAllocation";
import * as view from "./feeAllocationView";

const CLASSE = { id: "avec", name: "Minerval", className: "7ème EB", classOptionKey: null, amount: 100 };
const OPTION = { id: "option", name: "Labo", className: "1ère", classOptionKey: "1ère::option::Chimie", amount: 50 };
// Comme dans la base : le champ peut manquer, être nul ou être vide.
const SANS = [{ id: "absent", name: "Tenue", amount: 10 }, { id: "nul", name: "Carte", className: null, classOptionKey: null, amount: 5 }, { id: "vide", name: "Badge", className: "", amount: 2 }];
const workspace = (id = "a") => ({ school: { id, name: `École ${id}` }, year: { id: "y", name: "2026-2027" }, currency: "USD", configs: [], fees: [CLASSE, OPTION, ...SANS] }) as unknown as AllocationWorkspace;
const labels = (kind: "fee" | "class", ...ids: string[]) => view.allocationFilterChoices(ids.map(workspace), kind).map(([, label]) => label);

describe("Répartition des frais : un frais sans classe ne blanchit plus l'écran", () => {
  it("filtre « Frais » : tous les frais sont proposés, sans séparateur seul à la fin", () => {
    expect(labels("fee", "a")).toEqual(["Minerval — 7ème EB", "Labo — 1ère — Chimie", "Tenue", "Carte", "Badge"]);
    expect(labels("fee", "a", "b").slice(2, 4)).toEqual(["École a · Tenue", "École a · Carte"]);
  });

  it("filtre « Classe » : seulement les vraies classes, aucun choix vide", () => {
    expect(labels("class", "a")).toEqual(["7ème EB", "1ère — Chimie"]);
    expect(labels("class", "a", "b")).toEqual(["École a · 7ème EB", "École a · 1ère — Chimie", "École b · 7ème EB", "École b · 1ère — Chimie"]);
  });

  it("libellé d'une classe absente : vide, sans erreur", () => {
    for (const value of [undefined, null, ""]) expect(view.allocationClassLabel(value)).toBe("");
    expect(view.allocationClassLabel("1ère::option::Chimie")).toBe("1ère — Chimie");
    expect(view.joinLabel(" · ", "Tenue", "", "10,00 $")).toBe("Tenue · 10,00 $");
  });

  it("les autres écrans de la Répartition et le PDF ne collent plus un séparateur à une classe absente", () => {
    for (const file of ["modules/menu/FeeAllocationDrawer.tsx", "modules/menu/FeeAllocationActivation.tsx", "modules/menu/FeeAllocationSocialPart.tsx", "utils/feeAllocationPdf.ts"]) {
      expect(readFileSync(`src/${file}`, "utf8")).not.toMatch(/· \$?\{(allocationClassLabel\(|row\.classLabel\})|\{allocationClassLabel\([^}]*\} ·/);
    }
  });
});
