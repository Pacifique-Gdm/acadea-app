import { describe, expect, it } from "vitest";
import { computeAdvisorResults } from "./orientationAdvisor.js";

// Conseiller d'orientation, Résultats : un élève de sous-classe n'est affiché qu'une fois. Données fictives.
const common = { schoolId: "s1", schoolYearId: "y1" };
const student = (id: string, subClassId?: string) => ({ id, ...common, fullName: id, className: "6ème", classId: "c6", section: "Secondaire", status: "ACTIVE", ...(subClassId ? { subClassId } : {}) });
const parent = { id: "c6", ...common, name: "6ème", section: "Secondaire" };
const division = (label: string) => ({ id: `c6${label}`, ...common, name: `6ème ${label}`, parentClassId: "c6", subClassLabel: label, section: "Secondaire" });
const entry = (studentId: string, score: number) => ({ ...common, studentId, classId: "c6", subjectId: "m", gradingSlot: "period_1", status: "graded", score, maxScoreSnapshot: 20 });
const results = (over = {}) => computeAdvisorResults({
  sections: [], students: [student("a1", "c6A"), student("a2", "c6A"), student("b1", "c6B"), student("seul")],
  classes: [parent, division("A"), division("B")], subjects: [{ id: "m", ...common, name: "Maths" }],
  assignments: [{ id: "a", ...common, classId: "c6", subjectId: "m", teacherId: "t", active: true }], configs: [],
  entries: [entry("a1", 15), entry("a2", 10), entry("b1", 18), entry("seul", 12)], ...over,
}).results.map((row: Record<string, unknown>) => [row.studentId, row.className, row.percentage, row.rank, row.evaluated]);

describe("résultats du Conseiller d'orientation : sous-classes", () => {
  it("chaque élève une seule fois, dans sa sous-classe ; personne ne disparaît", () => {
    expect(results()).toEqual([["seul", "6ème", 60, 3, 4], ["a1", "6ème A", 75, 1, 2], ["a2", "6ème A", 50, 2, 2], ["b1", "6ème B", 90, 1, 1]]);
  });
  it("même résultat quel que soit l'ordre des classes", () => {
    expect(results({ classes: [division("B"), division("A"), parent] })).toEqual(results());
  });
  it("sous-classe fermée : l'élève reste affiché dans la classe entière", () => {
    expect(results({ classes: [parent, { ...division("A"), active: false }, division("B")] }).map(([id, name]) => [id, name]))
      .toEqual([["a1", "6ème"], ["a2", "6ème"], ["seul", "6ème"], ["b1", "6ème B"]]);
  });
  it("les sections du Conseiller restent respectées", () => {
    expect(results({ sections: ["Primaire"] })).toEqual([]);
    expect(results({ sections: ["Secondaire"] })).toEqual(results());
  });
});
