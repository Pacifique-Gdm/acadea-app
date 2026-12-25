// Règles définitives des présences (Pacifique, 25/12/2026). Vendredi 11/12/2026 et samedi 12/12/2026.
import { describe, expect, it } from "vitest";
import { classDay, mergeRanges, presenceState, schoolFullDay, staffDay, staffRule, teacherDay, terminalProof } from "./presenceRules.js";

const date = "2026-12-11", H = 3_600_000;
const period = (id: string, startTime: string, endTime: string, extra = {}) => ({ id, startTime, endTime, type: "course", active: true, vacation: "morning", dayScope: "weekdays", ...extra });
const periods = [period("m1", "07:30", "08:20"), period("m2", "08:20", "12:30"), period("pause", "12:30", "13:00", { type: "recess" }),
  period("a1", "13:00", "14:00", { vacation: "afternoon" }), period("a2", "14:00", "17:00", { vacation: "afternoon" }), period("vieux", "17:00", "20:00", { vacation: "afternoon", active: false })];
const matin = { id: "p", name: "1ère Primaire", section: "Primaire", vacation: "morning" }, soir = { id: "s", name: "1ère Humanité", section: "Secondaire", vacation: "afternoon" };
const pause = (section: string | null, from: string, to: string) => ({ name: "Vacances", ranges: [{ section, from, to }] });
const classes = [matin, soir], base = { periods, settings: undefined, pauses: [], sections: ["Primaire", "Secondaire"], date };

describe("Vacations, heures et jours : ce qui existe déjà est réutilisé", () => {
  it("la vacation d'une classe finit avec sa dernière période de cours (ni récréation, ni période retirée)", () => {
    expect(classDay({ schoolClass: matin, ...base })).toEqual({ works: true, hours: { start: "07:30", end: "12:30" } });
    expect(classDay({ schoolClass: soir, ...base })).toEqual({ works: true, hours: { start: "13:00", end: "17:00" } });
    expect(classDay({ schoolClass: { ...matin, dayVacations: { friday: "full" } }, ...base }).hours).toEqual({ start: "07:30", end: "17:00" });
  });
  it("jour sans cours : dimanche, jour fermé d'une section, classe sans cours ce jour, vacances de sa section", () => {
    expect(classDay({ schoolClass: matin, ...base, date: "2026-12-13" }).works).toBe(false);
    expect(classDay({ schoolClass: matin, ...base, settings: { sectionSchoolDays: { Primaire: ["monday"] } } }).works).toBe(false);
    expect(classDay({ schoolClass: { ...matin, dayVacations: { friday: "none" } }, ...base }).works).toBe(false);
    const pauses = [pause("Primaire", "2026-12-10", "2026-12-11")];
    expect(classDay({ schoolClass: matin, ...base, pauses })).toEqual({ works: false, hours: null, paused: true });
    expect(classDay({ schoolClass: soir, ...base, pauses }).works).toBe(true);
    expect(classDay({ schoolClass: matin, ...base, pauses, date: "2026-12-14" }).works).toBe(true);
  });
  it("journée complète = ouverture du matin → fin de l'après-midi ; périodes non réglées = heures inconnues", () => {
    expect(schoolFullDay({ classes, ...base })).toEqual({ works: true, hours: { start: "07:30", end: "17:00" } }, date);
    expect(schoolFullDay({ classes, ...base, periods: [] })).toEqual({ works: true, hours: null });
    expect(schoolFullDay({ classes, ...base, date: "2026-12-13" }).works).toBe(false);
  });
});

