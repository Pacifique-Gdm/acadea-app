// 07/12/2026 (décision de Pacifique) : « Totaux = tous les élèves actifs, même sans sexe renseigné ».
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import type { School, SchoolYear, Student } from "../../types";
import { clearPersistentMemo } from "../../hooks/usePersistentMemo";
import { buildCoordinationDashboardStats } from "../../utils/coordinationDashboardStats";
import { dashboardPdfClassTable } from "../../utils/dashboardPdf";
import { Dashboard } from "./Dashboard";

const school: School = { id: "school", name: "École fictive", address: "", phone: "", email: "", currency: "USD", activeSchoolYearId: "year", status: "active", subscriptionPlan: "Standard", subscriptionAmount: 0 };
const year: SchoolYear = { id: "year", schoolId: "school", name: "2026-2027", startsAt: "2026-09-01", endsAt: "2027-07-01", status: "active" };
const pupil = (id: string, sexe: string | undefined, className: string, extra: Partial<Student> = {}) =>
  ({ id, schoolId: "school", schoolYearId: "year", matricule: id, nom: "Nom", postnom: "", prenom: id, sexe, birthDate: "2015-01-01", address: "", phone: "", className, status: "ACTIVE", ...extra }) as Student;
// 6 élèves actifs (2 filles, 2 garçons, 2 sans sexe renseigné) et 1 élève parti, qui ne compte nulle part.
const students = [
  pupil("a", "F", "1ère Primaire"), pupil("b", "M", "1ère Primaire"), pupil("c", undefined, "1ère Primaire"),
  pupil("d", "F", "2ème Primaire"), pupil("e", "M", "2ème Primaire"), pupil("f", "", "2ème Primaire"),
  pupil("parti", "F", "1ère Primaire", { status: "TRANSFERRED" }),
];

/** Lignes du tableau : [classe, filles, garçons, total]. */
const rowsOf = (html: string) => [...html.matchAll(/<tr[^>]*>(.*?)<\/tr>/gs)]
  .map((row) => [...row[1].matchAll(/<td[^>]*>(.*?)<\/td>/gs)].map((cell) => cell[1].replace(/<[^>]+>/g, "").trim()))
  .filter((cells) => cells.length === 4);
const expectTotals = (rows: string[][]) => {
  const classes = rows.slice(0, -1);
  expect(classes).toEqual([["1ère Primaire", "1", "1", "3"], ["2ème Primaire", "1", "1", "3"]]);
  expect(rows.at(-1)).toEqual(["Totaux", "2", "2", "6"]);
  expect(classes.reduce((sum, row) => sum + Number(row[3]), 0)).toBe(Number(rows.at(-1)![3]));
};

describe("« Élèves par classe » : la ligne Totaux compte tous les élèves actifs", () => {
  beforeEach(() => clearPersistentMemo());

  it("écran de l'école : Totaux = somme des classes = élèves actifs ; filles et garçons restent les nombres connus", () => {
    const html = renderToStaticMarkup(createElement(Dashboard, { school, year, data: { students, feeTypes: [], payments: [], expenses: [], cashInflows: [], parents: [], users: [] } }));
    const table = html.slice(html.lastIndexOf("<table"));
    expect(table).toContain("Totaux");
    expectTotals(rowsOf(table));
  }, 60_000); // premier affichage lent sur un PC chargé

  it("Coordination, écran et PDF : même règle, élève parti non compté", () => {
    const stats = buildCoordinationDashboardStats([school], { schoolYears: [year], students, feeTypes: [], payments: [], expenses: [], cashInflows: [], personnel: [] } as unknown as Parameters<typeof buildCoordinationDashboardStats>[1]);
    expect(stats).toMatchObject({ totalStudents: 6, totalGirls: 2, totalBoys: 2 });
    expect(stats.classRows.reduce((sum, row) => sum + row.total, 0)).toBe(stats.totalStudents);
    expectTotals(rowsOf(dashboardPdfClassTable(stats.classRows, { girls: stats.totalGirls, boys: stats.totalBoys, students: stats.totalStudents })));
  });
});
