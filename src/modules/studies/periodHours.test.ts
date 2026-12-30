import { describe, expect, it } from "vitest";
import { applyNextHours, awaitsTimetable, keepPublishedHours, periodPublications, periodsForDraft, periodsForTimetable, plannedPeriod } from "./periodHours";
import { sectionTimetableProblem } from "./sectionTimetable";
import { validatePeriod } from "./studySchedule";
import { timetableSourceFingerprint } from "./scheduleSource";
import type { ScheduleProblem } from "./scheduleValidation";
import type { SchedulePeriod, StudyClass, Timetable, TimetableEntry } from "./studyTypes";

const scope = { schoolId: "s", schoolYearId: "y" };
const old = { startTime: "07:30", endTime: "08:20" }, next = { startTime: "07:40", endTime: "08:20" };
const period = (id: string, extra: Partial<SchedulePeriod> = {}): SchedulePeriod => ({ ...scope, id, label: id, ...old, order: 1, type: "course", active: true, createdBy: "u", createdAt: "n", updatedAt: "n", vacation: "morning", ...extra });
const schoolClass = (id: string, section: string): StudyClass => ({ ...scope, id, name: id, section, active: true, vacation: "morning" }) as unknown as StudyClass;
const classes = [schoolClass("p1", "Primaire"), schoolClass("c7", "CTEB"), schoolClass("h1", "Secondaire")];
const timetable = (id: string, extra: Partial<Timetable> = {}): Timetable => ({ ...scope, id, version: 1, status: "PUBLISHED", activeDraft: false, activePublished: true, createdBy: "u", createdAt: "n", updatedAt: "n", ...extra }) as Timetable;
const group = (id: string, sectionId: "CTEB" | "Secondaire") => timetable(id, { sectionId, sectionGroup: "CTEB+Secondaire", version: 2 });

