import { describe, expect, it } from "vitest";
import { departureError, pauseAtDeparture, proposedDeparture } from "../../../api/_lib/timetableChangeDates.js";
import { leaveNotes } from "./changeNotes";
import { applyExchange, buildSessions, changesForStudents, classesTouched, conflictsOf, exchangeFor, hoursToPlace, placeAll, placementsOf, applyPlacements, placesFor, placeSession, readyToPublish, checkChange, sessionEntries, teachersTouched, timetableChanges, type ChangeContext } from "./publishedChange";
import type { ScheduleProblem } from "./scheduleValidation";
import type { TimetableEntry } from "./studyTypes";

const scope = { schoolId: "s", schoolYearId: "y", createdAt: "", updatedAt: "" };
const teacher = (id: string, fullName: string) => ({ ...scope, id, fullName, userId: `u-${id}`, status: "active" });
const schoolClass = (id: string, name: string) => ({ ...scope, id, name, section: "CTEB", active: true });
const assignment = (id: string, teacherId: string, classId: string, subjectId: string, weeklyPeriods = 1) => ({ ...scope, id, teacherId, classId, subjectId, weeklyPeriods, active: true });
const period = (id: string, order: number) => ({ ...scope, id, label: `Heure ${order}`, startTime: `${String(7 + order).padStart(2, "0")}:00`, endTime: `${String(8 + order).padStart(2, "0")}:00`, order, type: "course", active: true });
const entry = (id: string, assignmentId: string, teacherId: string, classId: string, subjectId: string, periodId: string, dayOfWeek = "monday") => ({ ...scope, id, scheduleId: "pub", assignmentId, teacherId, classId, subjectId, periodId, dayOfWeek, roomId: null }) as TimetableEntry;
const make = (extra: Partial<ScheduleProblem> = {}): ChangeContext => ({ foreignEntries: [], problem: {
  schoolId: "s", schoolYearId: "y", days: ["monday"], teachers: [teacher("t1", "Jean KABEYA"), teacher("t2", "Alice MBUYI")], classes: [schoolClass("c7", "7ème EB"), schoolClass("c8", "8ème EB")],
  subjects: [{ ...scope, id: "math", name: "Mathématiques", active: true }, { ...scope, id: "fr", name: "Français", active: true }], rooms: [], availabilities: [],
  assignments: [assignment("a1", "t1", "c7", "math"), assignment("a2", "t2", "c7", "fr"), assignment("a3", "t1", "c8", "math")], periods: [period("p1", 1), period("p2", 2), period("p3", 3)], ...extra } as unknown as ScheduleProblem });
const published = [entry("e1", "a1", "t1", "c7", "math", "p1"), entry("e2", "a2", "t2", "c7", "fr", "p2"), entry("e3", "a3", "t1", "c8", "math", "p2")];
const slot = (periodId: string) => ({ day: "monday" as const, periodIds: [periodId] });

