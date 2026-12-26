import { describe, expect, it } from "vitest";
import { schoolWeekDate, teacherAway } from "./teacherAway.js";

describe("« Enseignant en congé » ou « indisponible » dans l'horaire de la semaine", () => {
  it("chaque jour a sa date dans la semaine en cours ; le dimanche, c'est la semaine qui commence", () => {
    expect(["monday", "friday", "saturday"].map((day) => schoolWeekDate("2026-12-25", day))).toEqual(["2026-12-21", "2026-12-25", "2026-12-26"]);
    expect(schoolWeekDate("2026-12-27", "monday")).toBe("2026-12-28");
    expect(schoolWeekDate("2026-12-28", "monday")).toBe("2026-12-28");
    expect(schoolWeekDate("2026-12-25", "sunday")).toBeNull();
  });
  it("congé sans fin, indisponibilité de quelques heures, et congé d'abord le même jour", () => {
    const leave = { personId: "a", from: "2026-12-21", to: null }, hours = { kind: "unavailability", personId: "b", from: "2026-12-25", to: "2026-12-25", startTime: "10:00", endTime: "12:00" };
    const early = { startTime: "08:00", endTime: "10:00" }, during = { startTime: "11:00", endTime: "12:00" };
    expect(teacherAway([leave], "a", "2027-05-03", early)).toBe("leave");
    expect(teacherAway([leave], "a", "2026-12-20", early)).toBe("");
    expect(teacherAway([hours], "b", "2026-12-25", early)).toBe("");
    expect(teacherAway([hours], "b", "2026-12-25", during)).toBe("unavailable");
    expect(teacherAway([hours], "b", "2026-12-26", during)).toBe("");
    expect(teacherAway([hours, { ...leave, personId: "b" }], "b", "2026-12-25", during)).toBe("leave");
    expect(teacherAway([leave], undefined, "2026-12-25", early)).toBe("");
  });
});
