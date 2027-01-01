// Décision de Pacifique (31/12/2026) : la colonne « Archivage » disparaît de la liste des élèves ; tout est dans « Statut ».
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StudentsModule } from "../../modules/students/StudentsModule";
import { emptyStudent } from "../../utils/studentUtils";
import { formatDateAtHour } from "../../utils/roleLabels";
import type { Student } from "../../types";

const eleve = (extra: Partial<Student>) => ({ ...emptyStudent("s", "y"), matricule: "ACD-27-0001", nom: "Fictif", prenom: "Élève", className: "1ère Primaire", ...extra }) as Student;
const parti = { status: "TRANSFERRED", deletedAt: new Date(2026, 11, 30, 14, 9).toISOString() } as Partial<Student>;

function lignes(role: string) {
  const school = { id: "s", name: "École", status: "active", activeSchoolYearId: "y" };
  const year = { id: "y", schoolId: "s", name: "2026-2027", status: "active", startsAt: "2026-09-01", endsAt: "2027-07-01" };
  const user = { id: "u", name: "Test", role, schoolId: "s", status: "active" };
  const students = [eleve({ id: "a", nom: "AAA" }), eleve({ id: "b", nom: "BBB", ...parti, exitReason: "Abandon", exitReasonDetails: "Abandon" }), eleve({ id: "c", nom: "CCC", ...parti })];
  const data = { users: [user], schools: [school], schoolYears: [year], students, parents: [], feeTypes: [], payments: [], expenses: [], messages: [], notifications: [], auditLogs: [], valves: [], disciplineSanctions: [], attendance: [], attendanceSettings: [], biometricTerminals: [] };
  const page = renderToStaticMarkup(createElement(StudentsModule, { user, data, school, year, yearData: { students, parents: [] }, updateData: () => undefined, onOpenStudent: () => undefined, uid: () => "x", formatArchiveDate: (value?: string) => formatDateAtHour(value) } as never));
  const texte = (html: string) => html.replace(/<[^>]+>/g, "").trim();
  const titres = [...page.matchAll(/<th\b[^>]*>(.*?)<\/th>/g)].map((m) => texte(m[1]));
  const rangees = [...page.matchAll(/<tr class="border-t[^>]*>(.*?)<\/tr>/g)].map((m) => [...m[1].matchAll(/<td\b[^>]*>(.*?)<\/td>/g)].map((cell) => texte(cell[1])));
  return { titres, statut: (nom: string) => rangees.find((cells) => cells[1].startsWith(nom))![2], rangees };
}

describe("liste des élèves : une seule colonne « Statut »", () => {
  it.each(["school_admin", "secretary", "study_director"])("%s : actif, archivé avec motif et jour, archivé sans motif", (role) => {
    const { titres, statut, rangees } = lignes(role);
    expect(titres.slice(0, 6)).toEqual(["Matricule", "Nom complet", "Statut", "Sexe", "Classe", "Date de naissance"]);
    expect(titres).not.toContain("Archivage");
    for (const cells of rangees) expect(cells).toHaveLength(titres.length);
    expect(statut("AAA")).toBe("Actif");
    expect(statut("BBB")).toBe("ArchivéAbandon · 30/12/2026");
    expect(statut("CCC")).toBe("ArchivéMotif non renseigné · 30/12/2026");
  });
  it("aucun motif de départ dans les PDF de la liste des élèves", () => {
    for (const file of ["src/utils/studentPdf.ts", "src/modules/coordination/CoordinationStudents.tsx"]) expect(readFileSync(file, "utf8")).not.toMatch(/exitReason/);
  });
});
