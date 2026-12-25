// Indisponibilité « Une seule date » : un essai par règle de Pacifique (25/12/2026, points 11.9.2 à 11.9.8).
import { describe, expect, it } from "vitest";
import { coursesInRequest, coursesToReplace, presenceStateWithUnavailability, recurrenceOf, teacherDayWithUnavailability, unavailabilitiesOn, unavailabilityCard } from "./teacherUnavailabilityRules.js";

const DATE = "2026-12-15"; // mardi
const period = (id: string, startTime: string, endTime: string, vacation = "morning") => ({ id, startTime, endTime, type: "course", active: true, vacation, dayScope: "weekdays" });
const periods = [period("m1", "07:30", "08:15"), period("m2", "08:15", "09:00"), period("a1", "13:00", "13:45", "afternoon")];
const classes = [{ id: "p", name: "6e A", section: "Primaire", vacation: "morning" }, { id: "s", name: "1ère Humanité", section: "Secondaire", vacation: "afternoon" }];
const entry = (id: string, classId: string, periodId: string, extra = {}) => ({ id, teacherId: "t", classId, periodId, subjectId: "math", dayOfWeek: "tuesday", active: true, ...extra });
const entries = [entry("1", "p", "m1"), entry("2", "p", "m2"), entry("3", "s", "a1")];
const request = (extra = {}) => ({ id: "r", teacherId: "t", userId: "u", requestedDate: DATE, requestType: "TIME_RANGE", startTime: "07:30", endTime: "08:15", recurrence: "SINGLE_DATE", status: "APPROVED", reason: "Secret", ...extra });
const base = { published: true, entries, classes, periods, settings: undefined, pauses: [] as unknown[], sections: ["Primaire", "Secondaire"], date: DATE };
const pause = (section: string | null) => [{ id: "n", name: "Vacances", ranges: [{ section, from: DATE, to: DATE }] }];
const day = (extra = {}, input = {}) => teacherDayWithUnavailability({ ...base, ...input }, unavailabilitiesOn([request(extra)], "u", DATE));
const state = (input: Record<string, unknown>) => presenceStateWithUnavailability({ counted: true, ended: true, proof: () => "complete", ...input });

describe("quelles demandes comptent", () => {
  it("seulement une seule date, validée, pour cette personne et ce jour", () => {
    expect(unavailabilitiesOn([request()], "u", DATE)).toHaveLength(1);
    for (const extra of [{ status: "PENDING" }, { status: "REJECTED" }, { recurrence: "WEEKLY" }, { recurrence: undefined }, { requestedDate: "2026-12-22" }, { userId: "autre" }]) expect(unavailabilitiesOn([request(extra)], "u", DATE)).toEqual([]);
  });
  it("les anciennes demandes gardent leur sens : chaque semaine", () => expect([recurrenceOf({}), recurrenceOf({ recurrence: "WEEKLY" }), recurrenceOf(request())]).toEqual(["WEEKLY", "WEEKLY", "SINGLE_DATE"]));
});

describe("journée de l'enseignant", () => {
  it("quelques heures : les autres cours restent normaux, le retard part du premier cours qui reste", () => expect(day()).toEqual({ works: true, hours: { start: "08:15", end: "13:45" }, lateAfter: "08:15" }));
  it("un cours touché en partie est bloqué ; un cours qui commence à la fin exacte ne l'est pas", () => {
    expect(day({ endTime: "08:16" }).lateAfter).toBe("13:00");
    expect(day({ endTime: "08:15" }).lateAfter).toBe("08:15");
  });
  it("journée entière, ou toutes ses heures : indisponible", () => {
    for (const extra of [{ requestType: "FULL_DAY" }, { startTime: "07:00", endTime: "14:00" }]) expect(day(extra)).toEqual({ works: false, hours: null, lateAfter: null, unavailable: true });
  });
  it("aucun cours touché, en attente ou refusée : rien ne change", () => {
    for (const extra of [{ startTime: "10:00", endTime: "11:00" }, { status: "PENDING", requestType: "FULL_DAY" }, { status: "REJECTED", requestType: "FULL_DAY" }]) expect(day(extra).lateAfter).toBe("07:30");
  });
  it("vacances de l'école : le jour reste « Vacances », pas « Indisponible »", () => expect(day({ requestType: "FULL_DAY" }, { pauses: pause(null) })).toMatchObject({ works: false, paused: true }));
  it("sans horaire publié : seulement si toute sa journée est couverte", () => {
    const input = { published: false, entries: [], assignedClasses: [classes[0]] };
    expect(day({}, input).works).toBe(true);
    expect(day({ requestType: "FULL_DAY" }, input).unavailable).toBe(true);
    expect(day({ startTime: "07:00", endTime: "12:00" }, input).unavailable).toBe(true);
  });
});

