// « Importer les élèves » dans le Menu (23/12/2026, accord de Pacifique) : famille « Personnes », juste après « Élèves à
// placer », pour l'Administrateur et le Secrétaire seulement. L'écran Élèves garde « Inscrire un élève » seul.
// La caissière reste EXACTEMENT comme avant : pas d'import, et son propre « Inscrire un élève » (écran Contrôle) ne change pas.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { StudentsModule } from "../../modules/students/StudentsModule";
import { emptyStudent } from "../../utils/studentUtils";
import { IMPORT_STUDENTS_TITLE } from "./importStudentsLabels";
import type { AppData, AppUser, School, SchoolYear } from "../../types";

const school: School = { id: "s", name: "École test", address: "", email: "", phone: "", activeSchoolYearId: "active", status: "active", subscriptionPlan: "Starter", subscriptionAmount: 0 };
const year: SchoolYear = { id: "active", schoolId: school.id, name: "2026-2027", status: "active", startsAt: "2026-09-01", endsAt: "2027-07-01" };
const secretaryCapabilities = { canCreate: true, canEdit: true, canArchive: false, canReactivate: false, canCreateParent: true, canManageOptions: true };
const app = readFileSync("src/App.tsx", "utf8");
const adminMenu = readFileSync("src/modules/menu/MenuModule.tsx", "utf8");
const secretaryMenu = readFileSync("src/modules/secretary/SecretaryMenuModule.tsx", "utf8");

function render(role: AppUser["role"], capabilities?: typeof secretaryCapabilities) {
  const user: AppUser = { id: role, name: "Test", email: "test@example.invalid", role, schoolId: school.id, status: "active" };
  const students = [{ ...emptyStudent(school.id, year.id), id: "e1", nom: "NOM", prenom: "Élève", matricule: "MAT-1", birthDate: "2012-09-25" }];
  const data: AppData = { users: [user], schools: [school], schoolYears: [year], students, parents: [], feeTypes: [], payments: [], expenses: [], messages: [], notifications: [], auditLogs: [], valves: [], disciplineSanctions: [], attendance: [], attendanceSettings: [], biometricTerminals: [] };
  return renderToStaticMarkup(createElement(StudentsModule, { user, data, school, year, yearData: { students, parents: [] },
    updateData: vi.fn(), onOpenStudent: vi.fn(), uid: () => "unused", formatArchiveDate: () => "", ...(capabilities ? { capabilities } : {}) }));
}

/** Clés des outils de la famille « Personnes », dans l'ordre du fichier. */
function personnesKeys(source: string) {
  const start = source.indexOf('{ id: "personnes"');
  const end = source.indexOf('{ id: "argent"', start);
  return [...source.slice(start, end).matchAll(/key: "([^"]+)"/g)].map((match) => match[1]);
}

describe("écran Élèves : « Inscrire un élève » seul", () => {
  it("l'Administrateur et le Secrétaire gardent « Inscrire un élève », sans « Importer les élèves »", () => {
    for (const markup of [render("school_admin"), render("secretary", secretaryCapabilities)]) {
      expect(markup).toContain("data-inscrire");
      expect(markup).toContain('aria-label="Inscrire un élève"');
      expect(markup).not.toContain("Importer les élèves");
      expect(markup).not.toContain("data-ajouter");
    }
  });

  it("les autres rôles (caissière comprise) n'ont ni inscription ni import sur l'écran Élèves", () => {
    for (const role of ["cashier", "discipline_director", "study_director", "teacher", "pedagogical_advisor"] as AppUser["role"][]) {
      const markup = render(role);
      expect(markup, role).not.toContain("Inscrire un élève");
      expect(markup, role).not.toContain("Importer les élèves");
    }
  });
});

describe("Menu : « Importer les élèves » dans « Personnes », juste après « Élèves à placer »", () => {
  it("libellé inchangé", () => {
    expect(IMPORT_STUDENTS_TITLE).toBe("Importer les élèves");
  });

  it("Administrateur et Secrétaire : 2e outil de « Personnes », juste après « Élèves à placer »", () => {
    for (const source of [adminMenu, secretaryMenu]) {
      const keys = personnesKeys(source);
      expect(keys.slice(0, 2)).toEqual(["studentsToPlace", "studentsImport"]);
      expect(source).toContain('...(studentsImportTool ? [{ key: "studentsImport", title: IMPORT_STUDENTS_TITLE');
    }
  });

  it("branché dans App.tsx seulement pour l'Administrateur et le Secrétaire, mêmes conditions que « Élèves à placer »", () => {
    const uses = [...app.matchAll(/studentsImportTool=\{([^?]+)\?/g)].map((match) => match[1].trim());
    expect(uses).toEqual(["studentsToPlace.enabled", 'studentsToPlace.enabled && user.role === "school_admin"']);
    // Secrétaire : dans SecretaryMenuModule ; Administrateur : à côté de son studentsToPlaceTool réservé à school_admin.
    expect(app).toMatch(/<SecretaryMenuModule [^\n]*studentsImportTool=\{studentsToPlace\.enabled \?/);
    expect(app).toContain('user.role === "school_admin" || user.role === "secretary") && user.schoolId === school.id');
  });

  it("le tiroir d'import (et l'outil Excel) n'est chargé qu'au clic", () => {
    const entry = readFileSync("src/components/students/ImportStudentsEntry.tsx", "utf8");
    expect(entry).toContain('lazy(() => import("./ImportStudentsDrawer")');
    expect(entry).toContain('if (!placement.enabled || year.status !== "active") return null;');
    expect(adminMenu).not.toContain("ImportStudentsEntry");
    expect(adminMenu).not.toContain("ImportStudentsDrawer");
  });
});

describe("caissière : EXACTEMENT comme avant", () => {
  it("son Menu n'a pas « Importer les élèves »", () => {
    const start = adminMenu.indexOf("<RoleMenuFamilies role={user.role}");
    const cashierMenu = adminMenu.slice(start, adminMenu.indexOf("</RoleMenuFamilies>", start));
    expect(cashierMenu).not.toContain("studentsImport");
    expect(cashierMenu).not.toContain("IMPORT_STUDENTS");
  });

  it("l'écran Contrôle garde son propre « Inscrire un élève », sans import", () => {
    const control = readFileSync("src/modules/control/ControlModule.tsx", "utf8");
    expect(control).not.toContain("Importer les élèves");
    expect(control).not.toContain("ImportStudents");
    expect(control).toContain("const paymentStudentRecordRights = cashierStudentRecordCapabilities(user, year);");
    expect(control).toMatch(/\{paymentStudentRecordRights\.canCreate && <button type="button" onClick=\{\(\) => setPaymentStudentRecord\(\{ mode: "create" \}\)\}/);
  });
});
