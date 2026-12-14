import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("ordre des neuf menus utilisateurs", () => {
  it.each([
    ["Administrateur", "./MenuModule.tsx", 'onOpen: () => setActiveMenuSection("years")', "LogoutButton onClick={onLogout}"],
    ["Secrétaire", "../secretary/SecretaryMenuModule.tsx", "setArchiveDrawerOpen(true)", "onClick={onLogout}"],
  ])("place Année scolaire avant Déconnexion : %s", (_role, path, archiveAction, logoutAction) => {
    const markup = source(path);
    const archive = markup.lastIndexOf(archiveAction);
    const logout = markup.lastIndexOf(logoutAction);
    expect(archive).toBeGreaterThan(-1);
    expect(logout).toBeGreaterThan(archive);
  });

  // 14/12/2026 : Menu en familles commun. « Année scolaire » est un outil des familles ;
  // Déconnexion est dans le pied du modèle commun, donc toujours après la dernière famille.
  it("Menu en familles : Déconnexion dans le pied, après toutes les familles", () => {
    const common = source("./RoleMenuFamilies.tsx");
    const families = common.indexOf("<MenuFamilies families=");
    const logout = common.indexOf("<LogoutButton onClick={onLogout} />");
    expect(families).toBeGreaterThan(-1);
    expect(logout).toBeGreaterThan(families);
    expect(common.slice(families, logout)).toContain("footer={");
  });

  it.each([
    ["Coordination et Sous-coordination", "../coordination/CoordinationMenu.tsx", 'coordinationTool("years"'],
    ["Caissier", "./MenuModule.tsx", "setCashierArchiveOpen(true)"],
    ["Parent", "../parent/ParentPortal.tsx", "setParentArchiveOpen(true)"],
    ["Directeur des études", "../studies/StudyDirectorPortal.tsx", 'setDrawer("school-years")'],
    ["Directeur de Discipline", "../discipline/DisciplinePortal.tsx", "setArchiveOpen(true)"],
    ["Enseignant", "../teacher/TeacherPortal.tsx", "setArchiveOpen(true)"],
  ])("place Année scolaire dans le Menu en familles (Déconnexion après) : %s", (_role, path, archiveAction) => {
    const markup = source(path);
    const menu = markup.lastIndexOf("<RoleMenuFamilies ");
    const archive = markup.lastIndexOf(archiveAction);
    expect(menu).toBeGreaterThan(-1);
    expect(archive).toBeGreaterThan(menu);
    expect(markup.slice(menu)).toContain("onLogout={onLogout}");
  });
});
