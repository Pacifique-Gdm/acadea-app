// Acadéa-Sync étapes 4 et 5 : réception des passages, clés des terminaux, numéros simples.
import { describe, expect, it } from "vitest";
import {
  assignBiometricNumber, hashTerminalKey, interpretTerminalTime, issueTerminalKey, passageId, readBiometricOverview,
  receiveTerminalPassages, resolveArrivalRule, revokeTerminalKey, validateSyncPayload,
} from "./biometricSync.js";

type Row = Record<string, unknown>;

function fakeDb(seed: Record<string, Row>) {
  const rows = new Map<string, Row>(Object.entries(seed).map(([key, value]) => [key, structuredClone(value)]));
  let autoId = 0;
  const snap = (path: string) => ({ exists: rows.has(path), id: path.split("/").pop(), ref: docRef(path), data: () => structuredClone(rows.get(path)) });
  function docRef(path: string) {
    return {
      path,
      get: async () => snap(path),
      update: async (patch: Row) => { if (!rows.has(path)) throw new Error(`absent ${path}`); rows.set(path, { ...rows.get(path), ...patch }); },
    };
  }
  function query(name: string, filters: Array<[string, unknown]>) {
    return {
      where: (field: string, _op: string, value: unknown) => query(name, [...filters, [field, value]]),
      get: async () => ({
        docs: [...rows.keys()].filter((key) => key.startsWith(`${name}/`) && key.split("/").length === 2)
          .filter((key) => filters.every(([field, value]) => rows.get(key)?.[field] === value)).map(snap),
      }),
      doc: (id?: string) => docRef(`${name}/${id ?? `auto-${++autoId}`}`),
    };
  }
  const db = {
    doc: docRef,
    collection: (name: string) => query(name, []),
    batch: () => {
      const ops: Array<() => void> = [];
      return {
        set: (ref: { path: string }, data: Row, options?: { merge?: boolean }) => ops.push(() => rows.set(ref.path, options?.merge ? { ...rows.get(ref.path), ...data } : data)),
        update: (ref: { path: string }, data: Row) => ops.push(() => rows.set(ref.path, { ...rows.get(ref.path), ...data })),
        commit: async () => ops.forEach((op) => op()),
      };
    },
    runTransaction: async <T,>(callback: (transaction: unknown) => Promise<T>) => {
      const ops: Array<() => void> = [];
      const result = await callback({
        get: async (ref: { path: string }) => snap(ref.path),
        set: (ref: { path: string }, data: Row) => ops.push(() => rows.set(ref.path, data)),
        create: (ref: { path: string }, data: Row) => ops.push(() => { if (rows.has(ref.path)) throw new Error("existe déjà"); rows.set(ref.path, data); }),
        delete: (ref: { path: string }) => ops.push(() => rows.delete(ref.path)),
      });
      ops.forEach((op) => op());
      return result;
    },
  };
  return { db, rows };
}

const KEY_A = "acs_cle-fictive-du-terminal-a";
const KEY_B = "acs_cle-fictive-du-terminal-b";
// Lundi 14/12/2026, école à Kinshasa (+01:00). Heure limite de la 1re primaire : 07:30.
const NOW = Date.parse("2026-12-14T09:00:00Z");

function seed(): Record<string, Row> {
  return {
    "schools/school-a": { status: "active", activeSchoolYearId: "year-a", timeZone: "Africa/Kinshasa" },
    "schools/school-b": { status: "active", activeSchoolYearId: "year-b" },
    "biometricTerminals/term-a": { terminalId: "term-a", schoolId: "school-a", serialNumber: "SN-A-001", status: "unconfigured", name: "Entrée" },
    "biometricTerminals/term-b": { terminalId: "term-b", schoolId: "school-b", serialNumber: "SN-B-001", status: "connected", name: "Portail" },
    "biometricTerminalKeys/term-a": { terminalId: "term-a", schoolId: "school-a", status: "active", keyHash: hashTerminalKey(KEY_A) },
    "biometricTerminalKeys/term-b": { terminalId: "term-b", schoolId: "school-b", status: "active", keyHash: hashTerminalKey(KEY_B) },
    "attendanceSettings/attendance-settings__school-a__year-a": { defaultSchedule: { monday: { lateAfter: "07:30" } } },
    "students/stu-1": { schoolId: "school-a", schoolYearId: "year-a", status: "ACTIVE", className: "1ère année primaire" },
    "students/stu-b": { schoolId: "school-b", schoolYearId: "year-b", status: "ACTIVE", className: "1ère année primaire" },
    "users/teacher-1": { schoolId: "school-a", role: "teacher", status: "active", name: "Enseignant Fictif" },
    "biometricPersonNumbers/school-a__12": { schoolId: "school-a", number: "12", personType: "student", personId: "stu-1" },
    "biometricPersonNumbers/school-a__40": { schoolId: "school-a", number: "40", personType: "teacher", personId: "teacher-1" },
    "biometricPersonNumbers/school-b__77": { schoolId: "school-b", number: "77", personType: "student", personId: "stu-b" },
  };
}

