// 11/12/2026 (lot « sections des classes et Conseillers ») : école comme C.S LUMBULA, classes SANS champ `section`.
import { describe, expect, it } from "vitest";
import { classSectionFromName, classSectionOf, sectionInScope } from "../../src/utils/classSection.js";
import { studentDisplayName, teacherDisplayName } from "../../src/utils/personDisplay.js";
import { computeAdvisorOverview, computeAdvisorStudents } from "./advisors.js";
import { computePrefectStaff } from "./prefectStaff.js";
import { joinPersonName, personNameProblem } from "./personName.js";

const base = { schoolId: "s", schoolYearId: "y", active: true };
const classes = [
  { ...base, id: "c1", name: "1ère" },
  { ...base, id: "c2", name: "2ème" },
  { ...base, id: "c7", name: "7ème CTEB - A" },
  { ...base, id: "cl", name: "1ère Littéraire" },
  { ...base, id: "ch", name: "1ère Humanité" },
  { ...base, id: "cc", name: "1ère Coupe et Couture" },
  { ...base, id: "cm", name: "2ème maternelle" },
  { ...base, id: "cp", name: "3ème Primaire" },
];

describe("section d'une classe : jamais « Primaire » par défaut", () => {
  it("déduit la section seulement quand le nom est sans ambiguïté", () => {
    expect(classes.map((item) => [item.name, classSectionOf(item)])).toEqual([
      ["1ère", undefined], ["2ème", undefined], ["7ème CTEB - A", "CTEB"], ["1ère Littéraire", "Secondaire"],
      ["1ère Humanité", "Secondaire"], ["1ère Coupe et Couture", "Secondaire"], ["2ème maternelle", "Maternelle"], ["3ème Primaire", "Primaire"],
    ]);
    expect(classSectionFromName("8ème EB")).toBe("CTEB");
    expect(classSectionFromName("3ème Hôtellerie")).toBe("Secondaire");
    expect(classSectionFromName("Classe A")).toBeUndefined();
  });

  it("le champ `section` enregistré, puis celui de la classe parente, passent avant le nom", () => {
    expect(classSectionOf({ name: "1ère", section: "primaire" })).toBe("Primaire");
    expect(classSectionOf({ name: "1ère A" }, { name: "1ère", section: "Secondaire" })).toBe("Secondaire");
  });

  it("une section inconnue n'est visible que d'un compte de toute l'école", () => {
    expect(sectionInScope([], undefined)).toBe(true);
    expect(sectionInScope(["Primaire"], undefined)).toBe(false);
    expect(sectionInScope(["CTEB", "Secondaire"], "CTEB")).toBe(true);
    expect(sectionInScope(["Primaire"], "Secondaire")).toBe(false);
  });
});

describe("Conseiller pédagogique CTEB + Secondaire (A2, A5)", () => {
  const teachers = [
    { ...base, id: "t1", userId: "u1", status: "active" },
    { ...base, id: "t2", userId: "u2", status: "active" },
    { ...base, id: "t3", userId: "u3", status: "active" },
  ];
  const teacherUsers = [
    { id: "u1", name: "Tamufu Tamufu Raphaël", role: "teacher" },
    { id: "u2", name: "Mamale Jean", role: "teacher" },
    { id: "u3", name: "Kabongo Marie", role: "teacher" },
  ];
  const subjects = [{ ...base, id: "fr", name: "Français" }, { ...base, id: "ma", name: "Mathématiques" }];
  const assignments = [
    { ...base, id: "a1", teacherId: "t1", classId: "cl", subjectId: "fr", weeklyPeriods: 4 },
    { ...base, id: "a2", teacherId: "t1", classId: "c7", subjectId: "ma", weeklyPeriods: 5 },
    { ...base, id: "a3", teacherId: "t2", classId: "cp", subjectId: "fr", weeklyPeriods: 6 },
    { ...base, id: "a4", teacherId: "t3", classId: "c1", subjectId: "ma", weeklyPeriods: 3 },
  ];

  it("compte les cours des classes sans champ section et affiche le nom du compte, répétition comprise", () => {
    const view = computeAdvisorOverview({ sections: ["CTEB", "Secondaire"], teachers, teacherUsers, classes, subjects, assignments });
    expect(view.teachers.map((row) => [row.teacherName, row.courses.length])).toEqual([["Tamufu Tamufu Raphaël", 2]]);
    expect(view.metrics.assignments).toBe(2);
    expect(view.classes.map((item) => item.name).sort()).toEqual(["1ère Coupe et Couture", "1ère Humanité", "1ère Littéraire", "7ème CTEB - A"]);
  });

  it("un compte de toute l'école voit toutes les classes, y compris celles de section inconnue", () => {
    const view = computeAdvisorOverview({ sections: [], teachers, teacherUsers, classes, subjects, assignments });
    expect(view.classes).toHaveLength(classes.length);
    expect(view.teachers).toHaveLength(3);
  });

  it("le nom de l'élève vient de nom, postnom, prenom", () => {
    const students = [{ ...base, id: "e1", nom: "Ilunga", postnom: "Ilunga", prenom: "Grâce", section: "Secondaire", className: "1ère Littéraire" }];
    expect(computeAdvisorStudents({ sections: ["Secondaire"], students })[0].name).toBe("Ilunga Ilunga Grâce");
  });
});

describe("Préfet d'études CTEB + Secondaire : classes sans champ section", () => {
  it("compte les cours de ses sections seulement", () => {
    const view = computePrefectStaff({
      sections: ["CTEB", "Secondaire"], today: "2026-12-11",
      teachers: [{ ...base, id: "t1", userId: "u1", status: "active" }], teacherUsers: [{ id: "u1", name: "Tamufu Tamufu Raphaël" }],
      classes, subjects: [{ ...base, id: "fr", name: "Français" }],
      assignments: [{ ...base, id: "a1", teacherId: "t1", classId: "cl", subjectId: "fr", weeklyPeriods: 4 }, { ...base, id: "a2", teacherId: "t1", classId: "c1", subjectId: "fr", weeklyPeriods: 2 }],
      requests: [],
    });
    const row = view.teachers.find((item: { id: string }) => item.id === "t1");
    expect(row.teacherName).toBe("Tamufu Tamufu Raphaël");
    expect(row.courses).toHaveLength(1);
  });
});

describe("Nom identique au Post-nom (A3, décision de Pacifique)", () => {
  it("n'est ni refusé ni corrigé, et le mot répété reste affiché", () => {
    const parts = { lastName: "Tamufu", middleName: "Tamufu", firstName: "Raphaël" };
    expect(personNameProblem(parts, "M")).toBe("");
    expect(joinPersonName(parts)).toBe("Tamufu Tamufu Raphaël");
    expect(teacherDisplayName({}, { name: "Mamale Mamale Jean" })).toBe("Mamale Mamale Jean");
    expect(studentDisplayName({ nom: "Tamufu", postnom: "Tamufu", prenom: "Raphaël" })).toBe("Tamufu Tamufu Raphaël");
  });
});
