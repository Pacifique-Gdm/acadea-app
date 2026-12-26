import { describe, expect, it } from "vitest";
import { classDay, teacherDay } from "./presenceRules.js";
import { applyNextHours } from "./timetableValidationBundle.js";
import { remapPublishedHours } from "./archivedStudentsImport.js";

const old = { startTime: "07:30", endTime: "08:20" }, next = { startTime: "07:40", endTime: "08:20" };
const classes = [{ id: "p1", name: "p1", section: "Primaire", active: true, vacation: "morning" }];
const period = (extra = {}) => ({ id: "a", label: "a", ...old, order: 1, type: "course", active: true, vacation: "morning", ...extra });

describe("F3 : nouvelle heure d'une période et présences", () => {
  it("présences et rappels : l'heure en vigueur jusqu'à la publication, la nouvelle ensuite", () => {
    const waiting = period({ nextHours: next }), applied = applyNextHours(waiting, [{ id: "v1", status: "PUBLISHED" }]);
    const entries = [{ id: "e", classId: "p1", dayOfWeek: "monday", periodId: "a", active: true }];
    const input = { schoolClass: classes[0], settings: undefined, pauses: [], date: "2027-01-11" };
    expect(classDay({ ...input, periods: [waiting] }).hours).toEqual({ start: "07:30", end: "08:20" });
    expect(classDay({ ...input, periods: [applied] }).hours).toEqual({ start: "07:40", end: "08:20" });
    const teacher = { published: true, entries, assignedClasses: [], classes, settings: undefined, pauses: [], sections: ["Primaire"], date: "2027-01-11" };
    expect(teacherDay({ ...teacher, periods: [waiting] }).lateAfter).toBe("07:30");
    expect(teacherDay({ ...teacher, periods: [applied] }).lateAfter).toBe("07:40");
  });

  it("passage d'année : la copie d'un horaire publié garde ses anciennes heures", () => {
    expect(remapPublishedHours({ v1: old, perdu: next }, new Map([["v1", "copie-v1"]]))).toEqual({ "copie-v1": old });
  });
});
