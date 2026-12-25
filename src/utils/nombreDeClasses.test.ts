import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { SchoolClassRecord, Student } from "../types";
import { canonicalOperationalClasses, emptyClassesLabel, openClassCount } from "./operationalClasses.js";
// @ts-expect-error fichier du serveur sans types
import { computePrefectDashboard } from "../../api/_lib/prefectDashboard.js";

// 14/12/2026 : « Nombre de classes » veut dire la même chose partout = toutes les classes OUVERTES, avec « dont X sans élèves ».
const base = { schoolId: "s", schoolYearId: "y" };
const classe = (id: string, name: string, plus: object = {}) => ({ ...base, id, name, active: true, ...plus }) as unknown as SchoolClassRecord;
const eleve = (id: string, className: string, classId: string, plus: object = {}) => ({ ...base, id, className, classId, status: "ACTIVE", ...plus }) as unknown as Student;
const classes = [
  classe("m1", "Maternelle 1", { section: "Maternelle" }),
  classe("p1", "1ère Primaire", { section: "Primaire" }),
  classe("p1::a", "1ère Primaire", { parentClassId: "p1", subClassLabel: "A" }),
  classe("p1::b", "1ère Primaire", { parentClassId: "p1", subClassLabel: "B" }),
  classe("p2", "2ème Primaire", { section: "Primaire" }),
  classe("p3", "3ème Primaire", { section: "Primaire", active: false }),
];
const students = [
  eleve("e1", "Maternelle 1", "m1", { section: "Maternelle" }),
  eleve("e2", "1ère Primaire", "p1", { section: "Primaire", subClassId: "p1::a" }),
];
const ecran = (sections?: string[]) => openClassCount(canonicalOperationalClasses(classes, students, "s", "y", sections as never), students);
const prefet = (sections: string[], wholeSchool: boolean) => computePrefectDashboard({
  sections, wholeSchool, today: "2026-12-14", classes, students: wholeSchool ? students : students.filter((item) => sections.includes(item.section as string)),
  attendance: [], subjects: [], assignments: [], configs: [], entries: [], teachers: [], requests: [],
} as never).enrollment;
const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

describe("Nombre de classes : une seule définition", () => {
  it("classes ouvertes : une classe divisée en A et B compte pour 2, une classe fermée ne compte pas", () => {
    // Maternelle 1, 1ère Primaire A, 1ère Primaire B, 2ème Primaire ; B et 2ème Primaire sans élève.
    expect(ecran()).toEqual({ total: 4, empty: 2 });
    expect(openClassCount(canonicalOperationalClasses(classes, [], "s", "y"), [])).toEqual({ total: 4, empty: 4 });
  });

  it("une option divisée compte ses sous-classes", () => {
    const option = [
      classe("h4", "4ème Humanité"),
      classe("h4::litteraire", "4ème Humanité", { parentClassId: "h4", classOptionKey: "h4::litteraire", option: "Littéraire" }),
      classe("h4::litteraire::a", "4ème Humanité - litteraire - A", { parentClassId: "h4", classOptionKey: "h4::litteraire", subClassLabel: "A" }),
      classe("h4::litteraire::b", "4ème Humanité - litteraire - B", { parentClassId: "h4", classOptionKey: "h4::litteraire", subClassLabel: "B" }),
    ];
    expect(openClassCount(canonicalOperationalClasses(option, [], "s", "y"), [])).toEqual({ total: 2, empty: 2 });
  });

  it("l'Accueil du Préfet donne le même nombre que l'Accueil de l'école, pour toute l'école ou ses sections", () => {
    expect(prefet(["Maternelle", "Primaire", "CTEB", "Secondaire"], true)).toEqual({ students: 2, classes: 4, emptyClasses: 2 });
    expect(prefet(["Primaire"], false)).toEqual({ students: 1, classes: 3, emptyClasses: 2 });
    expect(ecran(["Primaire"])).toEqual({ total: 3, empty: 2 });
    expect(prefet(["Maternelle"], false)).toEqual({ students: 1, classes: 1 });
  });

  // 25/12/2026 (demande de Pacifique) : la note n'est plus sous les cartes de l'Accueil ; le PDF la garde.
  it("« dont X sans élèves » seulement s'il y en a, au PDF ; jamais sous les cartes de l'Accueil", () => {
    expect(emptyClassesLabel(3)).toBe("dont 3 sans élèves");
    expect(emptyClassesLabel(0)).toBe("");
    expect(source("modules/dashboard/Dashboard.tsx")).not.toContain("emptyClassesLabel(");
    expect(source("modules/dashboard/Dashboard.tsx")).toContain("emptyClasses: openClasses.empty");
    expect(source("utils/dashboardPdf.ts")).toContain("`Nombre de classes (${emptyClassesLabel(emptyClasses)})`");
  });

  it("Coordination : le chiffre vient des élèves, l'écran et le PDF le disent", () => {
    expect(source("modules/coordination/CoordinationDashboard.tsx")).toContain('detail: "classes avec élèves"');
    expect(source("modules/coordination/coordinationDashboardPdf.ts")).toContain('"Nombre de classes (classes avec élèves)"');
  });
});
