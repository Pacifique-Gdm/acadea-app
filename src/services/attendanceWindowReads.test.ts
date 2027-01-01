import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDocs } from "firebase/firestore";
import type { AppUser } from "../types";
import { attendanceRecordId } from "../utils/attendance";

// Lot lectures 2, étape 6 : les présences ne sont plus lues pour toute l'année.
type Query = { path: string; constraints: Array<{ field: string; op: string; value: unknown }> };
const calls = vi.hoisted(() => ({ queries: [] as Array<{ path: string; constraints: Array<{ field: string; op: string; value: unknown }> }>, getDoc: vi.fn() }));
vi.mock("../firebase", () => ({ db: {}, firebaseReady: true }));
vi.mock("firebase/firestore", async (importOriginal) => ({
  ...await importOriginal<typeof import("firebase/firestore")>(),
  collection: vi.fn((_db: unknown, path: string) => path),
  where: vi.fn((field: string, op: string, value: unknown) => ({ field, op, value })),
  query: vi.fn((path: string, ...constraints: unknown[]) => ({ path, constraints })),
  getDocs: vi.fn(async (request: Query) => { calls.queries.push(request); return { docs: [], metadata: { fromCache: false } }; }),
  doc: vi.fn((_db: unknown, path: string, id: string) => ({ path, id })),
  getDoc: calls.getDoc,
}));

import { attendanceDateInWindow, attendanceWindowDates, existingAttendanceRecordIds, loadAttendanceDates, loadDisciplineOfflineData, loadDisciplineYearData, loadFirestoreYearData, readAttendanceDay, startSchoolRefresh } from "./firestoreData";

const user = (role: AppUser["role"]) => ({ id: "user-a", name: "Test", role, schoolId: "school-a", status: "active" } as AppUser);
const attendanceQueries = () => calls.queries.filter((request) => request.path === "attendance");
const dateFilter = (request: Query) => request.constraints.find((constraint) => constraint.field === "attendanceDate");

beforeEach(() => { calls.queries = []; calls.getDoc.mockReset(); });

