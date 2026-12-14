import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const teacherPortal = readFileSync(new URL("./TeacherPortal.tsx", import.meta.url), "utf8");
const studyPortal = readFileSync(new URL("../studies/StudyDirectorPortal.tsx", import.meta.url), "utf8");

describe("responsive portal layouts", () => {
  it("uses two dashboard cards per row where space permits", () => {
    expect(teacherPortal).toContain("grid-cols-1 gap-4 sm:grid-cols-2");
    expect(teacherPortal).not.toContain('sm:grid-cols-2 lg:grid-cols-3"><DashboardCard');
  });

  it("wraps courses and schedule in the shared panel", () => {
    expect(teacherPortal.match(/<FormPanel title="">/g)).toHaveLength(2);
  });

  it("keeps teacher and study-director menu entries vertical with horizontal icon/title alignment", () => {
    // 14/12/2026 : les deux Menus passent par le Menu en familles commun (cartes une sous l'autre, icône et titre alignés).
    const families = readFileSync(new URL("../../components/ui/MenuFamilies.tsx", import.meta.url), "utf8");
    expect(teacherPortal).toContain('<RoleMenuFamilies role="teacher"');
    expect(studyPortal).toContain('<RoleMenuFamilies role="study_director"');
    expect(families).toContain('className="grid min-w-0 gap-2.5" data-menu-family-list');
    expect(families).toContain("w-full min-w-0 items-start gap-3");
    expect(families).toContain("lg:items-center");
    expect(studyPortal).not.toContain('className="mt-2 block"');
  });
});
