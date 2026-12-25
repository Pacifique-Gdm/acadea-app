// Calculs de « Vacances et congés » : jours comptés, statuts, reprise, minuit à l'heure de l'école.
import { describe, expect, it } from "vitest";
import { canDelete, daysBetween, leaveOn, pauseOn, pauseStatus, periodStatus, resumeDate, schoolPauseOn, schoolPauseUntil, schoolToday, validDay } from "./leaveRules.js";

const noel = { name: "Vacances de Noël", ranges: [{ section: "Primaire", from: "2026-12-24", to: "2027-01-04" }, { section: "Secondaire", from: "2026-12-24", to: "2027-01-02" }] };

describe("Nombre de jours et statuts", () => {
  it("premier et dernier jour compris, au-delà du mois, de l'année et d'un 29 février", () => {
    expect([["2026-12-24", "2027-01-04"], ["2026-12-24", "2027-01-02"], ["2027-01-15", "2027-01-15"], ["2026-12-01", "2027-03-07"], ["2028-02-28", "2028-03-01"]].map(([from, to]) => daysBetween(from, to))).toEqual([12, 10, 1, 97, 3]);
  });
  it("à venir, en cours (premier et dernier jour), terminé", () => {
    const at = (today: string) => periodStatus({ from: "2026-12-24", to: "2027-01-04" }, today);
    expect(at("2026-12-23")).toEqual({ state: "upcoming", inDays: 1, total: 12 });
    expect(at("2026-12-24")).toEqual({ state: "current", day: 1, total: 12, percent: 8 });
    expect(at("2027-01-04")).toEqual({ state: "current", day: 12, total: 12, percent: 100 });
    expect(at("2027-01-05")).toEqual({ state: "ended", total: 12 });
    expect(periodStatus({ from: "2027-01-15", to: "2027-01-15" }, "2026-12-25")).toMatchObject({ state: "upcoming", inDays: 21, total: 1 });
  });
  it("fin pas encore fixée : en cours, sans total ni barre", () => {
    expect(periodStatus({ from: "2026-12-21", to: null }, "2026-12-25")).toEqual({ state: "current", day: 5, total: null, percent: null });
  });
  it("une pause aux dates différentes reste en cours tant qu'une section est en pause", () => {
    expect(pauseStatus(noel, "2027-01-03")).toMatchObject({ state: "current", day: 11, total: 12, rows: [{ status: { state: "current" } }, { status: { state: "ended" } }] });
    expect(pauseStatus(noel, "2027-01-05").state).toBe("ended");
    expect(pauseStatus(noel, "2026-12-20")).toMatchObject({ state: "upcoming", inDays: 4 });
  });
  it("on supprime seulement ce qui est à venir pour toutes les sections", () => {
    expect([canDelete(noel, "2026-12-23"), canDelete(noel, "2026-12-24"), canDelete({ from: "2026-12-21", to: null }, "2026-12-25")]).toEqual([true, false, false]);
  });
  it("dates impossibles refusées", () => {
    expect(["2026-02-30", "2026-13-01", "24/12/2026", "", null].map(validDay)).toEqual([false, false, false, false, false]);
  });
});

describe("Heure de l'école", () => {
  it("le jour change à minuit à Lubumbashi (UTC+2), une heure avant Kinshasa (UTC+1)", () => {
    const now = Date.parse("2026-12-23T22:30:00Z");
    expect(schoolToday(now, "Africa/Lubumbashi")).toBe("2026-12-24");
    expect(schoolToday(now, "Africa/Kinshasa")).toBe("2026-12-23");
    expect(schoolToday(Date.parse("2026-12-23T22:00:00Z"), "Africa/Lubumbashi")).toBe("2026-12-24");
    expect(schoolToday(Date.parse("2026-12-23T21:59:59Z"), "Africa/Lubumbashi")).toBe("2026-12-23");
  });
});

