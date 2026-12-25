import { requestLine } from "../modules/studies/availabilityRequestTexts";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isTypedTextField } from "../components/ui/typedFields";

// 14/12/2026, petit lot « Petits défauts d'affichage » : jamais « ? », « : » ou « » » seul en début de ligne,
// date en français dans le détail d'une demande d'indisponibilité, exemples de recherche courts à 320 px.
const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

describe("petits défauts d'affichage", () => {
  it("titres et questions : espace insécable avant « ? »", () => {
    expect(source("modules/menu/PersonnelDrawerContent.tsx")).toContain('"Archiver ce personnel\\u00a0?" : "Désarchiver ce personnel\\u00a0?"');
    expect(source("modules/studies/StudySchedulesModule.tsx")).toContain('title="Valider cet horaire&nbsp;?"');
    expect(source("modules/studies/StudySchedulesModule.tsx")).toContain('title="Publier cet horaire&nbsp;?"');
    expect(source("modules/platform/PlatformModule.tsx")).toContain('title="Supprimer cet administrateur&nbsp;?"');
    expect(source("modules/menu/FeeAllocationSharing.tsx")).toContain("2. Avec qui partager «\\u00a0${targetName}\\u00a0»\\u00a0?");
    expect(source("modules/menu/FeeAllocationSharing.tsx")).toContain(">1. Que partager&nbsp;? <");
  });

  it("Répartition : « + Nouvelle rubrique… » jamais coupé avant « » »", () => {
    for (const file of ["modules/menu/RubricCatalogPanel.tsx", "modules/menu/FeeAllocationActivation.tsx"]) {
      expect(source(file)).toContain("«&nbsp;+&nbsp;Nouvelle rubrique…&nbsp;»");
      const shown = source(file).split("\n").filter((line) => !/^\s*(\*|\/\/)/.test(line)).join("\n");
      expect(shown).not.toContain("« + Nouvelle rubrique… »");
    }
  });

  it("Historique : le titre d'une activité passe aussi par les espaces insécables", () => {
    expect(source("components/history/ActivityHistoryContent.tsx")).toContain("{espacesInsecables(item.title)}");
  });

  it("détail d'une demande d'indisponibilité : date en français", () => {
    const drawer = source("modules/studies/StudyAvailabilityRequestsDrawer.tsx");
    // 25/12/2026 : l'écran écrit le jour par requestLine ; on vérifie le texte obtenu.
    expect(drawer).toContain("{requestLine(item)}");
    expect(drawer).not.toContain("{item.requestedDate}");
    expect(requestLine({ requestedDate: "2027-01-12", requestType: "FULL_DAY", recurrence: "SINGLE_DATE" })).toBe("Une seule date · mardi 12/01/2027");
  });

  it("exemples de recherche courts (lisibles à 320 px), toujours reconnus comme recherche", () => {
    expect(source("components/discipline/NewSanctionDrawer.tsx")).toContain('placeholder="Nom, matricule ou classe"');
    expect(source("components/parents/ParentsDirectoryDrawer.tsx")).toContain('placeholder={phone ? "Rechercher" : "Nom, téléphone ou enfant…"}');
    expect(isTypedTextField({ tag: "INPUT", type: "text", label: "Rechercher un élève Nom, matricule ou classe" })).toBe(false);
    expect(isTypedTextField({ tag: "INPUT", type: "text", label: " Nom, téléphone ou enfant… Recherche" })).toBe(false);
    expect(isTypedTextField({ tag: "INPUT", type: "text", label: " Rechercher Recherche" })).toBe(false);
  });
});