describe("F1 : calcul d'un changement d'horaire", () => {
  it("part de l'horaire publié, sans changement ni conflit", () => {
    const context = make(), { sessions, notices } = buildSessions(context.problem, published);
    expect(notices).toEqual([]);
    expect(conflictsOf(context, sessions)).toEqual([]);
    expect(readyToPublish(sessions, checkChange(context, sessions))).toBe(true);
    expect(timetableChanges({ before: published, after: sessionEntries(context.problem, sessions), beforePeriods: context.problem.periods, afterPeriods: context.problem.periods })).toEqual([]);
    expect(applyPlacements(sessions, placementsOf(sessions))).toEqual(sessions);
  });

  it("dit quel enseignant ou quelle classe est pris deux fois, sur le cours déplacé", () => {
    const context = make(), sessions = placeSession(buildSessions(context.problem, published).sessions, "a1__0", slot("p2"));
    const [conflict, ...others] = conflictsOf(context, sessions);
    expect(others).toEqual([]);
    expect(conflict.session.id).toBe("a1__0");
    expect(conflict.reasons.map((item) => item.label).sort()).toEqual(["Classe prise deux fois", "Enseignant pris deux fois"]);
    expect(conflict.reasons.map((item) => item.text).join(" ")).toContain("Mathématiques en 8ème EB");
  });

  it("réponse 2 : un cours sans place empêche de publier ; « Tout placer » lui trouve une place", () => {
    const context = make(), sessions = placeSession(buildSessions(context.problem, published).sessions, "a1__0");
    expect(hoursToPlace(sessions)).toBe(1);
    expect(readyToPublish(sessions, checkChange(context, sessions))).toBe(false);
    const placed = placeAll(context, sessions);
    expect(readyToPublish(placed, checkChange(context, placed))).toBe(true);
  });

  it("sépare les places libres des places avec un conflit ; jamais une heure réservée", () => {
    const context = make(), { sessions } = buildSessions(context.problem, published), own = sessions.find((item) => item.id === "a1__0")!;
    const places = placesFor(context, sessions, own);
    expect(places.free.map((item) => item.slot.periodIds)).toEqual([["p3"]]);
    expect(places.conflicted.map((item) => item.slot.periodIds)).toEqual([["p2"]]);
  });

  it("aucune place libre : propose un échange qui règle tout", () => {
    // t1 est indisponible à la 1re heure ; la 3e est prise par le Français, que l'on peut avancer.
    const context = make({ availabilities: [{ ...scope, id: "x", teacherId: "t1", dayOfWeek: "monday", startTime: "08:00", endTime: "09:00", status: "unavailable", active: true }] as unknown as ScheduleProblem["availabilities"] });
    const now = [entry("e1", "a1", "t1", "c7", "math", "p1"), entry("e2", "a2", "t2", "c7", "fr", "p3"), entry("e3", "a3", "t1", "c8", "math", "p2")];
    const sessions = placeSession(buildSessions(context.problem, now).sessions, "a1__0"), own = sessions.find((item) => item.id === "a1__0")!;
    expect(placesFor(context, sessions, own).free).toEqual([]);
    const exchange = exchangeFor(context, sessions, own)!;
    expect(exchange.moved.id).toBe("a2__0");
    const done = applyExchange(sessions, own, exchange);
    expect(readyToPublish(done, checkChange(context, done))).toBe(true);
  });

  it("attributions changées : heures en plus, retirées, nouvel enseignant et cours sans attribution sont dits", () => {
    const { problem } = make({ assignments: [assignment("a1", "t1", "c7", "math", 2), assignment("a2b", "t1", "c7", "fr")] as unknown as ScheduleProblem["assignments"] });
    const { sessions, notices } = buildSessions(problem, published), text = notices.map((item) => item.text).join("\n");
    expect(hoursToPlace(sessions)).toBeGreaterThan(0);
    expect(text).toContain("est passée de 1 à 2 heures");
    expect(text).toContain("Jean KABEYA remplace Alice MBUYI");
    expect(text).toContain("Mathématiques en 8ème EB n’a plus d’attribution");
  });

  it("réponse 4 : un nouvel enseignant à la même heure ne concerne pas les parents", () => {
    const { problem } = make(), after = published.map((item) => item.id === "e2" ? { ...item, teacherId: "t1" } : item);
    const changes = timetableChanges({ before: published, after, beforePeriods: problem.periods, afterPeriods: problem.periods });
    expect(teachersTouched(changes)).toEqual(["t1", "t2"]);
    expect(changesForStudents(changes)).toEqual([]);
    expect(classesTouched(changes)).toEqual([]);
  });

  it("une nouvelle heure de période, sans déplacement, est un changement pour la classe", () => {
    const { problem } = make(), later = problem.periods.map((item) => item.id === "p1" ? { ...item, startTime: "08:10" } : item);
    expect(classesTouched(timetableChanges({ before: published, after: published, beforePeriods: problem.periods, afterPeriods: later }))).toEqual(["c7"]);
  });
});

describe("réponse 1 : date de départ", () => {
  it("le lundi suivant est déjà écrit, même un lundi", () => {
    expect(proposedDeparture("2027-01-06")).toBe("2027-01-11");
    expect(proposedDeparture("2027-01-10")).toBe("2027-01-11");
    expect(proposedDeparture("2027-01-11")).toBe("2027-01-18");
  });
  it("demain au plus tôt, avant la fin de l'année", () => {
    expect(departureError("2027-01-06", "2027-01-06")).toContain("jeudi 07/01/2027");
    expect(departureError("2027-01-07", "2027-01-06", "2027-07-02")).toBe("");
    expect(departureError("2027-07-03", "2027-01-06", "2027-07-02")).toContain("02/07/2027");
  });
  it("sans pause, aucune remarque", () => { expect(pauseAtDeparture([], ["CTEB"], "2027-01-11")).toBeNull(); });
});

describe("réponse 3 : congé d'un seul jour", () => {
  const { problem } = make(), base = { teachers: problem.teachers!, entries: published, periods: problem.periods, from: "2027-01-11" };
  const card = (extra: Record<string, string>) => ({ id: "l", personId: "u-t1", kind: "leave", from: "2027-01-11", to: "2027-01-11", ...extra }) as never;
  it("prévient, sans le motif, et ne bloque pas", () => {
    const [note] = leaveNotes({ ...base, leaves: [card({ reason: "maladie" })] });
    expect(note.text).toContain("Jean KABEYA est en congé");
    expect(note.text).not.toContain("maladie");
  });
  it("rien si le congé est fini, ou ne tombe sur aucun cours", () => {
    expect(leaveNotes({ ...base, leaves: [card({ from: "2027-01-04", to: "2027-01-04" }), card({ from: "2027-01-12", to: "2027-01-12" })] })).toEqual([]);
  });
});