describe("lot lectures 2 — présences : fenêtre de 31 jours au lieu de toute l'année", () => {
  it("la fenêtre couvre les 31 derniers jours (aujourd'hui compris) et les 7 prochains", () => {
    const dates = attendanceWindowDates(new Date(2026, 11, 1));
    expect(dates).toHaveLength(38);
    expect(dates[0]).toBe("2026-11-01");
    expect(dates).toContain("2026-12-01");
    expect(dates.at(-1)).toBe("2026-12-08");
    expect(attendanceDateInWindow("2026-10-31", new Date(2026, 11, 1))).toBe(false);
    expect(attendanceDateInWindow("2026-11-01", new Date(2026, 11, 1))).toBe(true);
  });

  it("le Directeur de discipline lit les présences avec une contrainte de date (2 requêtes au plus)", async () => {
    await loadDisciplineYearData(user("discipline_director"), "year-a");
    const requests = attendanceQueries();
    expect(requests.length).toBeGreaterThan(0);
    expect(requests.length).toBeLessThanOrEqual(2);
    for (const request of requests) {
      expect(dateFilter(request)?.op).toBe("in");
      expect((dateFilter(request)?.value as string[]).length).toBeLessThanOrEqual(30);
    }
    expect(requests.flatMap((request) => dateFilter(request)?.value as string[])).toEqual(attendanceWindowDates());
  });

  // Gain 2 « Alléger Acadéa » (23/12/2026, accord de Pacifique) : aucun écran de l'Administrateur ne lit les fiches.
  it("l'Administrateur ne lit plus aucune fiche de présence (actualisation et rechargement de l'année)", async () => {
    const task = startSchoolRefresh(user("school_admin"), "year-a", vi.fn());
    await task.done;
    task.stop();
    await loadFirestoreYearData(user("school_admin"), "year-a");
    expect(attendanceQueries()).toHaveLength(0);
    expect(calls.queries.some((request) => request.path === "attendanceSettings")).toBe(true);
  });

  it("le mode hors ligne du Directeur de discipline ne lit plus messages, notifications, parents, valves ni sanctions", async () => {
    const loaded = await loadDisciplineOfflineData(user("discipline_director"), "year-a");
    expect(loaded).toEqual({ students: [], attendance: [] });
    const paths = new Set(calls.queries.map((request) => request.path));
    for (const path of ["messages", "notifications", "parents", "valves", "disciplineSanctions"]) expect(paths.has(path)).toBe(false);
    expect(paths.has("students")).toBe(true);
    expect(attendanceQueries().every((request) => dateFilter(request)?.op === "in")).toBe(true);
    const offline = readFileSync(new URL("./offlineContext.ts", import.meta.url), "utf8");
    expect(offline).toContain("await loadDisciplineOfflineData(user, year.id)");
    expect(offline).not.toContain("loadDisciplineYearData");
  });

  it("une semaine hors de la fenêtre est lue à la demande, seulement pour ses dates", async () => {
    await loadAttendanceDates("school-a", "year-a", ["2026-09-07", "2026-09-08"]);
    expect(attendanceQueries()).toHaveLength(1);
    expect(dateFilter(attendanceQueries()[0])?.value).toEqual(["2026-09-07", "2026-09-08"]);
    const drawer = readFileSync(new URL("../components/discipline/DisciplineAttendanceDrawer.tsx", import.meta.url), "utf8");
    const portal = readFileSync(new URL("../modules/discipline/DisciplinePortal.tsx", import.meta.url), "utf8");
    expect(drawer).toContain("onShowWeek(shownWeekKeys)");
    expect(drawer).toContain("weekRecords = onShowWeek ? await onShowWeek(shownWeekKeys) : []");
    expect(portal).toContain("onShowWeek={stableLoadAttendanceWeek}");
    expect(portal).toContain("const missing = dates.filter((date) => !attendanceDateInWindow(date));");
  });

  it("ouvrir une classe relit ses élèves au serveur, 30 au plus par lecture, même un jour déjà chargé", async () => {
    await readAttendanceDay("school-a", "year-a", "2026-12-31", Array.from({ length: 31 }, (_, index) => `eleve-${index}`));
    expect(attendanceQueries().map((request) => (request.constraints.find((item) => item.field === "studentId")?.value as string[]).length)).toEqual([30, 1]);
    expect(attendanceQueries().every((request) => (dateFilter(request)?.value as string[])[0] === "2026-12-31")).toBe(true);
  });

  it("l'enregistrement manuel à une date ancienne vérifie l'existence de la fiche avant de la créer", async () => {
    const id = attendanceRecordId("school-a", "year-a", "eleve-existant", "2026-09-07");
    vi.mocked(getDocs).mockImplementationOnce(async (request) => { calls.queries.push(request as unknown as Query); return { docs: [{ id, data: () => ({ studentId: "eleve-existant", attendanceDate: "2026-09-07" }) }], metadata: { fromCache: false } } as never; });
    await expect(existingAttendanceRecordIds("school-a", "year-a", ["eleve-existant", "eleve-nouveau"].map((studentId) => ({ studentId, attendanceDate: "2026-09-07" })))).resolves.toEqual(new Set([id]));
    // Par recherche, jamais fiche par fiche : les règles refusent la lecture d'une fiche qui n'existe pas.
    expect(calls.getDoc).not.toHaveBeenCalled();
    expect(attendanceQueries()[0]!.constraints).toEqual([{ field: "schoolId", op: "==", value: "school-a" }, { field: "schoolYearId", op: "==", value: "year-a" }, { field: "attendanceDate", op: "in", value: ["2026-09-07"] }, { field: "studentId", op: "in", value: ["eleve-existant", "eleve-nouveau"] }]);
    // Une réponse qui ne vient pas du serveur arrête l'enregistrement.
    vi.mocked(getDocs).mockResolvedValueOnce({ docs: [], metadata: { fromCache: true } } as never);
    await expect(existingAttendanceRecordIds("school-a", "year-a", [{ studentId: "eleve-nouveau", attendanceDate: "2026-09-07" }])).rejects.toThrow();
    // Une panne de lecture l'arrête aussi : jamais « aucune fiche » par erreur.
    vi.mocked(getDocs).mockRejectedValueOnce(Object.assign(new Error("panne"), { code: "unavailable" }));
    await expect(existingAttendanceRecordIds("school-a", "year-a", [{ studentId: "eleve-nouveau", attendanceDate: "2026-09-07" }])).rejects.toThrow();
    const portal = readFileSync(new URL("../modules/discipline/DisciplinePortal.tsx", import.meta.url), "utf8");
    const save = portal.slice(portal.indexOf("async function saveManualAttendance("), portal.indexOf("persistFirestorePatch({ attendance: records"));
    expect(save).toContain("(await existingAttendanceRecordIds(school.id, year.id, unknownOld)).forEach((id) => existingAttendanceIds.add(id));");
    expect(save.indexOf("existingAttendanceRecordIds(school.id, year.id, unknownOld)")).toBeLessThan(save.indexOf("if (existingAttendanceIds.has(recordId))"));
    // Fiche existante : comptée et passée, avant toute création.
    expect(save).toMatch(/if \(existingAttendanceIds\.has\(recordId\)\) \{\s*existing \+= 1;\s*continue;\s*\}/);
    expect(save.indexOf("if (existingAttendanceIds.has(recordId))")).toBeLessThan(save.indexOf("records.push(record)"));
  });
});
