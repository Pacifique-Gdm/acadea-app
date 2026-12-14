import { describe, expect, it } from "vitest";
import { readPublishedTimetable } from "./publishedTimetableRead.js";
import { executeTimetableBlocks } from "./timetableBlocks.js";

const scope = { schoolId: "s", schoolYearId: "y" };
function memory(extra = {}) {
  const data = new Map(Object.entries({
    "schools/s": { status: "active", educationLevels: ["Primaire", "Secondaire"] }, "schoolYears/y": { schoolId: "s", status: "active" },
    "users/ecole": { role: "study_director", schoolId: "s", sectionIds: ["Primaire", "Secondaire"] },
    "users/prefet": { role: "study_director", studyFunction: "prefect_of_studies", schoolId: "s", sectionIds: ["Secondaire"] },
    "users/primaire": { role: "study_director", schoolId: "s", sectionIds: ["Primaire"] },
    "users/vide": { role: "study_director", schoolId: "s" },
    "users/admin": { role: "school_admin", schoolId: "s", status: "active" },
    "timetableBlocks/s__y": { ...scope, blocks: [
      { id: "ecole", label: "Réunion", days: ["friday"], ranges: [{ startTime: "11:10", endTime: "12:00" }], updatedAt: "1" },
      { id: "prim", label: "Sport du Primaire", section: "Primaire", days: ["wednesday"], ranges: [{ startTime: "10:20", endTime: "11:10" }], updatedAt: "1" },
      { id: "sec", label: "Laboratoire", section: "Secondaire", days: ["monday"], ranges: [{ startTime: "08:00", endTime: "09:00" }], updatedAt: "1" },
    ] }, ...extra,
  }));
  const snapshot = (path) => ({ id: path.split("/")[1], exists: data.has(path), data: () => data.get(path) });
  const db = {
    doc: (path) => ({ path, get: async () => snapshot(path) }),
    collection(name) {
      const filters = [];
      const query = { where(field, _operator, value) { filters.push([field, value]); return query; }, limit: () => query, doc: (id) => db.doc(`${name}/${id}`),
        get: async () => ({ docs: [...data.keys()].filter((path) => path.startsWith(`${name}/`) && filters.every(([field, value]) => data.get(path)[field] === value)).map(snapshot) }) };
      return query;
    },
    runTransaction: (run) => run({ get: async (ref) => snapshot(ref.path), set: (ref, value) => data.set(ref.path, value) }),
  };
  return { db, data };
}
const caller = (uid) => ({ uid, role: "study_director", schoolId: "s" });
const call = (db, uid, action, body = {}) => executeTimetableBlocks({ db, caller: caller(uid), body: { ...scope, action: `hour-blocks-${action}`, ...body } });
const block = { label: "Sport", days: ["tuesday"], ranges: [{ startTime: "10:20", endTime: "11:10" }] };
const ids = (result) => result.blocks.map((item) => item.id).sort();

