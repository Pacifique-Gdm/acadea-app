import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const platform = readFileSync(new URL("./PlatformModule.tsx", import.meta.url), "utf8");
const loader = readFileSync(new URL("../../services/superAdminData.ts", import.meta.url), "utf8");

describe("détail école Super Administrateur", () => {
  it("expose un seul sélecteur d'année et recharge les données annuelles", () => {
    expect(platform).toContain('aria-label="Année scolaire consultée"');
    expect(platform).toContain("changeDrawerYear");
    // Lot SA-4 : nombres et historique de l'année affichée calculés par le serveur.
    expect(platform).toContain("loadSchoolDrawerDetail(schoolId, schoolYearId)");
    expect(platform).toContain("mergeSchoolHistory(data.auditLogs, drawerData?.history.logs ?? [], drawerSchool.id, drawerYear?.id)");
    expect(platform).toContain("item.activeSchoolYearId === drawerYear.id");
  });

  // Accord de Pacifique (7/12/2026) : le Super admin ne lit jamais les données financières des écoles.
  it("le chargeur du Super admin ne lit aucune collection financière", () => {
    expect(loader).not.toContain("loadSuperAdminSchoolData");
    for (const name of ["payments", "expenses", "cashInflows", "feeTypes", "auditLogs", "notifications"]) expect(loader).not.toContain(`"${name}"`);
  });
});
