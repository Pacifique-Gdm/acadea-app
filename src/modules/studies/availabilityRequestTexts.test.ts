// Textes des demandes d'indisponibilité (maquette acceptée par Pacifique, 25/12/2026).
import { describe, expect, it } from "vitest";
import { directorNotice, effectText, previewText, requestCourses, requestDay, requestHours, requestKind, requestLine, reviewedByText } from "./availabilityRequestTexts";
import type { SchedulePeriod, TimetableEntry } from "./studyTypes";

const single = { requestedDate: "2027-01-12", requestType: "TIME_RANGE", recurrence: "SINGLE_DATE", startTime: "10:00", endTime: "12:00" } as const;
const weekly = { ...single, recurrence: undefined };
const course = (time: string, className: string, classId = className) => ({ id: time + className, classId, time, className, subject: "Mathématiques" });
const two = [course("10:00", "6e A"), course("11:00", "5e B")];

describe("demandes d'indisponibilité : textes", () => {
  it("jour, sorte et heures ; une ancienne demande est « Chaque semaine »", () => {
    expect([requestDay(single), requestKind(single), requestHours(single)]).toEqual(["Mardi 12/01/2027", "Une seule date", "10:00 à 12:00"]);
    expect([requestDay(weekly), requestKind(weekly), requestHours({ ...weekly, requestType: "FULL_DAY" })]).toEqual(["Chaque mardi", "Chaque semaine", "journée complète"]);
  });
  it("ligne du Directeur des études", () => {
    expect([requestLine(single), requestLine(weekly)]).toEqual(["Une seule date · mardi 12/01/2027", "Chaque semaine · le mardi"]);
  });
  it("avant l'envoi : l'effet sur les cours, et rien tant que les heures manquent ou sont inversées", () => {
    expect(previewText(single, two)).toBe("Si la demande est validée, vous n’êtes pas attendu à 2 cours : 10:00, 6e A et 11:00, 5e B. Vos autres cours restent normaux.");
    expect(previewText(weekly, two)).toBe("Chaque mardi, de 10:00 à 12:00. Sert à construire l’horaire ; l’horaire publié ne change pas.");
    expect(previewText(single, [])).toBe("Aucun de vos cours publiés n’est à ces heures.");
    for (const extra of [{ requestedDate: "" }, { endTime: "" }, { endTime: "09:00" }]) expect(previewText({ ...single, ...extra }, two)).toBe("");
  });
  it("effet selon la décision", () => {
    expect(effectText({ ...single, status: "PENDING" }, two)).toBe("Rien ne change : vous êtes encore attendu à vos cours.");
    expect(effectText({ ...single, status: "REJECTED" }, two)).toBe("Votre horaire reste normal.");
    expect(effectText({ ...single, status: "APPROVED" }, two)).toBe("Vous n’êtes pas attendu à : 10:00, 6e A et 11:00, 5e B. Vos autres cours restent normaux.");
    expect(effectText({ ...single, requestType: "FULL_DAY", status: "APPROVED" }, two)).not.toContain("autres cours");
    expect(effectText({ ...weekly, status: "APPROVED" }, two)).toBe("Sert à construire le prochain horaire. L’horaire publié ne change pas.");
  });
  it("Directeur des études : classes à remplacer, chacune une fois, ou cours déjà placés", () => {
    expect(directorNotice(single, two)).toBe("2 classes à remplacer ce jour-là");
    expect(directorNotice(single, [course("10:00", "6e A"), course("11:00", "6e A")])).toBe("1 classe à remplacer ce jour-là");
    expect(directorNotice(weekly, two)).toBe("Attention : 2 cours sont déjà placés à ces heures. Déplacez-les d’abord dans l’horaire pour pouvoir valider, ou refusez la demande.");
    expect(directorNotice(weekly, [two[0]!])).toContain("1 cours est déjà placé");
    expect(directorNotice(single, []) + directorNotice(weekly, [])).not.toContain("Attention");
  });
  it("« Validée par », jour lu à l'heure de l'école ; ancienne décision sans nom", () => {
    const reviewed = { status: "APPROVED", reviewedAt: "2026-12-24T22:30:00.000Z", reviewedByName: "Kasongo Marie", reviewedByFunction: "Directeur des études" } as const;
    expect(reviewedByText(reviewed, "Africa/Kinshasa")).toBe("Validée par Kasongo Marie, Directeur des études, le 24/12/2026");
    expect(reviewedByText({ ...reviewed, status: "REJECTED" }, "Africa/Lubumbashi")).toBe("Refusée par Kasongo Marie, Directeur des études, le 25/12/2026");
    expect(reviewedByText({ ...reviewed, reviewedByName: undefined }, "Africa/Kinshasa")).toBe("Validée le 24/12/2026");
    expect(reviewedByText({ status: "PENDING" })).toBe("");
  });
  it("cours de l'enseignant seulement, dans l'ordre de la journée", () => {
    const periods = [{ id: "b", startTime: "11:00", endTime: "11:45" }, { id: "a", startTime: "10:00", endTime: "10:45" }, { id: "c", startTime: "12:00", endTime: "12:45" }] as SchedulePeriod[];
    const entry = (id: string, periodId: string, teacherId = "t") => ({ id, periodId, teacherId, classId: id, subjectId: "m", dayOfWeek: "tuesday", active: true }) as TimetableEntry;
    expect(requestCourses({ request: { ...single, teacherId: "t" }, entries: [entry("1", "b"), entry("2", "a"), entry("3", "c"), entry("4", "a", "autre")], periods, className: (item) => item.id, subject: () => "" }).map((item) => item.time)).toEqual(["10:00", "11:00"]);
  });
});
