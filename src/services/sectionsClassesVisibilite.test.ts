// 11/12/2026 : chaque Directeur ne voit que les classes de SES sections, même quand les classes n'ont pas de champ
// `section` (école comme C.S LUMBULA). Une classe de section inconnue n'est vue que d'un compte de toute l'école.
import { describe, expect, it } from "vitest";
import type { SchoolClassRecord, Student } from "../types";
import { canonicalOperationalClasses } from "./schoolSubclasses";
import { visibilitySections } from "../utils/sectionAuthority";

const base = { schoolId: "s", schoolYearId: "y", active: true };
const classes = ["1ère", "2ème", "7ème CTEB - A", "1ère Littéraire", "1ère Humanité", "1ère Coupe et Couture", "2ème maternelle", "3ème Primaire"]
  .map((name, index) => ({ ...base, id: `c${index}`, name })) as unknown as SchoolClassRecord[];
const school = { educationLevels: ["Maternelle", "Primaire", "CTEB", "Secondaire"] } as never;
const names = (scope: string[], students: Student[] = []) => canonicalOperationalClasses(classes, students, "s", "y", scope as never).map((item) => item.name).sort();

describe("classes visibles par section", () => {
  it("Directeur primaire : seulement « 3ème Primaire »", () => {
    expect(names(visibilitySections({ sectionIds: ["Primaire"] }, school))).toEqual(["3ème Primaire"]);
  });
  it("Directrice de la maternelle : seulement la maternelle", () => {
    expect(names(visibilitySections({ sectionIds: ["Maternelle"] }, school))).toEqual(["2ème maternelle"]);
  });
  it("Directeur des études CTEB + Secondaire : ni la maternelle, ni le primaire, ni « 1ère » / « 2ème »", () => {
    expect(names(visibilitySections({ sectionIds: ["CTEB", "Secondaire"] }, school))).toEqual(["1ère Coupe et Couture", "1ère Humanité", "1ère Littéraire", "7ème CTEB - A"]);
  });
  it("compte qui couvre toutes les sections, ou sans section : toute l'école", () => {
    expect(visibilitySections({ sectionIds: ["Maternelle", "Primaire", "CTEB", "Secondaire"] }, school)).toEqual([]);
    expect(names(visibilitySections({}, school))).toHaveLength(classes.length);
  });
  it("une classe ambiguë suit la section enregistrée de ses élèves", () => {
    const student = { ...base, id: "e1", classId: "c0", className: "1ère", section: "Primaire", nom: "A", postnom: "B", prenom: "C" } as unknown as Student;
    expect(names(["Primaire"], [student])).toEqual(["1ère", "3ème Primaire"]);
    expect(names(["CTEB", "Secondaire"], [student])).not.toContain("1ère");
  });
});