describe("Qui est en pause ou en congé", () => {
  const sections = ["Primaire", "Secondaire"];
  it("chaque section a ses dates ; l'école est fermée seulement si toutes le sont", () => {
    expect([pauseOn([noel], "Primaire", "2027-01-03"), pauseOn([noel], "Secondaire", "2027-01-03")].map(Boolean)).toEqual([true, false]);
    expect([schoolPauseOn([noel], sections, "2027-01-02"), schoolPauseOn([noel], sections, "2027-01-03")].map(Boolean)).toEqual([true, false]);
    expect(schoolPauseUntil([noel], sections, "2026-12-25")).toBe("2027-01-02");
    expect(schoolPauseUntil([noel], sections, "2027-01-03")).toBeNull();
    expect(Boolean(schoolPauseOn([{ name: "x", ranges: [{ section: null, from: "2026-12-25", to: "2026-12-25" }] }], sections, "2026-12-25"))).toBe(true);
  });
  it("congé sans fin : la personne reste en congé ; jamais une autre personne", () => {
    const leaves = [{ personId: "p", from: "2026-12-21", to: null }];
    expect([leaveOn(leaves, "p", "2027-03-01"), leaveOn(leaves, "p", "2026-12-20"), leaveOn(leaves, "q", "2027-03-01")].map(Boolean)).toEqual([true, false, false]);
  });
  it("reprise : jours réglés de la section ; vacances finies un vendredi = reprise le samedi si elle a cours, sinon le lundi", () => {
    const pause = { name: "Vacances", ranges: [{ section: null, from: "2027-02-08", to: "2027-02-12" }] };
    const hasCourse = (section: string | null, date: string) => section === "Secondaire" || new Date(`${date}T12:00:00Z`).getUTCDay() !== 6;
    expect(resumeDate([pause], "Secondaire", "2027-02-12", { sections, hasCourse })).toBe("2027-02-13");
    expect(resumeDate([pause], "Primaire", "2027-02-12", { sections, hasCourse })).toBe("2027-02-15");
    expect(resumeDate([pause], null, "2027-02-12", { sections, hasCourse })).toBe("2027-02-13");
    // Vacances finies le samedi : jamais le dimanche.
    expect(resumeDate([pause], "Secondaire", "2027-02-13", { sections, hasCourse })).toBe("2027-02-15");
  });
  it("reprise : ni dimanche, ni jour d'une autre pause", () => {
    expect(resumeDate([noel], "Primaire", "2027-01-04")).toBe("2027-01-05");
    expect(resumeDate([noel], "Secondaire", "2027-01-02")).toBe("2027-01-04"); // samedi 2 → lundi 4
    expect(resumeDate([noel], "Secondaire", "2027-01-01")).toBe("2027-01-04"); // vendredi 1 → lundi 4
    const autre = { name: "Journée pédagogique", ranges: [{ section: null, from: "2027-01-05", to: "2027-01-05" }] };
    expect(resumeDate([noel, autre], "Primaire", "2027-01-04")).toBe("2027-01-06");
  });
});

describe("école fermée : seulement les jours où TOUTES ses sections sont en pause en même temps (Pacifique, 25/12/2026)", () => {
  const all = ["Maternelle", "Primaire", "CTEB", "Secondaire"];
  const range = (section: string, from: number, to: number) => ({ name: `Pause ${section}`, ranges: [{ section, from: `2027-02-${String(from).padStart(2, "0")}`, to: `2027-02-${String(to).padStart(2, "0")}` }] });
  const pauses = [range("Maternelle", 1, 15), range("Primaire", 5, 18), range("CTEB", 10, 14), range("Secondaire", 10, 14)];
  const closedDays = (list: typeof pauses, sections: string[]) => Array.from({ length: 20 }, (_, index) => index + 1).filter((day) => schoolPauseOn(list, sections, `2027-02-${String(day).padStart(2, "0")}`));

  it("exemple de Pacifique : fermée du 10 au 14 seulement, ouverte du 01 au 09 et du 15 au 18", () => {
    expect(closedDays(pauses, all)).toEqual([10, 11, 12, 13, 14]);
    for (const day of ["2027-02-10", "2027-02-12", "2027-02-14"]) expect(schoolPauseUntil(pauses, all, day)).toBe("2027-02-14");
    for (const day of ["2027-02-09", "2027-02-15"]) expect(schoolPauseUntil(pauses, all, day)).toBeNull();
  });
  it("une section que l'école n'a pas ne compte pas ; une section sans pause garde l'école ouverte", () => {
    const withoutNursery = pauses.slice(1);
    expect(closedDays(withoutNursery, all)).toEqual([]);
    expect(closedDays(withoutNursery, all.slice(1))).toEqual([10, 11, 12, 13, 14]);
    expect(closedDays(pauses.slice(0, 3), all)).toEqual([]);
  });
  it("le jour change à minuit, heure de l'école", () => {
    const instant = Date.parse("2027-02-14T22:30:00Z");
    expect(schoolPauseUntil(pauses, all, schoolToday(instant, "Africa/Kinshasa"))).toBe("2027-02-14");
    expect(schoolPauseUntil(pauses, all, schoolToday(instant, "Africa/Lubumbashi"))).toBeNull();
  });
});
