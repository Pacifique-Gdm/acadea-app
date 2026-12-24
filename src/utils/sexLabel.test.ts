import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sexLabel } from "./sexLabel";
import { emptyPersonName, personNameDraftFrom } from "../components/ui/personNameDraft";

// 11/12/2026 (décisions de Pacifique) : Masculin déjà choisi ; « Masculin » / « Féminin » en toutes lettres partout.
describe("Sexe : Masculin par défaut et écriture en toutes lettres", () => {
  it("M → Masculin, F → Féminin, ancienne valeur gardée, vide → rien", () => {
    expect(sexLabel("M")).toBe("Masculin");
    expect(sexLabel("F")).toBe("Féminin");
    expect(sexLabel("Autre")).toBe("Autre");
    expect(sexLabel("")).toBe("");
    expect(sexLabel(undefined)).toBe("");
  });
  it("tout formulaire de personne s'ouvre avec Masculin, ancien compte sans sexe compris", () => {
    expect(emptyPersonName().gender).toBe("M");
    expect(personNameDraftFrom({ name: "Kabeya" }).gender).toBe("M");
    expect(personNameDraftFrom({ name: "Kabeya", gender: "F" }).gender).toBe("F");
    expect(personNameDraftFrom({ name: "Kabeya", gender: "Autre" }).gender).toBe("Autre");
  });
  // 23/12/2026 (Pacifique, « Sexe obligatoire ») : personnel sans sexe = liste vide « à vérifier », jamais Masculin
  // enregistré en silence ; les autres comptes (parents, coordination) gardent Masculin préchoisi (décision du 11/12).
  it("Modifier l'utilisateur : Masculin préchoisi hors personnel ; personnel sans sexe : « à vérifier », jamais en silence", () => {
    expect(readFileSync("src/components/account/UserAccountDrawer.tsx", "utf8")).toContain('gender: sexPendingOf(loaded) ? "" : loaded.gender || DEFAULT_PERSON_GENDER');
    expect(readFileSync("src/modules/menu/PersonnelDrawerContent.tsx", "utf8")).toContain("gender: (toVerify ? undefined : gender)");
  });
  it("jamais « M » / « F » à l'écran : formulaire élève, listes, fiches et PDF", () => {
    const form = readFileSync("src/components/students/StudentForm.tsx", "utf8");
    expect(form).toContain('<option value="M">Masculin</option>');
    expect(form).toContain('<option value="F">Féminin</option>');
    for (const path of ["src/modules/students/StudentsModule.tsx", "src/modules/coordination/CoordinationStudents.tsx", "src/components/students/StudentDetailPage.tsx", "src/components/personnel/PersonnelProfileReadOnly.tsx", "src/utils/studentPdf.ts", "src/utils/personnelPdf.ts"]) {
      expect(readFileSync(path, "utf8"), path).toContain("sexLabel(");
    }
    expect(readFileSync("api/_lib/studentChangeLog.js", "utf8")).toContain('{ M: "Masculin", F: "Féminin" }');
  });
});
