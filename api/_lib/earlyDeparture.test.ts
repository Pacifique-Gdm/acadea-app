// Départ anticipé (Pacifique, 26/12/2026) : un essai par détail, son numéro dans le nom. Calcul pur, données inventées.
import { describe, expect, it } from "vitest";
import { checkManualDeparture, departureLabel, DEPARTURE_REASONS, earlyDeparture, studentEnd } from "./earlyDeparture.js";
import { classDay, staffDay, teacherDay } from "./presenceRules.js";

const DATE = "2026-12-15"; // mardi
const period = (id: string, startTime: string, endTime: string, vacation: string) => ({ id, startTime, endTime, vacation, type: "course", active: true, dayScope: "weekdays" });
const periods = [period("m1", "07:30", "08:20", "morning"), period("m2", "11:40", "12:30", "morning"), period("a1", "13:00", "17:00", "afternoon")];
const morning = { id: "p", name: "1ère Primaire", section: "Primaire", vacation: "morning" };
const afternoon = { id: "s", name: "1ère Humanité", section: "Secondaire", vacation: "afternoon" };
const base = { periods, settings: undefined, pauses: [], date: DATE };
const passages = (...times: string[]) => times.map((time) => ({ time, passageId: `bp-${time}` }));
type Input = Parameters<typeof earlyDeparture>[0];
const student = (times: string[], extra: Partial<Input> = {}, schoolClass: unknown = morning) => {
  const day = classDay({ ...base, schoolClass } as never);
  return earlyDeparture({ counted: true, day, leave: null, end: studentEnd(day, "07:30"), times: passages(...times), presence: undefined, manual: undefined, ...extra } as Input);
};

describe("départ anticipé : reconnaître", () => {
  it("D1.1, D3.8 — aucun passage au départ normal : aucun départ, aucun statut « départ non pointé »", () => {
    expect(student(["07:20"])).toBeNull();
    expect(student([])).toBeNull();
  });
  it("D1.2, D2.1, D3.2 — élève : passage avant la fin du dernier cours de SA classe", () => {
    expect(student(["07:20", "10:40"])).toEqual({ time: "10:40", source: "terminal", reason: null, passageId: "bp-10:40" });
    expect(student(["07:20", "12:29"])).toMatchObject({ time: "12:29" });
  });
  it("D3.1 — au moins 25 minutes après l'arrivée ; deux doigts posés de suite ne comptent pas", () => {
    expect(student(["07:20", "07:21"])).toBeNull();
    expect(student(["09:00", "09:24"])).toBeNull();
    expect(student(["09:00", "09:25"])).toMatchObject({ time: "09:25" });
  });
  it("D3.2 — classe de l'après-midi : sa propre fin, jamais celle du matin", () => {
    expect(student(["12:50", "15:00"], {}, afternoon)).toMatchObject({ time: "15:00" });
    expect(student(["12:50", "17:00"], {}, afternoon)).toBeNull();
  });
  it("D3.3 — école sans horaire : heure d'arrivée réglée + 5 h ; rien de réglé : aucun départ automatique", () => {
    const day = classDay({ ...base, periods: [], schoolClass: morning } as never);
    expect(studentEnd(day, "07:30")).toBe("12:30");
    expect(student(["07:20", "12:29"], { day, end: studentEnd(day, "07:30") })).toMatchObject({ time: "12:29" });
    expect(student(["07:20", "12:30"], { day, end: studentEnd(day, "07:30") })).toBeNull();
    expect(studentEnd(day, null)).toBeNull();
    expect(student(["07:20", "10:40"], { day, end: null })).toBeNull();
  });
  it("D2.2, D3.4 — enseignant : avant la fin de SON dernier cours", () => {
    const entries = [{ id: "e", classId: "p", periodId: "m1", dayOfWeek: "tuesday", active: true }];
    const day = teacherDay({ ...base, published: true, entries, assignedClasses: [morning], classes: [morning], sections: ["Primaire"] } as never);
    const on = (time: string) => earlyDeparture({ counted: true, day, end: day.hours?.end, times: passages("07:10", time) } as Input);
    expect(on("08:00")).toMatchObject({ time: "08:00" });
    expect(on("08:20")).toBeNull();
    expect(on("10:40")).toBeNull();
  });
  it("D2.2, D3.5 — administratif : avant la fin de ses « Horaires du personnel »", () => {
    const day = staffDay({ mode: "own_hours", start: "08:00", end: "15:00" }, { works: true, hours: null }, DATE);
    const on = (time: string) => earlyDeparture({ counted: true, day, end: day.hours?.end, times: passages("07:50", time) } as Input);
    expect(on("14:59")).toMatchObject({ time: "14:59" });
    expect(on("15:00")).toBeNull();
  });
  it("D3.6 — « Départ anticipé à 10 h 40 »", () => {
    expect(departureLabel({ time: "10:40", reason: null })).toBe("Départ anticipé à 10\u00a0h\u00a040");
  });
  it("D3.7 — passage à la fin ou après : ignoré", () => {
    expect(student(["07:20", "12:30"])).toBeNull();
    expect(student(["07:20", "12:45"])).toBeNull();
  });
  it("passage reçu en retard après une coupure : l'ordre de réception ne change rien", () => {
    expect(student(["10:40"])).toBeNull();
    expect(student(["10:40", "07:20"])).toEqual(student(["07:20", "10:40"]));
  });
  it("école dont le terminal n'est pas activé : rien, même à la main", () => {
    expect(student(["07:20", "10:40"], { counted: false, manual: { time: "10:40", reason: "Malade" } })).toBeNull();
  });
});

