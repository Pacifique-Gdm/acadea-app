import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { appVersion } from "./AppVersion";

describe("petit lot « Version »", () => {
  it("le numéro de départ est 1.0.0, au format correction / fonctionnalité / grand changement", () => {
    const pkg = JSON.parse(readFileSync(new URL("../../../package.json", import.meta.url), "utf8")) as { version: string };
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(appVersion).toBe("1.0.0-test");
  });
  it("la version apparaît sous « Déconnexion » dans le Menu de chaque rôle", () => {
    const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
    expect(read("./LogoutButton.tsx")).toContain("Déconnexion</button><AppVersion />");
    for (const file of ["../../modules/menu/MenuModule.tsx", "../../modules/platform/PlatformModule.tsx", "../../modules/secretary/SecretaryMenuModule.tsx"]) expect(read(file)).toContain("<LogoutButton");
    // 14/12/2026 : les autres rôles passent par le Menu en familles commun, qui place LogoutButton (donc la version) en bas.
    expect(read("../../modules/menu/RoleMenuFamilies.tsx")).toContain("<LogoutButton onClick={onLogout} />");
    for (const file of ["../../modules/menu/MenuModule.tsx", "../../modules/coordination/CoordinationMenu.tsx", "../../modules/teacher/TeacherPortal.tsx", "../../modules/parent/ParentPortal.tsx", "../../modules/discipline/DisciplinePortal.tsx", "../../modules/studies/StudyDirectorPortal.tsx", "../../modules/advisors/PedagogicalAdvisorPortal.tsx", "../../modules/advisors/OrientationAdvisorPortal.tsx"]) expect(read(file)).toMatch(/<RoleMenuFamilies role=\S+ onLogout=\{onLogout\}/);
  });
});