describe("heures bloquées : qui voit et qui change", () => {
  it("un compte de toute l'école voit et change tout", async () => {
    const { db } = memory();
    const result = await call(db, "ecole", "list");
    expect(ids(result)).toEqual(["ecole", "prim", "sec"]);
    expect(result.blocks.every((item) => item.canManage)).toBe(true);
    expect((await call(db, "ecole", "save", { block })).blocks).toHaveLength(4);
  });
  it("un Préfet d'une seule section ne voit pas l'autre section, et voit sans pouvoir changer ceux de l'école", async () => {
    const { db, data } = memory();
    const result = await call(db, "prefet", "list");
    expect(result.blocks.map((item) => [item.id, item.canManage]).sort()).toEqual([["ecole", false], ["sec", true]]);
    expect(JSON.stringify(result)).not.toContain("Sport du Primaire");
    await expect(call(db, "prefet", "remove", { blockId: "prim", expectedUpdatedAt: "1" })).rejects.toMatchObject({ status: 404 });
    await expect(call(db, "prefet", "save", { block: { ...block, id: "prim" }, expectedUpdatedAt: "1" })).rejects.toMatchObject({ status: 404 });
    await expect(call(db, "prefet", "remove", { blockId: "ecole", expectedUpdatedAt: "1" })).rejects.toMatchObject({ status: 403 });
    await expect(call(db, "prefet", "save", { block })).rejects.toMatchObject({ status: 403 });
    await expect(call(db, "prefet", "save", { block: { ...block, section: "Primaire" } })).rejects.toMatchObject({ status: 403 });
    // Il ne peut pas non plus déplacer le sien vers une autre section ou toute l'école.
    await expect(call(db, "prefet", "save", { block: { ...block, id: "sec", section: "Primaire" }, expectedUpdatedAt: "1" })).rejects.toMatchObject({ status: 403 });
    expect(data.get("timetableBlocks/s__y").blocks).toHaveLength(3);
  });
  it("il règle sa section sans toucher aux autres", async () => {
    const { db, data } = memory();
    const saved = await call(db, "prefet", "save", { block: { ...block, section: "Secondaire" } });
    expect(saved.blocks).toHaveLength(3);
    await call(db, "prefet", "remove", { blockId: "sec", expectedUpdatedAt: "1" });
    const stored = data.get("timetableBlocks/s__y").blocks;
    expect(stored.map((item) => item.label)).toEqual(["Réunion", "Sport du Primaire", "Sport"]);
    expect(stored.at(-1)).toMatchObject({ section: "Secondaire", updatedBy: "prefet" });
  });
  it("une section confiée à un responsable désigné n'est réglée que par lui, mais reste visible", async () => {
    const { db } = memory({ "sectionSettingsManagers/s": { schoolId: "s", managers: { Secondaire: { userId: "autre" } } } });
    expect((await call(db, "prefet", "list")).blocks.find((item) => item.id === "sec").canManage).toBe(false);
    await expect(call(db, "prefet", "remove", { blockId: "sec", expectedUpdatedAt: "1" })).rejects.toMatchObject({ status: 403 });
  });
  it("compte sans section, autre école, autre rôle : rien", async () => {
    const { db } = memory();
    expect(ids(await call(db, "vide", "list"))).toEqual(["ecole"]);
    await expect(call(db, "vide", "save", { block })).rejects.toMatchObject({ status: 403 });
    await expect(executeTimetableBlocks({ db, caller: { uid: "ecole", role: "study_director", schoolId: "autre" }, body: { ...scope, action: "hour-blocks-list" } })).rejects.toMatchObject({ status: 403 });
    await expect(executeTimetableBlocks({ db, caller: { uid: "admin", role: "school_admin", schoolId: "s" }, body: { ...scope, action: "hour-blocks-list" } })).rejects.toMatchObject({ status: 403 });
  });
  it("refuse une valeur changée entre-temps, une année fermée et une saisie incomplète", async () => {
    const { db, data } = memory();
    await expect(call(db, "ecole", "remove", { blockId: "sec", expectedUpdatedAt: "0" })).rejects.toMatchObject({ status: 409 });
    for (const wrong of [{ label: " " }, { days: [] }, { days: ["sunday"] }, { ranges: [] }, { ranges: [{ startTime: "10:00", endTime: "09:00" }] }, { section: "Lycée" }, { vacation: "nuit" }]) {
      await expect(call(db, "ecole", "save", { block: { ...block, ...wrong } })).rejects.toMatchObject({ status: 400 });
    }
    data.set("schoolYears/y", { schoolId: "s", status: "archived" });
    await expect(call(db, "ecole", "save", { block })).rejects.toMatchObject({ status: 403 });
    expect(ids(await call(db, "ecole", "list"))).toHaveLength(3);
  });
});

