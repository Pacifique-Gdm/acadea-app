import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { canManageSections, resolveSectionAuthority } from "../../utils/sectionAuthority";
import { scopeSections, timetableScopes } from "./sectionTimetable";

// Lot 4 (17/12/2026) : écran Horaires, groupe CTEB + Secondaire.
const school = { educationLevels: ["Maternelle", "Primaire", "CTEB", "Secondaire"] } as never;
const source = fs.readFileSync("src/modules/studies/StudySchedulesModule.tsx", "utf8");

describe("écran Horaires : groupe CTEB + Secondaire", () => {
  it("un compte qui a CTEB OU Secondaire voit le groupe, mais ne le prépare qu'avec les deux sections", () => {
    for (const sectionIds of [["CTEB"], ["Secondaire"]]) {
      const authority = resolveSectionAuthority({ role: "study_director", sectionIds } as never, school);
      const [scope] = timetableScopes(authority.sections);
      expect(scope).toBe("CTEB+Secondaire");
      expect(canManageSections(authority, scopeSections(scope))).toBe(false);
    }
    const both = resolveSectionAuthority({ role: "study_director", sectionIds: ["CTEB", "Secondaire"] } as never, school);
    expect(canManageSections(both, scopeSections("CTEB+Secondaire"))).toBe(true);
    // Maternelle et Primaire : inchangés (un choix par section).
    const primary = resolveSectionAuthority({ role: "study_director", sectionIds: ["Primaire"] } as never, school);
    expect(timetableScopes(primary.sections)).toEqual(["Primaire"]);
  });

  it("sans les deux sections : Générer, Valider et Publier fermés, avec un message clair en français", () => {
    expect(source).toContain("const canPrepare = !isGroup || canManageSections(authority, activeSections);");
    expect(source).toContain("disabled={busy || !canPrepare ||");
    expect(source).toContain("disabled={!current || !currentInScope || !canPrepare || current.status !== \"DRAFT\"");
    expect(source).toContain("disabled={!current || !currentInScope || !canPrepare || current.status !== \"VALID\"");
    expect(source).toContain("L’horaire CTEB + Secondaire se prépare par un compte qui a les deux sections.");
  });

  it("le message orange « en attendant » n'est plus montré pour le groupe dès qu'un horaire CTEB ou Secondaire existe", () => {
    expect(source).toContain("!currentInScope && !groupHasOwnTimetable ? <Notice tone=\"wait\"");
  });
});
