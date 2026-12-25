// « schoolClosed » pour Acadéa Sync : nuits, jours sans cours, vacances communes à TOUTES les sections (Pacifique, 25/12/2026).
import { describe, expect, it } from "vitest";
import { schoolClosedPeriods } from "./schoolClosed.js";

type Row = Record<string, unknown>;
const LEVELS = ["Maternelle", "Primaire", "CTEB", "Secondaire"];
const classes: Row[] = [["m", "1ère Maternelle", "Maternelle", "morning"], ["p", "1ère Primaire", "Primaire", "morning"], ["c", "7ème CTEB", "CTEB", "morning"], ["s", "1ère Humanité", "Secondaire", "afternoon"]]
  .map(([id, name, section, vacation]) => ({ id, name, section, vacation }));
const period = (id: string, startTime: string, endTime: string, vacation: string): Row => ({ id, startTime, endTime, type: "course", active: true, vacation, dayScope: "weekdays" });
const periods = [period("m1", "07:30", "12:30", "morning"), period("a1", "13:00", "17:00", "afternoon")];
const fiveDays = { schoolDays: ["monday", "tuesday", "wednesday", "thursday", "friday"] };
const pause = (section: string | null, from: string, to: string) => ({ name: "Pause", ranges: [{ section, from, to }] });
const closed = (input: Row = {}) => schoolClosedPeriods({ classes, periods, settings: fiveDays, pauses: [], sections: LEVELS, timeZone: "Africa/Kinshasa", nowMs: Date.parse("2027-02-01T08:00:00Z"), ...input } as never) as { from: string; to: string; pauseUntil?: string }[];
const at = (list: { from: string; to: string }[], instant: string) => list.find((item) => Date.parse(item.from) <= Date.parse(instant) && Date.parse(instant) < Date.parse(item.to));

describe("École fermée pour Acadéa Sync", () => {
  it("jour normal : ouverte de 60 minutes avant le premier cours à la fin du dernier, toutes sections réunies", () => {
    const list = closed();
    expect(list[0]).toEqual({ from: "2027-02-01T00:00:00+01:00", to: "2027-02-01T06:30:00+01:00" });
    expect(list[1]).toEqual({ from: "2027-02-01T17:00:00+01:00", to: "2027-02-02T06:30:00+01:00" });
    // Lundi 12:45, entre les deux vacations : ouverte. Week-end : une seule fermeture, sans « pauseUntil ».
    expect(at(list, "2027-02-01T12:45:00+01:00")).toBeUndefined();
    expect(at(list, "2027-02-06T12:00:00+01:00")).toEqual({ from: "2027-02-05T17:00:00+01:00", to: "2027-02-08T06:30:00+01:00" });
  });
  it("exemple de Pacifique : fermée du 10 au 14 seulement ; dernier jour commun = 14", () => {
    const pauses = [pause("Maternelle", "2027-02-01", "2027-02-15"), pause("Primaire", "2027-02-05", "2027-02-18"), pause("CTEB", "2027-02-10", "2027-02-14"), pause("Secondaire", "2027-02-10", "2027-02-14")];
    const list = closed({ pauses });
    // Du 05 au 09, seuls CTEB (matin) et Secondaire (après-midi) sont ouverts : l'alerte reste active.
    for (const day of ["02", "05", "08", "09"]) expect(at(list, `2027-02-${day}T10:00:00+01:00`)).toBeUndefined();
    expect(at(list, "2027-02-12T10:00:00+01:00")).toMatchObject({ from: "2027-02-09T17:00:00+01:00", pauseUntil: "2027-02-14" });
    expect(list.filter((item) => item.pauseUntil)).toHaveLength(1);
    const later = closed({ pauses, nowMs: Date.parse("2027-02-12T08:00:00Z") });
    // Lundi 15 : le premier cours est celui du CTEB (07:30), la fermeture finit à 06:30.
    expect(later[0]).toEqual({ from: "2027-02-12T00:00:00+01:00", to: "2027-02-15T06:30:00+01:00", pauseUntil: "2027-02-14" });
    expect(at(later, "2027-02-16T10:00:00+01:00")).toBeUndefined();
    expect(at(later, "2027-02-18T10:00:00+01:00")).toBeUndefined();
  });
  it("vacances finies un vendredi : une seule période jusqu'au lundi, dernier jour de vacances = vendredi", () => {
    const list = closed({ pauses: [pause(null, "2027-02-08", "2027-02-12")], nowMs: Date.parse("2027-02-03T08:00:00Z") });
    expect(at(list, "2027-02-13T12:00:00+01:00")).toEqual({ from: "2027-02-05T17:00:00+01:00", to: "2027-02-15T06:30:00+01:00", pauseUntil: "2027-02-12" });
  });
  it("vacances plus longues que 14 jours : la vraie fin commune reste dite", () => {
    expect(closed({ pauses: [pause(null, "2027-01-25", "2027-04-05")] })).toEqual([{ from: "2027-02-01T00:00:00+01:00", to: "2027-02-15T00:00:00+01:00", pauseUntil: "2027-04-05" }]);
  });
  it("une section sans pause garde l'école ouverte à ses heures ; une section que l'école n'a pas ne compte pas", () => {
    const morning = LEVELS.slice(0, 3).map((section) => pause(section, "2027-02-02", "2027-02-02"));
    const list = closed({ pauses: morning });
    // Seul le Secondaire (après-midi) a cours le 02 : ouverte à partir de 12:00.
    expect(at(list, "2027-02-02T11:59:00+01:00")).toEqual({ from: "2027-02-01T17:00:00+01:00", to: "2027-02-02T12:00:00+01:00" });
    const small = closed({ pauses: [pause("Primaire", "2027-02-02", "2027-02-02")], sections: ["Primaire"], classes: classes.slice(1, 2) });
    expect(at(small, "2027-02-02T10:00:00+01:00")).toMatchObject({ pauseUntil: "2027-02-02" });
  });
  it("heures non réglées : pas fermée ce jour-là, même la nuit ; le dimanche et les vacances restent fermés", () => {
    const list = closed({ periods: [], pauses: [pause(null, "2027-02-03", "2027-02-03")] });
    expect(list.map((item) => [item.from.slice(0, 10), item.to.slice(0, 10), item.pauseUntil])).toEqual([["2027-02-03", "2027-02-04", "2027-02-03"], ["2027-02-06", "2027-02-08", undefined], ["2027-02-13", "2027-02-15", undefined]]);
    expect(closed({ classes: [], settings: undefined }).map((item) => item.from.slice(0, 10))).toEqual(["2027-02-07", "2027-02-14"]);
  });
  it("toujours triée, sans chevauchement, au plus 60, au décalage de l'école (Lubumbashi : +02:00)", () => {
    const list = closed({ timeZone: "Africa/Lubumbashi" });
    expect(list.length).toBeLessThanOrEqual(60);
    expect(list.every((item, index) => item.from < item.to && /\+02:00$/.test(item.from) && (!index || Date.parse(list[index - 1].to) < Date.parse(item.from)))).toBe(true);
  });
});
