import { describe, expect, it } from "vitest";
import { freeHourNotes, newMisplacedHours, placeFreeHourText } from "./changeFreeHours";
import { buildSessions, checkChange, placeSession, readyToPublish, sessionEntries, type Slot } from "./publishedChange";
import type { ScheduleProblem } from "./scheduleValidation";

// Décision de Pacifique (29/12/2026) : « Avertir seulement ». Une place peu souhaitée est dite, jamais refusée.
const scope = { schoolId: "s", schoolYearId: "y", createdAt: "", updatedAt: "", createdBy: "u", updatedBy: "u" };
const period = (id: string, startTime: string, endTime: string, order: number) => ({ ...scope, id, label: id, startTime, endTime, order, type: "course", active: true });
const problem = { schoolId: "s", schoolYearId: "y", days: ["monday", "tuesday"], teachers: ["t1", "t2"].map((id) => ({ ...scope, id, fullName: id, status: "active" })), subjects: [{ ...scope, id: "math", name: "Mathématiques", active: true }],
  classes: [["c7", "7ème EB"], ["c8", "8ème EB"]].map(([id, name]) => ({ ...scope, id, name, section: "CTEB", active: true })), rooms: [], availabilities: [],
  assignments: [["a", "t1", "c7"], ["b", "t2", "c7"], ["c", "t1", "c8"]].map(([id, teacherId, classId]) => ({ ...scope, id, teacherId, classId, subjectId: "math", weeklyPeriods: 1, active: true })),
  periods: [period("p1", "07:30", "08:20", 1), period("p2", "08:20", "09:10", 2), period("p3", "09:10", "10:00", 3)] } as unknown as ScheduleProblem;
const at = (periodId: string, day: Slot["day"] = "monday"): Slot => ({ day, periodIds: [periodId] });
// 7ème EB : p1 et p2, fin de journée libre (bien). 8ème EB : p2 seulement, donc une heure libre déjà mal placée à p1.
const places: Record<string, Slot> = { a: at("p1"), b: at("p2"), c: at("p2") };
const sessions = buildSessions(problem, []).sessions.map((item) => ({ ...item, origin: places[item.assignmentId], slot: places[item.assignmentId] }));
const END = { school: "end" as const, sections: {} }, entries = (list: typeof sessions) => sessionEntries(problem, list);
const move = (id: string, slot: Slot) => placeSession(sessions, `${id}__0`, slot) as typeof sessions;

describe("place des heures libres dans la modification", () => {
  it("prévient pour le cours déplacé, et la publication reste permise", () => {
    const after = move("b", at("p3"));
    expect(placeFreeHourText(problem, sessions, sessions[1], at("p3"), END)).toBe("Heure libre à 08\u00a0h\u00a020, au lieu de «\u00a0En fin de journée\u00a0».");
    expect(freeHourNotes(problem, entries(sessions), entries(after), END)).toEqual([{ id: "heure-libre|c7", text: "7ème EB\u00a0: heure libre le lundi à 08\u00a0h\u00a020. Votre choix est «\u00a0En fin de journée\u00a0». Vous pouvez quand même publier." }]);
    expect(readyToPublish(after, checkChange({ problem, foreignEntries: [] }, after))).toBe(true);
  });
  it("nomme le jour quand l'heure libre est un autre jour", () => {
    expect(placeFreeHourText(problem, sessions, sessions[0], at("p3", "tuesday"), END)).toBe("Heure libre lundi à 07\u00a0h\u00a030 et mardi à 07\u00a0h\u00a030, au lieu de «\u00a0En fin de journée\u00a0».");
  });
  it("ne redit jamais ce qui était déjà ainsi dans l'horaire publié (8ème EB)", () => {
    expect(freeHourNotes(problem, entries(sessions), entries(sessions), END)).toEqual([]);
    expect(newMisplacedHours(problem, entries(sessions), entries(move("b", at("p3"))), END).map((item) => item.classId)).not.toContain("c8");
  });
  it("aucun avertissement pour une bonne place, ni quand l'école laisse Acadéa choisir", () => {
    expect(placeFreeHourText(problem, sessions, sessions[1], at("p1", "tuesday"), END)).toBeUndefined();
    expect(placeFreeHourText(problem, sessions, sessions[1], at("p3"), { school: "auto", sections: {} })).toBeUndefined();
    expect(placeFreeHourText(problem, sessions, sessions[1], at("p3"), undefined)).toBeUndefined();
    // Le choix de la section passe avant celui de l'école.
    expect(placeFreeHourText(problem, sessions, sessions[1], at("p3"), { school: "auto", sections: { CTEB: "end" } })).toContain("En fin de journée");
  });
});
