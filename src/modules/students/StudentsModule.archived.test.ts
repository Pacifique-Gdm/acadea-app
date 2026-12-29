import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { StudentsModule } from "./StudentsModule";
import { emptyStudent } from "../../utils/studentUtils";
import type { AppData, AppUser, School, SchoolYear } from "../../types";

describe.each([false, true])("élèves de l'année sélectionnée — coordination=%s", (coordinated) => {
  it.each(["school_admin", "secretary"] as const)("conserve la lecture et interdit les mutations du rôle %s dans l'archive", (role) => {
    const school: School = { id: "s", name: "École test", address: "", email: "", phone: "", activeSchoolYearId: "active", status: "active", subscriptionPlan: "Starter", subscriptionAmount: 0, ...(coordinated ? { activeCoordinationId: "coord" } : {}) };
    const user: AppUser = { id: role, name: "Test", email: "test@example.invalid", role, schoolId: school.id, status: "active" };
    const active: SchoolYear = { id: "active", schoolId: school.id, name: "2027-2028", status: "active", startsAt: "2027-09-01", endsAt: "2028-07-01" };
    const archived: SchoolYear = { ...active, id: "archived", name: "2026-2027", status: "archived" };
    const data: AppData = { users: [user], schools: [school], schoolYears: [active, archived],
      students: [active, archived].map((year) => ({ ...emptyStudent(school.id, year.id), id: `student-${year.id}`, nom: `NOM-${year.id}`, prenom: "Élève", matricule: `MAT-${year.id}`, birthDate: "2012-09-25", phone: "0999000000" })),
      parents: [], feeTypes: [], payments: [], expenses: [], messages: [], notifications: [], auditLogs: [], valves: [], disciplineSanctions: [], attendance: [], attendanceSettings: [], biometricTerminals: [] };
    // Explicit Secretary capabilities must not override the archived-year lock.
    const capabilities = { canCreate: true, canEdit: true, canArchive: true, canReactivate: true, canCreateParent: true, canManageOptions: true };
    for (const year of [active, archived, active, archived]) {
      const markup = renderToStaticMarkup(createElement(StudentsModule, { user, data, school, year,
        yearData: { students: data.students.filter((student) => student.schoolYearId === year.id), parents: [] },
        updateData: vi.fn(), onOpenStudent: vi.fn(), uid: () => "unused", formatArchiveDate: () => "", capabilities }));
      expect(markup).toContain(`NOM-${year.id}`);
      expect(markup).not.toContain(`NOM-${year.id === "active" ? "archived" : "active"}`);
      // Bouton PDF : nom lu « PDF », icône seule, téléphone compris (Pacifique, 29/12/2026) ; toujours là dans l'archive.
      // 29/12/2026, accord de Pacifique « Oui, adapte-les » : seule la façon de reconnaître le bouton « PDF » change.
      expect(markup).toContain('title="PDF" aria-label="PDF"');
      expect(markup).toMatch(/aria-label="PDF"[^>]*><svg[^]*?<\/svg> <\/button>/); // aucun mot, même caché
      expect(markup).toContain("Date de naissance");
      expect(markup).not.toContain('<th class="px-3 py-3">Téléphone</th>');
      expect(markup).toContain("25/09/2012");
      expect(markup).not.toContain("0999000000");
      if (year.status === "archived") {
        expect(markup).not.toContain("Inscrire un élève");
        expect(markup).not.toContain('title="Modifier"');
        expect(markup).not.toContain('title="Archiver"');
      } else expect(markup).toContain("Inscrire un élève");
    }
  });
});
