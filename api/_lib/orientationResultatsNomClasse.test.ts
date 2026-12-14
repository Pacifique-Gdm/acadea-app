import { describe, expect, it } from "vitest";
import { advisorClassLabel, computeAdvisorResults } from "./orientationAdvisor.js";

// 14/12/2026 : Conseiller d'orientation, Résultats. Le rang est calculé dans l'option ou la sous-classe :
// le nom affiché la montre, sinon on lit deux « 1er » dans « 1ère Humanité ». Données fictives.
const common = { schoolId: "s1", schoolYearId: "y1" };
const parent = { id: "h1", ...common, name: "1ère Humanité", section: "Secondaire" };
const option = (id: string, name: string) => ({ id, ...common, name: "1ère Humanité", option: name, parentClassId: "h1", section: "Secondaire" });
const student = (id: string, subClassId: string, optionName: string) => ({ id, ...common, fullName: id, className: "1ère Humanité", classId: "h1", subClassId, option: optionName, section: "Secondaire", status: "ACTIVE" });
const entry = (studentId: string, score: number) => ({ ...common, studentId, classId: "h1", subjectId: "m", gradingSlot: "period_1", status: "graded", score, maxScoreSnapshot: 20 });

describe("Résultats du Conseiller d'orientation : nom complet de la classe", () => {
  it("option et lettre de sous-classe affichées", () => {
    expect(advisorClassLabel({ name: "1ère Humanité", option: "Sciences" })).toBe("1ère Sciences");
    expect(advisorClassLabel({ name: "1ère Primaire", subClassLabel: "A" })).toBe("1ère Primaire A");
    expect(advisorClassLabel({ name: "6ème A", subClassLabel: "A" })).toBe("6ème A");
    expect(advisorClassLabel({ name: "1ère Humanité", option: "Sciences", subClassLabel: "B" })).toBe("1ère Sciences B");
    expect(advisorClassLabel({ name: "7ème CTEB" })).toBe("7ème CTEB");
  });

  it("deux options : chaque 1er est dans sa propre classe", () => {
    const rows = computeAdvisorResults({
      sections: [], students: [student("s1", "hs", "Sciences"), student("s2", "hs", "Sciences"), student("c1", "hc", "Commerciale et gestion")],
      classes: [parent, option("hs", "Sciences"), option("hc", "Commerciale et gestion")], subjects: [{ id: "m", ...common, name: "Maths" }],
      assignments: [{ id: "a", ...common, classId: "h1", subjectId: "m", teacherId: "t", active: true }], configs: [],
      entries: [entry("s1", 15), entry("s2", 10), entry("c1", 18)],
    }).results.map((row: Record<string, unknown>) => [row.studentId, row.className, row.rank, row.evaluated]);
    expect(rows).toEqual([["c1", "1ère Commerciale et gestion", 1, 1], ["s1", "1ère Sciences", 1, 2], ["s2", "1ère Sciences", 2, 2]]);
  });
});
