// La fiche des rappels (« first-course__<école> ») est rangée avec les fiches des terminaux : preuve qu'aucun lecteur ne la prend pour un
// terminal, une panne ou une couverture, même pour une école SANS terminal (demande du 26/12/2026).
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readAttendanceConnection } from "./attendanceConnection.js";
import { readPlatformTerminals } from "./biometricSync.js";
import { runFirstCourseReminders } from "./firstCourseReminder.js";
import { loadPresenceContext, terminalNotice } from "./presenceDay.js";
import { runPresenceRound, runPresenceRounds } from "./presenceRound.js";
import { SCHOOL_OWNED_COLLECTIONS } from "./schoolDeletion.js";
import { coverageOf } from "./terminalCoverage.js";

type Row = Record<string, unknown>;
const at = (time: string) => Date.parse(`2026-12-15T${time}:00+01:00`), CARD = "biometricTerminalCoverage/first-course__a";
function fakeDb(seed: Record<string, Row>) {
  const rows = new Map(Object.entries(seed)), opened: string[] = [];
  const snap = (path: string) => ({ exists: rows.has(path), id: path.split("/").pop(), ref: { path }, data: () => structuredClone(rows.get(path)) });
  const write = (ref: { path: string }, data: Row) => { rows.set(ref.path, structuredClone(data)); };
  const doc = (path: string) => ({ path, get: async () => { opened.push(path); return snap(path); }, set: async (data: Row) => write({ path }, data) });
  const query = (name: string, filters: [string, unknown][]) => ({
    where: (field: string, _op: string, value: unknown) => query(name, [...filters, [field, value]]), limit: () => query(name, filters),
    get: async () => { opened.push(name); const docs = [...rows.keys()].filter((key) => key.startsWith(`${name}/`) && filters.every(([field, value]) => rows.get(key)?.[field] === value)).map(snap); return { docs, size: docs.length, empty: !docs.length }; },
    doc: () => doc(`${name}/auto-${rows.size}`),
  });
  return { rows, opened, db: { doc, collection: (name: string) => query(name, []), batch: () => ({ set: write, commit: async () => undefined }), runTransaction: (run: (t: unknown) => unknown) => run({ get: async (ref: { path: string }) => snap(ref.path), set: write, create: write }) } };
}
const year = { schoolId: "a", schoolYearId: "y" };
const school = { status: "active", name: "C.S Fictif", timeZone: "Africa/Kinshasa", activeSchoolYearId: "y", educationLevels: ["Primaire"] };
/** École SANS terminal, avec un horaire publié : ses enseignants reçoivent les rappels, donc elle reçoit la fiche. */
const seed = (): Record<string, Row> => ({
  "schools/a": school, "users/prof": { role: "teacher", schoolId: "a" }, "teachers/tp": { ...year, userId: "prof" }, "users/dd": { role: "discipline_director", schoolId: "a", sectionIds: ["Primaire"] },
  "classes/p": { ...year, name: "1ère année primaire", section: "Primaire", vacation: "morning" }, "subjects/m": { ...year, name: "Mathématiques" },
  "schedulePeriods/m": { ...year, startTime: "07:30", endTime: "12:30", type: "course", active: true, vacation: "morning", dayScope: "weekdays" },
  "timetables/h": { ...year, status: "PUBLISHED", activePublished: true }, "timetableEntries/1": { ...year, scheduleId: "h", teacherId: "tp", classId: "p", periodId: "m", subjectId: "m", dayOfWeek: "tuesday", active: true },
  "students/e": { ...year, prenom: "Mireille", className: "1ère année primaire", status: "ACTIVE", parentId: "pe" }, "parents/pe": { schoolId: "a", studentIds: ["e"] }, "users/pe": { role: "parent", schoolId: "a", parentId: "pe", status: "active" },
});
/** Tout ce que voient les lecteurs, à trois moments : pendant les cours, au verdict, le soir. */
async function seen(rows: Record<string, Row>) {
  const { db, rows: after } = fakeDb(rows), result: unknown[] = [];
  for (const time of ["08:30", "11:50", "17:30"]) {
    const nowMs = at(time), context = await loadPresenceContext({ db, schoolId: "a", school, nowMs } as never) as unknown as Record<string, unknown>;
    result.push(await readAttendanceConnection({ db, schoolId: "a", timeZone: "Africa/Kinshasa" } as never), context.terminals, context.terminalDownNow, terminalNotice(context as never),
      await runPresenceRound({ db, schoolId: "a", nowMs } as never), await runPresenceRounds({ db, nowMs } as never), await readPlatformTerminals({ db, caller: { role: "super_admin" }, nowMs } as never));
  }
  return { result, written: [...after.keys()].filter((key) => !(key in rows)) };
}
const withCard = async (start: Record<string, Row>) => {
  const { db, rows } = fakeDb(start);
  await runFirstCourseReminders({ db, nowMs: at("06:59"), extra: true } as never);
  expect(rows.get(CARD)).toEqual({ schoolId: "a", date: "2026-12-15", done: ["30|07:30"] });
  return { [CARD]: rows.get(CARD)! };
};