describe("place des heures libres : qui voit et qui change", () => {
  const place = (db, uid, body) => call(db, uid, "placement-save", body);
  it("sans réglage : « Laisser Acadéa choisir » pour toute l'école", async () => {
    const { db } = memory();
    expect((await call(db, "ecole", "list")).placement).toEqual({ school: "auto", sections: {}, canManageSchool: true, manageableSections: ["Primaire", "Secondaire"] });
    expect((await call(db, "prefet", "list")).placement).toMatchObject({ school: "auto", canManageSchool: false, manageableSections: ["Secondaire"] });
  });
  it("le compte de toute l'école règle l'école ; une section peut garder son propre choix ou reprendre celui de l'école", async () => {
    const { db, data } = memory();
    const school = (await place(db, "ecole", { placement: "end" })).placement;
    expect(school).toMatchObject({ school: "end", sections: {} });
    const section = (await place(db, "ecole", { section: "Primaire", placement: "start", expectedUpdatedAt: school.updatedAt })).placement;
    expect(section).toMatchObject({ school: "end", sections: { Primaire: "start" } });
    const back = (await place(db, "ecole", { section: "Primaire", placement: "school", expectedUpdatedAt: section.updatedAt })).placement;
    expect(back.sections).toEqual({});
    expect(data.get("timetableBlocks/s__y").blocks).toHaveLength(3);
  });
  it("le Préfet règle seulement sa section, et ne voit jamais le choix d'une autre section", async () => {
    const { db, data } = memory();
    const primary = (await place(db, "ecole", { section: "Primaire", placement: "middle" })).placement;
    await expect(place(db, "prefet", { placement: "end", expectedUpdatedAt: primary.updatedAt })).rejects.toMatchObject({ status: 403 });
    await expect(place(db, "prefet", { section: "Primaire", placement: "end", expectedUpdatedAt: primary.updatedAt })).rejects.toMatchObject({ status: 403 });
    const listed = await call(db, "prefet", "list");
    expect(listed.placement.sections).toEqual({});
    expect(JSON.stringify(listed)).not.toContain("middle");
    const own = (await place(db, "prefet", { section: "Secondaire", placement: "end", expectedUpdatedAt: primary.updatedAt })).placement;
    expect(own.sections).toEqual({ Secondaire: "end" });
    expect(data.get("timetableBlocks/s__y").freeHourPlacement.sections).toEqual({ Primaire: "middle", Secondaire: "end" });
  });
  it("changer une heure bloquée garde le choix ; une valeur inconnue, un choix changé entre-temps ou une année fermée sont refusés", async () => {
    const { db, data } = memory();
    const saved = (await place(db, "ecole", { placement: "start" })).placement;
    await call(db, "ecole", "save", { block });
    expect(data.get("timetableBlocks/s__y").freeHourPlacement).toMatchObject({ school: "start", updatedBy: "ecole" });
    await expect(place(db, "ecole", { placement: "end" })).rejects.toMatchObject({ status: 409 });
    for (const wrong of [{ placement: "nuit" }, { placement: "school" }, { section: "Lycée", placement: "end" }]) {
      await expect(place(db, "ecole", { ...wrong, expectedUpdatedAt: saved.updatedAt })).rejects.toMatchObject({ status: 400 });
    }
    data.set("schoolYears/y", { schoolId: "s", status: "archived" });
    await expect(place(db, "ecole", { placement: "end", expectedUpdatedAt: saved.updatedAt })).rejects.toMatchObject({ status: 403 });
  });
  it("un responsable désigné pour une section est le seul à la régler", async () => {
    const { db } = memory({ "sectionSettingsManagers/s": { schoolId: "s", managers: { Secondaire: { userId: "autre" } } } });
    expect((await call(db, "prefet", "list")).placement.manageableSections).toEqual([]);
    await expect(place(db, "prefet", { section: "Secondaire", placement: "end" })).rejects.toMatchObject({ status: 403 });
  });
});

