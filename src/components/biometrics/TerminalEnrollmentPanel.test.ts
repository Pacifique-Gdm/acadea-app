// « Empreinte et carte » dans les vrais formulaires (maquettes E1 à E6 validées par Pacifique le 19/12/2026).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { terminalNumberOf } from "../../utils/terminalNumber";

const read = (path: string) => readFileSync(path, "utf8");
const FORMS = {
  eleve: "src/components/students/StudentForm.tsx",
  personnelSansCompte: "src/components/personnel/ServicePersonnelForm.tsx",
  personnelModif: "src/modules/menu/PersonnelDrawerContent.tsx",
  compte: "src/components/account/UserAccountDrawer.tsx",
  superAdmin: "src/modules/platform/PlatformModule.tsx",
};

describe("Empreinte et carte dans les formulaires", () => {
  it("numéro pour le terminal = matricule sans tirets", () => {
    expect(terminalNumberOf("ACD-27-0162")).toBe("ACD270162");
    expect(terminalNumberOf("PER-000006")).toBe("PER000006");
    expect(terminalNumberOf(null)).toBe("");
  });

  it("la partie est sous les vrais formulaires (élève, personnel, administrateur), qui gardent Nom, Post-nom, Prénom et Sexe", () => {
    for (const path of Object.values(FORMS)) expect(read(path), path).toContain("<TerminalEnrollmentPanel");
    for (const path of [FORMS.eleve, FORMS.personnelSansCompte, FORMS.compte, FORMS.superAdmin]) expect(read(path), path).toContain("PersonNameFields");
  });

  it("jamais de case « Nom complet » ni de texte de maquette", () => {
    const panel = read("src/components/biometrics/TerminalEnrollmentPanel.tsx");
    for (const path of [...Object.values(FORMS), "src/components/biometrics/TerminalEnrollmentPanel.tsx"]) {
      const source = read(path);
      expect(source, path).not.toMatch(/Nom complet|MAQUETTE|Logique B|5 \+ 2 \+ 1 \+ 1/);
    }
    expect(panel).toContain("Elles s’enregistrent sur le terminal, jamais dans Acadéa.");
    expect(panel).toContain("Sur le terminal : « Ajouter une personne », tapez ce numéro, puis posez le doigt et passez la carte.");
  });

  it("drawers des formulaires sur toute la largeur, sur ordinateur aussi", () => {
    expect(read("src/components/ui/AdminDrawer.tsx")).toContain('width === "full" ? ""');
    expect(read("src/components/students/StudentRecordDrawer.tsx")).toMatch(/"Modifier l'élève"\} width="full"/);
    expect(read(FORMS.superAdmin)).toContain('<AdminDrawer title="Créer une école" width="full"');
    expect(read(FORMS.personnelModif)).toContain('<AdminDrawer title="Modifier le personnel" width="full"');
    expect(read("src/modules/menu/MenuModule.tsx")).toContain('<AdminDrawer title="Créer un personnel" width="full"');
    expect(read(FORMS.compte)).toContain('width={personnel && schoolId ? "full" : "default"}');
  });

  it("« Modifier l'administrateur » : pas de choix de l'école", () => {
    expect(read(FORMS.compte)).not.toMatch(/label="École"|>École</);
  });

  it("l'ancien bouton « Enregistrer l’empreinte » (message d'attente) a disparu du formulaire élève", () => {
    const source = read(FORMS.eleve);
    expect(source).not.toMatch(/Enregistrer l’empreinte|Associer une carte|Identification biométrique|ZKTeco/);
  });
});