describe("Retard", () => {
  const entry = (periodId: string, dayOfWeek = "friday") => ({ periodId, dayOfWeek, classId: "s" });
  it("enseignant : sa première heure de cours si l'horaire est publié ; aucun cours ce jour = ni retard ni absence", () => {
    expect(teacherDay({ published: true, entries: [entry("a2")], classes, ...base })).toEqual({ works: true, hours: { start: "14:00", end: "17:00" }, lateAfter: "14:00" });
    expect(teacherDay({ published: true, entries: [entry("a2", "monday")], classes, ...base }).works).toBe(false);
  });
  it("enseignant sans horaire publié : fin de ses classes attribuées, jamais de retard", () => {
    const day = teacherDay({ published: false, assignedClasses: [matin], classes, ...base });
    expect(day).toEqual({ works: true, hours: { start: "07:30", end: "12:30" }, lateAfter: null });
    expect(presenceState({ arrival: { time: "11:00" }, day, counted: true, ended: true, proof: () => "complete" })).toBe("present");
  });
  it("administratif : journée complète, heures propres, puis exception de la personne", () => {
    const full = schoolFullDay({ classes, ...base }), schedule = { functions: { caissier: [{ from: "2026-12-01", mode: "own_hours", start: "08:00", end: "15:00" }] }, people: { x: [{ from: "2026-12-01", mode: "own_hours", start: "07:30", end: "12:30" }] } };
    expect(staffDay(staffRule(undefined, { personId: "y", functionName: "Secrétaire", date }), full, date)).toMatchObject({ lateAfter: "07:30", hours: { end: "17:00" } });
    expect(staffDay(staffRule(schedule, { personId: "y", functionName: "CAISSIER", date }), full, date)).toMatchObject({ lateAfter: "08:00", hours: { end: "15:00" } });
    expect(staffDay(staffRule(schedule, { personId: "x", functionName: "Caissier", date }), full, date)).toMatchObject({ lateAfter: "07:30", hours: { end: "12:30" } });
    const day = staffDay({ mode: "own_hours", start: "08:00", end: "15:00" }, full, date), at = (time: string) => presenceState({ arrival: { time }, day, counted: true, ended: false, proof: () => "complete" });
    expect([at("08:00"), at("08:01")]).toEqual(["present", "late"]);
  });
  it("sentinelle, vigile, gardien : manuelle seulement, jamais de calcul ; l'Administrateur peut changer", () => {
    for (const functionName of ["Sentinelle", "Vigile", "gardien", "Gardienne", "Agent de sécurité"]) {
      const day = staffDay(staffRule({}, { personId: "g", functionName, date }), { works: true, hours: { start: "07:30", end: "17:00" } }, date);
      for (const arrival of [undefined, { time: "18:05" }]) expect(presenceState({ arrival, day, counted: true, ended: true, proof: () => "complete" })).toBe("info_only");
      expect(presenceState({ manual: { status: "absent" }, day, counted: true, ended: true, proof: () => "complete" })).toBe("manual_absent");
    }
    expect(staffRule({ functions: { gardien: [{ from: date, mode: "full_day" }] } }, { personId: "g", functionName: "Gardien", date }).mode).toBe("full_day");
  });
});

describe("H7 : jours ET heures des administratifs", () => {
  const friday = "2026-12-18", saturday = "2026-12-19", sunday = "2026-12-20";
  const open = { works: true, hours: { start: "07:30", end: "17:00" } }, closed = { works: false, hours: null };
  const cashier = { mode: "own_hours", start: "08:00", end: "12:00", days: ["friday", "saturday"] };
  it("caissier le samedi matin alors que l'école est à 5 jours ; retard et fin selon SES heures", () => {
    expect(staffDay(cashier, closed, saturday)).toEqual({ works: true, hours: { start: "08:00", end: "12:00" }, lateAfter: "08:00" });
    expect(staffDay(cashier, open, "2026-12-17")).toMatchObject({ works: false });
  });
  it("rien de réglé : les jours de l'école ; dimanche toujours fermé ; vacances de l'école respectées", () => {
    expect([staffDay({ mode: "full_day" }, open, friday).works, staffDay({ mode: "full_day" }, closed, saturday).works, staffDay({ mode: "own_hours", start: "08:00", end: "12:00" }, closed, saturday).works]).toEqual([true, false, false]);
    expect(staffDay({ ...cashier, days: ["sunday"] }, open, sunday).works).toBe(false);
    expect(staffDay(cashier, { ...closed, paused: true }, saturday)).toMatchObject({ works: false, paused: true });
  });
  it("journée complète certains jours seulement", () => {
    const rule = { mode: "full_day", days: ["friday"] };
    expect([staffDay(rule, open, friday), staffDay(rule, open, "2026-12-17")]).toMatchObject([{ works: true, lateAfter: "07:30" }, { works: false }]);
  });
});

