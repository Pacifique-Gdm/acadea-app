// Super admin : « Passages des terminaux » et « Terminaux et appareils » (oui de Pacifique, 22/12/2026).
// Lecture seule, matricule seul : refus pour tous les autres rôles, jamais de nom ni d'argent dans la réponse.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const mocks = vi.hoisted(() => ({ caller: { uid: "super-1", role: "super_admin" } as Record<string, unknown>, rows: new Map<string, Record<string, unknown>>(), writes: [] as string[] }));

function snap(path: string) {
  return { exists: mocks.rows.has(path), id: path.split("/").pop(), data: () => structuredClone(mocks.rows.get(path)) };
}
function query(name: string, filters: Array<[string, unknown]>, max = Infinity): Record<string, unknown> {
  const docs = () => [...mocks.rows.keys()].filter((key) => key.startsWith(`${name}/`) && key.split("/").length === 2)
    .filter((key) => filters.every(([field, value]) => mocks.rows.get(key)?.[field] === value)).slice(0, max).map(snap);
  return {
    where: (field: string, _op: string, value: unknown) => query(name, [...filters, [field, value]], max),
    limit: (count: number) => query(name, filters, count),
    get: async () => ({ docs: docs() }),
    count: () => ({ get: async () => ({ data: () => ({ count: docs().length }) }) }),
    doc: (id: string) => docRef(`${name}/${id}`),
  };
}
function docRef(path: string) {
  return {
    path, id: path.split("/").pop(),
    get: async () => snap(path),
    set: async () => { mocks.writes.push(path); },
    update: async () => { mocks.writes.push(path); },
    delete: async () => { mocks.writes.push(path); },
  };
}
const db = {
  doc: docRef,
  collection: (name: string) => query(name, []),
  batch: () => ({ set: (ref: { path: string }) => mocks.writes.push(ref.path), update: (ref: { path: string }) => mocks.writes.push(ref.path), delete: (ref: { path: string }) => mocks.writes.push(ref.path), commit: async () => undefined }),
  runTransaction: async () => { throw new Error("aucune transaction attendue"); },
};

vi.mock("./_lib/activeUser.js", () => ({ verifyActorIdToken: async () => mocks.caller, requireActiveApiUser: async () => mocks.caller }));
vi.mock("./_lib/rateLimit.js", () => ({ API_RATE_LIMITS: new Proxy({}, { get: () => ({}) }), enforceApiRateLimit: async () => undefined, sendRateLimitError: () => false }));
vi.mock("./_lib/firebaseAdmin.js", () => ({
  firebaseAdminPublicError: (error: Error) => ({ message: error.message, code: "internal" }),
  initAdmin: () => ({ auth: {}, bucket: {}, db }),
}));

const { default: handler } = await import("./provision-school-account.js");
const { terminalHealth, PLATFORM_PASSAGES_LIMIT } = await import("./_lib/biometricSync.js");

async function request(body: Row, authorization = "Bearer jeton-fictif") {
  let payload = "";
  const res = { statusCode: 0, setHeader: vi.fn(), end: (value: string) => { payload = value; } };
  await handler({ method: "POST", headers: authorization ? { authorization } : {}, body } as never, res as never);
  return { status: res.statusCode, body: JSON.parse(payload || "{}") as Row };
}

