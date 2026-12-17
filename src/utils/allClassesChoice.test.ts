// 12/12/2026 : « Toutes les classes » pour un compte de toute l'école ; pour plusieurs sections aussi depuis le 17/12/2026
// (avant « Toutes mes classes »), mais avec ses classes seulement ; rien pour une seule section.
import { describe, expect, it } from "vitest";
import { allClassesChoiceLabel } from "./allClassesChoice";
import { visibilitySections } from "./sectionAuthority";
import { canonicalOperationalClasses } from "../services/schoolSubclasses";
import type { SchoolClassRecord } from "../types";

const school = { educationLevels: ["Maternelle", "Primaire", "CTEB", "Secondaire"] } as never;
const base = { schoolId: "s", schoolYearId: "y", active: true };
const classes = ["2ème maternelle", "3ème Primaire", "7ème CTEB - A", "1ère Littéraire"].map((name, index) => ({ ...base, id: `c${index}`, name })) as unknown as SchoolClassRecord[];

describe("choix « toutes les classes » selon les sections", () => {
  it("compte qui couvre toutes les sections : « Toutes les classes », toute l'école", () => {
    const scope = visibilitySections({ sectionIds: ["Maternelle", "Primaire", "CTEB", "Secondaire"] }, school);
    expect(allClassesChoiceLabel(scope)).toBe("Toutes les classes");
    expect(canonicalOperationalClasses(classes, [], "s", "y", scope as never)).toHaveLength(4);
  });
  it("Directeur des études CTEB + Secondaire (C.S LUMBULA) : « Toutes les classes », sans Primaire ni Maternelle", () => {
    const scope = visibilitySections({ sectionIds: ["CTEB", "Secondaire"] }, school);
    expect(allClassesChoiceLabel(scope)).toBe("Toutes les classes");
    expect(canonicalOperationalClasses(classes, [], "s", "y", scope as never).map((item) => item.name).sort()).toEqual(["1ère Littéraire", "7ème CTEB - A"]);
  });
  it("compte à une seule section : aucun des deux choix", () => {
    expect(allClassesChoiceLabel(visibilitySections({ sectionIds: ["Primaire"] }, school))).toBeUndefined();
  });
  it("compte sans section : toute l'école", () => {
    expect(allClassesChoiceLabel(visibilitySections({}, school))).toBe("Toutes les classes");
  });
});
