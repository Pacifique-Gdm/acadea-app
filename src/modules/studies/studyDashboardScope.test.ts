import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { dashboardScopedAvailabilities, dashboardScopedTeachers, NO_TEACHER_IN_SECTION } from "./studyDashboardScope";
import { phase3DashboardMetrics } from "./studySchedule";
import { studyDashboardMetrics } from "./studyAssignments";
import type { PedagogicalAssignment, StudyTeacher, TeacherAvailability } from "./studyTypes";

// Lot B (14/12/2026) : Accueil des Directeurs et Conseillers filtré par les sections du compte.
const teacher = (id: string, extra: Partial<StudyTeacher> = {}) => ({ id, schoolId: "s", status: "active", fullName: id, ...extra }) as unknown as StudyTeacher;
const course = (teacherId: string) => ({ id: `a-${teacherId}`, teacherId, subjectId: "maths", classId: "c1", weeklyPeriods: 4, active: true }) as unknown as PedagogicalAssignment;
const slot = (teacherId: string, status: "unavailable" | "rest") => ({ id: `${teacherId}-${status}`, teacherId, status, active: true, dayOfWeek: "monday" }) as unknown as TeacherAvailability;

describe("Accueil Direction des études : cartes enseignants par section", () => {
  const teachers = [teacher("primaire", { section: "Primaire" }), teacher("avec-cours"), teacher("sans-section-sans-cours")];
  const assignments = [course("avec-cours")];
  // Disponibilités lues pour toute l'école (dont un enseignant d'une autre section).
  const availabilities = [slot("primaire", "unavailable"), slot("autre-section", "unavailable"), slot("autre-section", "rest"), slot("sans-section-sans-cours", "rest")];

  it("compte limité à ses sections : seulement les enseignants de ses sections, indisponibilités et repos compris", () => {
    const shown = dashboardScopedTeachers({ sectionScope: ["Primaire"], teachers, assignments });
    expect(shown.map((item) => item.id)).toEqual(["primaire", "avec-cours"]);
    const metrics = phase3DashboardMetrics(dashboardScopedAvailabilities(shown, availabilities), []);
    expect(metrics.teachersWithUnavailability).toBe(1);
    expect(metrics.teachersWithRestDays).toBe(0);
  });

  it("compte de toute l'école (périmètre vide) : tous les enseignants, comme avant", () => {
    expect(dashboardScopedTeachers({ sectionScope: [], teachers, assignments })).toHaveLength(3);
  });

  it("section sans enseignant : 0 sur la carte et message clair", () => {
    const shown = dashboardScopedTeachers({ sectionScope: ["Primaire"], teachers: [teacher("sans-section-sans-cours")], assignments: [] });
    expect(studyDashboardMetrics(shown, []).teachers).toBe(0);
    expect(NO_TEACHER_IN_SECTION).toBe("Aucun enseignant dans votre section");
  });

  it("l'Accueil n'affiche plus le bloc « Direction des études · école · année » et utilise le filtre", () => {
    const portal = fs.readFileSync("src/modules/studies/StudyDirectorPortal.tsx", "utf8");
    expect(portal).not.toContain(">Direction des études</h1>");
    expect(portal).toContain("dashboardScopedAvailabilities(dashboardTeachers, data.availabilities)");
    expect(portal).toContain("{NO_TEACHER_IN_SECTION}");
    for (const file of ["PedagogicalAdvisorPortal", "OrientationAdvisorPortal"]) {
      const source = fs.readFileSync(`src/modules/advisors/${file}.tsx`, "utf8");
      expect(source).not.toMatch(/<h1[^>]*>Conseiller/);
    }
    expect(fs.readFileSync("src/modules/advisors/PedagogicalAdvisorPortal.tsx", "utf8")).toContain("{NO_TEACHER_IN_SECTION}");
  });

  it("Horaires : même ligne de périmètre sous le titre pour tout le groupe", () => {
    expect(fs.readFileSync("src/modules/studies/StudySchedulesModule.tsx", "utf8")).toContain("`Vos sections : ${data.sectionScope.join(\", \")}` : \"Toute l’école\"");
    expect(fs.readFileSync("src/modules/advisors/PedagogicalAdvisorPortal.tsx", "utf8")).toContain("Horaire publié, en lecture seule · {sectionsNote(overview.value?.sections)}");
  });
});