// Mardi 22/12/2026, 10 h à Kinshasa (+01:00) = 11 h à Lubumbashi (+02:00).
const NOW = Date.parse("2026-12-22T09:00:00Z");
function seed() {
  mocks.rows = new Map(Object.entries({
    "schools/school-a": { name: "École Fictive A", status: "active", timeZone: "Africa/Kinshasa", balance: 1500, feesTotal: 900 },
    "schools/school-b": { name: "École Fictive B", status: "active", timeZone: "Africa/Lubumbashi" },
    "students/stu-1": { name: "Élève Secret", schoolId: "school-a", photoUrl: "https://exemple.test/photo.png", balance: 120 },
    "biometricTerminals/term-a": { schoolId: "school-a", name: "Entrée", serialNumber: "SN-A", keyStatus: "active", lastSyncAt: "2026-12-22T08:50:00.000Z", lastClockOffsetSeconds: 4, keyDevices: { pc: { lastSyncAt: "2026-12-22T08:50:00.000Z" }, "0a1b2c3d4e5f": { name: "Portable", status: "active", lastSyncAt: "2026-12-20T07:00:00.000Z" }, "0a1b2c3d4e60": { name: "Ancien", status: "revoked", lastSyncAt: null } } },
    "biometricTerminals/term-b": { schoolId: "school-b", name: "Portail", serialNumber: "SN-B", keyStatus: "active", lastSyncAt: "2026-12-10T07:00:00.000Z", lastKeyRefusedAt: "2026-12-21T07:00:00.000Z", clockNeedsCheck: true },
    "biometricTerminals/term-old": { schoolId: "school-a", name: "Remplacé", serialNumber: "SN-OLD", replacedByTerminalId: "term-a" },
    "biometricPassages/p1": { schoolId: "school-a", terminalId: "term-a", localDate: "2026-12-22", localTime: "07:10", occurredAt: "2026-12-22T06:10:00.000Z", personNumber: "CS1A0001", personType: "student", personId: "stu-1", verification: "fingerprint", outcome: "present", lateAfter: "07:30", resolution: { action: "accepted", byName: "Directeur Fictif" } },
    "biometricPassages/p2": { schoolId: "school-a", terminalId: "term-a", localDate: "2026-12-22", localTime: "15:40", occurredAt: "2026-12-22T14:40:00.000Z", personNumber: "CS1A0001", personType: "student", personId: "stu-1", verification: "card", outcome: "late" },
    "biometricPassages/p3": { schoolId: "school-a", terminalId: "term-a", localDate: "2026-12-22", localTime: "07:20", occurredAt: "2026-12-22T06:20:00.000Z", personNumber: "999", personType: null, personId: null, verification: "card_and_fingerprint", outcome: "unknown_person" },
    "biometricPassages/p4": { schoolId: "school-b", terminalId: "term-b", localDate: "2026-12-22", localTime: "06:55", occurredAt: "2026-12-22T04:55:00.000Z", personNumber: "PER000002", personType: "teacher", personId: "t-2", verification: "fingerprint", outcome: "to_check" },
    "biometricPassages/p5": { schoolId: "school-a", terminalId: "term-a", localDate: "2026-12-21", localTime: "07:00", occurredAt: "2026-12-21T06:00:00.000Z", personNumber: "CS1A0001", outcome: "present" },
  }));
  mocks.writes = [];
}

const OTHER_ROLES = ["school_admin", "secretary", "discipline_director", "cashier", "parent", "teacher", "study_director", "pedagogical_advisor", "orientation_advisor", "prefect", "librarian", "coordination_admin", "sub_coordination_admin"];

