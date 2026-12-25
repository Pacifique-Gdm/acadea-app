import { describe, expect, it } from "vitest";

// Lot B : règle unique des sections pour la présence hors ligne (copie de la préparation du test existant).
import { syncOfflineAttendance } from "./offlineAttendance.js";

const body = { operationId: "7e791e6d-cf08-43b9-8dc4-3ca61f3e54ff", schoolId: "school-a", schoolYearId: "year-a",
  studentId: "student-a", attendanceDate: "2026-10-28", status: "absent", manualReason: "Contrôle fictif",
  expectedAttendanceVersion: null };
const caller = { uid: "director-a", role: "discipline_director", schoolId: "school-a" };

function fixture() {
  const rows = new Map<string, Record<string, unknown>>([
    ["users/director-a", { role: "discipline_director", schoolId: "school-a", sectionIds: ["Secondaire"], active: true }],
    ["schools/school-a", { status: "active", activeSchoolYearId: "year-a" }],
    ["schoolYears/year-a", { status: "active", schoolId: "school-a" }],
    ["students/student-a", { schoolId: "school-a", schoolYearId: "year-a", section: "Secondaire", status: "ACTIVE", parentId: "parent-a", nom: "Fictif" }],
    ["parents/parent-a", { schoolId: "school-a", studentIds: ["student-a"] }],
    // 24/12/2026 : école connectée à un terminal (sinon une absence est refusée, voir attendanceConnection.test.ts).
    // Un VRAI passage reçu : sans lui, l'école n'est pas connectée (T1).
    ["biometricPassages/vrai", { schoolId: "school-a", terminalId: "terminal-a", receivedAt: "2026-10-01T07:00:00.000Z" }],
    ["biometricTerminals/terminal-a", { schoolId: "school-a", status: "connected", lastSyncAt: "2026-10-01T07:00:00.000Z", firstSync: { schoolId: "school-a", at: "2026-10-01T07:00:00.000Z" } }],
    ["biometricTerminalKeys/terminal-a", { schoolId: "school-a", terminalId: "terminal-a", status: "active" }],
  ]);
  const snapshot = (path: string) => ({ exists: rows.has(path), data: () => rows.get(path),
    updateTime: rows.has(path) ? { seconds: 1, nanoseconds: 4 } : undefined });
  const query = (name: string, filters: Array<[string, unknown]>): { where: (field: string, op: string, value: unknown) => ReturnType<typeof query>; limit: (count: number) => ReturnType<typeof query>; get: () => Promise<{ docs: Array<{ id: string; data: () => Record<string, unknown> | undefined }> }> } => ({
    where: (field, _op, value) => query(name, [...filters, [field, value]]),
    limit: () => query(name, filters),
    get: async () => ({ docs: [...rows].filter(([path, row]) => path.startsWith(`${name}/`) && filters.every(([field, value]) => row[field] === value))
      .map(([path, row]) => ({ id: path.split("/")[1], data: () => row })) }),
  });
  const db = { doc: (path: string) => ({ path, get: async () => snapshot(path) }), collection: (name: string) => query(name, []), runTransaction: async (callback: (transaction: {
    get: (ref: { path: string }) => Promise<ReturnType<typeof snapshot>>;
    set: (ref: { path: string }, data: Record<string, unknown>) => void;
    create: (ref: { path: string }, data: Record<string, unknown>) => void;
  }) => Promise<unknown>) => {
    const writes: Array<{ path: string; data: Record<string, unknown> }> = [];
    const result = await callback({ get: async (ref) => snapshot(ref.path),
      set: (ref, data) => writes.push({ path: ref.path, data }),
      create: (ref, data) => writes.push({ path: ref.path, data }) });
    for (const write of writes) rows.set(write.path, write.data);
    return result;
  } };
  return { db, rows };
}

describe("Lot B — présence hors ligne et règle unique des sections", () => {
  // 13/12/2026 (décision de Pacifique) : sans section = rien (jamais toute l'école).
  it("Directeur sans section : refusé", async () => {
    const { db, rows } = fixture();
    delete rows.get("users/director-a")!.sectionIds;
    await expect(syncOfflineAttendance({ db, caller, body })).rejects.toMatchObject({ status: 403, code: "permission-denied" });
  });
  it("Directeur couvrant toutes les sections de l'école : élève d'une section hors école accepté", async () => {
    const { db, rows } = fixture();
    rows.set("schools/school-a", { status: "active", activeSchoolYearId: "year-a", schoolType: "Primaire uniquement" });
    rows.get("users/director-a")!.sectionIds = ["Primaire"];
    await expect(syncOfflineAttendance({ db, caller, body })).resolves.toMatchObject({ ok: true });
  });
  it("Directeur aux sections invalides : refusé (jamais élargi)", async () => {
    const { db, rows } = fixture();
    rows.get("users/director-a")!.sectionIds = ["Lycée"];
    await expect(syncOfflineAttendance({ db, caller, body })).rejects.toMatchObject({ status: 403, code: "permission-denied" });
  });
});
