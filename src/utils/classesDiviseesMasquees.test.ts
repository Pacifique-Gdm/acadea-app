import { describe, expect, it } from "vitest";
import type { SchoolClassRecord, Student } from "../types";
import { canonicalOperationalClasses, openClassCount, studentBelongsToOperationalClass } from "./operationalClasses.js";
// @ts-expect-error fichier du serveur sans types
import { computeAdvisorGrades, computeAdvisorOverview } from "../../api/_lib/advisors.js";
import { calculateConsolidatedReport } from "../../api/_lib/consolidatedGrading.js";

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

// Demande de la session mère (17/12/2026) : masquer la classe mère ne fait disparaître AUCUN élève. Les élèves de
// « 7ème CTEB A » et « B » gardent classId = classe mère ; chacun reste dans sa sous-classe visible, même total.
describe("Classes divisées : aucun élève ne disparaît", () => {
  const pupils = [
    ...["a1", "a2", "a3"].map((id) => eleve(id, "7ème CTEB", "c7", { subClassId: "c7-A", section: "CTEB" })),
    ...["b1", "b2"].map((id) => eleve(id, "7ème CTEB", "c7", { subClassId: "c7-B", section: "CTEB" })),
    eleve("h1", "8ème CTEB", "c8", { section: "CTEB" }),
  ];
  const visible = canonicalOperationalClasses(classes, pupils, "s", "y");
  const expected = { "c7-A": ["a1", "a2", "a3"], "c7-B": ["b1", "b2"], c8: ["h1"] };
  const study = {
    subjects: [{ id: "m", ...base, name: "Maths" }],
    // Cours donnés à la classe mère (ancienne affectation) ET aux sous-classes.
    assignments: ["c7", "c7-A", "c7-B", "c8"].map((classId) => ({ id: `a-${classId}`, ...base, classId, subjectId: "m", teacherId: "t", active: true })),
    configs: [],
    entries: pupils.map((pupil) => ({ ...base, studentId: pupil.id, classId: pupil.subClassId ?? pupil.classId, subjectId: "m", gradingSlot: "period_1", status: "graded", score: 10, maxScoreSnapshot: 20 })),
  };
  const ids = (items: { id: string }[]) => items.map((item) => item.id).sort();

  it("la classe mère est bien masquée, les sous-classes A et B sont visibles", () => {
    expect(visible.map((item) => item.id).sort()).toEqual(["c7-A", "c7-B", "c8"]);
  });

  it("Présences : même regroupement que l'écran (premier groupe qui accepte l'élève), même total, A et B", () => {
    const assigned = new Set<string>();
    const groups = Object.fromEntries(visible.map((item) => {
      const members = pupils.filter((pupil) => !assigned.has(pupil.id) && studentBelongsToOperationalClass(pupil, item));
      members.forEach((pupil) => assigned.add(pupil.id));
      return [item.id, ids(members)];
    }));
    expect(groups).toEqual(expected);
    expect(assigned.size).toBe(pupils.length);
  });

  it("outils Élèves : chaque élève appartient à exactement une classe visible", () => {
    for (const pupil of pupils) expect(visible.filter((item) => studentBelongsToOperationalClass(pupil, item))).toHaveLength(1);
    const perClass = Object.fromEntries(visible.map((item) => [item.id, ids(pupils.filter((pupil) => studentBelongsToOperationalClass(pupil, item)))]));
    expect(perClass).toEqual(expected);
  });

  it("Cotes (fiche consolidée) : chaque sous-classe garde ses élèves, même total", () => {
    const perClass = Object.fromEntries(visible.map((item) => [item.id,
      (calculateConsolidatedReport({ classId: item.id, students: pupils, classes, ...study } as never).students as { student: { id: string } }[]).map((row) => row.student.id).sort()]));
    expect(perClass).toEqual(expected);
  });

  it("Cotes (lecture) des Conseillers : A et B avec leurs élèves, même total, pas de classe mère", () => {
    const grades = computeAdvisorGrades({ sections: [], students: pupils, classes, ...study });
    const perClass = Object.fromEntries(grades.classes.map((item: { classId: string; students: number }) => [item.classId, item.students]));
    expect(perClass).toEqual({ "c7-A": 3, "c7-B": 2, c8: 1 });
    expect(Object.values(perClass).reduce((sum: number, count) => sum + (count as number), 0)).toBe(pupils.length);
  });
});

// Demande de la session mère (17/12/2026), même règle que `api/_lib/orientationResultatsSansDoublon.test.ts` :
// la classe mère reste visible tant qu'au moins un élève n'a pas de sous-classe OUVERTE ; sinon elle est masquée.
describe("Classes divisées : la classe mère reste pour les élèves sans sous-classe ouverte", () => {
  const seul = eleve("seul", "7ème CTEB", "c7", { section: "CTEB" });
  const inA = ["a1", "a2"].map((id) => eleve(id, "7ème CTEB", "c7", { subClassId: "c7-A", section: "CTEB" }));
  const inB = eleve("b1", "7ème CTEB", "c7", { subClassId: "c7-B", section: "CTEB" });
  const closedA = classes.map((item) => item.id === "c7-A" ? { ...item, active: false } : item);
  const listed = (records: SchoolClassRecord[], pupils: Student[]) => canonicalOperationalClasses(records, pupils, "s", "y").map((item) => item.id).sort();
  const members = (records: SchoolClassRecord[], pupils: Student[]) => {
    const visible = canonicalOperationalClasses(records, pupils, "s", "y");
    return Object.fromEntries(visible.map((item) => [item.id, pupils.filter((pupil) => studentBelongsToOperationalClass(pupil, item)).map((pupil) => pupil.id).sort()]));
  };

  it("élève sans sous-classe : la classe entière reste, avec lui ; A et B gardent les leurs", () => {
    const pupils = [...inA, inB, seul];
    expect(listed(classes, pupils)).toEqual(["c7", "c7-A", "c7-B", "c8"]);
    expect(members(classes, pupils)).toEqual({ c7: ["seul"], "c7-A": ["a1", "a2"], "c7-B": ["b1"], c8: [] });
  });

  it("sous-classe A fermée : la classe entière reste visible pour a1 et a2", () => {
    expect(listed(closedA, [...inA, inB])).toEqual(["c7", "c7-B", "c8"]);
  });

  it("élève sorti (non actif) sans sous-classe : il ne fait pas revenir la classe entière", () => {
    expect(listed(classes, [...inA, inB, { ...seul, status: "TRANSFERRED" } as Student])).toEqual(["c7-A", "c7-B", "c8"]);
  });

  it("Conseillers (serveur) : même règle pour la liste des classes", () => {
    const overview = (records: SchoolClassRecord[], pupils: Student[]) => computeAdvisorOverview({ sections: [], teachers: [], classes: records, subjects: [], assignments: [], students: pupils })
      .classes.map((item: { id: string }) => item.id).sort();
    expect(overview(classes, [...inA, inB, seul])).toEqual(["c7", "c7-A", "c7-B", "c8"]);
    expect(overview(classes, [...inA, inB])).toEqual(["c7-A", "c7-B", "c8"]);
    expect(overview(closedA, [...inA, inB])).toEqual(["c7", "c7-B", "c8"]);
  });
});