describe("départ anticipé : à la main", () => {
  it("D4.1, D4.2, D4.3, D4.4 — chaque motif, avec l'heure ; le motif suit le départ (renvoyé pour frais)", () => {
    expect(DEPARTURE_REASONS).toEqual(["Renvoyé pour frais", "Malade", "Parent venu le chercher", "Autorisation", "Autre"]);
    for (const reason of DEPARTURE_REASONS.slice(0, 4)) expect(checkManualDeparture({ time: "10:40", reason, other: "" })).toEqual({ time: "10:40", reason });
    const manual = { time: "10:40", reason: "Renvoyé pour frais" };
    expect(student([], { presence: { status: "present" }, manual })).toMatchObject({ time: "10:40", source: "manual", reason: "Renvoyé pour frais" });
    expect(departureLabel(manual)).toBe("Départ anticipé à 10\u00a0h\u00a040 (Renvoyé pour frais)");
  });
  it("D4.3 — sans heure valable : refusé", () => {
    for (const time of ["", "25:00", "10h40", undefined]) expect(checkManualDeparture({ time, reason: "Malade" } as never)).toEqual({ error: "Indiquez l'heure du départ." });
  });
  it("D4.5 — « Autre » : motif écrit obligatoire", () => {
    expect(checkManualDeparture({ time: "10:40", reason: "Autre", other: "  " })).toHaveProperty("error");
    expect(checkManualDeparture({ time: "10:40", reason: "Autre", other: " Deuil   familial " })).toEqual({ time: "10:40", reason: "Deuil familial" });
    expect(checkManualDeparture({ time: "10:40", reason: "Autre", other: "x".repeat(121) })).toHaveProperty("error");
    expect(checkManualDeparture({ time: "10:40", reason: "Inconnu", other: "" })).toHaveProperty("error");
  });
  it("terminal et saisie manuelle : un seul départ", () => {
    expect(student(["07:20", "10:41"], { manual: { time: "10:40", reason: "Malade" } })).toEqual({ time: "10:40", source: "manual", reason: "Malade", passageId: "bp-10:41" });
  });
  it("« Absent » noté à la main garde le dernier mot", () => {
    expect(student(["07:20", "10:40"], { presence: { status: "absent" } })).toBeNull();
  });
});

describe("départ anticipé : jamais ces jours-là", () => {
  const pause = [{ id: "n", name: "Vacances", ranges: [{ section: "Primaire", from: DATE, to: DATE }] }];
  it("D7.1 — pause de sa section ; l'autre section continue", () => {
    expect(student(["07:20", "10:40"], { day: classDay({ ...base, pauses: pause, schoolClass: morning } as never) })).toBeNull();
    expect(classDay({ ...base, pauses: pause, schoolClass: afternoon } as never).works).toBe(true);
  });
  it("D7.2 — en congé", () => {
    expect(student(["07:20", "10:40"], { leave: { from: DATE, to: null } } as never)).toBeNull();
  });
  it("D7.3, D7.4 — jour sans cours, école fermée", () => {
    expect(student(["07:20", "10:40"], { day: classDay({ ...base, date: "2026-12-20", schoolClass: morning } as never) })).toBeNull();
    expect(student(["07:20", "10:40"], { day: { works: false, hours: null, paused: true } } as never)).toBeNull();
  });
});