const noLimit = async () => undefined;
const event = (eventId: string, occurredAt: string, extra: Row = {}) => ({ eventId, personNumber: "12", occurredAt, verifyMode: "fingerprint", ...extra });
const body = (events: Row[], extra: Row = {}) => ({ serialNumber: "SN-A-001", clockOffsetSeconds: 3, events, ...extra });
const receive = (db: unknown, key: string, payload: unknown, nowMs = NOW) => receiveTerminalPassages({ db, key, body: payload, nowMs, rateLimit: noLimit });
const attendancePath = "attendance/attendance__school-a__year-a__stu-1__2026-12-14";

describe("réception des passages : clé et terminal", () => {
  it("refuse sans clé, avec une fausse clé et avec la clé d'un autre terminal", async () => {
    const { db, rows } = fakeDb(seed());
    for (const key of ["", "acs_inconnue", KEY_B]) {
      await expect(receive(db, key, body([event("1", "2026-12-14T07:10:00+01:00")]))).rejects.toMatchObject({ statusCode: 401, code: "unauthenticated" });
    }
    await expect(receive(db, KEY_A, body([], { serialNumber: "SN-INCONNU" }))).rejects.toMatchObject({ statusCode: 401 });
    expect([...rows.keys()].some((key) => key.startsWith("biometricPassages/"))).toBe(false);
  });

  it("refuse une clé révoquée par le Super admin", async () => {
    const { db } = fakeDb(seed());
    await revokeTerminalKey({ db, caller: { uid: "sa", role: "super_admin" }, terminalId: "term-a", nowMs: NOW });
    await expect(receive(db, KEY_A, body([event("1", "2026-12-14T07:10:00+01:00")]))).rejects.toMatchObject({ statusCode: 401 });
  });

  it("une nouvelle clé remplace l'ancienne ; seul le hash est gardé", async () => {
    const { db, rows } = fakeDb(seed());
    const { key } = await issueTerminalKey({ db, caller: { uid: "sa", role: "super_admin" }, terminalId: "term-a", nowMs: NOW });
    expect(key).toMatch(/^acs_[A-Za-z0-9_-]{43}$/);
    expect(JSON.stringify([...rows.values()])).not.toContain(key);
    expect(rows.get("biometricTerminalKeys/term-a")?.keyHash).toBe(hashTerminalKey(key));
    await expect(receive(db, KEY_A, body([]))).rejects.toMatchObject({ statusCode: 401 });
    await expect(receive(db, key, body([]))).resolves.toMatchObject({ ok: true });
    await expect(issueTerminalKey({ db, caller: { uid: "x", role: "school_admin" }, terminalId: "term-a" })).rejects.toMatchObject({ statusCode: 403 });
  });

  it("refuse un terminal remplacé ou désactivé", async () => {
    for (const patch of [{ replacedByTerminalId: "term-z" }, { status: "disabled" }]) {
      const data = seed();
      Object.assign(data["biometricTerminals/term-a"], patch);
      const { db } = fakeDb(data);
      await expect(receive(db, KEY_A, body([event("1", "2026-12-14T07:10:00+01:00")]))).rejects.toMatchObject({ statusCode: 403, code: "terminal-disabled" });
    }
  });

  it("met à jour la dernière synchronisation et l'état « connecté »", async () => {
    const { db, rows } = fakeDb(seed());
    await receive(db, KEY_A, body([]));
    expect(rows.get("biometricTerminals/term-a")).toMatchObject({ status: "connected", lastSyncAt: new Date(NOW).toISOString(), lastClockOffsetSeconds: 3, clockNeedsCheck: false });
  });

  it("applique la limite de demandes par terminal", async () => {
    const { db } = fakeDb(seed());
    const calls: string[] = [];
    await receiveTerminalPassages({ db, key: KEY_A, body: body([]), nowMs: NOW, rateLimit: async (input: { actorId: string; limit: number }) => { calls.push(`${input.actorId}:${input.limit}`); } });
    expect(calls).toEqual([expect.stringMatching(/^serial:[0-9a-f]{32}:60$/), "terminal:term-a:30"]);
    const refused = receiveTerminalPassages({ db, key: KEY_A, body: body([]), nowMs: NOW, rateLimit: async (input: { actorId: string }) => { if (input.actorId.startsWith("terminal:")) throw Object.assign(new Error("Trop"), { status: 429 }); } });
    await expect(refused).rejects.toMatchObject({ status: 429 });
  });
});

