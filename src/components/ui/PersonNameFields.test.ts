import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PersonNameFields } from "./PersonNameFields";
import { describe, expect, it } from "vitest";
import { autoLoginEmail, emptyPersonName, personNameDraftFrom, personNameDraftProblem, personNameOf, personNamePayload } from "./personNameDraft";

const read = (path: string) => readFileSync(path, "utf8");

describe("Nom, Post-nom, Prénom et Sexe (10/12/2026)", () => {
  it("ancien compte ouvert dans Modifier : l'ancien nom complet dans « Nom », rien n'est effacé", () => {
    expect(personNameDraftFrom({ name: "Kabeya Mbuyi Jean" })).toEqual({ lastName: "Kabeya Mbuyi Jean", middleName: "", firstName: "", gender: "M" });
    expect(personNameDraftFrom({ fullName: "Parent Ancien", gender: "F" })).toEqual({ lastName: "Parent Ancien", middleName: "", firstName: "", gender: "F" });
    expect(personNameDraftFrom({ name: "X", lastName: "Bembo", firstName: "Lyly", gender: "F" })).toEqual({ lastName: "Bembo", middleName: "", firstName: "Lyly", gender: "F" });
  });

  it("cases obligatoires : Nom + (Post-nom ou Prénom) + Sexe ; un ancien sexe enregistré reste accepté", () => {
    expect(personNameDraftProblem(emptyPersonName())).toBe("Le Nom est obligatoire.");
    expect(personNameDraftProblem({ lastName: "Bembo", middleName: "", firstName: "", gender: "F" })).toBe("Le Post-nom ou le Prénom est obligatoire.");
    expect(personNameDraftProblem({ lastName: "Bembo", middleName: "Wa", firstName: "", gender: "F" })).toBe("");
    expect(personNameDraftProblem({ lastName: "Bembo", middleName: "", firstName: "Lyly", gender: "" })).toBe("Le Sexe est obligatoire.");
    expect(personNameDraftProblem({ lastName: "Bembo", middleName: "", firstName: "Lyly", gender: "Autre" }, "Autre")).toBe("");
    expect(personNameDraftProblem({ lastName: "Bembo", middleName: "", firstName: "Lyly", gender: "Autre" })).toBe("Le Sexe est obligatoire.");
  });

  it("nom affiché « Nom Post-nom Prénom » et envoi des cases au serveur", () => {
    const draft = { lastName: "Bembo", middleName: "Wa", firstName: "Lyly", gender: "F" };
    expect(personNameOf(draft)).toBe("Bembo Wa Lyly");
    expect(personNamePayload(draft)).toEqual({ nameParts: { lastName: "Bembo", middleName: "Wa", firstName: "Lyly" }, gender: "F" });
    expect(autoLoginEmail(draft, "cslg.com", ["lylybembo@cslg.com"])).toBe("lylybembo2@cslg.com");
  });

  it("affiche les 4 cases Nom, Post-nom, Prénom et Sexe ; Sexe ne propose que Masculin et Féminin", () => {
    const html = renderToStaticMarkup(createElement(PersonNameFields, { value: { lastName: "", middleName: "", firstName: "", gender: "M" }, onChange: () => undefined }));
    const labels = [...html.matchAll(/<label[^>]*>([^<]+)</g)].map((match) => match[1]);
    expect(labels).toEqual(["Nom", "Post-nom", "Prénom", "Sexe"]);
    const options = [...html.matchAll(/<option value="([^"]*)"[^>]*>([^<]*)<\/option>/g)].map((match) => [match[1], match[2]]);
    expect(options).toEqual([["M", "Masculin"], ["F", "Féminin"]]);
  });

  it("le composant n'offre que Masculin et Féminin et écrit « Post-nom » avec un trait d'union", () => {
    const source = read("src/components/ui/PersonNameFields.tsx");
    expect(source).toContain('input("Post-nom", "middleName")');
    expect(source).toContain("PERSON_GENDER_LABELS.M");
    expect(source).toContain("PERSON_GENDER_LABELS.F");
    expect(source).not.toContain("Non renseigné");
  });

  it("tous les formulaires de personnes (hors élèves) utilisent les 4 cases", () => {
    [
      "src/modules/menu/MenuModule.tsx", "src/modules/studies/StudyTeacherManagement.tsx", "src/components/personnel/ServicePersonnelForm.tsx",
      "src/modules/menu/PersonnelDrawerContent.tsx", "src/components/account/UserAccountDrawer.tsx", "src/components/parents/ParentFormEditor.tsx",
      "src/components/students/StudentForm.tsx", "src/modules/platform/PlatformModule.tsx", "src/modules/platform/CoordinationCreateDrawer.tsx",
      "src/modules/platform/CoordinationAdminActions.tsx", "src/modules/coordination/SubCoordinationManagement.tsx",
    ].forEach((path) => expect(read(path), path).toContain("<PersonNameFields"));
  });

  it("adresse proposée par le nom, jamais écrasée quand elle est tapée à la main", () => {
    const menu = read("src/modules/menu/MenuModule.tsx");
    expect(menu).toContain("autoLoginEmail(schoolUserNameDraft, schoolAccountEmailDomain(school)");
    expect(menu).toContain("autoEmail: !schoolUserEmailManuallyEdited");
    const parent = read("src/components/parents/ParentFormEditor.tsx");
    expect(parent).toContain("autoLoginEmail(nameDraft, parentEmailDomain(school)");
    expect(parent).toContain("if (!form.id.startsWith(\"new\") || emailManuallyEdited) return;");
    expect(read("src/modules/coordination/SubCoordinationManagement.tsx")).toContain("loginEmailDomain(coordination.code || coordination.name)");
  });

  it("Modifier l'utilisateur ne recalcule jamais l'adresse", () => {
    const drawer = read("src/components/account/UserAccountDrawer.tsx");
    expect(drawer).not.toContain("autoLoginEmail");
  });

  it("fiche parent existante : nom et adresse passent par le serveur (compte de connexion compris)", () => {
    const parent = read("src/components/parents/ParentFormEditor.tsx");
    expect(parent).toContain("await updateParentAccount(");
  });
});
