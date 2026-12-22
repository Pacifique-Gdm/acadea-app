// Bouton « Ajouter » de l'écran Élèves (22/12/2026, demande de Pacifique) : seulement pour l'Administrateur et le
// Secrétaire. La caissière ne le reçoit JAMAIS ; son propre « Inscrire un élève » (écran Contrôle) ne change pas.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { StudentsModule } from "./StudentsModule";
import { emptyStudent } from "../../utils/studentUtils";
import type { AppData, AppUser, School, SchoolYear } from "../../types";

const school: School = { id: "s", name: "École test", address: "", email: "", phone: "", activeSchoolYearId: "active", status: "active", subscriptionPlan: "Starter", subscriptionAmount: 0 };
const year: SchoolYear = { id: "active", schoolId: school.id, name: "2026-2027", status: "active", startsAt: "2026-09-01", endsAt: "2027-07-01" };
const secretaryCapabilities = { canCreate: true, canEdit: true, canArchive: false, canReactivate: false, canCreateParent: true, canManageOptions: true };

function render(role: AppUser["role"], capabilities?: typeof secretaryCapabilities) {
  const user: AppUser = { id: role, name: "Test", email: "test@example.invalid", role, schoolId: school.id, status: "active" };
  const students = [{ ...emptyStudent(school.id, year.id), id: "e1", nom: "NOM", prenom: "Élève", matricule: "MAT-1", birthDate: "2012-09-25" }];
  const data: AppData = { users: [user], schools: [school], schoolYears: [year], students, parents: [], feeTypes: [], payments: [], expenses: [], messages: [], notifications: [], auditLogs: [], valves: [], disciplineSanctions: [], attendance: [], attendanceSettings: [], biometricTerminals: [] };
  return renderToStaticMarkup(createElement(StudentsModule, { user, data, school, year, yearData: { students, parents: [] },
    updateData: vi.fn(), onOpenStudent: vi.fn(), uid: () => "unused", formatArchiveDate: () => "", ...(capabilities ? { capabilities } : {}) }));
}

describe("bouton « Ajouter » : qui le reçoit", () => {
  it("l'Administrateur (droits par défaut) et le Secrétaire (droits donnés par App.tsx) le reçoivent, liste fermée", () => {
    for (const markup of [render("school_admin"), render("secretary", secretaryCapabilities)]) {
      expect(markup).toContain("data-ajouter");
      expect(markup).toMatch(/aria-haspopup="menu" aria-expanded="false"/);
      expect(markup).toContain("> Ajouter <");
      // Liste dans la page mais cachée tant qu'elle n'est pas ouverte.
      expect(markup).toMatch(/<div[^>]*role="menu"[^>]*hidden=""/);
      expect(markup).toContain('aria-label="Inscrire un élève"');
      expect(markup).toContain('aria-label="Importer les élèves"');
      expect(markup).toContain("data-avec-ajouter");
    }
  });

  it("la caissière ne reçoit JAMAIS « Ajouter » (ni inscription, ni import) dans l'écran Élèves", () => {
    for (const role of ["cashier", "discipline_director", "study_director", "teacher", "pedagogical_advisor"] as AppUser["role"][]) {
      const markup = render(role);
      expect(markup, role).not.toContain("data-ajouter");
      expect(markup, role).not.toContain("> Ajouter <");
      expect(markup, role).not.toContain("Inscrire un élève");
      expect(markup, role).not.toContain("Importer les élèves");
      expect(markup, role).not.toContain("data-avec-ajouter");
    }
  });

  it("l'écran Contrôle de la caissière garde son propre « Inscrire un élève », sans le bouton « Ajouter »", () => {
    const control = readFileSync("src/modules/control/ControlModule.tsx", "utf8");
    expect(control).not.toContain("AddStudentMenu");
    expect(control).not.toContain("data-ajouter");
    expect(control).toContain("const paymentStudentRecordRights = cashierStudentRecordCapabilities(user, year);");
    expect(control).toMatch(/\{paymentStudentRecordRights\.canCreate && <button type="button" onClick=\{\(\) => setPaymentStudentRecord\(\{ mode: "create" \}\)\}/);
  });

  it("la liste se ferme par Échap ou par un clic à côté, et se parcourt au clavier", () => {
    const menu = readFileSync("src/modules/students/AddStudentMenu.tsx", "utf8");
    expect(menu).toContain('if (event.key !== "Escape") return;');
    expect(menu).toContain('document.addEventListener("pointerdown", closeOutside);');
    for (const key of ["ArrowDown", "ArrowUp", "Home", "End", "Tab"]) expect(menu).toContain(`event.key === "${key}"`);
    expect(menu).toContain("trigger.current?.focus();");
  });
});
