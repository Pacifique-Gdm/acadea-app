// « Horaires du personnel » (oui de Pacifique, 25/12/2026) : l'Administrateur seul, par fonction, horaires spéciaux par personne.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fullDayNotice, peopleCountText } from "../../src/modules/biometrics/presenceDesk";
import { staffRule } from "./presenceRules.js";
import { readStaffSchedule, saveStaffSchedule } from "./staffSchedule.js";

type Row = Record<string, unknown>;
const NOW = Date.parse("2026-12-15T15:30:00Z");

function fakeDb(seed: Record<string, Row>) {
  const rows = new Map(Object.entries(seed));
  const snap = (path: string) => ({ exists: rows.has(path), id: path.split("/").pop(), ref: { path }, data: () => rows.get(path) });
  const doc = (path: string) => ({ path, get: async () => snap(path) });
  const query = (name: string, filters: [string, unknown][]) => ({
    where: (field: string, _op: string, value: unknown) => query(name, [...filters, [field, value]]),
    get: async () => ({ docs: [...rows.keys()].filter((key) => key.startsWith(`${name}/`) && filters.every(([field, value]) => rows.get(key)?.[field] === value)).map(snap) }),
    doc: () => doc(`${name}/auto-${rows.size}`),
  });
  const write = (ref: { path: string }, data: Row) => { rows.set(ref.path, data); };
  return { rows, db: { doc, collection: (name: string) => query(name, []), runTransaction: (run: (t: unknown) => unknown) => run({ get: async (ref: { path: string }) => snap(ref.path), set: write, create: write }) } };
}

const seed = (): Record<string, Row> => ({
  "schools/a": { status: "active", timeZone: "Africa/Lubumbashi", activeSchoolYearId: "y" }, "schools/b": { status: "active" },
  "users/admin": { role: "school_admin", schoolId: "a", name: "Admin Fictif" }, "users/sec": { role: "secretary", schoolId: "a", name: "Secrétaire Fictif" },
  "users/dd": { role: "discipline_director", schoolId: "a", name: "Directeur Fictif" },
  "users/caisse1": { role: "cashier", schoolId: "a", name: "Caissier Un" }, "users/caisse2": { role: "cashier", schoolId: "a", name: "Caissier Deux" },
  "users/prof1": { role: "teacher", schoolId: "a", name: "Prof Un" }, "users/caisseb": { role: "cashier", schoolId: "b", name: "Autre École" },
  "personnelProfiles/garde": { personnelId: "garde", schoolId: "a", name: "Gardien Fictif", jobTitle: "Gardien" },
});
const caller = (uid: string, role: string, schoolId = "a") => ({ uid, role, schoolId, name: uid });
const admin = caller("admin", "school_admin");
type View = { functions: { name: string; rule: Row; people: { personId: string; exception: Row | null }[] }[] };
const read = (db: unknown, who = admin, nowMs = NOW) => readStaffSchedule({ db, caller: who, body: { schoolId: "a" }, nowMs } as never) as Promise<View>;
const save = (db: unknown, patch: Row, who = admin, nowMs = NOW) => saveStaffSchedule({ db, caller: who, body: { schoolId: "a", ...patch }, nowMs } as never);
const own = (start: string, end: string) => ({ mode: "own_hours", start, end });

