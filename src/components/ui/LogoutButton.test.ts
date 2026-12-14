import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("bouton Déconnexion partagé", () => {
  const component = readFileSync("src/components/ui/LogoutButton.tsx", "utf8");
  const adminMenu = readFileSync("src/modules/menu/MenuModule.tsx", "utf8");
  const teacherMenu = readFileSync("src/modules/teacher/TeacherPortal.tsx", "utf8");
  const platformMenu = readFileSync("src/modules/platform/PlatformModule.tsx", "utf8");
  const roleMenu = readFileSync("src/modules/menu/RoleMenuFamilies.tsx", "utf8");

  it("réutilise le même composant, les mêmes classes et la même icône", () => {
    expect(component).toContain("logoutButtonClassName");
    expect(component).toContain("<LogOut");
    expect(adminMenu).toContain("<LogoutButton onClick={onLogout}");
    // 14/12/2026 : l'Enseignant passe par le Menu en familles commun, qui contient le bouton partagé.
    expect(teacherMenu).toContain('<RoleMenuFamilies role="teacher" onLogout={onLogout}');
    expect(roleMenu).toContain("<LogoutButton onClick={onLogout}");
    expect(platformMenu).toMatch(/aria-label="Session Super Administrateur">\s*<LogoutButton onClick=\{onLogout\} \/>\s*<\/div>/);
  });
});