describe("Super admin : passages et terminaux (lecture seule)", () => {
  beforeEach(() => { seed(); mocks.caller = { uid: "super-1", role: "super_admin" }; vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); });

  afterEach(() => { vi.useRealTimers(); });

  it("refus pour TOUS les autres rôles et sans connexion, sans rien lire de plus ni écrire", async () => {
    for (const action of ["platform-biometric-passages", "platform-biometric-terminals"]) {
      for (const role of OTHER_ROLES) {
        mocks.caller = { uid: `${role}-1`, role, schoolId: "school-a" };
        const response = await request({ action, date: "2026-12-22", schoolId: "school-a" });
        expect(response.status, `${action} ${role}`).toBe(403);
        expect(response.body).not.toHaveProperty("passages");
        expect(response.body).not.toHaveProperty("rows");
      }
      mocks.caller = { uid: "super-1", role: "super_admin" };
      const anonymous = await request({ action, date: "2026-12-22" }, "");
      expect(anonymous.status).toBe(401);
      expect(anonymous.body).not.toHaveProperty("passages");
    }
    expect(mocks.writes).toEqual([]);
  });

  it("passages : tous les passages du jour (le 1er comme les suivants), matricule seul, filtres école et date", async () => {
    const all = await request({ action: "platform-biometric-passages", date: "2026-12-22" });
    expect(all.status).toBe(200);
    expect(all.body).toMatchObject({ date: "2026-12-22", schoolId: null, truncated: false, limit: PLATFORM_PASSAGES_LIMIT });
    expect(all.body.passages).toEqual([
      { schoolId: "school-a", schoolName: "École Fictive A", number: "CS1A0001", localDate: "2026-12-22", localTime: "07:10", occurredAt: "2026-12-22T06:10:00.000Z", verification: "fingerprint", result: "received" },
      { schoolId: "school-a", schoolName: "École Fictive A", number: "999", localDate: "2026-12-22", localTime: "07:20", occurredAt: "2026-12-22T06:20:00.000Z", verification: "card_and_fingerprint", result: "unknown_number" },
      { schoolId: "school-a", schoolName: "École Fictive A", number: "CS1A0001", localDate: "2026-12-22", localTime: "15:40", occurredAt: "2026-12-22T14:40:00.000Z", verification: "card", result: "received" },
      { schoolId: "school-b", schoolName: "École Fictive B", number: "PER000002", localDate: "2026-12-22", localTime: "06:55", occurredAt: "2026-12-22T04:55:00.000Z", verification: "fingerprint", result: "to_check" },
    ]);
    const onlyB = await request({ action: "platform-biometric-passages", date: "2026-12-22", schoolId: "school-b" });
    expect((onlyB.body.passages as Row[]).map((row) => row.number)).toEqual(["PER000002"]);
    const yesterday = await request({ action: "platform-biometric-passages", date: "2026-12-21" });
    expect((yesterday.body.passages as Row[])).toHaveLength(1);
    expect((await request({ action: "platform-biometric-passages", date: "demain" })).status).toBe(400);
    // Jamais de nom, de photo, de champ d'argent ni de qui a traité le passage.
    for (const response of [all, onlyB, yesterday]) {
      for (const row of response.body.passages as Row[]) expect(Object.keys(row).sort()).toEqual(["localDate", "localTime", "number", "occurredAt", "result", "schoolId", "schoolName", "verification"]);
      expect(JSON.stringify(response.body)).not.toMatch(/Élève Secret|Directeur Fictif|photo|1500|balance|fees/);
    }
    expect(mocks.writes).toEqual([]);
  });

  it("passages : plafond affiché (au plus 500 par lecture)", async () => {
    for (let index = 0; index < PLATFORM_PASSAGES_LIMIT + 5; index += 1) {
      mocks.rows.set(`biometricPassages/many-${index}`, { schoolId: "school-b", localDate: "2026-12-23", localTime: "07:00", occurredAt: `2026-12-23T05:00:${String(index % 60).padStart(2, "0")}.000Z`, personNumber: String(index), outcome: "present" });
    }
    const response = await request({ action: "platform-biometric-passages", date: "2026-12-23" });
    expect(response.body.truncated).toBe(true);
    expect(response.body.passages).toHaveLength(PLATFORM_PASSAGES_LIMIT);
  });

  it("terminaux : une ligne par école et par appareil actif, couleur, version de Sync vide, aucun nom de personne ni argent", async () => {
    const response = await request({ action: "platform-biometric-terminals" });
    expect(response.status).toBe(200);
    const rows = response.body.rows as Row[];
    expect(rows.map((row) => [row.schoolName, row.terminalName, row.deviceName, row.status])).toEqual([
      ["École Fictive A", "Entrée", "Portable", "red"],
      ["École Fictive B", "Portail", "PC", "red"],
      ["École Fictive A", "Entrée", "PC", "green"],
    ]);
    expect(rows[1]).toMatchObject({ reasons: ["key_refused", "nothing_7_days", "clock"], lastKeyRefusedAt: "2026-12-21T07:00:00.000Z", passagesToday: 1, timeZone: "Africa/Lubumbashi", syncVersion: null });
    expect(rows[0]).toMatchObject({ reasons: ["not_read_1_day"], lastReceivedAt: "2026-12-20T07:00:00.000Z", passagesToday: 3, clockOffsetSeconds: 4 });
    expect(rows[2]).toMatchObject({ reasons: [], lastReceivedAt: "2026-12-22T08:50:00.000Z", timeZone: "Africa/Kinshasa" });
    for (const row of rows) expect(Object.keys(row).sort()).toEqual(["clockOffsetSeconds", "deviceId", "deviceName", "lastKeyRefusedAt", "lastReceivedAt", "passagesToday", "passagesTodayByResult", "reasons", "schoolId", "schoolName", "status", "syncVersion", "terminalId", "terminalName", "timeZone"]);
    // 23/12/2026 : détail du jour, mêmes mots que « Passages des terminaux » (reçu, numéro inconnu, à vérifier).
    expect(rows[1].passagesTodayByResult).toEqual({ received: 0, unknownNumber: 0, toCheck: 1 });
    expect(rows[0].passagesTodayByResult).toEqual({ received: 2, unknownNumber: 1, toCheck: 0 });
    expect(JSON.stringify(response.body)).not.toMatch(/Élève Secret|keyHash|acs_|1500|900|photo|balance|fees|SN-A|SN-B/);
    expect(mocks.writes).toEqual([]);
  });

  it("les deux écrans comptent pareil (23/12/2026) : un terminal désactivé, remplacé ou supprimé est signalé à part", async () => {
    mocks.rows.set("biometricTerminals/term-off", { schoolId: "school-a", name: "Arrêté", serialNumber: "SN-OFF", status: "disabled" });
    mocks.rows.set("biometricPassages/q1", { schoolId: "school-a", terminalId: "term-old", localDate: "2026-12-22", localTime: "07:30", occurredAt: "2026-12-22T06:30:00.000Z", personNumber: "CS1A0002", outcome: "present" });
    mocks.rows.set("biometricPassages/q2", { schoolId: "school-a", terminalId: "term-off", localDate: "2026-12-22", localTime: "07:31", occurredAt: "2026-12-22T06:31:00.000Z", personNumber: "1", outcome: "unknown_person" });
    mocks.rows.set("biometricPassages/q3", { schoolId: "school-a", terminalId: "term-efface", localDate: "2026-12-22", localTime: "07:32", occurredAt: "2026-12-22T06:32:00.000Z", personNumber: "2", outcome: "unknown_person" });
    const passages = await request({ action: "platform-biometric-passages", date: "2026-12-22" });
    expect(passages.body).toMatchObject({ outOfServicePassages: 3 });
    expect(passages.body.passages as Row[]).toHaveLength(7);
    expect(typeof passages.body.readAt).toBe("string");
    const terminals = await request({ action: "platform-biometric-terminals" });
    const inService = [...new Map((terminals.body.rows as Row[]).map((row) => [row.terminalId, row.passagesToday as number])).values()].reduce((sum, count) => sum + count, 0);
    // 7 passages du jour = 4 des terminaux en service (« Terminaux et appareils ») + 3 signalés à part.
    expect(inService).toBe(4);
    expect(inService + (passages.body.outOfServicePassages as number)).toBe((passages.body.passages as Row[]).length);
    expect(mocks.writes).toEqual([]);
  });

  it("terminaux : version de Sync de chaque appareil (23/12/2026) ; valeur piégée en base → « — »", async () => {
    const terminal = mocks.rows.get("biometricTerminals/term-a") as Row & { keyDevices: Record<string, Row> };
    mocks.rows.set("biometricTerminals/term-a", { ...terminal, keyDevices: { ...terminal.keyDevices, pc: { ...terminal.keyDevices.pc, syncVersion: "1.4.2" }, "0a1b2c3d4e5f": { ...terminal.keyDevices["0a1b2c3d4e5f"], syncVersion: "<b>9</b>" } } });
    const rows = (await request({ action: "platform-biometric-terminals" })).body.rows as Row[];
    expect(rows.map((row) => [row.terminalName, row.deviceName, row.syncVersion])).toEqual([["Entrée", "Portable", null], ["Portail", "PC", null], ["Entrée", "PC", "1.4.2"]]);
    expect(mocks.writes).toEqual([]);
  });
});