describe("Horaires du personnel", () => {
  it("au départ : journée complète, gardien en présence manuelle seulement, enseignants non compris", async () => {
    const { functions } = await read(fakeDb(seed()).db);
    expect(functions.map((item) => [item.name, item.rule.mode, item.people.length])).toEqual([["Administrateur", "full_day", 1], ["Caissier", "full_day", 2], ["Directeur de discipline", "full_day", 1], ["Gardien", "manual_only", 1], ["Secrétaire", "full_day", 1]]);
  });

  it("une fonction, puis l'horaire spécial d'une personne, puis retour à sa fonction ; tracé au journal", async () => {
    const { db, rows } = fakeDb(seed());
    await save(db, { functionName: "caissier", rule: own("08:00", "15:00") });
    await save(db, { personId: "caisse2", rule: own("07:30", "12:30") });
    const caisse = async () => (await read(db)).functions.find((item) => item.name === "Caissier")!;
    expect(await caisse()).toMatchObject({ rule: own("08:00", "15:00"), people: [{ personId: "caisse2", exception: own("07:30", "12:30") }, { personId: "caisse1", exception: null }] });
    await save(db, { personId: "caisse2", rule: null });
    expect((await caisse()).people[0].exception).toBeNull();
    expect([...rows.values()].filter((item) => item.eventType === "staff_schedule.saved")).not.toHaveLength(0);
    expect([...rows.keys()].filter((key) => key.startsWith("attendance/") || key.startsWith("staffAttendance/"))).toEqual([]);
  });

  it("date du jour : celle de l'école, jamais une date figée ; à la même heure, deux fuseaux donnent deux jours", async () => {
    const at = async (zone: string, time: string) => fullDayNotice((await readStaffSchedule({ db: fakeDb({ ...seed(), "schools/a": { ...seed()["schools/a"], timeZone: zone } }).db, caller: admin, body: { schoolId: "a" }, nowMs: Date.parse(time) } as never)) as never);
    expect(await at("Africa/Kinshasa", "2026-12-15T09:00:00Z")).toMatch(/^Aujourd'hui, mardi 15\/12\/2026/);
    expect(await at("Africa/Kinshasa", "2026-12-28T09:00:00Z")).toMatch(/^Aujourd'hui, lundi 28\/12\/2026/);
    expect(await at("Africa/Kinshasa", "2026-12-28T22:30:00Z")).toMatch(/^Aujourd'hui, lundi 28\/12\/2026/);
    expect(await at("Africa/Lubumbashi", "2026-12-28T22:30:00Z")).toMatch(/^Aujourd'hui, mardi 29\/12\/2026/);
    // Un dimanche : la date du jour d'abord, puis le prochain jour de cours.
    expect(await at("Africa/Kinshasa", "2026-12-27T09:00:00Z")).toMatch(/^Aujourd'hui, dimanche 27\/12\/2026 : pas de cours\. Prochain jour de cours : lundi 28\/12\/2026\./);
  });
  it("textes : « dont 1 avec un horaire spécial », jamais « exception »", () => {
    expect([peopleCountText(1, 0), peopleCountText(2, 0), peopleCountText(2, 1), peopleCountText(3, 2), peopleCountText(1, 1)]).toEqual(["1 personne", "2 personnes", "2 personnes, dont 1 avec un horaire spécial", "3 personnes, dont 2 avec un horaire spécial", "1 personne, avec un horaire spécial"]);
    const screen = readFileSync("src/modules/biometrics/StaffSchedulePage.tsx", "utf8").replace(/\bexception\b(?=[;,) ?!}]| \?\?)/g, "");
    expect(screen).not.toMatch(/exception/i);
    expect(readFileSync("src/modules/menu/MenuModule.tsx", "utf8")).not.toMatch(/exceptions? par personne/i);
  });

  it("changer un horaire ne change pas les jours passés ; le premier choix vaut aussi pour avant", async () => {
    const { db, rows } = fakeDb(seed());
    await save(db, { functionName: "Caissier", rule: own("08:00", "15:00") });
    await save(db, { functionName: "Caissier", rule: own("09:00", "16:00") }, admin, NOW + 3 * 86_400_000);
    const on = (date: string) => (staffRule(rows.get("staffSchedules/a"), { personId: "caisse1", functionName: "Caissier", date }) as { start: string }).start;
    expect([on("2026-12-01"), on("2026-12-17"), on("2026-12-18")]).toEqual(["08:00", "08:00", "09:00"]);
  });

  it("jours et heures : ceux de l'école sans réglage, sinon les jours choisis ; jamais le dimanche", async () => {
    const { db, rows } = fakeDb({ ...seed(), "attendanceSettings/attendance-settings__a__y": { schoolDays: ["monday", "tuesday", "wednesday", "thursday", "friday"] },
      "classes/p": { schoolId: "a", schoolYearId: "y", name: "1ère Primaire", section: "Primaire", vacation: "morning" }, "schedulePeriods/m": { schoolId: "a", schoolYearId: "y", startTime: "07:30", endTime: "12:30", type: "course", active: true, vacation: "morning", dayScope: "weekdays" } });
    // Samedi 19/12/2026 : l'école n'a pas cours, la journée montrée est celle du lundi 21.
    expect(await readStaffSchedule({ db, caller: admin, body: { schoolId: "a" }, nowMs: Date.parse("2026-12-19T08:00:00Z") } as never)).toMatchObject({ today: "2026-12-19", fullDay: { date: "2026-12-21", hours: { start: "07:30", end: "12:30" } }, schoolDays: ["monday", "tuesday", "wednesday", "thursday", "friday"] });
    await save(db, { functionName: "Caissier", rule: { ...own("08:00", "12:00"), days: ["saturday", "monday"] } });
    expect((await read(db)).functions.find((item) => item.name === "Caissier")?.rule).toEqual({ ...own("08:00", "12:00"), days: ["monday", "saturday"] });
    expect([...rows.values()].some((item) => String(item.action).includes("08:00 à 12:00, lundi, samedi"))).toBe(true);
    for (const days of [[], ["sunday"], ["lundi"], "monday"]) await expect(save(db, { functionName: "Caissier", rule: { ...own("08:00", "12:00"), days } })).rejects.toMatchObject({ statusCode: 400 });
  });

  it("Administrateur seulement, dans son école, avec des heures correctes", async () => {
    const { db, rows } = fakeDb(seed());
    for (const who of [caller("sec", "secretary"), caller("dd", "discipline_director"), caller("prof1", "teacher"), caller("admin", "school_admin", "b")]) {
      await expect(read(db, who)).rejects.toMatchObject({ statusCode: 403 });
      await expect(save(db, { functionName: "Caissier", rule: own("08:00", "15:00") }, who)).rejects.toMatchObject({ statusCode: 403 });
    }
    for (const rule of [own("15:00", "08:00"), own("8h", "15:00"), { mode: "autre" }, null]) await expect(save(db, { functionName: "Caissier", rule })).rejects.toMatchObject({ statusCode: 400 });
    for (const patch of [{ personId: "caisseb" }, { personId: "prof1" }, { functionName: "Pilote" }]) await expect(save(db, { ...patch, rule: { mode: "full_day" } })).rejects.toMatchObject({ statusCode: 404 });
    expect(rows.has("staffSchedules/a")).toBe(false);
  });
});