describe("réception des passages : contenu", () => {
  it("refuse tout champ interdit (empreinte, photo, nom, école)", () => {
    for (const extra of [{ fingerprintTemplate: "AAAA" }, { photo: "data:image/png" }, { name: "Élève" }]) {
      expect(() => validateSyncPayload(body([event("1", "2026-12-14T07:10:00+01:00", extra)]))).toThrow(/Champ refusé/);
    }
    expect(() => validateSyncPayload(body([], { schoolId: "school-b" }))).toThrow(/Champ refusé/);
    expect(() => validateSyncPayload(body([event("1", "2026-12-14T07:10:00")]))).toThrow(/fuseau/);
    expect(() => validateSyncPayload(body([event("1", "2026-12-14T07:10:00+01:00", { personNumber: "12a" })]))).toThrow(/chiffres/);
  });

  it("présent avant l'heure limite, en retard après, au fuseau de l'école", async () => {
    const { db, rows } = fakeDb(seed());
    const result = await receive(db, KEY_A, body([event("1", "2026-12-14T07:25:00+01:00")]));
    expect(result).toMatchObject({ saved: 1, attendanceWritten: 1 });
    expect(rows.get(attendancePath)).toMatchObject({ status: "present", source: "biometric", recordedAt: "2026-12-14T06:25:00.000Z" });
    const late = fakeDb(seed());
    await receive(late.db, KEY_A, body([event("2", "2026-12-14T07:45:00+01:00")]));
    expect(late.rows.get(attendancePath)).toMatchObject({ status: "late" });
  });

  it("doublon : même terminal et même numéro d'événement = ignoré sans erreur", async () => {
    const { db, rows } = fakeDb(seed());
    await receive(db, KEY_A, body([event("55", "2026-12-14T07:25:00+01:00")]));
    const again = await receive(db, KEY_A, body([event("55", "2026-12-14T07:25:00+01:00")]));
    expect(again).toMatchObject({ ok: true, saved: 0, duplicates: 1 });
    expect([...rows.keys()].filter((key) => key.startsWith("biometricPassages/"))).toEqual([`biometricPassages/${passageId("term-a", "55")}`]);
  });

  it("fuseau +08:00 avec écart de moins de 2 min : heure de l'école, marqué « fuseau du terminal différent »", async () => {
    const { db, rows } = fakeDb(seed());
    await receive(db, KEY_A, body([event("8", "2026-12-14T07:25:00+08:00")], { clockOffsetSeconds: 119 }));
    const passage = rows.get(`biometricPassages/${passageId("term-a", "8")}`);
    expect(passage).toMatchObject({ localTime: "07:25", outcome: "present", occurredAt: "2026-12-14T06:25:00.000Z", flags: ["timezone_mismatch"] });
    expect(rows.get(attendancePath)).toMatchObject({ status: "present" });
    expect(rows.get("biometricTerminals/term-a")).toMatchObject({ timeZoneMismatch: true });
  });

  it("fuseau +08:00 avec écart de 2 min ou plus : « à vérifier », pas de présence automatique", async () => {
    const { db, rows } = fakeDb(seed());
    const result = await receive(db, KEY_A, body([event("9", "2026-12-14T07:25:00+08:00")], { clockOffsetSeconds: -120 }));
    expect(result).toMatchObject({ saved: 1, toCheck: 1, attendanceWritten: 0 });
    expect(rows.get(`biometricPassages/${passageId("term-a", "9")}`)).toMatchObject({ outcome: "to_check" });
    expect(rows.has(attendancePath)).toBe(false);
    expect(rows.get("biometricTerminals/term-a")).toMatchObject({ clockNeedsCheck: true });
  });

  it("code personnel seul exclu ; sans numéro de personne exclu ; carte comptée", async () => {
    const { db, rows } = fakeDb(seed());
    const result = await receive(db, KEY_A, body([
      event("c1", "2026-12-14T07:10:00+01:00", { verifyMode: "code" }),
      event("c2", "2026-12-14T07:11:00+01:00", { personNumber: undefined }),
      event("c3", "2026-12-14T07:12:00+01:00", { verifyMode: "card+code" }),
    ]));
    expect(result).toMatchObject({ received: 3, excluded: 2, saved: 1 });
    expect(rows.get(attendancePath)).toMatchObject({ status: "present", recordedAt: "2026-12-14T06:12:00.000Z" });
  });

  it("passage envoyé plus tard : compte à son heure réelle, même le lendemain", async () => {
    const { db, rows } = fakeDb(seed());
    await receive(db, KEY_A, body([event("t2", "2026-12-14T07:50:00+01:00")]));
    expect(rows.get(attendancePath)).toMatchObject({ status: "late" });
    // Le passage de 07:20 arrive le lendemain (coupure d'internet) : il compte pour le 14, à 07:20.
    await receive(db, KEY_A, body([event("t1", "2026-12-14T07:20:00+01:00")]), Date.parse("2026-12-15T08:00:00Z"));
    expect(rows.get(attendancePath)).toMatchObject({ status: "present", recordedAt: "2026-12-14T06:20:00.000Z" });
    await receive(db, KEY_A, body([event("t3", "2026-12-14T08:30:00+01:00")]));
    expect(rows.get(attendancePath)).toMatchObject({ status: "present", recordedAt: "2026-12-14T06:20:00.000Z" });
  });

  it("une présence saisie à la main n'est jamais remplacée", async () => {
    const data = seed();
    data[attendancePath] = { status: "absent", source: "manual", recordedAt: "2026-12-14T10:00:00.000Z" };
    const { db, rows } = fakeDb(data);
    await receive(db, KEY_A, body([event("m1", "2026-12-14T07:10:00+01:00")]));
    expect(rows.get(attendancePath)).toMatchObject({ status: "absent", source: "manual" });
    expect(rows.get(`biometricPassages/${passageId("term-a", "m1")}`)).toMatchObject({ flags: ["manual_kept"] });
  });

  it("autre école : un numéro d'une autre école ne touche jamais ses élèves", async () => {
    const { db, rows } = fakeDb(seed());
    const result = await receive(db, KEY_A, body([event("o1", "2026-12-14T07:10:00+01:00", { personNumber: "77" })]));
    expect(result).toMatchObject({ unknownPerson: 1, attendanceWritten: 0 });
    expect([...rows.keys()].some((key) => key.includes("school-b") && key.startsWith("attendance/"))).toBe(false);
    expect(rows.get(`biometricPassages/${passageId("term-a", "o1")}`)).toMatchObject({ schoolId: "school-a", personId: null, outcome: "unknown_person" });
  });

  it("enseignant : passage gardé avec la règle générale de l'école, sans fiche de présence élève", async () => {
    const { db, rows } = fakeDb(seed());
    await receive(db, KEY_A, body([event("e1", "2026-12-14T07:40:00+01:00", { personNumber: "40" })]));
    expect(rows.get(`biometricPassages/${passageId("term-a", "e1")}`)).toMatchObject({ personType: "teacher", outcome: "late", lateAfter: "07:30" });
    expect([...rows.keys()].filter((key) => key.startsWith("attendance/"))).toEqual([]);
  });

  it("sans règle d'heure : présent, marqué « heure de retard non réglée »", async () => {
    const data = seed();
    delete data["attendanceSettings/attendance-settings__school-a__year-a"];
    const { db, rows } = fakeDb(data);
    await receive(db, KEY_A, body([event("r1", "2026-12-14T09:10:00+01:00")]));
    expect(rows.get(`biometricPassages/${passageId("term-a", "r1")}`)).toMatchObject({ outcome: "present", flags: ["late_rule_missing"] });
  });
});