describe("Pauses et congés : ni absence, ni retard", () => {
  const noel = [pause("Primaire", date, date)], all = [pause(null, date, date)];
  const own = (classId: string, periodId: string) => ({ classId, periodId, dayOfWeek: "friday" });
  const state = (day: object, extra = {}) => presenceState({ day, counted: true, ended: true, proof: () => "complete", ...extra } as never);
  it("cas mixte : l'enseignant garde ses cours de la section ouverte, et son retard part de ce premier cours", () => {
    const entries = [own("p", "m1"), own("s", "a2")];
    expect(teacherDay({ published: true, entries, classes, ...base, pauses: noel })).toEqual({ works: true, hours: { start: "14:00", end: "17:00" }, lateAfter: "14:00" });
    expect(teacherDay({ published: true, entries: [own("p", "m1")], classes, ...base, pauses: noel })).toMatchObject({ works: false, paused: true });
  });
  it("école sans horaire publié, et même sans classe ni période : la pause bloque quand même les absences", () => {
    for (const day of [teacherDay({ published: false, assignedClasses: [matin], classes, ...base, pauses: noel }), teacherDay({ published: false, classes: [], ...base, periods: [], pauses: all }), staffDay({ mode: "full_day" }, schoolFullDay({ classes: [], ...base, periods: [], pauses: all }), date)]) expect(state(day)).toBe("paused");
    expect(staffDay({ mode: "full_day" }, schoolFullDay({ classes, ...base, pauses: noel }), date)).toMatchObject({ works: true, lateAfter: "13:00" });
  });
  it("pendant une pause : absence effacée, jamais de retard, mais une personne venue reste présente", () => {
    const day = { works: false, hours: null, paused: true };
    expect(state(day, { manual: { status: "absent" } })).toBe("paused");
    expect(state(day, { manual: { status: "present" } })).toBe("manual_present");
    expect(state(day, { arrival: { time: "11:00" } })).toBe("present");
  });
  it("un congé, même ajouté après coup, l'emporte sur une absence saisie à la main et sur un retard", () => {
    const day = { works: true, hours: { start: "07:30", end: "12:30" }, lateAfter: "07:30" }, leave = { id: "c" };
    for (const extra of [{}, { manual: { status: "absent" } }, { arrival: { time: "09:00" } }]) expect(state(day, { leave, ...extra })).toBe("on_leave");
  });
});

describe("Absence et dernier mot", () => {
  const day = { works: true, hours: { start: "07:30", end: "12:30" }, lateAfter: "07:30" };
  const state = (extra = {}) => presenceState({ day, counted: true, ended: true, proof: () => "complete" as const, ...extra });
  it("« Absent » seulement après la fin de la vacation ET avec la preuve que tout est arrivé", () => {
    expect(state()).toBe("absent");
    expect(state({ ended: false })).toBe("not_arrived");
    expect(state({ proof: () => "waiting" as const })).toBe("waiting");
    expect(state({ proof: () => "to_verify" as const })).toBe("to_verify");
    expect(state({ day: { ...day, hours: null } })).toBe("unknown_hours");
    expect(state({ day: { works: false, hours: null } })).toBe("no_class");
    expect(state({ counted: false })).toBe("waiting");
  });
  it("la saisie manuelle a toujours le dernier mot, même contre un passage", () => {
    expect(state({ manual: { status: "absent" }, arrival: { time: "07:05" } })).toBe("manual_absent");
    expect(state({ manual: { status: "present" }, proof: () => { throw new Error("jamais appelé"); } })).toBe("manual_present");
  });
  it("preuve du terminal : trou jamais comblé, injoignable, terminal éteint, plusieurs terminaux", () => {
    const full = { covered: [{ from: 0, to: 24 * H }], unreachable: [], passages: 5 };
    const proof = (...terminals: unknown[]) => terminalProof({ terminals, dayStartMs: 0, startMs: 7.5 * H, endMs: 12.5 * H } as never);
    expect(proof(full)).toBe("complete");
    expect(proof()).toBe("waiting");
    expect(proof({ ...full, covered: [{ from: 0, to: 9 * H }, { from: 10 * H, to: 24 * H }] })).toBe("waiting");
    expect(proof({ ...full, covered: [{ from: 0, to: 9 * H }, { from: 9 * H, to: 13 * H }] })).toBe("complete");
    expect(proof({ ...full, covered: [{ from: 0, to: 12 * H }] })).toBe("waiting");
    expect(proof({ ...full, unreachable: [{ from: 7 * H, to: 8 * H }] })).toBe("to_verify");
    expect(proof({ ...full, unreachable: [{ from: H, to: 5 * H }, { from: 13 * H, to: 15 * H }] })).toBe("complete");
    expect(proof({ ...full, passages: 0 })).toBe("to_verify");
    expect(proof(full, { ...full, covered: [] })).toBe("waiting");
    expect(mergeRanges([{ from: 5, to: 6 }, { from: 1, to: 3 }, { from: 2, to: 4 }])).toEqual([{ from: 1, to: 4 }, { from: 5, to: 6 }]);
  });
});
