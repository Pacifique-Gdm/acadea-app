import { describe, expect, it } from "vitest";
import { buildSessions, checkChange, conflictsOf, readyToPublish, sessionsToPlace } from "./publishedChange";
import type { ScheduleProblem } from "./scheduleValidation";
import { sectionTimetableProblem, validateSectionTimetable } from "./sectionTimetable";
import type { Timetable, TimetableEntry } from "./studyTypes";

/**
 * PR 435, question de Pacifique (29/12/2026) : manques trouvés en relisant le code. Ces essais sont ROUGES tant que le manque existe :
 * ils ne doivent jamais être adoucis. Les manques du serveur sont dans tests/firestore/timetableChangeRules.server.rules.ts.
 */
const scope = { schoolId: "s", schoolYearId: "y", createdAt: "", updatedAt: "", createdBy: "u", updatedBy: "u" };
const period = (id: string, startTime: string, endTime: string, order: number) => ({ ...scope, id, label: id, startTime, endTime, order, type: "course", active: true });
const problem = (extra: Partial<ScheduleProblem> = {}) => ({ schoolId: "s", schoolYearId: "y", days: ["monday"], teachers: ["t1", "t2"].map((id) => ({ ...scope, id, fullName: id, status: "active" })), subjects: [{ ...scope, id: "math", name: "Math", active: true }],
  classes: [{ ...scope, id: "c7", name: "7ème EB", section: "CTEB", active: true }, { ...scope, id: "p5", name: "5ème Primaire", section: "Primaire", active: true }], rooms: [{ ...scope, id: "labo", name: "Labo", active: true }], availabilities: [],
  assignments: [{ ...scope, id: "a", teacherId: "t1", classId: "c7", subjectId: "math", weeklyPeriods: 1, preferredRoomId: "labo", active: true }], periods: [period("h", "08:00", "08:50", 1), period("q", "10:00", "10:50", 2)], ...extra }) as unknown as ScheduleProblem;
const entry = (id: string, scheduleId: string, classId: string, teacherId: string, periodId: string): TimetableEntry => ({ ...scope, id, scheduleId, classId, teacherId, subjectId: "math", assignmentId: scheduleId === "c" ? "a" : "z", dayOfWeek: "monday", periodId, roomId: "labo" });

describe("manques de la modification (rouges tant que le code n'est pas corrigé)", () => {
  it("salle : la nouvelle heure d'un changement prévu dans une autre section compte", () => {
    // Le Primaire a un changement prévu : sa période « q » passera de 10:00 à 08:00, dans la même salle.
    const timetables = [{ id: "c", sectionId: "CTEB", status: "PUBLISHED", activePublished: true }, { id: "p", sectionId: "Primaire", status: "PUBLISHED", activePublished: true },
      { id: "p2", sectionId: "Primaire", status: "VALID", changeState: "scheduled", effectiveFrom: "2027-01-11", replaces: ["p"], plannedHours: { q: { startTime: "08:00", endTime: "08:50" } } }] as unknown as Timetable[];
    const entries = [entry("e1", "c", "c7", "t1", "h"), entry("e2", "p2", "p5", "t2", "q")];
    const context = sectionTimetableProblem({ problem: problem(), section: "CTEB", timetables, entries, classes: problem().classes!, from: "2027-01-18" });
    expect(validateSectionTimetable(context.problem, [entries[0]], context.foreignEntries).errors.map((item) => item.code)).toContain("ROOM_OVERLAP");
  });

  it("explication : un horaire refusé dit toujours pourquoi (blocs qui ne font pas le nombre d'heures de l'attribution)", () => {
    const assignments = [{ ...problem().assignments[0], weeklyPeriods: 3, sessionPattern: { mode: "blocks" as const, blocks: [1] } }];
    const context = { problem: problem({ assignments }), foreignEntries: [] }, sessions = buildSessions(context.problem, []).sessions.map((item) => ({ ...item, slot: { day: "monday" as const, periodIds: ["h"] } }));
    const report = checkChange(context, sessions);
    expect(readyToPublish(sessions, report)).toBe(false);
    expect(conflictsOf(context, sessions, report).length + sessionsToPlace(sessions).length).toBeGreaterThan(0);
  });
});
