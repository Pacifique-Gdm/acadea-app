import { describe, expect, it } from "vitest";
import { placementChanged, studentPlacementError, studentsToPlace, subclassLetters } from "./studentPlacement.js";
import { validateStudentAcademicSelection } from "../services/schoolSubclasses";

const scope = { schoolId: "s", schoolYearId: "y", active: true };
const classes = [
  { ...scope, id: "cteb7", name: "7ème CTEB" },
  { ...scope, id: "cteb7-a", name: "7ème CTEB - A", parentClassId: "cteb7", subClassLabel: "A" },
  { ...scope, id: "cteb7-b", name: "7ème CTEB - B", parentClassId: "cteb7", subClassLabel: "B" },
  { ...scope, id: "h4", name: "4ème Humanité" },
  { ...scope, id: "h4-cc-a", name: "4ème Humanité - Coupe et Couture - A", parentClassId: "h4", classOptionKey: "h4::Coupe et Couture", subClassLabel: "A" },
  { ...scope, id: "p1", name: "1ère Primaire" },
];
type Pupil = { id: string; schoolId: string; schoolYearId: string; className?: string; classId?: string; subClassId?: string; option?: string; status?: string; nom?: string };
const student = (extra: Partial<Pupil>): Pupil => ({ ...scope, id: String(extra.id ?? "x"), status: "ACTIVE", ...extra });

describe("règle commune : option et sous-classe obligatoires", () => {
  it("arbre à 2 étages : sous-classe exigée avec un message clair", () => {
    expect(studentPlacementError(classes, student({ classId: "cteb7", className: "7ème CTEB" }))?.message).toBe("Choisissez la sous-classe (A ou B) de la 7ème CTEB.");
    expect(studentPlacementError(classes, student({ classId: "cteb7", className: "7ème CTEB", subClassId: "cteb7-a" }))).toBeNull();
    expect(studentPlacementError(classes, student({ className: "7ème CTEB" }))?.code).toBe("missing-subclass");
    expect(studentPlacementError(classes, student({ classId: "p1", className: "1ère Primaire" }))).toBeNull();
  });

  it("arbre à 3 étages : option exigée en Humanités, puis la sous-classe de cette option", () => {
    expect(studentPlacementError(classes, student({ classId: "h4", className: "4ème Humanité" }))?.message).toBe("Choisissez l'option de la 4ème Humanité.");
    expect(studentPlacementError(classes, student({ classId: "h4", className: "4ème Humanité", option: "Coupe et couture" }))?.message)
      .toBe("Choisissez la sous-classe (A) de la 4ème Humanité Coupe et couture.");
    expect(studentPlacementError(classes, student({ classId: "h4", className: "4ème Humanité", option: "Littéraire" }))).toBeNull();
  });

  it("le formulaire affiche le même message", () => {
    expect(validateStudentAcademicSelection(classes as never, { ...scope, classId: "cteb7", className: "7ème CTEB" }, [])).toBe("Choisissez la sous-classe (A ou B) de la 7ème CTEB.");
  });

  it("lettres et changement de classe", () => {
    expect(subclassLetters([{ id: "1", subClassLabel: "A" }, { id: "2", subClassLabel: "B" }, { id: "3", subClassLabel: "C" }])).toBe("A, B ou C");
    expect(placementChanged(undefined, {})).toBe(true);
    expect(placementChanged({ className: "7ème CTEB", phone: "1" } as never, { className: "7ème CTEB", phone: "2" } as never)).toBe(false);
    expect(placementChanged({ className: "7ème CTEB" }, { className: "7ème CTEB", subClassId: "cteb7-a" })).toBe(true);
  });

  it("liste « Élèves à placer » : groupes par classe, élèves actifs de l'année seulement", () => {
    const groups = studentsToPlace(classes, [
      student({ id: "1", classId: "cteb7", className: "7ème CTEB", nom: "B" }),
      student({ id: "2", classId: "cteb7", className: "7ème CTEB", nom: "A" }),
      student({ id: "3", classId: "cteb7", className: "7ème CTEB", subClassId: "cteb7-a" }),
      student({ id: "4", classId: "cteb7", className: "7ème CTEB", status: "ARCHIVED" }),
      student({ id: "5", classId: "h4", className: "4ème Humanité" }),
      student({ id: "6", classId: "cteb7", className: "7ème CTEB", schoolYearId: "old" }),
    ], "s", "y");
    expect(groups.map((group) => [group.label, group.code, group.students.map((item) => item.id)])).toEqual([
      ["4ème Humanité", "missing-option", ["5"]],
      ["7ème CTEB", "missing-subclass", ["2", "1"]],
    ]);
    expect(groups[1].subclasses).toEqual([{ id: "cteb7-a", label: "A" }, { id: "cteb7-b", label: "B" }]);
  });
});