describe("heure et règle d'arrivée", () => {
  it("lit l'heure au fuseau de l'école", () => {
    expect(interpretTerminalTime({ occurredAt: "2026-12-14T06:25:00Z", clockOffsetSeconds: 0, schoolTimeZone: "" })).toMatchObject({ localTime: "07:25", timeZoneMismatch: true });
    expect(interpretTerminalTime({ occurredAt: "2026-12-14T07:25:00+01:00", clockOffsetSeconds: 0, schoolTimeZone: "Africa/Kinshasa" })).toMatchObject({ localDate: "2026-12-14", schoolDay: "monday", timeZoneMismatch: false, needsReview: false });
  });

  it("suit l'ordre classe, section, école ; dimanche hors jour de cours", () => {
    const settings = { classSchedule: { "1ère année primaire": { monday: { lateAfter: "07:15" } } }, defaultSchedule: { monday: { lateAfter: "07:30" } } };
    expect(resolveArrivalRule(settings, { className: "1ère année primaire" }, "monday")).toEqual({ schoolDay: true, lateAfter: "07:15" });
    expect(resolveArrivalRule(settings, null, "monday")).toEqual({ schoolDay: true, lateAfter: "07:30" });
    expect(resolveArrivalRule(settings, null, null)).toEqual({ schoolDay: false, lateAfter: null });
  });
});