describe("heures bloquées : horaire publié", () => {
  const period = (startTime, endTime) => ({ ...scope, label: "Heure", startTime, endTime });
  const entry = (scheduleId, classId, periodId, teacherId) => ({ ...scope, scheduleId, classId, periodId, teacherId, dayOfWeek: "monday", subjectId: "m", assignmentId: "a" });
  const published = (extra = {}) => ({
    "timetables/ecole": { ...scope, status: "PUBLISHED", activePublished: true, version: 2, hourPlan: {
      blocks: [{ id: "ecole", label: "Réunion figée", days: ["friday"], ranges: [{ startTime: "11:10", endTime: "12:00" }] }, { id: "prim", label: "Sport figé", section: "Primaire", days: ["wednesday"], ranges: [{ startTime: "10:20", endTime: "11:10" }] }],
      free: ["p1|monday|h2", "h3|tuesday|h1"] } },
    "timetableEntries/1": entry("ecole", "p1", "h1", "t1"), "timetableEntries/2": entry("ecole", "h3", "h1", "t2"),
    "schedulePeriods/h1": period("08:00", "09:00"), "schedulePeriods/h2": period("09:00", "10:00"),
    "classes/p1": { ...scope, name: "1ère Primaire", section: "Primaire" }, "classes/h3": { ...scope, name: "3ème Humanité", section: "Secondaire" },
    "subjects/m": { ...scope, name: "Mathématiques" }, "teachers/t1": { ...scope, firstName: "Ada", status: "active", userId: "prof" }, "teachers/t2": { ...scope, firstName: "Béa", status: "active" },
    "users/prof": { role: "teacher", schoolId: "s", status: "active", name: "Ada" }, ...extra,
  });
  const read = async (uid, role, extra) => (await readPublishedTimetable({ db: memory(published(extra)).db, caller: { uid, role, schoolId: "s" }, schoolYearId: "y" })).rows;
  const short = (rows) => rows.map((row) => `${row.kind ?? "-"} ${row.dayOfWeek} ${row.startTime} ${row.classLabel} ${row.subjectLabel}`);

  it("montre la copie figée, pas les blocages d'aujourd'hui", async () => {
    expect(short(await read("admin", "school_admin"))).toEqual([
      "course monday 08:00 1ère Primaire Mathématiques", "course monday 08:00 3ème Humanité Mathématiques", "free monday 09:00 1ère Primaire Heure libre (étude)",
      "free tuesday 08:00 3ème Humanité Heure libre (étude)", "blocked wednesday 10:20 Section Primaire Sport figé", "blocked friday 11:10 Toute l’école Réunion figée"]);
  });
  it("le Préfet du Secondaire ne voit rien du Primaire", async () => {
    const rows = await read("prefet", "study_director");
    expect(short(rows)).toEqual(["course monday 08:00 3ème Humanité Mathématiques", "free tuesday 08:00 3ème Humanité Heure libre (étude)", "blocked friday 11:10 Toute l’école Réunion figée"]);
    expect(JSON.stringify(rows)).not.toContain("Primaire");
  });
  it("l'enseignant voit ses cours et les heures bloquées de ses classes", async () => {
    expect(short(await read("prof", "teacher"))).toEqual(["course monday 08:00 1ère Primaire Mathématiques", "blocked wednesday 10:20 Section Primaire Sport figé", "blocked friday 11:10 Toute l’école Réunion figée"]);
  });
  it("une section qui a publié le sien remplace ses heures bloquées et libres", async () => {
    const rows = await read("admin", "school_admin", {
      "timetables/prim": { ...scope, status: "PUBLISHED", activePublished: true, version: 3, sectionId: "Primaire", hourPlan: { blocks: [{ id: "n", label: "Lecture", section: "Primaire", days: ["tuesday"], ranges: [{ startTime: "08:00", endTime: "09:00" }] }], free: ["p1|friday|h1"] } },
      "timetableEntries/3": entry("prim", "p1", "h2", "t1"),
    });
    expect(short(rows)).toEqual(["course monday 08:00 3ème Humanité Mathématiques", "course monday 09:00 1ère Primaire Mathématiques", "free tuesday 08:00 3ème Humanité Heure libre (étude)",
      "blocked tuesday 08:00 Section Primaire Lecture", "free friday 08:00 1ère Primaire Heure libre (étude)", "blocked friday 11:10 Toute l’école sauf Primaire Réunion figée"]);
  });
  it("un ancien horaire publié garde exactement ses lignes d'avant, même si des blocages existent", async () => {
    const rows = await read("admin", "school_admin", { "timetables/ecole": { ...scope, status: "PUBLISHED", activePublished: true, version: 2 } });
    expect(rows).toHaveLength(2);
    expect(Object.keys(rows[0]).sort()).toEqual(["classLabel", "dayOfWeek", "periodLabel", "startTime", "subjectLabel", "teacherDisplayName"]);
  });
});
