import { describe, expect, it } from "vitest";
import type { SchoolClassRecord, Student } from "../types";
import { canonicalOperationalClasses, openClassCount } from "./operationalClasses.js";
// @ts-expect-error fichier du serveur sans types
import { computeAdvisorGrades, computeAdvisorOverview } from "../../api/_lib/advisors.js";

// 17/12/2026 (lot A, point 2) : une classe divisée en sous-classes (« 7ème CTEB » → A et B) n'apparaît dans AUCUNE
// liste, même si ses élèves gardent classId = classe mère. On la masque seulement : rien n'est supprimé.
const base = { schoolId: "s", schoolYearId: "y" };
const classe = (id: string, name: string, plus: object = {}) => ({ ...base, id, name, active: true, ...plus }) as unknown as SchoolClassRecord;
const eleve = (id: string, className: string, classId: string, plus: object = {}) => ({ ...base, id, fullName: id, className, classId, status: "ACTIVE", ...plus }) as unknown as Student;
const classes = [
  classe("c7", "7ème CTEB", { section: "CTEB" }),
  classe("c7-A", "7ème CTEB - A", { parentClassId: "c7", subClassLabel: "A", section: "CTEB" }),
  classe("c7-B", "7ème CTEB - B", { parentClassId: "c7", subClassLabel: "B", section: "CTEB" }),
  classe("c8", "8ème CTEB", { section: "CTEB" }),
];
const students = [
  eleve("e1", "7ème CTEB", "c7", { subClassId: "c7-A", section: "CTEB" }),
  eleve("e2", "7ème CTEB", "c7", { subClassId: "c7-B", section: "CTEB" }),
  eleve("e3", "8ème CTEB", "c8", { section: "CTEB" }),
];
const names = (items: { name: string }[]) => items.map((item) => item.name);

describe("Classes divisées : la classe mère est masquée partout", () => {
  it("liste commune (Périodes, Horaires, Affectations, Cotes, Présences, outils des élèves) : sous-classes seulement", () => {
    const list = canonicalOperationalClasses(classes, students, "s", "y");
    expect(names(list)).toEqual(["7ème CTEB - A", "7ème CTEB - B", "8ème CTEB"]);
    expect(names(canonicalOperationalClasses(classes, students, "s", "y", ["CTEB"] as never))).toEqual(["7ème CTEB - A", "7ème CTEB - B", "8ème CTEB"]);
    // Sans élève aussi.
    expect(names(canonicalOperationalClasses(classes, [], "s", "y"))).toEqual(["7ème CTEB - A", "7ème CTEB - B", "8ème CTEB"]);
  });

  it("une classe mère dont les sous-classes sont toutes fermées redevient visible", () => {
    const closed = classes.map((item) => item.subClassLabel ? { ...item, active: false } : item);
    expect(names(canonicalOperationalClasses(closed, [eleve("e3", "8ème CTEB", "c8")], "s", "y"))).toEqual(["7ème CTEB", "8ème CTEB"]);
  });

  it("« Nombre de classes » : 3 classes, aucune sans élèves", () => {
    expect(openClassCount(canonicalOperationalClasses(classes, students, "s", "y"), students)).toEqual({ total: 3, empty: 0 });
  });

  it("Conseillers (serveur) : ni la classe mère dans la liste, ni un bulletin « Cotes (lecture) » pour elle", () => {
    const overview = computeAdvisorOverview({ sections: [], teachers: [], classes, subjects: [], assignments: [], students });
    expect(overview.classes.map((item: { name: string }) => item.name)).toEqual(["7ème CTEB - A", "7ème CTEB - B", "8ème CTEB"]);
    const grades = computeAdvisorGrades({
      sections: [], students, classes,
      subjects: [{ id: "m", ...base, name: "Maths" }],
      assignments: ["c7", "c7-A", "c7-B", "c8"].map((classId) => ({ id: `a-${classId}`, ...base, classId, subjectId: "m", teacherId: "t", active: true })),
      configs: [],
      entries: students.map((student) => ({ ...base, studentId: student.id, classId: student.subClassId ?? student.classId, subjectId: "m", gradingSlot: "period_1", status: "graded", score: 10, maxScoreSnapshot: 20 })),
    });
    expect(grades.classes.map((item: { classId: string }) => item.classId)).not.toContain("c7");
  });
});
