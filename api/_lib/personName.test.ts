import { describe, expect, it } from "vitest";
import { joinPersonName, loginEmailDomain, loginEmailLocalPart, numberedLoginEmail, personNameProblem, readPersonName, suggestedLoginEmail } from "./personName.js";

describe("nom en 3 cases et adresse proposée (10/12/2026)", () => {
  it("assemble « Nom Post-nom Prénom » en sautant les cases vides", () => {
    expect(joinPersonName({ lastName: " Bembo ", middleName: "", firstName: "Lyly" })).toBe("Bembo Lyly");
    expect(joinPersonName({ lastName: "Bembo", middleName: "Wa", firstName: "Lyly" })).toBe("Bembo Wa Lyly");
  });

  it("exige Nom, Post-nom ou Prénom, et Sexe (Masculin ou Féminin)", () => {
    expect(personNameProblem({ lastName: "", firstName: "Lyly" }, "F")).toBe("Le Nom est obligatoire.");
    expect(personNameProblem({ lastName: "Bembo" }, "F")).toBe("Le Post-nom ou le Prénom est obligatoire.");
    expect(personNameProblem({ lastName: "Bembo", middleName: "Wa" }, "")).toBe("Le Sexe est obligatoire.");
    expect(personNameProblem({ lastName: "Bembo", middleName: "Wa" }, "Autre")).toBe("Le Sexe est obligatoire.");
    expect(personNameProblem({ lastName: "Bembo", firstName: "Lyly" }, "F")).toBe("");
  });

  it("propose Prénom + Nom, sinon Post-nom + Nom, en minuscules, sans accent ni espace", () => {
    expect(loginEmailLocalPart({ lastName: "Bembo", middleName: "Wa", firstName: "Lyly" })).toBe("lylybembo");
    expect(loginEmailLocalPart({ lastName: "Mbuyi Kabeya", middleName: "Wa", firstName: "" })).toBe("wambuyikabeya");
    expect(loginEmailLocalPart({ lastName: "Ngalula", firstName: "Agapé" })).toBe("agapengalula");
    expect(loginEmailDomain("GS Agapé")).toBe("gsagape.com");
  });

  it("ajoute un chiffre quand l'adresse existe déjà", () => {
    expect(numberedLoginEmail("lylybembo@cslg.com", 2)).toBe("lylybembo2@cslg.com");
    expect(suggestedLoginEmail({ lastName: "Bembo", firstName: "Lyly" }, "cslg.com", [])).toBe("lylybembo@cslg.com");
    expect(suggestedLoginEmail({ lastName: "Bembo", firstName: "Lyly" }, "cslg.com", ["LylyBembo@cslg.com", "lylybembo2@cslg.com"])).toBe("lylybembo3@cslg.com");
    expect(suggestedLoginEmail({ lastName: "", firstName: "" }, "cslg.com", [])).toBe("");
  });

  it("serveur : lit la nouvelle forme et garde l'ancienne (application pas encore mise à jour)", () => {
    expect(readPersonName({ nameParts: { lastName: "Bembo", firstName: "Lyly" }, gender: "F" })).toEqual({ name: "Bembo Lyly", fields: { lastName: "Bembo", middleName: "", firstName: "Lyly", gender: "F" } });
    expect(readPersonName({ name: "  Ancien  Nom " })).toEqual({ name: "Ancien Nom", fields: {} });
    expect(() => readPersonName({ nameParts: { lastName: "Bembo" }, gender: "F" })).toThrow("Le Post-nom ou le Prénom est obligatoire.");
  });
});
