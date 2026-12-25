// Essais gardés de l'ancien Calendrier scolaire (retiré le 25/12/2026) : le jour civil de l'établissement.
import { describe, expect, it } from "vitest";
import { schoolStudyDay } from "../modules/teacher/teacherPortalData";
import { schoolCivilDate } from "./schoolCivilDate";

describe("date de l'établissement", () => {
  it("suit le jour civil local à minuit, sans dépendre du fuseau du navigateur", () => {
    const before = new Date("2026-10-14T22:59:00Z");
    const after = new Date("2026-10-14T23:00:00Z");
    expect(schoolCivilDate(before, "Africa/Kinshasa")).toBe("2026-10-14");
    expect(schoolCivilDate(after, "Africa/Kinshasa")).toBe("2026-10-15");
    expect(schoolStudyDay(before, "Africa/Kinshasa")).toBe("wednesday");
    expect(schoolStudyDay(after, "Africa/Kinshasa")).toBe("thursday");
    expect(schoolCivilDate(after, "UTC")).toBe("2026-10-14");
    expect(schoolCivilDate(after, "Invalid/Zone")).toBeUndefined();
    expect(schoolCivilDate(after, undefined)).toBeUndefined();
  });
  it("reconnaît lundi à samedi et refuse le dimanche", () => {
    const days = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", undefined];
    days.forEach((day, index) => expect(schoolStudyDay(new Date(`2026-10-${String(12 + index).padStart(2, "0")}T12:00:00Z`), "UTC")).toBe(day));
  });
});
