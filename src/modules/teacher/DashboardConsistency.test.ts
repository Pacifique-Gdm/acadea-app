import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("dashboard cards consistency", () => {
  it("renders the teacher dashboard without the duplicated daily-course band", () => {
    const source = readFileSync(new URL("./TeacherPortal.tsx", import.meta.url), "utf8");
    expect(source).toContain('currentSchoolDay?.weekday ? `Cours aujourd\'hui – ${currentSchoolDay.weekday}`');
    expect(source).toContain('<DashboardCard title="Prochain cours"');
    expect(source).not.toContain("Cours du jour");
    expect(source).toContain("Aucun cours n'est programmé pour aujourd'hui.");
    expect(source).toContain("{dashboardMessage}");
    expect(source).toContain("Aucun prochain cours disponible.");
    expect(source).toContain("suspensionOn(");
    expect(source).toContain("Vos cours de la journée sont terminés.");
    expect(source).toContain("Cours en cours");
    expect(source).toContain("grid-cols-1 gap-4 sm:grid-cols-2");
    expect(source).toContain("icon={CalendarDays}");
    expect(source).toContain("icon={Clock3}");
  });

  it("uses the shared Accueil spheres for every study-director metric", () => {
    const source = readFileSync(new URL("../studies/StudyDirectorPortal.tsx", import.meta.url), "utf8");
    expect(source).toContain("<SphereGrid items={dashboardCards.map(");
    expect(source).toContain("dashboardCards.map(([label, value, tone]) => ({ label, value: data.generationReady ? value : undefined, missing: data.error ? \"—\" : undefined, tone, icon: studyDashboardCardIcons[label] }))");
    expect(readFileSync(new URL("../../styles.css", import.meta.url), "utf8")).toContain(".sphere-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr));");
    expect((source.match(/const dashboardCards = \[([\s\S]*?)\] as const;/)?.[1].match(/^\s*\["/gm) ?? []).length).toBe(9);
  });
});
