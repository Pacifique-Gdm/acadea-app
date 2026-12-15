import { beforeEach, describe, expect, it, vi } from "vitest";
import { executeStudyPeriodMutation } from "./studyPeriodMutations.js";
import { readPublishedTimetable } from "./publishedTimetableRead.js";
import { periodsForSchedule, withPublishedHours } from "../../src/modules/studies/publishedHours";
import { otherSectionsOccupancy } from "../../src/modules/studies/sectionTimetable";
import { exportPublishedTimetablePdf } from "../../src/modules/studies/publishedTimetableView";
import { exportFilteredStudySchedulePdf } from "../../src/modules/studies/studySchedulePdf";
import { teacherCourseState } from "../../src/modules/teacher/teacherPortalData";
import type { SchedulePeriod, TimetableEntry } from "../../src/modules/studies/studyTypes";

const pdf = vi.hoisted(() => ({ html: "" }));
vi.mock("../../src/utils/pdf", async (original) => ({ ...await original<typeof import("../../src/utils/pdf")>(), renderAcadPdfPreview: async (input: { sections: unknown }) => { pdf.html = JSON.stringify(input.sections); } }));

// Base en mémoire : vrai code du serveur, données inventées, aucune écriture ailleurs.
const scope = { schoolId: "ecole", schoolYearId: "annee" };
const base = new Map<string, Record<string, any>>();
let written: string[] = [];
const snap = (path: string) => ({ id: path.split("/")[1], exists: base.has(path), data: () => structuredClone(base.get(path)) });
const ref = (path: string) => ({ path, get: async () => snap(path) });
const collection = (name: string, filters: Array<[string, unknown]> = []): any => ({
  where: (field: string, _operator: string, value: unknown) => collection(name, [...filters, [field, value]]), limit: () => collection(name, filters), doc: (id: string) => ref(`${name}/${id}`),
  get: async () => ({ docs: [...base.keys()].filter((key) => key.startsWith(`${name}/`) && filters.every(([field, value]) => base.get(key)![field] === value)).map(snap) }),
});
const put = (path: string, value: Record<string, unknown>) => { written.push(path); base.set(path, structuredClone(value)); };
const db: any = { doc: ref, collection, runTransaction: (run: (tx: unknown) => unknown) => run({ get: (target: { get: () => unknown }) => target.get(), set: (target: { path: string }, value: Record<string, unknown>) => put(target.path, value), update: (target: { path: string }, value: Record<string, unknown>) => put(target.path, { ...base.get(target.path), ...value }) }) };
const row = (name: string) => [...base].filter(([key]) => key.startsWith(`${name}/`)).map(([key, value]) => ({ ...value, id: key.split("/")[1] })) as any[];

const period = (id: string, startTime: string, endTime: string, order: number) => ({ ...scope, label: `${order}e heure`, startTime, endTime, order, type: "course", vacation: "morning", dayScope: "weekdays", active: true, createdBy: "directeur", createdAt: "n", updatedAt: "n" });
const entry = (scheduleId: string, periodId = "h2") => ({ ...scope, scheduleId, periodId, classId: "c1", subjectId: "ma", teacherId: "t1", assignmentId: "a1", dayOfWeek: "monday", active: true });
beforeEach(() => {
  base.clear();
  for (const [path, value] of Object.entries({
    "schools/ecole": { status: "active", educationLevels: ["Primaire", "Secondaire"] }, "schoolYears/annee": { schoolId: "ecole", status: "active" },
    "users/directeur": { role: "study_director", schoolId: "ecole", status: "active", sectionIds: ["Primaire", "Secondaire"] },
    "users/prefet": { role: "study_director", schoolId: "ecole", status: "active", sectionIds: ["Secondaire"] },
    "users/admin": { role: "school_admin", schoolId: "ecole", status: "active" },
    "users/prof": { role: "teacher", schoolId: "ecole", status: "active", name: "Ada Mbuyi", sectionIds: ["Primaire"] },
    "classes/c1": { ...scope, name: "5ème Primaire", section: "Primaire", active: true }, "subjects/ma": { ...scope, name: "Maths" }, "teachers/t1": { ...scope, userId: "prof", firstName: "Ada", lastName: "Mbuyi", status: "active" },
    "schedulePeriods/h1": period("h1", "07:30", "08:20", 1), "schedulePeriods/h2": period("h2", "08:20", "09:10", 2), "schedulePeriods/h3": period("h3", "09:30", "10:20", 3),
    "timetables/v1": { ...scope, status: "PUBLISHED", activePublished: true, version: 1, hourPlan: { blocks: [], free: ["c1|tuesday|h2"] } },
    "timetableEntries/e1": entry("v1"),
    "attendance/p1": { ...scope, studentId: "s1", classId: "c1", date: "2026-12-14", status: "present", arrivalTime: "08:15" },
  })) base.set(path, value);
  written = [];
});
const change = (hours: Record<string, unknown>, uid = "directeur", id = "h2") => {
  const { publishedHours: _kept, ...current } = base.get(`schedulePeriods/${id}`)!;
  return executeStudyPeriodMutation({ db, caller: { uid, role: "study_director", schoolId: "ecole" }, body: { ...scope, action: "study-period-save", item: { ...current, id, ...hours }, expectedUpdatedAt: current.updatedAt } });
};
const read = async (uid = "admin", role = "school_admin") => (await readPublishedTimetable({ db, caller: { uid, role, schoolId: "ecole" }, schoolYearId: "annee" }))!.rows as any[];