describe("fiche des rappels : jamais prise pour un terminal", () => {
  it("école SANS terminal : aucun terminal, aucune panne, aucun verdict, aucune ligne chez le Super admin ; tout est pareil sans la fiche", async () => {
    const without = await seen(seed()), present = await seen({ ...seed(), ...await withCard(seed()) });
    expect(present).toEqual(without);
    expect(present.written).toEqual([]);
    expect(present.result.slice(0, 4)).toEqual([expect.objectContaining({ connected: false }), [], false, null]);
    expect(JSON.stringify(present.result)).not.toContain("first-course");
  });
  it("école AVEC un terminal : la fiche ne change ni sa couverture, ni sa panne, ni sa ligne", async () => {
    const terminal: Record<string, Row> = { ...seed(), "biometricTerminals/t": { schoolId: "a", status: "connected", lastSyncAt: "2026-12-15T07:00:00Z", firstSync: { schoolId: "a", at: "2026-12-10T06:00:00Z", sure: true } }, "biometricTerminalKeys/k": { schoolId: "a", terminalId: "t", status: "active" },
      "biometricPassages/1": { schoolId: "a", terminalId: "t", receivedAt: "2026-12-10T06:00:00Z", flags: [] },
      "biometricTerminalCoverage/t": { terminalId: "t", schoolId: "a", covered: [{ from: "2026-12-10T06:00:00.000Z", to: "2026-12-15T07:00:00.000Z" }], unreachable: [], state: "unreachable", stateAt: "2026-12-15T07:00:00.000Z", downSince: "2026-12-15T07:00:00.000Z" } };
    const without = await seen(terminal), present = await seen({ ...terminal, ...await withCard(terminal) });
    expect(present).toEqual(without);
    expect(present.result[0]).toMatchObject({ connected: true });
  });
  it("même ouverte par erreur comme une fiche de terminal, elle ne dit rien : ni état, ni panne, ni couverture", async () => {
    expect(coverageOf((await withCard(seed()))[CARD], "a")).toEqual(coverageOf(null, "a"));
  });
  it("personne ne LISTE cet espace, sauf l'effacement d'une école entière, qui doit aussi prendre la fiche", () => {
    const folders = ["api/_lib", "api", "functions/src", "src"], files = folders.flatMap((folder) => (readdirSync(folder, { recursive: folder.endsWith("src") }) as string[]).filter((name) => /\.(js|ts|tsx)$/.test(name) && !/\.test\./.test(name)).map((name) => `${folder}/${name}`));
    const texts = files.map((file) => [file, readFileSync(file, "utf8")] as const);
    expect(files.length).toBeGreaterThan(100);
    expect(texts.filter(([, text]) => /collection(Group)?\(\s*(TERMINAL_COVERAGE|["'`]biometricTerminalCoverage)/.test(text)).map(([file]) => file)).toEqual([]);
    expect(texts.filter(([, text]) => /["'`]biometricTerminalCoverage/.test(text)).map(([file]) => file.replaceAll("\\", "/")).sort()).toEqual(["api/_lib/schoolDeletion.js", "api/_lib/terminalCoverage.js"]);
    expect(SCHOOL_OWNED_COLLECTIONS).toContain("biometricTerminalCoverage");
  });
});
