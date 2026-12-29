// Super admin : « Passages des terminaux » et « Terminaux et appareils » (oui de Pacifique, 22/12/2026).
// Lecture seule, matricule seul : refus pour tous les autres rôles, jamais de nom ni d'argent dans la réponse.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const mocks = vi.hoisted(() => ({ caller: { uid: "super-1", role: "super_admin" } as Record<string, unknown>, rows: new Map<string, Record<string, unknown>>(), writes: [] as string[], read: 0 }));

function snap(path: string) {
  return { exists: mocks.rows.has(path), id: path.split("/").pop(), data: () => structuredClone(mocks.rows.get(path)) };
}
type Filter = [string, string, unknown];
/** Base fictive : égalités, bornes (« >= » et « < »), ordre et reprise après un passage, comme la vraie. */
function query(name: string, filters: Filter[], max = Infinity, order?: [string, string], after?: string): Record<string, unknown> {
  const holds = (value: unknown, [, op, wanted]: Filter) => (op === ">=" ? String(value) >= String(wanted) : op === "<" ? String(value) < String(wanted) : value === wanted);
  const docs = () => {
    const keys = [...mocks.rows.keys()].filter((key) => key.startsWith(`${name}/`) && key.split("/").length === 2)
      .filter((key) => filters.every((filter) => holds(mocks.rows.get(key)?.[filter[0]], filter)));
    if (order) {
      const value = (key: string) => String(mocks.rows.get(key)?.[order[0]]);
      keys.sort((left, right) => (value(left) < value(right) ? -1 : value(left) > value(right) ? 1 : left < right ? -1 : 1) * (order[1] === "desc" ? -1 : 1));
    }
    const start = after ? keys.indexOf(after) + 1 : 0;
    mocks.read += Math.min(max, keys.length - start);
    return keys.slice(start, start + max).map((key) => ({ ...snap(key), key }));
  };
  return {
    where: (field: string, op: string, value: unknown) => query(name, [...filters, [field, op, value]], max, order, after),
    orderBy: (field: string, direction = "asc") => {
      // La vraie base refuse un ordre sur un autre champ que la borne sans index ajouté : aucun index n'est permis ici.
      if (filters.some(([filtered]) => filtered !== field)) throw new Error("index composé nécessaire");
      return query(name, filters, max, [field, direction], after);
    },
    startAfter: (doc: { key: string }) => query(name, filters, max, order, doc.key),
    limit: (count: number) => query(name, filters, count, order, after),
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
      { schoolId: "school-a", schoolName: "École Fictive A", number: "CS1A0001", localDate: "2026-12-22", localTime: "15:40", occurredAt: "2026-12-22T14:40:00.000Z", verification: "card", result: "received" },
      { schoolId: "school-a", schoolName: "École Fictive A", number: "999", localDate: "2026-12-22", localTime: "07:20", occurredAt: "2026-12-22T06:20:00.000Z", verification: "card_and_fingerprint", result: "unknown_number" },
      { schoolId: "school-a", schoolName: "École Fictive A", number: "CS1A0001", localDate: "2026-12-22", localTime: "07:10", occurredAt: "2026-12-22T06:10:00.000Z", verification: "fingerprint", result: "received" },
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

  it("29/12/2026 : du plus récent au plus ancien, toutes écoles mélangées ; à heure égale, l'ordre exact d'arrivée", async () => {
    const add = (id: string, extra: Row) => mocks.rows.set(`biometricPassages/${id}`, { id, schoolId: "school-a", terminalId: "term-a", localDate: "2026-12-24", localTime: "08:00", personNumber: id, outcome: "present", ...extra });
    add("a-tot", { occurredAt: "2026-12-24T07:00:01.000Z", receivedAt: "2026-12-24T09:00:00.000Z" });
    add("b-tard", { schoolId: "school-b", terminalId: "term-b", localTime: "09:00", occurredAt: "2026-12-24T07:00:02.000Z", receivedAt: "2026-12-24T07:00:05.000Z" });
    // Même seconde : reçu plus tard = plus haut ; même envoi : dernier numéro d'événement du terminal plus haut.
    add("z-egal-1", { occurredAt: "2026-12-24T07:00:03.000Z", receivedAt: "2026-12-24T07:00:10.000Z", eventNo: 9 });
    add("y-egal-2", { occurredAt: "2026-12-24T07:00:03.000Z", receivedAt: "2026-12-24T07:00:10.000Z", eventNo: 10 });
    add("x-egal-3", { schoolId: "school-b", terminalId: "term-b", occurredAt: "2026-12-24T07:00:03.000Z", receivedAt: "2026-12-24T07:00:20.000Z" });
    // Bords du jour : 23 h 30 à Kinshasa et 0 h 10 à Lubumbashi sont bien du 24 ; le 25 n'entre pas.
    add("fin", { localTime: "23:30", occurredAt: "2026-12-24T22:30:00.000Z" });
    add("debut", { schoolId: "school-b", localTime: "00:10", occurredAt: "2026-12-23T22:10:00.000Z" });
    add("demain", { schoolId: "school-b", localDate: "2026-12-25", localTime: "00:10", occurredAt: "2026-12-24T22:10:00.000Z" });
    const numbers = async (body: Row) => ((await request({ action: "platform-biometric-passages", date: "2026-12-24", ...body })).body.passages as Row[]).map((row) => row.number);
    expect(await numbers({})).toEqual(["fin", "x-egal-3", "y-egal-2", "z-egal-1", "b-tard", "a-tot", "debut"]);
    expect(await numbers({ schoolId: "school-b" })).toEqual(["x-egal-3", "b-tard", "debut"]);
  });

  it("29/12/2026 : au-delà de 500, ce sont les PLUS RÉCENTS, dans l'ordre, sans lire toute la journée", async () => {
    // Identifiants dans l'ordre inverse des heures : l'ancien plafond gardait les 500 premiers identifiants, donc de mauvais passages.
    const total = 1300;
    for (let index = 0; index < total; index += 1) mocks.rows.set(`biometricPassages/n-${String(total - index).padStart(5, "0")}`, { schoolId: index % 2 ? "school-a" : "school-b", localDate: "2026-12-23", localTime: "07:00", occurredAt: new Date(Date.parse("2026-12-23T05:00:00Z") + index * 1000).toISOString(), personNumber: String(index), outcome: "present" });
    mocks.read = 0;
    const rows = (await request({ action: "platform-biometric-passages", date: "2026-12-23" })).body.passages as Row[];
    expect(rows.map((row) => row.number)).toEqual(Array.from({ length: PLATFORM_PASSAGES_LIMIT }, (_, index) => String(total - 1 - index)));
    expect(mocks.read, "une seule page de passages et la liste des écoles").toBeLessThanOrEqual(PLATFORM_PASSAGES_LIMIT + 3);
    // Tout un paquet à la même seconde, au bord de la page : le dernier reçu reste en haut.
    for (const [key, value] of mocks.rows) if (key.startsWith("biometricPassages/n-")) mocks.rows.set(key, { ...value, occurredAt: "2026-12-23T05:00:00.000Z", receivedAt: new Date(Date.parse("2026-12-23T06:00:00Z") + Number(value.personNumber) * 1000).toISOString() });
    const same = (await request({ action: "platform-biometric-passages", date: "2026-12-23" })).body.passages as Row[];
    expect(same.map((row) => row.number)).toEqual(rows.map((row) => row.number));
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