describe("heures réservées, sens 2 : changer une heure déjà utilisée", () => {
  it("l'horaire publié et son PDF gardent l'ancienne heure, pour l'école et pour l'Enseignant", async () => {
    const before = [await read(), await read("prof", "teacher")];
    await expect(change({ startTime: "08:30", endTime: "09:20" })).resolves.toEqual({ ok: true });
    expect(base.get("schedulePeriods/h2")).toMatchObject({ startTime: "08:30", endTime: "09:20", publishedHours: { v1: { startTime: "08:20", endTime: "09:10" } } });
    const rows = await read();
    expect([rows, await read("prof", "teacher")]).toEqual(before);
    expect(rows.map((item) => [item.kind, item.startTime, item.endTime])).toEqual([["course", "08:20", "09:10"], ["free", "08:20", "09:10"]]);
    await exportPublishedTimetablePdf({ school: {} as never, year: { name: "2026-2027" } as never, rows, filters: { type: "class", value: "" } });
    expect(pdf.html).toContain("08:20–09:10"); expect(pdf.html).not.toContain("08:30");
  });

  it("n'écrit que la période : horaires, créneaux et présences ne bougent pas", async () => {
    const others = () => JSON.stringify([...base].filter(([key]) => key !== "schedulePeriods/h2"));
    const before = others();
    await change({ startTime: "08:30", endTime: "09:20" });
    expect(written).toEqual(["schedulePeriods/h2"]); expect(others()).toBe(before);
  });

  it("le nouvel horaire publié prend la nouvelle heure ; un deuxième changement garde la bonne heure à chacun", async () => {
    await change({ startTime: "08:30", endTime: "09:20" });
    base.set("timetables/v1", { ...base.get("timetables/v1"), activePublished: false });
    base.set("timetables/v2", { ...scope, status: "PUBLISHED", activePublished: true, version: 2 }); base.set("timetableEntries/e2", entry("v2"));
    expect((await read())[0].startTime).toBe("08:30");
    await change({ startTime: "08:35", endTime: "09:25" });
    expect((await read())[0].startTime).toBe("08:30");
    expect(base.get("schedulePeriods/h2")!.publishedHours).toEqual({ v1: { startTime: "08:20", endTime: "09:10" }, v2: { startTime: "08:30", endTime: "09:20" } });
  });

  it("un horaire seulement validé ne fige rien : il devra être généré de nouveau", async () => {
    base.set("timetables/v1", { ...scope, status: "VALID", version: 1 });
    await change({ startTime: "08:30", endTime: "09:20" });
    expect(base.get("schedulePeriods/h2")).not.toHaveProperty("publishedHours");
  });

  it("refuse une heure qui en chevauche une autre, et tout autre changement qu'une heure", async () => {
    await expect(change({ startTime: "08:10", endTime: "09:00" })).rejects.toMatchObject({ code: "overlapping-period" });
    await expect(change({ startTime: "08:50", endTime: "09:40" })).rejects.toMatchObject({ code: "overlapping-period" });
    for (const other of [{ label: "Autre" }, { order: 8 }, { type: "recess" }, { vacation: "afternoon" }, { active: false }]) await expect(change({ startTime: "08:30", endTime: "09:20", ...other })).rejects.toMatchObject({ code: "established-schedule" });
    expect(written).toEqual([]);
  });

  it("une heure commune à toute l'école ne change pas depuis un compte limité à sa section", async () => {
    await expect(change({ startTime: "08:30", endTime: "09:20" }, "prefet")).rejects.toMatchObject({ status: 403 });
    expect(written).toEqual([]);
  });

  it("le navigateur ne peut pas écrire lui-même les heures gardées", async () => {
    await expect(change({ startTime: "08:30", endTime: "09:20", publishedHours: { v1: { startTime: "05:00", endTime: "06:00" } } })).rejects.toMatchObject({ status: 400 });
  });

  it("Direction (écran et PDF), portail Enseignant et autres sections lisent l'heure gardée", async () => {
    await change({ startTime: "08:30", endTime: "09:20" });
    const periods = row("schedulePeriods") as SchedulePeriod[], entries = row("timetableEntries") as TimetableEntry[];
    const hours = (id?: string) => periodsForSchedule(periods, id).find((item) => item.id === "h2")!.startTime;
    expect([hours("v1"), hours("v2"), hours()]).toEqual(["08:20", "08:30", "08:30"]);
    await exportFilteredStudySchedulePdf({ school: {} as never, year: { name: "2026-2027" } as never, entries, teachers: [], classes: [], assignments: [], subjects: [], periods: periodsForSchedule(periods, "v1"), rooms: [], filterLabel: "Tous" });
    expect(pdf.html).toContain("08:20 – 09:10");
    const teacher = withPublishedHours([...entries, { ...entries[0], id: "e2", scheduleId: "v2", dayOfWeek: "tuesday" }], periods);
    const at = (date: string) => teacherCourseState(teacher.entries, teacher.periods, new Date(date), "UTC", true).status;
    expect(at("2026-12-14T08:25:00Z")).toBe("during"); expect(at("2026-12-15T08:25:00Z")).toBe("before");
    expect(otherSectionsOccupancy({ entries, periods })[0]).toMatchObject({ startTime: "08:20", endTime: "09:10" });
    // Sans changement d'heure, rien n'est recopié.
    const plain = periods.map(({ publishedHours: _kept, ...item }) => item as SchedulePeriod);
    expect(withPublishedHours(entries, plain)).toEqual({ entries, periods: plain }); expect(periodsForSchedule(plain, "v1")).toBe(plain);
  });
});
