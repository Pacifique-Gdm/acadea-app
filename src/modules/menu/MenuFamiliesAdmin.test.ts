import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { MenuModule } from "./MenuModule";
import { StaffChildrenEntry } from "../../components/personnel/StaffChildrenContent";
import type { AppData, AppUser, School, SchoolYear } from "../../types";

function renderMenu(role: AppUser["role"]) {
  const year: SchoolYear = { id: "year-a", schoolId: "school-a", name: "2026-2027", startsAt: "2026-09-01", endsAt: "2027-07-01", status: "active" };
  const school: School = { id: "school-a", name: "École de test", address: "", email: "", phone: "", activeSchoolYearId: year.id, status: "active", subscriptionPlan: "Starter", subscriptionAmount: 0 };
  const user: AppUser = { id: "user-a", name: "Marie KABILA", email: "marie@example.invalid", role, schoolId: school.id, status: "active" };
  const data = { users: [user], schools: [school], schoolYears: [year], students: [], parents: [], feeTypes: [], payments: [], expenses: [], messages: [], notifications: [], auditLogs: [], valves: [], disciplineSanctions: [], attendance: [], attendanceSettings: [], biometricTerminals: [] } as unknown as AppData;
  return renderToStaticMarkup(createElement(MenuModule, {
    user, data, school, years: [year], selectedYear: year, yearData: data,
    onYearChange: vi.fn(), updateData: vi.fn(), onLogout: vi.fn(), valvesUploadsEnabled: true,
    onCreateParentFromDirectory: vi.fn(), onEditParentFromDirectory: vi.fn(), createId: () => "test-id",
    nextSchoolYearDefaults: () => ({ name: "2027-2028", startsAt: "", endsAt: "" }), schoolEducationLevelChoices: [],
    feeTargetHasOption: () => false, formatFeeTargetLabel: () => "Classe test", renderFinancialReport: () => null,
    renderActivityHistory: () => null, maxValveDocumentBytes: 1000, onOpenBiometrics: vi.fn(),
    renderStaffChildren: () => role === "school_admin" ? createElement(StaffChildrenEntry, { school, menu: "admin" }) : null,
  }));
}

const familyOrder = ["École et organisation", "Personnes", "Argent", "Pédagogie", "Communication et suivi", "Mon espace"];
const toolsByFamily: Record<string, string[]> = {
  ecole: ["Horaire publié", "Empreintes et Cartes", "Année scolaire", "Passage d&#x27;année", "Paramètres école"],
  // 19/12/2026 (lot 2 présence, maquette P3 validée par Pacifique) : « Fiche de présence » ajoutée après « Personnels ».
  // 25/12/2026 (maquette acceptée par Pacifique) : « Horaires du personnel » ajouté après la fiche.
  // 25/12/2026 (maquette acceptée par Pacifique) : « Vacances et congés » ajouté après « Horaires du personnel ».
  // 29/12/2026 (maquette acceptée par Pacifique) : « Réunions » ajouté après « Vacances et congés ».
  // 30/12/2026 (maquette acceptée par Pacifique) : « Absences justifiées » ajouté après « Vacances et congés ».
  personnes: ["Personnels", "Fiche de présence", "Horaires du personnel", "Vacances et congés", "Absences justifiées", "Réunions", "Parents / Tuteurs", "Fiches médicales"],
  argent: ["Cas sociaux et prises en charge", "Rapport financier", "Types de frais", "Répartition des frais"],
  pedagogie: ["Fiches de visite", "Notes de suivi (orientation)", "Bibliothèque"],
  communication: ["Valves", "Historique"],
  moi: ["Salaire / Prime", "Enfants", "Apparence", "Changer mon mot de passe"],
};

describe("Menu de l'Administrateur rangé par familles (9/12/2026)", () => {
  const markup = renderMenu("school_admin");
  it("montre la recherche et « 26 outils dans 6 familles »", () => {
    expect(markup).toContain('placeholder="Rechercher un outil…"');
    expect(markup).toContain("26 outils dans 6 familles");
  });
  it("range les 6 familles dans l'ordre, fermées au départ", () => {
    const positions = familyOrder.map((title) => markup.indexOf(`>${title}</span>`));
    expect(positions.every((position) => position > 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(markup.match(/aria-expanded="false"/g)?.length).toBeGreaterThanOrEqual(6);
    expect(markup).not.toContain('aria-expanded="true"');
  });
  it("met chaque outil dans sa famille, dans l'ordre, sans en perdre", () => {
    for (const [family, titles] of Object.entries(toolsByFamily)) {
      const start = markup.indexOf(`data-menu-family="${family}"`);
      const end = markup.indexOf("</section>", start);
      const section = markup.slice(start, end);
      const positions = titles.map((title) => section.indexOf(title));
      expect(positions.every((position) => position > 0), family).toBe(true);
      expect([...positions].sort((a, b) => a - b), family).toEqual(positions);
      expect(section, family).toContain(`${titles.length} outil${titles.length > 1 ? "s" : ""}`);
    }
  });
  it("garde Déconnexion en bas", () => {
    expect(markup.lastIndexOf("Apparence")).toBeLessThan(markup.lastIndexOf("Déconnexion"));
  });
  it("le Caissier a aussi son Menu en familles (14/12/2026)", () => {
    const cashier = renderMenu("cashier");
    expect(cashier).toContain("data-menu-families");
    expect(cashier).toContain("Changer mon mot de passe");
  });
  it("le badge de recherche dit « 2 sur 4 », pas « 2 / 4 »", () => {
    const source = readFileSync(new URL("../../components/ui/MenuFamilies.tsx", import.meta.url), "utf8");
    expect(source).toContain("`${matches.length} sur ${family.tools.length}`");
    expect(source).not.toMatch(/matches\.length\} \/ /);
  });
});