describe("F3 : une heure change, l'horaire publié jamais", () => {
  it("sans changement d'heure, les périodes sont rendues telles quelles", () => {
    const periods = [period("a")];
    expect(periodsForDraft(periods, classes, [])).toBe(periods);
    expect(periodsForTimetable(periods, timetable("v1"))).toBe(periods);
    expect(plannedPeriod(periods[0])).toBe(periods[0]);
  });

  it("en attente : l'horaire publié garde son heure, le brouillon et le validé prennent la nouvelle", () => {
    const periods = [period("a", { nextHours: next })];
    expect(periodsForTimetable(periods, timetable("v1"))[0]).toMatchObject(old);
    expect(periodsForTimetable(periods, timetable("v2", { status: "DRAFT", activePublished: false }))[0]).toMatchObject(next);
    expect(periodsForTimetable(periods, timetable("v2", { status: "VALID", activePublished: false }))[0]).toMatchObject(next);
    expect(plannedPeriod(periods[0])).not.toHaveProperty("nextHours");
    expect(periods[0]).toMatchObject(old);
  });

  it("à la publication : nouvelle heure en vigueur, ancienne gardée pour chaque horaire publié avant, jamais remplacée ensuite", () => {
    const first = applyNextHours(period("a", { nextHours: next }), [timetable("v1"), timetable("v2", { status: "VALID" })]);
    expect(first).toMatchObject({ ...next, publishedHours: { v1: old } });
    expect(first).not.toHaveProperty("nextHours");
    const later = applyNextHours({ ...first, nextHours: { startTime: "07:45", endTime: "08:25" } }, [timetable("v1"), timetable("v2")]);
    expect(later).toMatchObject({ startTime: "07:45", publishedHours: { v1: old, v2: next } });
    expect(periodsForTimetable([later], timetable("v1", { activePublished: false }))[0]).toMatchObject(old);
    expect(periodsForTimetable([later], timetable("v2"))[0]).toMatchObject(next);
    expect(periodsForTimetable([later], timetable("v3"))[0]).toMatchObject({ startTime: "07:45" });
    expect(keepPublishedHours(period("a"), [timetable("v1", { status: "DRAFT" })])).toBeUndefined();
  });

  it("un horaire CTEB + Secondaire retrouve ses anciennes heures par l'un de ses deux documents", () => {
    const shown = { ...group("g-c", "CTEB"), memberIds: ["g-c", "g-s"] };
    expect(periodsForTimetable([period("a", { ...next, publishedHours: { "g-s": old } })], shown)[0]).toMatchObject(old);
  });

  it("une section prépare avec ses nouvelles heures ; les cours des autres sections restent à leur heure", () => {
    const periods = [period("own", { targetPairs: ["c7|monday"], nextHours: next }), period("other", { targetPairs: ["p1|monday"], nextHours: next })];
    expect(periods.map((item) => awaitsTimetable(item, classes, ["CTEB", "Secondaire"]))).toEqual([true, false]);
    const drafted = periodsForDraft(periods, classes, ["CTEB", "Secondaire"]);
    expect(drafted.map((item) => item.startTime)).toEqual(["07:40", "07:30"]);
    expect(periodsForDraft(periods, classes, []).map((item) => item.startTime)).toEqual(["07:40", "07:40"]);
    const problem = { ...scope, assignments: [], availabilities: [], periods: drafted, classes, days: ["monday"], maxSameAssignmentPeriodsPerDay: 2 } as unknown as ScheduleProblem;
    const entry = { ...scope, id: "e", scheduleId: "v1", classId: "p1", teacherId: "t", dayOfWeek: "monday", periodId: "other" } as unknown as TimetableEntry;
    const scoped = sectionTimetableProblem({ problem, section: ["CTEB", "Secondaire"], timetables: [timetable("v1", { sectionId: "Primaire" })], entries: [entry], classes });
    expect(scoped.problem.availabilities[0]).toMatchObject({ teacherId: "t", ...old });
  });

  it("compte les horaires publiés touchés : l'école = un, CTEB + Secondaire = un, sections séparées = plusieurs", () => {
    const common = period("a");
    expect(periodPublications(common, classes, [timetable("v1")])).toHaveLength(1);
    expect(periodPublications(period("a", { targetPairs: ["c7|monday", "h1|monday"] }), classes, [group("g-c", "CTEB"), group("g-s", "Secondaire")])).toHaveLength(1);
    expect(periodPublications(common, classes, [timetable("v1", { sectionId: "Primaire" }), group("g-c", "CTEB"), group("g-s", "Secondaire")])).toHaveLength(2);
    expect(periodPublications(common, classes, [timetable("v1"), group("g-c", "CTEB"), group("g-s", "Secondaire")])).toHaveLength(2);
    expect(periodPublications(common, classes, [timetable("v1", { activePublished: false })])).toHaveLength(0);
  });

  it("deux heures peuvent changer l'une après l'autre ; un vrai chevauchement reste refusé", () => {
    const second = period("b", { order: 2, startTime: "08:20", endTime: "09:10", nextHours: { startTime: "08:30", endTime: "09:20" } });
    const wished = { ...period("a"), startTime: "07:40", endTime: "08:30" };
    expect(validatePeriod(wished, [second].map(plannedPeriod), "a")).toBe("");
    expect(validatePeriod({ ...wished, endTime: "08:40" }, [second].map(plannedPeriod), "a")).toContain("chevauche");
  });

  it("une nouvelle heure rallume « Générer » ; sa mise en vigueur ne demande pas de tout refaire", () => {
    const problem = (periods: SchedulePeriod[]) => ({ ...scope, assignments: [], availabilities: [], periods, classes, days: ["monday"], maxSameAssignmentPeriodsPerDay: 2 }) as unknown as ScheduleProblem;
    const waiting = period("a", { nextHours: next }), applied = applyNextHours(waiting, [timetable("v1")]);
    const print = (items: SchedulePeriod[]) => timetableSourceFingerprint(problem(periodsForDraft(items, classes, [])));
    expect(print([waiting])).not.toBe(print([period("a")]));
    expect(print([applied])).toBe(print([waiting]));
  });
});