describe("couleur d'un appareil", () => {
  const base = { lastReceivedMs: NOW - 60_000, lastKeyRefusedMs: null, createdMs: NOW - 30 * 86_400_000, clockNeedsCheck: false, timeZoneMismatch: false, hasKey: true, nowMs: NOW };
  it("vert ou rouge seulement ; rouge après 24 heures sans envoi (Pacifique, 25/12/2026)", () => {
    expect(terminalHealth(base)).toEqual({ status: "green", reasons: [] });
    expect(terminalHealth({ ...base, lastReceivedMs: NOW - 25 * 3_600_000 })).toEqual({ status: "red", reasons: ["not_read_1_day"] });
    expect(terminalHealth({ ...base, lastReceivedMs: NOW - 23 * 3_600_000 })).toEqual({ status: "green", reasons: [] });
    // École restée fermée depuis le dernier envoi (nuit, week-end, vacances) : un terminal muet est normal.
    for (const hours of [25, 24 * 9]) expect(terminalHealth({ ...base, lastReceivedMs: NOW - hours * 3_600_000, closed: true })).toEqual({ status: "green", reasons: [] });
    // Ce que dit Acadéa Sync : injoignable (en plus du délai), mot de passe refusé, horloge fausse.
    expect(terminalHealth({ ...base, state: "unreachable" })).toEqual({ status: "green", reasons: [] });
    expect(terminalHealth({ ...base, lastReceivedMs: NOW - 25 * 3_600_000, state: "unreachable" })).toEqual({ status: "red", reasons: ["not_read_1_day", "unreachable"] });
    expect(terminalHealth({ ...base, state: "password-refused" })).toEqual({ status: "red", reasons: ["password_refused"] });
    expect(terminalHealth({ ...base, state: "clock-wrong" })).toEqual({ status: "red", reasons: ["clock"] });
    expect(terminalHealth({ ...base, clockNeedsCheck: true })).toEqual({ status: "red", reasons: ["clock"] });
    expect(terminalHealth({ ...base, timeZoneMismatch: true })).toEqual({ status: "red", reasons: ["time_zone"] });
    expect(terminalHealth({ ...base, hasKey: false })).toEqual({ status: "red", reasons: ["no_key"] });
    expect(terminalHealth({ ...base, lastReceivedMs: NOW - 8 * 86_400_000 })).toEqual({ status: "red", reasons: ["nothing_7_days"] });
    expect(terminalHealth({ ...base, lastReceivedMs: NOW - 2 * 3_600_000, lastKeyRefusedMs: NOW - 3_600_000 })).toEqual({ status: "red", reasons: ["key_refused"] });
    // Un envoi reçu APRÈS le refus : la clé de cet appareil marche ; un refus de plus de 7 jours est oublié.
    expect(terminalHealth({ ...base, lastKeyRefusedMs: NOW - 3_600_000 })).toEqual({ status: "green", reasons: [] });
    expect(terminalHealth({ ...base, lastReceivedMs: NOW - 9 * 86_400_000, lastKeyRefusedMs: NOW - 8 * 86_400_000 })).toEqual({ status: "red", reasons: ["nothing_7_days"] });
    // Jamais reçu : rouge, avec sa raison.
    expect(terminalHealth({ ...base, lastReceivedMs: null, createdMs: NOW - 86_400_000 })).toEqual({ status: "red", reasons: ["never_received"] });
    expect(terminalHealth({ ...base, lastReceivedMs: null })).toEqual({ status: "red", reasons: ["nothing_7_days"] });
  });
});