describe("état du jour", () => {
  const away = day({ requestType: "FULL_DAY" });
  it("ni absence ni retard ; une absence déjà comptée ou saisie devient « Indisponible »", () => {
    expect(state({ day: day({ status: "PENDING", requestType: "FULL_DAY" }) })).toBe("absent");
    expect(state({ day: away })).toBe("unavailable");
    expect(state({ day: away, manual: { status: "absent" } })).toBe("unavailable");
  });
  it("refusée : absent s'il ne vient pas", () => expect(state({ day: day({ status: "REJECTED", requestType: "FULL_DAY" }) })).toBe("absent"));
  it("venu quand même : présent, jamais en retard", () => {
    expect(state({ day: away, arrival: { time: "10:00" } })).toBe("present");
    expect(state({ day: away, manual: { status: "present" } })).toBe("manual_present");
  });
  it("quelques heures : absent ou en retard seulement pour les cours qui restent", () => {
    expect(state({ day: day() })).toBe("absent");
    expect(state({ day: day(), arrival: { time: "08:10" } })).toBe("present");
    expect(state({ day: day(), arrival: { time: "08:20" } })).toBe("late");
  });
  it("congé et indisponibilité le même jour : compté une seule fois, en congé", () => expect(state({ day: away, leave: { from: DATE, to: DATE } })).toBe("on_leave"));
});

describe("Directeur des études", () => {
  const replace = (extra = {}, input = {}) => coursesToReplace({ requests: [request(extra)], entries, classes, periods, subjects: [{ id: "math", name: "Mathématiques" }], settings: undefined, pauses: [], leaves: [], date: DATE, ...input });
  it("classes à remplacer : seulement les cours de ces heures, dans l'ordre", () => {
    expect(replace()).toMatchObject([{ className: "6e A", subject: "Mathématiques", start: "07:30", end: "08:15", cause: "unavailable" }]);
    expect(replace({ requestType: "FULL_DAY" }).map((row) => row.start)).toEqual(["07:30", "08:15", "13:00"]);
  });
  it("jamais une section en vacances, un enseignant déjà en congé, une demande en attente ou un doublon", () => {
    const whole = { requestType: "FULL_DAY" };
    expect(replace(whole, { pauses: pause("Primaire") }).map((row) => row.start)).toEqual(["13:00"]);
    expect(replace(whole, { leaves: [{ personId: "u", from: DATE, to: null }] })).toEqual([]);
    expect(replace({ ...whole, status: "PENDING" })).toEqual([]);
    expect(replace({}, { requests: [request(), request({ id: "r2" })] })).toHaveLength(1);
  });
  it("« Chaque semaine » : les cours déjà placés dans ce créneau sont trouvés, pour l'avertir", () => {
    expect(coursesInRequest({ request: request({ recurrence: undefined, status: "PENDING" }), entries, periods }).map((item) => item.id)).toEqual(["1"]);
    expect(coursesInRequest({ request: request({ requestedDate: "2026-12-16" }), entries, periods })).toEqual([]);
  });
});

describe("Congés du personnel", () => {
  it("lecture seule, « Validée par », jamais le motif, et signalée si le jour est déjà dans un congé", () => {
    const card = unavailabilityCard(request({ reviewedByName: "Mme Mbuyi", reviewedByFunction: "Directeur des études", reviewedAt: "2026-12-14T09:00:00.000Z" }), { personName: "Kabeya", today: DATE, leaves: [] });
    expect(card).toMatchObject({ readOnly: true, personName: "Kabeya", from: DATE, to: DATE, startTime: "07:30", endTime: "08:15", onLeave: false, status: { state: "current" }, validatedBy: { name: "Mme Mbuyi", function: "Directeur des études" } });
    expect(JSON.stringify(card)).not.toContain("Secret");
    expect(unavailabilityCard(request(), { personName: "", today: DATE, leaves: [{ personId: "u", from: DATE, to: DATE }] }).onLeave).toBe(true);
  });
});
