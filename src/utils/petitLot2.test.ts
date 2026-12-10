// Petit lot 2 (10/12/2026) : singulier/pluriel, trace du mot de passe avec un jeton neuf, barre de la Répartition à 320.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { countLabel, isPluralCount, plural } from "./plural";

describe("singulier / pluriel", () => {
  it("0 et 1 au singulier, 2 et plus au pluriel", () => {
    expect(countLabel(0, "jour")).toBe("0 jour");
    expect(countLabel(1, "jour")).toBe("1 jour");
    expect(countLabel(3, "jour")).toBe("3 jours");
    expect(countLabel(2, "terminal enregistré", "terminaux enregistrés")).toBe("2 terminaux enregistrés");
    expect(plural("4", "école")).toBe("écoles");
    expect(isPluralCount(undefined)).toBe(false);
    expect(isPluralCount(-2)).toBe(true);
  });

  it("plus aucun « (s) » affiché dans l'historique de la Discipline", () => {
    const source = readFileSync(new URL("../components/discipline/DisciplineHistoryDrawer.tsx", import.meta.url), "utf8");
    expect(source).toContain('Durée : {countLabel(sanction.duration, "jour")}');
    expect(source).not.toContain("jour(s)");
  });
});

describe("trace « changé par la personne elle-même »", () => {
  it("part avec un jeton neuf et réessaie une fois avec un autre jeton neuf", async () => {
    vi.resetModules();
    vi.doMock("../firebase", () => ({ auth: null }));
    vi.doMock("./../services/auth", () => ({ getCurrentFirebaseIdToken: async () => "ancien-jeton" }));
    const seen: string[] = [];
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      seen.push(String((init.headers as Record<string, string>).Authorization));
      return new Response(JSON.stringify(seen.length === 1 ? { error: "Jeton annulé." } : { recorded: true }), { status: seen.length === 1 ? 401 : 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { sendOwnPasswordTrace } = await import("../services/userAccounts");
    let n = 0;
    await expect(sendOwnPasswordTrace(async () => `neuf-${++n}`, 0)).resolves.toEqual({ recorded: true });
    expect(seen).toEqual(["Bearer neuf-1", "Bearer neuf-2"]);
    vi.unstubAllGlobals();
  });
});

describe("Répartition des frais à 320", () => {
  it("dit « Tous » sur petit écran, le texte entier sur ordinateur, sans toucher la barre d'une ligne", async () => {
    const source = readFileSync(new URL("../modules/menu/FeeAllocationDrawer.tsx", import.meta.url), "utf8");
    expect(source).toContain("grid-cols-4");
    expect(source).toContain('allAllocationChoiceLabel(filter.kind === "fee" ? "fee" : "class", narrowScreen)');
    const { allAllocationChoiceLabel } = await import("../modules/menu/allocationChoiceLabel");
    expect(allAllocationChoiceLabel("fee", true)).toBe("Tous");
    expect(allAllocationChoiceLabel("fee", false)).toBe("Tous les frais");
    expect(allAllocationChoiceLabel("class", true)).toBe("Toutes");
    expect(allAllocationChoiceLabel("class", false)).toBe("Toutes les classes");
  });
});

describe("tiroir « Changer mon mot de passe »", () => {
  it("cadre gris : contacter l'équipe ACADÉA, même texte pour tous les rôles", () => {
    const source = readFileSync(new URL("../components/account/OwnPasswordEntry.tsx", import.meta.url), "utf8");
    expect(source).toContain("Si vous avez oublié votre mot de passe actuel, contactez l'équipe ACADÉA, demandez-leur de vous en donner un nouveau.");
    expect(source).not.toContain("demandez au Super admin");
    expect(source).not.toMatch(/role\s*===/);
  });
});