describe("numéros simples (étape 5)", () => {
  const admin = { uid: "admin-a", role: "school_admin", schoolId: "school-a" };

  it("attribue un numéro unique dans l'école, refuse un numéro déjà pris", async () => {
    const data = seed();
    data["students/stu-2"] = { schoolId: "school-a", schoolYearId: "year-a", status: "ACTIVE", className: "2ème année primaire" };
    const { db, rows } = fakeDb(data);
    await expect(assignBiometricNumber({ db, caller: admin, body: { schoolId: "school-a", personType: "student", personId: "stu-2", number: "12" } })).rejects.toMatchObject({ statusCode: 409, code: "number-taken" });
    await expect(assignBiometricNumber({ db, caller: admin, body: { schoolId: "school-a", personType: "student", personId: "stu-2", number: "0013" } })).resolves.toMatchObject({ number: "13" });
    await assignBiometricNumber({ db, caller: admin, body: { schoolId: "school-a", personType: "student", personId: "stu-2", number: "14" } });
    expect(rows.has("biometricPersonNumbers/school-a__13")).toBe(false);
    expect(rows.get("biometricPersonNumbers/school-a__14")).toMatchObject({ personId: "stu-2" });
    await assignBiometricNumber({ db, caller: admin, body: { schoolId: "school-a", personType: "student", personId: "stu-2", number: "" } });
    expect(rows.has("biometricPersonNumbers/school-a__14")).toBe(false);
  });

  it("chiffres seulement ; jamais pour une autre école ; Secrétaire en lecture seulement", async () => {
    const { db } = fakeDb(seed());
    await expect(assignBiometricNumber({ db, caller: admin, body: { schoolId: "school-a", personType: "student", personId: "stu-1", number: "12A" } })).rejects.toMatchObject({ statusCode: 400 });
    await expect(assignBiometricNumber({ db, caller: admin, body: { schoolId: "school-b", personType: "student", personId: "stu-b", number: "5" } })).rejects.toMatchObject({ statusCode: 403 });
    await expect(assignBiometricNumber({ db, caller: admin, body: { schoolId: "school-a", personType: "student", personId: "stu-b", number: "5" } })).rejects.toMatchObject({ statusCode: 404 });
    await expect(assignBiometricNumber({ db, caller: { ...admin, role: "secretary" }, body: { schoolId: "school-a", personType: "student", personId: "stu-1", number: "5" } })).rejects.toMatchObject({ statusCode: 403 });
    await expect(readBiometricOverview({ db, caller: { ...admin, role: "secretary" }, body: { schoolId: "school-a", date: "2026-12-14" } })).resolves.toMatchObject({ numbers: expect.any(Array) });
    await expect(readBiometricOverview({ db, caller: { uid: "sa", role: "super_admin" }, body: { schoolId: "school-a", date: "2026-12-14" } })).rejects.toMatchObject({ statusCode: 403 });
  });

  it("le tableau de l'école ne montre que ses numéros et passages, jamais la clé", async () => {
    const { db } = fakeDb(seed());
    await receive(db, KEY_A, body([event("v1", "2026-12-14T07:10:00+01:00")]));
    const overview = await readBiometricOverview({ db, caller: admin, body: { schoolId: "school-a", date: "2026-12-14" } });
    expect(overview.numbers.map((item: { number: string }) => item.number).sort()).toEqual(["12", "40"]);
    expect(overview.passages).toHaveLength(1);
    expect(overview.teachers).toEqual([{ id: "teacher-1", name: "Enseignant Fictif" }]);
    expect(JSON.stringify(overview)).not.toMatch(/keyHash|acs_/);
  });
});
