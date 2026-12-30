// Acadéa-Sync étapes 4 et 5 : réception des passages, clés des terminaux, numéros simples.
import { describe, expect, it } from "vitest";
import { dateHourText } from "../../src/utils/schoolTime.js";
import { readAttendanceConnection } from "./attendanceConnection.js";
import {
  acceptPassageTime, assignBiometricNumber, cleanSyncVersion, SYNC_VERSION_HEADER, countPastPassages, deleteTerminal, DELETE_TERMINAL_CONFIRMATION, hashTerminalKey, ignorePassages, matriculeToTerminalNumber, terminalNumberToMatricule, interpretTerminalTime, issueTerminalKey, passageId, readBiometricOverview, readPersonEnrollment, enrollmentId,
  receiveTerminalPassages, resolveArrivalRule, revokeTerminalKey, setTerminalVerificationRule, validateSyncPayload,
} from "./biometricSync.js";

type Row = Record<string, unknown>;

// Comme Firestore : « a.b.c » dans une mise à jour change seulement ce champ imbriqué.
function applyPatch(current: Row | undefined, patch: Row): Row {
  const next = structuredClone(current ?? {}) as Row;
  for (const [field, value] of Object.entries(patch)) {
    const parts = field.split(".");
    let target = next;
    for (const part of parts.slice(0, -1)) {
      if (typeof target[part] !== "object" || target[part] === null) target[part] = {};
      target = target[part] as Row;
    }
    target[parts[parts.length - 1]] = structuredClone(value);
  }
  return next;
}

function fakeDb(seed: Record<string, Row>) {
  const rows = new Map<string, Row>(Object.entries(seed).map(([key, value]) => [key, structuredClone(value)]));
  let autoId = 0;
  const snap = (path: string) => ({ exists: rows.has(path), id: path.split("/").pop(), ref: docRef(path), data: () => structuredClone(rows.get(path)) });
  function docRef(path: string) {
    return {
      path,
      get: async () => snap(path),
      update: async (patch: Row) => { if (!rows.has(path)) throw new Error(`absent ${path}`); rows.set(path, applyPatch(rows.get(path), patch)); },
    };
  }
  function query(name: string, filters: Array<[string, unknown]>) {
    return {
      where: (field: string, _op: string, value: unknown) => query(name, [...filters, [field, value]]),
      limit: () => query(name, filters),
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
        update: (ref: { path: string }, data: Row) => ops.push(() => rows.set(ref.path, applyPatch(rows.get(ref.path), data))),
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
        update: (ref: { path: string }, data: Row) => ops.push(() => { if (!rows.has(ref.path)) throw new Error(`absent ${ref.path}`); rows.set(ref.path, applyPatch(rows.get(ref.path), data)); }),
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
// Un passage exactement comme Acadéa Sync l'envoie (toAcadeaJson). Heure de Kinshasa : +01:00.
const event = (eventNo: string, eventTime: string, extra: Row = {}) => {
  const utc = new Date(eventTime).toISOString();
  return {
    idempotencyKey: `hikvision:SN-A-001:${eventNo}`, terminalSerial: "SN-A-001", employeeNo: "12",
    eventTime, eventTimeUtc: utc, schoolTimeZone: "Africa/Kinshasa", terminalTime: eventTime, terminalOffset: eventTime.slice(-6),
    eventNo: /^\d+$/.test(eventNo) ? Number(eventNo) : null, verification: "fingerprint", terminalVerifyMode: "cardOrFp",
    clockDriftSeconds: 3, flags: [], readAtUtc: "2026-12-14T08:59:00.000Z", ...extra,
  };
};
const body = (passages: Row[], extra: Row = {}) => ({ terminalSerial: "SN-A-001", passages, ...extra });
const receive = (db: unknown, key: string, payload: unknown, nowMs = NOW) => receiveTerminalPassages({ db, key, body: payload, nowMs, rateLimit: noLimit });
const attendancePath = "attendance/attendance__school-a__year-a__stu-1__2026-12-14";
// Retrouve la fiche d'un passage par son numéro d'événement (l'identifiant vient de personne + heure exacte).
const byNo = (rows: Map<string, Row>, eventNo: string) => [...rows.entries()]
  .find(([key, value]) => key.startsWith("biometricPassages/") && value.idempotencyKey === `hikvision:SN-A-001:${eventNo}`)?.[1];
const passageKeys = (rows: Map<string, Row>) => [...rows.keys()].filter((key) => key.startsWith("biometricPassages/"));

describe("réception des passages : clé et terminal", () => {
  it("refus : sans clé, fausse clé, clé d'un autre terminal (autre école) — rien n'est enregistré", async () => {
    const { db, rows } = fakeDb(seed());
    for (const key of ["", "acs_inconnue", KEY_B]) {
      await expect(receive(db, key, body([event("1", "2026-12-14T07:10:00+01:00")]))).rejects.toMatchObject({ statusCode: 401, code: "unauthenticated" });
    }
    await expect(receive(db, KEY_A, body([], { terminalSerial: "SN-INCONNU" }))).rejects.toMatchObject({ statusCode: 401 });
    expect(passageKeys(rows)).toEqual([]);
  });

  it("refus « autre école » : la clé de l'école A ne peut pas envoyer pour le terminal de l'école B", async () => {
    const { db, rows } = fakeDb(seed());
    const forB = body([event("1", "2026-12-14T07:10:00+01:00", { terminalSerial: "SN-B-001", employeeNo: "77" })], { terminalSerial: "SN-B-001" });
    await expect(receive(db, KEY_A, forB)).rejects.toMatchObject({ statusCode: 401 });
    // Un passage d'un autre terminal glissé dans le paquet de A : paquet entier refusé.
    await expect(receive(db, KEY_A, body([event("2", "2026-12-14T07:10:00+01:00", { terminalSerial: "SN-B-001" })]))).rejects.toMatchObject({ statusCode: 400, code: "serial-mismatch" });
    // Terminal passé dans une autre école : son ancienne clé ne vaut plus rien.
    const moved = seed();
    moved["biometricTerminals/term-a"].schoolId = "school-b";
    await expect(receive(fakeDb(moved).db, KEY_A, body([]))).rejects.toMatchObject({ statusCode: 401 });
    expect(passageKeys(rows)).toEqual([]);
    expect([...rows.keys()].some((key) => key.startsWith("attendance/"))).toBe(false);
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
    await receive(db, KEY_A, body([event("1", "2026-12-14T07:10:00+01:00")]));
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
  it("refus « empreinte envoyée » : tout champ interdit (empreinte, photo, nom, école) refuse le paquet entier", async () => {
    for (const extra of [{ fingerprintTemplate: "AAAA" }, { fingerprint: "AAAA" }, { photo: "data:image/png" }, { name: "Élève" }, { schoolId: "school-b" }]) {
      expect(() => validateSyncPayload(body([event("1", "2026-12-14T07:10:00+01:00", extra)]))).toThrow(/Champ refusé/);
    }
    expect(() => validateSyncPayload(body([], { schoolId: "school-b" }))).toThrow(/Champ refusé/);
    const { db, rows } = fakeDb(seed());
    await expect(receive(db, KEY_A, body([event("1", "2026-12-14T07:10:00+01:00"), event("2", "2026-12-14T07:11:00+01:00", { fingerprintTemplate: "AAAA" })])))
      .rejects.toMatchObject({ statusCode: 400, code: "forbidden-field" });
    expect(passageKeys(rows)).toEqual([]);
  });

  it("refus « champ manquant » : chaque champ obligatoire, et rien n'est enregistré", async () => {
    for (const field of ["idempotencyKey", "terminalSerial", "employeeNo", "eventTime", "eventTimeUtc", "terminalTime", "verification", "clockDriftSeconds"]) {
      const passage: Row = event("1", "2026-12-14T07:10:00+01:00");
      delete passage[field];
      expect(() => validateSyncPayload(body([passage])), field).toThrow(new RegExp(`Champ manquant : ${field}`));
    }
    expect(() => validateSyncPayload({ passages: [] })).toThrow(/terminalSerial/);
    expect(() => validateSyncPayload({ terminalSerial: "SN-A-001" })).toThrow(/passages/);
    expect(() => validateSyncPayload(body([event("1", "2026-12-14T07:10:00")]))).toThrow(/fuseau/);
    expect(() => validateSyncPayload(body([event("1", "2026-12-14T07:10:00+01:00", { verification: "code" })]))).toThrow(/Vérification invalide/);
    const { db, rows } = fakeDb(seed());
    const broken: Row = event("2", "2026-12-14T07:10:00+01:00");
    delete broken.terminalTime;
    await expect(receive(db, KEY_A, body([event("1", "2026-12-14T07:10:00+01:00"), broken]))).rejects.toMatchObject({ statusCode: 400, code: "missing-field" });
    expect(passageKeys(rows)).toEqual([]);
  });

  it("une fausse clé est refusée avant de lire le contenu (rien n'est révélé)", async () => {
    const { db } = fakeDb(seed());
    await expect(receive(db, "acs_inconnue", body([event("1", "2026-12-14T07:10:00+01:00", { fingerprintTemplate: "AAAA" })]))).rejects.toMatchObject({ statusCode: 401 });
  });

  it("présent avant l'heure limite, en retard après, au fuseau de l'école ; réponse par passage", async () => {
    const { db, rows } = fakeDb(seed());
    const result = await receive(db, KEY_A, body([event("1", "2026-12-14T07:25:00+01:00")]));
    expect(result).toMatchObject({ saved: 1, attendanceWritten: 1, notProcessed: [], results: [{ idempotencyKey: "hikvision:SN-A-001:1", status: "saved", outcome: "present" }] });
    expect(rows.get(attendancePath)).toMatchObject({ status: "present", source: "biometric", recordedAt: "2026-12-14T06:25:00.000Z" });
    const late = fakeDb(seed());
    await receive(late.db, KEY_A, body([event("2", "2026-12-14T07:45:00+01:00")]));
    expect(late.rows.get(attendancePath)).toMatchObject({ status: "late" });
  });

  it("doublon : le même passage envoyé deux fois (ou deux fois dans un paquet) n'est compté qu'une fois", async () => {
    const { db, rows } = fakeDb(seed());
    const first = await receive(db, KEY_A, body([event("55", "2026-12-14T07:25:00+01:00"), event("55", "2026-12-14T07:25:00+01:00")]));
    expect(first).toMatchObject({ saved: 1, duplicates: 1 });
    const again = await receive(db, KEY_A, body([event("55", "2026-12-14T07:25:00+01:00")]));
    expect(again).toMatchObject({ ok: true, saved: 0, duplicates: 1, results: [{ idempotencyKey: "hikvision:SN-A-001:55", status: "duplicate" }] });
    expect(passageKeys(rows)).toEqual([`biometricPassages/${passageId("term-a", "12", "2026-12-14T07:25:00+01:00")}`]);
  });

  it("heure du passage gardée : un pointage de 7 h envoyé à 9 h compte pour 7 h", async () => {
    const { db, rows } = fakeDb(seed());
    await receive(db, KEY_A, body([event("70", "2026-12-14T07:00:00+01:00")]), Date.parse("2026-12-14T08:00:00Z"));
    expect(byNo(rows, "70")).toMatchObject({ localTime: "07:00", occurredAt: "2026-12-14T06:00:00.000Z", receivedAt: "2026-12-14T08:00:00.000Z", outcome: "present", terminalTime: "2026-12-14T07:00:00+01:00" });
    expect(rows.get(attendancePath)).toMatchObject({ status: "present", recordedAt: "2026-12-14T06:00:00.000Z" });
  });

  it("fuseau +08:00 avec écart de moins de 2 min : heure de l'école, marqué « fuseau du terminal différent »", async () => {
    const { db, rows } = fakeDb(seed());
    await receive(db, KEY_A, body([event("8", "2026-12-14T07:25:00+08:00", { clockDriftSeconds: 119 })]));
    const passage = byNo(rows, "8");
    expect(passage).toMatchObject({ localTime: "07:25", outcome: "present", occurredAt: "2026-12-14T06:25:00.000Z", flags: ["timezone_mismatch"], terminalOffsetLabel: "+08:00" });
    expect(rows.get(attendancePath)).toMatchObject({ status: "present" });
    expect(rows.get("biometricTerminals/term-a")).toMatchObject({ timeZoneMismatch: true });
  });

  it("heure du terminal fausse (écart de 2 min ou plus) : « à vérifier », correction proposée et tracée, pas de présence automatique", async () => {
    const { db, rows } = fakeDb(seed());
    // Le terminal avance de 10 minutes : il affiche 07:35 pour un passage réel à 07:25.
    const result = await receive(db, KEY_A, body([event("9", "2026-12-14T07:35:00+08:00", { clockDriftSeconds: 600 })]));
    expect(result).toMatchObject({ saved: 1, toCheck: 1, attendanceWritten: 0, results: [{ status: "saved", outcome: "to_check" }] });
    expect(byNo(rows, "9")).toMatchObject({
      outcome: "to_check", localTime: "07:35", correctedLocalTime: "07:25", correctedLocalDate: "2026-12-14",
      terminalTime: "2026-12-14T07:35:00+08:00", clockDriftSeconds: 600, flags: ["timezone_mismatch", "clock_drift"],
    });
    expect(rows.has(attendancePath)).toBe(false);
    expect(rows.get("biometricTerminals/term-a")).toMatchObject({ clockNeedsCheck: true });
  });

  it("« Carte ou empreinte » (par défaut) : carte, empreinte, carte + empreinte comptent ; « combination » à vérifier", async () => {
    for (const verification of ["card", "fingerprint", "card_and_fingerprint"]) {
      const { db, rows } = fakeDb(seed());
      await receive(db, KEY_A, body([event("v", "2026-12-14T07:10:00+01:00", { verification })]));
      expect(rows.get(attendancePath), verification).toMatchObject({ status: "present" });
    }
    const { db, rows } = fakeDb(seed());
    const result = await receive(db, KEY_A, body([event("v", "2026-12-14T07:10:00+01:00", { verification: "combination" })]));
    expect(result).toMatchObject({ toCheck: 1, attendanceWritten: 0 });
    expect(byNo(rows, "v")).toMatchObject({ outcome: "to_check", flags: ["verification_combination"] });
  });

  it("« Carte et empreinte » réglé par le Super admin : seul « card_and_fingerprint » compte, le reste est « incomplet »", async () => {
    const { db, rows } = fakeDb(seed());
    await expect(setTerminalVerificationRule({ db, caller: { uid: "x", role: "school_admin" }, terminalId: "term-a", rule: "card_and_fingerprint" })).rejects.toMatchObject({ statusCode: 403 });
    await setTerminalVerificationRule({ db, caller: { uid: "sa", role: "super_admin" }, terminalId: "term-a", rule: "card_and_fingerprint", nowMs: NOW });
    const result = await receive(db, KEY_A, body([event("a", "2026-12-14T07:10:00+01:00", { verification: "fingerprint" })]));
    expect(result).toMatchObject({ incomplete: 1, attendanceWritten: 0, verificationRule: "card_and_fingerprint" });
    expect(byNo(rows, "a")).toMatchObject({ outcome: "incomplete", flags: ["terminal_mode_differs"] });
    await receive(db, KEY_A, body([event("b", "2026-12-14T07:12:00+01:00", { verification: "card_and_fingerprint", terminalVerifyMode: "fpAndCard" })]));
    expect(byNo(rows, "b")).toMatchObject({ outcome: "present", flags: [] });
    expect(rows.get(attendancePath)).toMatchObject({ status: "present" });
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
    expect(byNo(rows, "m1")).toMatchObject({ flags: ["manual_kept"] });
  });

  it("numéro inconnu : mis de côté et signalé, jamais attribué (même s'il existe dans une autre école)", async () => {
    const { db, rows } = fakeDb(seed());
    const result = await receive(db, KEY_A, body([
      event("o1", "2026-12-14T07:10:00+01:00", { employeeNo: "77" }),
      event("o2", "2026-12-14T07:11:00+01:00", { employeeNo: "1" }),
      event("o3", "2026-12-14T07:12:00+01:00", { employeeNo: "ADMIN" }),
    ]));
    expect(result).toMatchObject({ saved: 3, unknownPerson: 3, attendanceWritten: 0 });
    expect(result.results.map((item: { outcome: string }) => item.outcome)).toEqual(["unknown_person", "unknown_person", "unknown_person"]);
    expect([...rows.keys()].some((key) => key.startsWith("attendance/"))).toBe(false);
    expect(byNo(rows, "o1")).toMatchObject({ schoolId: "school-a", personNumber: "77", personId: null, outcome: "unknown_person" });
  });

  it("enseignant : passage gardé avec la règle générale de l'école, sans fiche de présence élève", async () => {
    const { db, rows } = fakeDb(seed());
    await receive(db, KEY_A, body([event("e1", "2026-12-14T07:40:00+01:00", { employeeNo: "40" })]));
    expect(byNo(rows, "e1")).toMatchObject({ personType: "teacher", outcome: "late", lateAfter: "07:30" });
    expect([...rows.keys()].filter((key) => key.startsWith("attendance/"))).toEqual([]);
  });

  it("sans règle d'heure : présent, marqué « heure de retard non réglée »", async () => {
    const data = seed();
    delete data["attendanceSettings/attendance-settings__school-a__year-a"];
    const { db, rows } = fakeDb(data);
    await receive(db, KEY_A, body([event("r1", "2026-12-14T09:10:00+01:00")]));
    expect(byNo(rows, "r1")).toMatchObject({ outcome: "present", flags: ["late_rule_missing"] });
  });
});

describe("heure de bout en bout : envoyée, enregistrée, affichée", () => {
  const NBSP = "\u00a0";
  // Un élève passe à 7 h 25 à Kinshasa (UTC+1). Le terminal (horloge juste, écart 4 s) envoie son heure avec trois étiquettes possibles.
  for (const [label, terminalTime] of [["+01:00 (juste)", "2026-12-14T07:25:00+01:00"], ["+08:00 (fuseau faux observé)", "2026-12-14T07:25:00+08:00"], ["Z", "2026-12-14T07:25:00Z"]]) {
    it(`passage à 7 h 25 à Kinshasa, étiquette ${label} : enregistré 06:25 UTC, affiché « 07 h 25 » à l'école`, async () => {
      const { db, rows } = fakeDb(seed());
      // Envoyé à 9 h 00 de Kinshasa : l'heure d'envoi ne compte jamais.
      await receive(db, KEY_A, body([event("725", "2026-12-14T07:25:00+01:00", { terminalTime, terminalOffset: terminalTime.endsWith("Z") ? "Z" : terminalTime.slice(-6), clockDriftSeconds: 4 })]), Date.parse("2026-12-14T08:00:00Z"));
      const passage = byNo(rows, "725");
      expect(passage).toMatchObject({ terminalTime, occurredAt: "2026-12-14T06:25:00.000Z", localDate: "2026-12-14", localTime: "07:25", outcome: "present" });
      const attendance = rows.get(attendancePath);
      expect(attendance).toMatchObject({ recordedAt: "2026-12-14T06:25:00.000Z", status: "present" });
      // Ce que l'écran de l'école affiche (même outil que les autres écrans, fuseau de l'école).
      expect(dateHourText(String(attendance?.recordedAt), "Africa/Kinshasa")).toBe(`le${NBSP}14/12/2026 à${NBSP}07${NBSP}h${NBSP}25`);
      expect(dateHourText(String(passage?.occurredAt), "Africa/Kinshasa")).toContain(`07${NBSP}h${NBSP}25`);
    });
  }
});

describe("doublons après remise à zéro du terminal", () => {
  it("même numéro d'événement, autre personne ou autre heure : NOUVEAU passage, jamais refusé", async () => {
    const { db, rows } = fakeDb(seed());
    await receive(db, KEY_A, body([event("1", "2026-12-14T07:10:00+01:00")]));
    // Terminal remis à zéro : son événement n° 1 est maintenant un autre passage.
    const after = await receive(db, KEY_A, body([event("1", "2026-12-15T07:20:00+01:00"), event("2", "2026-12-15T07:21:00+01:00", { employeeNo: "40" })]));
    expect(after).toMatchObject({ saved: 2, duplicates: 0 });
    expect(passageKeys(rows)).toHaveLength(3);
  });

  it("même personne, même heure exacte, autre numéro d'événement : doublon compté une fois", async () => {
    const { db, rows } = fakeDb(seed());
    await receive(db, KEY_A, body([event("5", "2026-12-14T07:10:00+01:00")]));
    const again = await receive(db, KEY_A, body([event("900", "2026-12-14T07:10:00+01:00")]));
    expect(again).toMatchObject({ saved: 0, duplicates: 1, results: [{ index: 0, idempotencyKey: "hikvision:SN-A-001:900", status: "duplicate" }] });
    expect(passageKeys(rows)).toHaveLength(1);
  });
});

describe("paquets", () => {
  // Les 68 passages en attente sur le téléphone (n° 272 à 339), chacun à sa vraie heure, sur 4 jours.
  const pending = () => Array.from({ length: 68 }, (_, index) => {
    const eventNo = String(272 + index);
    const day = 14 + Math.floor(index / 17);
    const minute = 5 + (index % 17) * 3;
    return event(eventNo, `2026-12-${day}T07:${String(minute).padStart(2, "0")}:00+01:00`, { employeeNo: index % 4 === 3 ? "1" : "12" });
  });

  it("paquet de 68 : tout reçu en un seul envoi, chacun à son heure, et le renvoi ne compte rien deux fois", async () => {
    const { db, rows } = fakeDb(seed());
    const result = await receive(db, KEY_A, body(pending()), Date.parse("2026-12-18T09:00:00Z"));
    expect(result).toMatchObject({ received: 68, saved: 68, duplicates: 0, unknownPerson: 17, notProcessed: [] });
    expect(result.results).toHaveLength(68);
    expect(passageKeys(rows)).toHaveLength(68);
    expect(byNo(rows, "272")).toMatchObject({ localDate: "2026-12-14", localTime: "07:05" });
    expect(byNo(rows, "339")).toMatchObject({ localDate: "2026-12-17", localTime: "07:53" });
    // Une présence par élève et par jour, à la PREMIÈRE heure du jour (lundi 14 au jeudi 17).
    expect(rows.get(attendancePath)).toMatchObject({ recordedAt: "2026-12-14T06:05:00.000Z", status: "present" });
    expect([...rows.keys()].filter((key) => key.startsWith("attendance/"))).toHaveLength(4);
    const again = await receive(db, KEY_A, body(pending()), Date.parse("2026-12-18T09:05:00Z"));
    expect(again).toMatchObject({ saved: 0, duplicates: 68 });
    expect(passageKeys(rows)).toHaveLength(68);
  });

  it("plus de 100 passages : paquet refusé, à couper", () => {
    expect(() => validateSyncPayload(body(Array.from({ length: 101 }, (_, index) => event(String(index), "2026-12-14T07:10:00+01:00"))))).toThrow(/100 passages au plus/);
  });

  it("serveur trop lent : arrêt propre, les passages non traités sont listés pour être renvoyés", async () => {
    const { db } = fakeDb(seed());
    let ticks = 0;
    const result = await receiveTerminalPassages({ db, key: KEY_A, body: body(pending()), nowMs: NOW, rateLimit: noLimit, timeBudgetMs: 10, clock: () => (ticks++ > 20 ? 1_000 : 0) });
    expect(result.saved + result.notProcessed.length).toBe(68);
    expect(result.notProcessed.length).toBeGreaterThan(0);
    expect(result.results.map((item: { idempotencyKey: string }) => item.idempotencyKey)).not.toContain(result.notProcessed[0]);
  });
});

describe("heure et règle d'arrivée", () => {
  it("lit l'heure au fuseau de l'école", () => {
    // Règle de Pacifique : un passage à 7 h 25 à Kinshasa est 7 h 25, quelle que soit l'étiquette de fuseau du terminal
    // (horloge du terminal juste : écart 0). Étiquette « Z » ou « +08:00 » fausse : l'heure affichée est lue à Kinshasa.
    for (const occurredAt of ["2026-12-14T07:25:00+01:00", "2026-12-14T07:25:00+08:00", "2026-12-14T07:25:00Z"]) {
      expect(interpretTerminalTime({ occurredAt, clockOffsetSeconds: 0, schoolTimeZone: "" }), occurredAt).toMatchObject({ localTime: "07:25", occurredAtUtc: "2026-12-14T06:25:00.000Z" });
    }
    expect(interpretTerminalTime({ occurredAt: "2026-12-14T07:25:00Z", clockOffsetSeconds: 0, schoolTimeZone: "" })).toMatchObject({ timeZoneMismatch: true });
    expect(interpretTerminalTime({ occurredAt: "2026-12-14T07:25:00+01:00", clockOffsetSeconds: 0, schoolTimeZone: "Africa/Kinshasa" })).toMatchObject({ localDate: "2026-12-14", schoolDay: "monday", timeZoneMismatch: false, needsReview: false });
  });

  it("suit l'ordre classe, section, école ; dimanche hors jour de cours", () => {
    const settings = { classSchedule: { "1ère année primaire": { monday: { lateAfter: "07:15" } } }, defaultSchedule: { monday: { lateAfter: "07:30" } } };
    expect(resolveArrivalRule(settings, { className: "1ère année primaire" }, "monday")).toEqual({ schoolDay: true, lateAfter: "07:15" });
    expect(resolveArrivalRule(settings, null, "monday")).toEqual({ schoolDay: true, lateAfter: "07:30" });
    expect(resolveArrivalRule(settings, null, null)).toEqual({ schoolDay: false, lateAfter: null });
  });
});

// ---------------------------------------------------------------------------
// Droits de l'école (décision de Pacifique du 18/12/2026) : les droits dépendent de QUI a pointé.
// Élèves : Directeur de discipline de leur section. Enseignants : Administrateur et Secrétaire.
// ---------------------------------------------------------------------------
describe("droits de l'école selon la personne qui a pointé", () => {
  const admin = { uid: "admin-a", role: "school_admin", schoolId: "school-a", name: "Administrateur Fictif" };
  const secretary = { uid: "sec-a", role: "secretary", schoolId: "school-a", name: "Secrétaire Fictif" };
  const ddPrimaire = { uid: "dd-prim", role: "discipline_director", schoolId: "school-a", name: "Directeur Primaire" };
  const ddSecondaire = { uid: "dd-sec", role: "discipline_director", schoolId: "school-a", name: "Directeur Secondaire" };
  const ddAll = { uid: "dd-all", role: "discipline_director", schoolId: "school-a", name: "Directeur toute l'école" };
  const ddNone = { uid: "dd-none", role: "discipline_director", schoolId: "school-a", name: "Directeur sans section" };
  const OTHER_ROLES = ["super_admin", "coordination_admin", "sub_coordination_admin", "cashier", "study_director", "teacher", "parent", "pedagogical_advisor", "orientation_advisor"];
  const accounts: Record<string, Row> = {
    "users/admin-a": { schoolId: "school-a", role: "school_admin", status: "active" },
    "users/sec-a": { schoolId: "school-a", role: "secretary", status: "active" },
    "users/dd-prim": { schoolId: "school-a", role: "discipline_director", status: "active", sectionIds: ["Primaire"] },
    "users/dd-sec": { schoolId: "school-a", role: "discipline_director", status: "active", sectionIds: ["Secondaire"] },
    "users/dd-all": { schoolId: "school-a", role: "discipline_director", status: "active", sectionIds: ["Maternelle", "Primaire", "CTEB", "Secondaire"] },
    "users/dd-none": { schoolId: "school-a", role: "discipline_director", status: "active" },
    "users/admin-b": { schoolId: "school-b", role: "school_admin", status: "active" },
    "users/dd-b": { schoolId: "school-b", role: "discipline_director", status: "active", sectionIds: ["Primaire"] },
    "students/stu-2": { schoolId: "school-a", schoolYearId: "year-a", status: "ACTIVE", className: "2ème année primaire" },
    "students/stu-h": { schoolId: "school-a", schoolYearId: "year-a", status: "ACTIVE", className: "1ère Humanité" },
  };
  const other = (role: string) => ({ uid: `x-${role}`, role, schoolId: "school-a" });
  const withOthers = () => Object.fromEntries(OTHER_ROLES.map((role) => [`users/x-${role}`, { schoolId: "school-a", role, status: "active" }]));
  // Élève n° 12 (Primaire) « à vérifier » (terminal en avance de 10 min), enseignant n° 40 « à vérifier », numéro 88 inconnu.
  async function setup(extraSeed: Record<string, Row> = {}) {
    const { db, rows } = fakeDb({ ...seed(), ...accounts, ...withOthers(), ...extraSeed });
    await receive(db, KEY_A, body([
      event("9", "2026-12-14T07:35:00+01:00", { clockDriftSeconds: 600 }),
      event("t9", "2026-12-14T07:45:00+01:00", { employeeNo: "40", clockDriftSeconds: 600 }),
      event("u1", "2026-12-14T07:41:00+01:00", { employeeNo: "88" }),
      event("u2", "2026-12-15T07:20:00+01:00", { employeeNo: "88" }),
    ]), Date.parse("2026-12-15T12:00:00Z"));
    const id = (no: string) => String((byNo(rows, no) as Row).id);
    return { db, rows, student: id("9"), teacher: id("t9"), unknown: id("u1"), unknown2: id("u2") };
  }
  const audits = (rows: Map<string, Row>, eventType: string) => [...rows.values()].filter((row) => row.eventType === eventType);
  const accept = (db: unknown, caller: Row, passageId: string, schoolId = "school-a") => acceptPassageTime({ db, caller, body: { schoolId, passageId }, nowMs: Date.parse("2026-12-14T10:00:00Z") });
  const ignore = (db: unknown, caller: Row, passageIds: string[], schoolId = "school-a") => ignorePassages({ db, caller, body: { schoolId, passageIds }, nowMs: NOW });
  const assign = (db: unknown, caller: Row, personType: string, personId: string, number: string, schoolId = "school-a") => assignBiometricNumber({ db, caller, body: { schoolId, personType, personId, number }, nowMs: NOW });

  it("Directeur de discipline, élève de SA section : accepter crée la présence avec la trace écrite par le serveur", async () => {
    const { db, rows, student } = await setup();
    expect(rows.has(attendancePath)).toBe(false);
    const result = await accept(db, ddPrimaire, student);
    expect(result).toMatchObject({ outcome: "present", attendanceWritten: true });
    expect(rows.get(attendancePath)).toMatchObject({ status: "present", recordedAt: "2026-12-14T06:25:00.000Z", source: "biometric", acceptedBy: "dd-prim" });
    expect(rows.get(`biometricPassages/${student}`)).toMatchObject({
      outcome: "to_check",
      resolution: { action: "accepted", by: "dd-prim", byRole: "discipline_director", at: "2026-12-14T10:00:00.000Z", originalTerminalTime: "2026-12-14T07:35:00+01:00", originalLocalTime: "07:35", acceptedLocalTime: "07:25", acceptedAtUtc: "2026-12-14T06:25:00.000Z" },
    });
    expect(audits(rows, "biometric.passage_accepted")).toEqual([expect.objectContaining({ actorId: "dd-prim", actorRole: "discipline_director" })]);
    await expect(accept(db, ddPrimaire, student)).rejects.toMatchObject({ statusCode: 409, code: "already-resolved" });
    // Un Directeur qui couvre toutes les sections agit sur toute l'école.
    const all = await setup();
    await expect(accept(all.db, ddAll, all.student)).resolves.toMatchObject({ attendanceWritten: true });
  });

  it("25/12/2026 : passage accepté ou numéro attribué pour un jour de vacances de sa section : ni présence, ni retard", async () => {
    const pause = { "schoolPauses/n": { schoolId: "school-a", name: "Vacances", ranges: [{ section: "Primaire", from: "2026-12-14", to: "2026-12-15" }] } };
    const { db, rows, student } = await setup(pause);
    await expect(accept(db, ddPrimaire, student)).resolves.toMatchObject({ attendanceWritten: false });
    await assign(db, ddPrimaire, "student", "stu-2", "88");
    expect([...rows.keys()].filter((key) => key.startsWith("attendance/"))).toEqual([]);
  });

  it("Directeur de discipline : élève d'une AUTRE section refusé, enseignant refusé, sans section refusé", async () => {
    const { db, rows, student, teacher, unknown } = await setup();
    await expect(accept(db, ddSecondaire, student)).rejects.toMatchObject({ statusCode: 403 });
    await expect(ignore(db, ddSecondaire, [student])).rejects.toMatchObject({ statusCode: 403 });
    await expect(assign(db, ddSecondaire, "student", "stu-2", "15")).rejects.toMatchObject({ statusCode: 403 });
    await expect(accept(db, ddPrimaire, teacher)).rejects.toMatchObject({ statusCode: 403 });
    await expect(ignore(db, ddPrimaire, [teacher])).rejects.toMatchObject({ statusCode: 403 });
    await expect(assign(db, ddPrimaire, "teacher", "teacher-1", "41")).rejects.toMatchObject({ statusCode: 403 });
    await expect(accept(db, ddNone, student)).rejects.toMatchObject({ statusCode: 403 });
    await expect(ignore(db, ddNone, [unknown])).rejects.toMatchObject({ statusCode: 403 });
    expect(rows.has(attendancePath)).toBe(false);
    // Élève du Secondaire : le Directeur du Secondaire, oui.
    await expect(assign(db, ddSecondaire, "student", "stu-h", "15")).resolves.toMatchObject({ number: "15" });
  });

  it("Administrateur et Secrétaire, enseignant : accepter, ignorer et attribuer, chaque action tracée", async () => {
    for (const caller of [admin, secretary]) {
      const { db, rows, teacher } = await setup();
      await expect(accept(db, caller, teacher)).resolves.toMatchObject({ outcome: "late", attendanceWritten: false });
      expect(rows.get(`biometricPassages/${teacher}`)).toMatchObject({ resolution: { action: "accepted", by: caller.uid, byRole: caller.role, acceptedLocalTime: "07:35", originalLocalTime: "07:45" } });
      expect([...rows.keys()].filter((key) => key.startsWith("attendance/"))).toEqual([]);
      await assign(db, caller, "teacher", "teacher-1", "41");
      expect(rows.get("biometricPersonNumbers/school-a__41")).toMatchObject({ personId: "teacher-1", assignedBy: caller.uid, assignedByRole: caller.role, assignedAt: new Date(NOW).toISOString() });
      expect(audits(rows, "biometric.person_number")).toEqual([expect.objectContaining({ actorId: caller.uid, actorRole: caller.role, action: "Numéro de terminal 41 attribué", createdAt: new Date(NOW).toISOString() })]);
    }
    const { db, rows, teacher } = await setup();
    await ignore(db, secretary, [teacher]);
    expect(rows.get(`biometricPassages/${teacher}`)).toMatchObject({ resolution: { action: "ignored", by: "sec-a", byRole: "secretary", at: new Date(NOW).toISOString() } });
    expect(audits(rows, "biometric.passages_ignored")).toEqual([expect.objectContaining({ actorId: "sec-a", createdAt: new Date(NOW).toISOString() })]);
  });

  it("Administrateur et Secrétaire, élève : refusé (accepter, ignorer, attribuer)", async () => {
    const { db, rows, student } = await setup();
    for (const caller of [admin, secretary]) {
      await expect(accept(db, caller, student), caller.role).rejects.toMatchObject({ statusCode: 403 });
      await expect(ignore(db, caller, [student]), caller.role).rejects.toMatchObject({ statusCode: 403 });
      await expect(assign(db, caller, "student", "stu-2", "15"), caller.role).rejects.toMatchObject({ statusCode: 403 });
    }
    expect(rows.has(attendancePath)).toBe(false);
    expect(rows.get(`biometricPassages/${student}`)?.resolution).toBeUndefined();
  });

  it("numéro inconnu : le Directeur de discipline, l'Administrateur et le Secrétaire peuvent l'ignorer", async () => {
    for (const caller of [ddPrimaire, admin, secretary]) {
      const { db, rows, unknown } = await setup();
      await ignore(db, caller, [unknown]);
      expect(rows.get(`biometricPassages/${unknown}`), caller.role).toMatchObject({ resolution: { action: "ignored", by: caller.uid } });
    }
  });

  it("tous les autres rôles refusés (voir, accepter, ignorer, attribuer, les compter aussi)", async () => {
    const { db, rows, student, teacher, unknown } = await setup();
    for (const role of OTHER_ROLES) {
      const caller = other(role);
      await expect(readBiometricOverview({ db, caller, body: { schoolId: "school-a", date: "2026-12-14" } }), role).rejects.toMatchObject({ statusCode: 403 });
      for (const passage of [student, teacher]) await expect(accept(db, caller, passage), role).rejects.toMatchObject({ statusCode: 403 });
      await expect(ignore(db, caller, [unknown]), role).rejects.toMatchObject({ statusCode: 403 });
      await expect(assign(db, caller, "teacher", "teacher-1", "41"), role).rejects.toMatchObject({ statusCode: 403 });
      await expect(countPastPassages({ db, caller, body: { schoolId: "school-a", number: "12" } }), role).rejects.toMatchObject({ statusCode: 403 });
    }
    expect(rows.has(attendancePath)).toBe(false);
    expect(audits(rows, "biometric.person_number")).toEqual([]);
  });

  it("autre école : toujours refusé, même pour le bon rôle", async () => {
    const { db, rows, student, teacher, unknown } = await setup();
    const adminB = { uid: "admin-b", role: "school_admin", schoolId: "school-b" };
    const ddB = { uid: "dd-b", role: "discipline_director", schoolId: "school-b" };
    // Demande au nom de l'école A par un compte de l'école B.
    await expect(accept(db, ddB, student)).rejects.toMatchObject({ statusCode: 403 });
    await expect(assign(db, adminB, "teacher", "teacher-1", "41")).rejects.toMatchObject({ statusCode: 403 });
    await expect(readBiometricOverview({ db, caller: adminB, body: { schoolId: "school-a", date: "2026-12-14" } })).rejects.toMatchObject({ statusCode: 403 });
    // Demande au nom de sa propre école B sur un passage de l'école A : introuvable.
    await expect(accept(db, ddB, student, "school-b")).rejects.toMatchObject({ statusCode: 404 });
    await expect(accept(db, adminB, teacher, "school-b")).rejects.toMatchObject({ statusCode: 404 });
    await expect(ignore(db, adminB, [unknown], "school-b")).rejects.toMatchObject({ statusCode: 404 });
    // Élève de l'école B attribué depuis l'école A : introuvable.
    await expect(assign(db, ddPrimaire, "student", "stu-b", "15")).rejects.toMatchObject({ statusCode: 404 });
    expect(rows.has(attendancePath)).toBe(false);
  });

  it("accepter : refusé si une présence a été saisie à la main ce jour-là (jamais remplacée)", async () => {
    const { db, rows, student } = await setup({ [attendancePath]: { status: "absent", source: "manual", recordedAt: "2026-12-14T10:00:00.000Z" } });
    await expect(accept(db, ddPrimaire, student)).rejects.toMatchObject({ statusCode: 409, code: "manual-attendance" });
    expect(rows.get(attendancePath)).toMatchObject({ status: "absent", source: "manual" });
    expect(rows.get(`biometricPassages/${student}`)?.resolution).toBeUndefined();
  });

  it("« Les compter aussi » : après attribution, compte les anciens passages du numéro, tracé, sans remplacer une présence manuelle", async () => {
    const manualDay15 = "attendance/attendance__school-a__year-a__stu-2__2026-12-15";
    const { db, rows, unknown, unknown2 } = await setup({ [manualDay15]: { status: "absent", source: "manual", recordedAt: "2026-12-15T10:00:00.000Z" } });
    await expect(countPastPassages({ db, caller: ddPrimaire, body: { schoolId: "school-a", number: "88" } })).rejects.toMatchObject({ statusCode: 409, code: "unknown-person" });
    await assign(db, ddPrimaire, "student", "stu-2", "88");
    const result = await countPastPassages({ db, caller: ddPrimaire, body: { schoolId: "school-a", number: "88" }, nowMs: Date.parse("2026-12-16T09:00:00Z") });
    expect(result).toMatchObject({ counted: 2, attendanceWritten: 1, manualKept: 1, skipped: 0 });
    // 14/12 à 07:41 : en retard (limite 07:30), présence créée à l'heure du passage.
    expect(rows.get("attendance/attendance__school-a__year-a__stu-2__2026-12-14")).toMatchObject({ status: "late", recordedAt: "2026-12-14T06:41:00.000Z", source: "biometric", countedLaterBy: "dd-prim" });
    // 15/12 : la présence saisie à la main reste intacte.
    expect(rows.get(manualDay15)).toMatchObject({ status: "absent", source: "manual" });
    expect(rows.get(`biometricPassages/${unknown}`)).toMatchObject({ personId: "stu-2", outcome: "late", countedLater: { by: "dd-prim", byRole: "discipline_director", at: "2026-12-16T09:00:00.000Z" } });
    expect(rows.get(`biometricPassages/${unknown2}`)).toMatchObject({ personId: "stu-2", attendanceWritten: false, flags: ["late_rule_missing", "manual_kept"] });
    expect(audits(rows, "biometric.passages_counted_later")).toEqual([expect.objectContaining({ actorId: "dd-prim", action: "N° 88 : 2 ancien(s) passage(s) compté(s)" })]);
    // Une seconde fois : plus rien à compter.
    await expect(countPastPassages({ db, caller: ddPrimaire, body: { schoolId: "school-a", number: "88" } })).resolves.toMatchObject({ counted: 0 });
    // Le Directeur d'une autre section, l'Administrateur et le Secrétaire : refusés pour un élève.
    for (const caller of [ddSecondaire, admin, secretary]) {
      await expect(countPastPassages({ db, caller, body: { schoolId: "school-a", number: "88" } }), caller.uid).rejects.toMatchObject({ statusCode: 403 });
    }
  });

  it("« Les compter aussi » pour un enseignant : Administrateur ou Secrétaire, sans fiche de présence élève", async () => {
    const { db, rows, unknown } = await setup();
    await assign(db, secretary, "teacher", "teacher-1", "88");
    await expect(countPastPassages({ db, caller: ddAll, body: { schoolId: "school-a", number: "88" } })).rejects.toMatchObject({ statusCode: 403 });
    await expect(countPastPassages({ db, caller: admin, body: { schoolId: "school-a", number: "88" } })).resolves.toMatchObject({ counted: 2, attendanceWritten: 0 });
    expect(rows.get(`biometricPassages/${unknown}`)).toMatchObject({ personType: "teacher", personId: "teacher-1", outcome: "late" });
    expect([...rows.keys()].filter((key) => key.startsWith("attendance/"))).toEqual([]);
  });

  it("tableau du jour : chacun ne voit que ses passages et numéros, jamais la clé", async () => {
    const { db } = await setup();
    const forDd = await readBiometricOverview({ db, caller: ddPrimaire, body: { schoolId: "school-a", date: "2026-12-14" } });
    expect(forDd.scope).toBe("students");
    expect(forDd.numbers.map((item: { number: string }) => item.number).sort()).toEqual(["12"]);
    expect(forDd.passages.map((item: { personNumber: string }) => item.personNumber).sort()).toEqual(["12", "88"]);
    expect(forDd.teachers).toEqual([]);
    const forSecondaire = await readBiometricOverview({ db, caller: ddSecondaire, body: { schoolId: "school-a", date: "2026-12-14" } });
    expect(forSecondaire.passages.map((item: { personNumber: string }) => item.personNumber)).toEqual(["88"]);
    const forAdmin = await readBiometricOverview({ db, caller: admin, body: { schoolId: "school-a", date: "2026-12-14" } });
    expect(forAdmin.scope).toBe("teachers");
    expect(forAdmin.numbers.map((item: { number: string }) => item.number)).toEqual(["40"]);
    expect(forAdmin.passages.map((item: { personNumber: string }) => item.personNumber).sort()).toEqual(["40", "88"]);
    expect(forAdmin.teachers).toContainEqual({ id: "teacher-1", name: "Enseignant Fictif" });
    for (const overview of [forDd, forAdmin]) expect(JSON.stringify(overview)).not.toMatch(/keyHash|acs_/);
  });

  it("lot 2 (écrans) : passages encore à traiter des autres jours, seulement ceux qu'on peut traiter, jamais ceux déjà traités", async () => {
    const { db, rows, unknown, student } = await setup();
    rows.set("biometricPassages/bp__ancien-traite", { id: "bp__ancien-traite", schoolId: "school-a", personNumber: "99", personType: null, personId: null, localDate: "2026-12-10", outcome: "unknown_person", resolution: { action: "ignored" } });
    rows.set("biometricPassages/bp__autre-ecole", { id: "bp__autre-ecole", schoolId: "school-b", personNumber: "98", personType: null, personId: null, localDate: "2026-12-10", outcome: "unknown_person" });
    const sans = await readBiometricOverview({ db, caller: ddPrimaire, body: { schoolId: "school-a", date: "2026-12-20" } });
    expect(sans.pending).toEqual([]);
    const forDd = await readBiometricOverview({ db, caller: ddPrimaire, body: { schoolId: "school-a", date: "2026-12-20", withPending: true } });
    const ids = forDd.pending.map((row: Row) => row.id);
    expect(ids).toContain(unknown);
    expect(ids).toContain(student);
    expect(ids).not.toContain("bp__ancien-traite");
    expect(ids).not.toContain("bp__autre-ecole");
    expect(forDd.timeZone).toBe("Africa/Kinshasa");
    // Le Directeur d'une autre section ne voit pas l'élève à vérifier, seulement le numéro inconnu.
    const forSecondaire = await readBiometricOverview({ db, caller: ddSecondaire, body: { schoolId: "school-a", date: "2026-12-20", withPending: true } });
    expect(forSecondaire.pending.map((row: Row) => row.id)).not.toContain(student);
    expect(forSecondaire.pending.map((row: Row) => row.id)).toContain(unknown);
    // Accepté : il quitte « à traiter » et l'heure acceptée revient avec son résultat.
    await accept(db, ddPrimaire, student);
    const after = await readBiometricOverview({ db, caller: ddPrimaire, body: { schoolId: "school-a", date: "2026-12-14", withPending: true } });
    expect(after.pending.map((row: Row) => row.id)).not.toContain(student);
    const accepted = after.passages.find((row: Row) => row.id === student);
    expect(accepted.resolution).toMatchObject({ action: "accepted", acceptedLocalTime: expect.any(String), acceptedOutcome: expect.any(String) });
  });

  it("numéros attribués à la main : uniques dans l'école, lettres et chiffres sans tiret, jamais un matricule, retrait possible", async () => {
    const { db, rows } = await setup();
    await expect(assign(db, ddPrimaire, "student", "stu-2", "12")).rejects.toMatchObject({ statusCode: 409, code: "number-taken" });
    await expect(assign(db, ddPrimaire, "student", "stu-2", "12-A")).rejects.toMatchObject({ statusCode: 400 });
    await expect(assign(db, ddPrimaire, "student", "stu-2", "ACD270162")).rejects.toThrow(/matricule/);
    await expect(assign(db, ddPrimaire, "student", "stu-2", "per000123")).rejects.toThrow(/matricule/);
    await expect(assign(db, ddPrimaire, "student", "stu-2", "0013")).resolves.toMatchObject({ number: "13" });
    await assign(db, ddPrimaire, "student", "stu-2", "14");
    expect(rows.has("biometricPersonNumbers/school-a__13")).toBe(false);
    expect(rows.get("biometricPersonNumbers/school-a__14")).toMatchObject({ personId: "stu-2" });
    await assign(db, ddPrimaire, "student", "stu-2", "");
    expect(rows.has("biometricPersonNumbers/school-a__14")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Numéro sur le terminal = MATRICULE sans tirets (décision de Pacifique du 18/12/2026).
// ---------------------------------------------------------------------------
describe("numéro sur le terminal = matricule sans tirets", () => {
  const matriculeSeed = (): Record<string, Row> => ({
    ...seed(),
    "students/stu-1": { schoolId: "school-a", schoolYearId: "year-a", status: "ACTIVE", className: "1ère année primaire", matricule: "ACD-27-0162" },
    // Ancienne fiche de la même élève (année passée) : jamais prise.
    "students/stu-1-old": { schoolId: "school-a", schoolYearId: "year-old", status: "ACTIVE", className: "Maternelle 3", matricule: "ACD-27-0162" },
    // École B : MÊMES matricules, jamais reconnus pour l'école A.
    "students/stu-b": { schoolId: "school-b", schoolYearId: "year-b", status: "ACTIVE", className: "1ère année primaire", matricule: "ACD-27-0500" },
    "personnelProfiles/teacher-1": { schoolId: "school-a", personnelId: "teacher-1", matricule: "PER-000123" },
    "personnelProfiles/service-1": { schoolId: "school-a", personnelId: "service-1", kind: "service", matricule: "PER-000124", status: "active" },
    "personnelProfiles/sans-matricule": { schoolId: "school-a", personnelId: "sans-matricule" },
    "users/teacher-b": { schoolId: "school-b", role: "teacher", status: "active" },
    "personnelProfiles/teacher-b": { schoolId: "school-b", personnelId: "teacher-b", matricule: "PER-000777" },
  });

  it("élève reconnu par « ACD270162 » : présence écrite pour l'élève de l'année active", async () => {
    const { db, rows } = fakeDb(matriculeSeed());
    const result = await receive(db, KEY_A, body([event("m1", "2026-12-14T07:10:00+01:00", { employeeNo: "ACD270162" })]));
    expect(result).toMatchObject({ saved: 1, unknownPerson: 0, attendanceWritten: 1, results: [{ outcome: "present" }] });
    expect(byNo(rows, "m1")).toMatchObject({ personNumber: "ACD270162", personType: "student", personId: "stu-1" });
    expect(rows.get(attendancePath)).toMatchObject({ status: "present", studentId: "stu-1" });
    expect([...rows.keys()].filter((key) => key.startsWith("attendance/"))).toEqual([attendancePath]);
  });

  it("personnel reconnu par « PER000123 » (enseignant) et « PER000124 » (autre membre du personnel), sans fiche de présence élève", async () => {
    const { db, rows } = fakeDb(matriculeSeed());
    await receive(db, KEY_A, body([
      event("p1", "2026-12-14T07:40:00+01:00", { employeeNo: "PER000123" }),
      event("p2", "2026-12-14T07:20:00+01:00", { employeeNo: "PER000124" }),
    ]));
    expect(byNo(rows, "p1")).toMatchObject({ personNumber: "PER000123", personType: "teacher", personId: "teacher-1", outcome: "late" });
    expect(byNo(rows, "p2")).toMatchObject({ personNumber: "PER000124", personType: "staff", personId: "service-1", outcome: "present" });
    expect([...rows.keys()].filter((key) => key.startsWith("attendance/"))).toEqual([]);
  });

  it("matricule avec tirets accepté aussi : même personne, et même passage (pas compté deux fois)", async () => {
    const { db, rows } = fakeDb(matriculeSeed());
    await receive(db, KEY_A, body([event("d1", "2026-12-14T07:10:00+01:00", { employeeNo: "ACD-27-0162" })]));
    expect(byNo(rows, "d1")).toMatchObject({ personNumber: "ACD270162", personId: "stu-1" });
    const again = await receive(db, KEY_A, body([event("d2", "2026-12-14T07:10:00+01:00", { employeeNo: "acd270162" })]));
    expect(again).toMatchObject({ saved: 0, duplicates: 1 });
    await receive(db, KEY_A, body([event("d3", "2026-12-14T07:30:00+01:00", { employeeNo: "PER-000123" })]));
    expect(byNo(rows, "d3")).toMatchObject({ personNumber: "PER000123", personId: "teacher-1" });
  });

  it("numéro inconnu mis de côté : matricule absent, personnel sans matricule, autre numéro", async () => {
    const { db, rows } = fakeDb(matriculeSeed());
    const result = await receive(db, KEY_A, body([
      event("i1", "2026-12-14T07:10:00+01:00", { employeeNo: "ACD279999" }),
      event("i2", "2026-12-14T07:11:00+01:00", { employeeNo: "PER000999" }),
      event("i3", "2026-12-14T07:12:00+01:00", { employeeNo: "ADMIN" }),
    ]));
    expect(result).toMatchObject({ saved: 3, unknownPerson: 3, attendanceWritten: 0 });
    for (const no of ["i1", "i2", "i3"]) expect(byNo(rows, no), no).toMatchObject({ outcome: "unknown_person", personId: null });
  });

  it("matricule d'une AUTRE école jamais reconnu, même identique", async () => {
    const { db, rows } = fakeDb(matriculeSeed());
    const result = await receive(db, KEY_A, body([
      event("o1", "2026-12-14T07:10:00+01:00", { employeeNo: "ACD270500" }),
      event("o2", "2026-12-14T07:11:00+01:00", { employeeNo: "PER000777" }),
    ]));
    expect(result).toMatchObject({ unknownPerson: 2, attendanceWritten: 0 });
    expect(byNo(rows, "o1")).toMatchObject({ schoolId: "school-a", personId: null });
    expect([...rows.keys()].some((key) => key.startsWith("attendance/") && key.includes("stu-b"))).toBe(false);
  });

  it("personnel qui reçoit son matricule plus tard : « Les compter aussi » relie ses anciens passages", async () => {
    const data = matriculeSeed();
    data["users/admin-a"] = { schoolId: "school-a", role: "school_admin", status: "active" };
    const { db, rows } = fakeDb(data);
    await receive(db, KEY_A, body([event("l1", "2026-12-14T07:15:00+01:00", { employeeNo: "PER000125" })]));
    expect(byNo(rows, "l1")).toMatchObject({ outcome: "unknown_person" });
    rows.set("personnelProfiles/sans-matricule", { schoolId: "school-a", personnelId: "sans-matricule", matricule: "PER-000125" });
    const admin = { uid: "admin-a", role: "school_admin", schoolId: "school-a" };
    await expect(countPastPassages({ db, caller: admin, body: { schoolId: "school-a", number: "PER000125" } })).resolves.toMatchObject({ counted: 1, attendanceWritten: 0 });
    expect(byNo(rows, "l1")).toMatchObject({ personType: "staff", personId: "sans-matricule", outcome: "present" });
  });

  it("« Numéro pour le terminal » : le matricule sans tirets, sans rien changer au matricule", () => {
    expect(matriculeToTerminalNumber("ACD-27-0162")).toBe("ACD270162");
    expect(matriculeToTerminalNumber("PER-000123")).toBe("PER000123");
    expect(terminalNumberToMatricule("ACD270162")).toEqual({ kind: "student", matricule: "ACD-27-0162", terminalNumber: "ACD270162" });
    expect(terminalNumberToMatricule("PER000123")).toEqual({ kind: "staff", matricule: "PER-000123", terminalNumber: "PER000123" });
    expect(terminalNumberToMatricule("ADMIN")).toBeNull();
    expect(matriculeToTerminalNumber("ACD-27-0162").length).toBeLessThanOrEqual(32);
  });
});

// ---------------------------------------------------------------------------
// « Empreinte et carte » (maquettes validées le 19/12/2026) : résumé par personne, lu par les formulaires et les listes.
// ---------------------------------------------------------------------------
describe("empreinte et carte : résumé par personne", () => {
  const data = (): Record<string, Row> => ({
    ...seed(),
    "students/stu-1": { schoolId: "school-a", schoolYearId: "year-a", status: "ACTIVE", className: "1ère année primaire", matricule: "ACD-27-0162", nom: "Fictif", postnom: "Élève", prenom: "A" },
    "students/stu-2": { schoolId: "school-a", schoolYearId: "year-a", status: "ACTIVE", className: "1ère Humanité", matricule: "ACD-27-0200", name: "Élève Secondaire" },
    "schools/school-a": { status: "active", activeSchoolYearId: "year-a", timeZone: "Africa/Kinshasa" },
    "users/dd-prim": { schoolId: "school-a", role: "discipline_director", status: "active", sectionIds: ["Primaire"] },
    "users/admin-a": { schoolId: "school-a", role: "school_admin", status: "active", name: "Administrateur Fictif" },
    "users/sec-a": { schoolId: "school-a", role: "secretary", status: "active", name: "Secrétaire Fictif" },
    "users/cash-a": { schoolId: "school-a", role: "cashier", status: "active", name: "Caissier Fictif" },
    "users/admin-b": { schoolId: "school-b", role: "school_admin", status: "active" },
    "users/teacher-nomat": { schoolId: "school-a", role: "teacher", status: "active", name: "Enseignant Sans Matricule" },
    "personnelProfiles/teacher-1": { schoolId: "school-a", personnelId: "teacher-1", matricule: "PER-000040" },
    "personnelProfiles/admin-a": { schoolId: "school-a", personnelId: "admin-a", matricule: "PER-000001" },
    "personnelProfiles/sec-a": { schoolId: "school-a", personnelId: "sec-a", matricule: "PER-000006" },
    "personnelProfiles/service-1": { schoolId: "school-a", personnelId: "service-1", kind: "service", name: "Agent Fictif", jobTitle: "Sentinelle", matricule: "PER-000052", status: "active" },
  });
  const ddPrim = { uid: "dd-prim", role: "discipline_director", schoolId: "school-a" };
  const admin = { uid: "admin-a", role: "school_admin", schoolId: "school-a" };
  const secretary = { uid: "sec-a", role: "secretary", schoolId: "school-a" };
  const status = (db: unknown, caller: Row, personType: string, personId: string, schoolId = "school-a") => readPersonEnrollment({ db, caller, body: { schoolId, personType, personId } });

  it("empreinte puis carte : premières dates gardées, dernier passage à jour ; jamais d'empreinte ni de numéro de carte", async () => {
    const { db, rows } = fakeDb(data());
    await receive(db, KEY_A, body([
      event("e2", "2026-12-14T07:25:00+01:00", { employeeNo: "ACD270162", verification: "card" }),
      event("e1", "2026-12-14T07:05:00+01:00", { employeeNo: "ACD270162", verification: "fingerprint" }),
    ]));
    const summary = rows.get(`biometricPersonNumbers/${enrollmentId("school-a", "student", "stu-1")}`);
    expect(summary).toMatchObject({ kind: "enrollment", schoolId: "school-a", personType: "student", personId: "stu-1", terminalNumber: "ACD270162",
      firstFingerprintAt: "2026-12-14T06:05:00.000Z", firstCardAt: "2026-12-14T06:25:00.000Z", last: { localDate: "2026-12-14", localTime: "07:25" } });
    expect(Object.keys(summary ?? {}).sort()).toEqual(["firstCardAt", "firstFingerprintAt", "kind", "last", "personId", "personType", "schoolId", "terminalNumber", "updatedAt"]);
    await expect(status(db, admin, "student", "stu-1")).resolves.toMatchObject({ terminalNumber: "ACD270162", matricule: "ACD-27-0162", fingerprintAt: "2026-12-14T06:05:00.000Z", cardAt: "2026-12-14T06:25:00.000Z", last: { localTime: "07:25", outcome: "present" } });
  });

  it("formulaire : pas encore de passage = empreinte et carte « pas encore » ; personnel sans matricule = pas de numéro", async () => {
    const { db } = fakeDb(data());
    await expect(status(db, secretary, "student", "stu-2")).resolves.toMatchObject({ terminalNumber: "ACD270200", fingerprintAt: null, cardAt: null, last: null });
    await expect(status(db, secretary, "personnel", "sec-a")).resolves.toMatchObject({ terminalNumber: "PER000006", personType: "staff" });
    await expect(status(db, admin, "personnel", "teacher-1")).resolves.toMatchObject({ terminalNumber: "PER000040", personType: "teacher" });
    await expect(status(db, admin, "personnel", "teacher-nomat")).resolves.toMatchObject({ terminalNumber: null, matricule: null });
  });

  it("formulaire : droits (accepté et refusés), jamais une autre école", async () => {
    const { db } = fakeDb(data());
    await expect(status(db, ddPrim, "student", "stu-1")).resolves.toMatchObject({ terminalNumber: "ACD270162" });
    await expect(status(db, ddPrim, "student", "stu-2")).rejects.toMatchObject({ statusCode: 403 });
    await expect(status(db, ddPrim, "personnel", "sec-a")).rejects.toMatchObject({ statusCode: 403 });
    await expect(status(db, { uid: "cash-a", role: "cashier", schoolId: "school-a" }, "student", "stu-1")).rejects.toMatchObject({ statusCode: 403 });
    await expect(status(db, { uid: "admin-b", role: "school_admin", schoolId: "school-b" }, "student", "stu-1", "school-a")).rejects.toMatchObject({ statusCode: 403 });
    await expect(status(db, { uid: "admin-b", role: "school_admin", schoolId: "school-b" }, "student", "stu-1", "school-b")).rejects.toMatchObject({ statusCode: 404 });
    const superAdmin = { uid: "sa", role: "super_admin", schoolId: null };
    await expect(status(db, superAdmin, "personnel", "admin-a")).resolves.toMatchObject({ terminalNumber: "PER000001" });
    await expect(status(db, superAdmin, "student", "stu-1")).rejects.toMatchObject({ statusCode: 403 });
    await expect(status(db, superAdmin, "personnel", "admin-a", "school-b")).rejects.toMatchObject({ statusCode: 404 });
  });
  it("même numéro PER000001 dans deux écoles : chaque statut « Empreinte / Carte » ne lit QUE les passages de sa propre école", async () => {
    const seeded = data();
    seeded["personnelProfiles/admin-b"] = { schoolId: "school-b", personnelId: "admin-b", matricule: "PER-000001" };
    const { db } = fakeDb(seeded);
    const superAdmin = { uid: "sa", role: "super_admin", schoolId: null };
    // Avant tout passage : rien dans aucune des deux écoles (une école qui vient d'être créée n'a jamais d'empreinte).
    await expect(status(db, superAdmin, "personnel", "admin-a")).resolves.toMatchObject({ terminalNumber: "PER000001", fingerprintAt: null, cardAt: null, last: null });
    await expect(status(db, superAdmin, "personnel", "admin-b", "school-b")).resolves.toMatchObject({ terminalNumber: "PER000001", fingerprintAt: null, cardAt: null, last: null });
    // Empreinte sur le terminal de l'école A : seule l'école A la voit.
    await receive(db, KEY_A, body([event("x1", "2026-12-14T06:58:00+01:00", { employeeNo: "PER000001", verification: "fingerprint" })]));
    await expect(status(db, superAdmin, "personnel", "admin-a")).resolves.toMatchObject({ fingerprintAt: "2026-12-14T05:58:00.000Z", cardAt: null });
    await expect(status(db, superAdmin, "personnel", "admin-b", "school-b")).resolves.toMatchObject({ fingerprintAt: null, cardAt: null, last: null });
    // Carte sur le terminal de l'école B : seule l'école B la voit ; l'empreinte de l'école A n'y apparaît jamais.
    await receive(db, KEY_B, body([event("x2", "2026-12-15T07:10:00+01:00", { employeeNo: "PER000001", verification: "card", terminalSerial: "SN-B-001", idempotencyKey: "hikvision:SN-B-001:x2" })], { terminalSerial: "SN-B-001" }));
    await expect(status(db, superAdmin, "personnel", "admin-b", "school-b")).resolves.toMatchObject({ fingerprintAt: null, cardAt: "2026-12-15T06:10:00.000Z" });
    await expect(status(db, superAdmin, "personnel", "admin-a")).resolves.toMatchObject({ fingerprintAt: "2026-12-14T05:58:00.000Z", cardAt: null });
    // L'Administrateur de l'école B ne peut pas lire le statut de l'école A.
    await expect(status(db, { uid: "admin-b", role: "school_admin", schoolId: "school-b" }, "personnel", "admin-a", "school-a")).rejects.toMatchObject({ statusCode: 403 });
  });

  it("listes : le Directeur de discipline voit les élèves de SES sections ; l'Administrateur voit tout le personnel, « sans matricule » compris", async () => {
    const { db } = fakeDb(data());
    await receive(db, KEY_A, body([event("s1", "2026-12-14T07:10:00+01:00", { employeeNo: "PER000052", verification: "card" })]));
    const forDd = await readBiometricOverview({ db, caller: ddPrim, body: { schoolId: "school-a", date: "2026-12-14" } });
    expect(forDd.people.map((row: Row) => [row.personId, row.terminalNumber])).toEqual([["stu-1", "ACD270162"]]);
    const forAdmin = await readBiometricOverview({ db, caller: admin, body: { schoolId: "school-a", date: "2026-12-14" } });
    const byId = Object.fromEntries(forAdmin.people.map((row: Row) => [row.personId, row]));
    expect(Object.keys(byId).sort()).toEqual(["admin-a", "cash-a", "dd-prim", "sec-a", "service-1", "teacher-1", "teacher-nomat"]);
    expect(byId["service-1"]).toMatchObject({ personType: "staff", terminalNumber: "PER000052", jobTitle: "Sentinelle", cardAt: "2026-12-14T06:10:00.000Z", fingerprintAt: null });
    expect(byId["teacher-nomat"]).toMatchObject({ terminalNumber: null });
    expect(byId["cash-a"]).toMatchObject({ terminalNumber: null, role: "cashier" });
    expect(forAdmin.numbers.every((row: Row) => row.number)).toBe(true);
  });

  it("attribuer un numéro à un membre du personnel (sans compte) ; le résumé de la personne n'est jamais effacé", async () => {
    const { db, rows } = fakeDb(data());
    await receive(db, KEY_A, body([event("t1", "2026-12-14T07:10:00+01:00", { employeeNo: "40" })]));
    const summaryPath = `biometricPersonNumbers/${enrollmentId("school-a", "teacher", "teacher-1")}`;
    expect(rows.has(summaryPath)).toBe(true);
    await assignBiometricNumber({ db, caller: admin, body: { schoolId: "school-a", personType: "teacher", personId: "teacher-1", number: "41" } });
    expect(rows.has(summaryPath)).toBe(true);
    await expect(assignBiometricNumber({ db, caller: secretary, body: { schoolId: "school-a", personType: "staff", personId: "service-1", number: "1" } })).resolves.toMatchObject({ number: "1" });
    await receive(db, KEY_A, body([event("t2", "2026-12-14T07:12:00+01:00", { employeeNo: "1" })]));
    expect(byNo(rows, "t2")).toMatchObject({ personType: "staff", personId: "service-1" });
    await expect(assignBiometricNumber({ db, caller: ddPrim, body: { schoolId: "school-a", personType: "staff", personId: "service-1", number: "2" } })).rejects.toMatchObject({ statusCode: 403 });
  });
});

// Suppression complète d'un terminal (oui de Pacifique, option A, 21/12/2026) :
// fiche et clé supprimées par le Super admin seul ; passages et présences gardés tels quels.
describe("suppression complète d'un terminal (Super admin)", () => {
  const SA = { uid: "sa", role: "super_admin" };
  const remove = (db: unknown, extra: Row = {}) => deleteTerminal({ db, caller: SA, terminalId: "term-a", confirmation: DELETE_TERMINAL_CONFIRMATION, nowMs: NOW, ...extra });
  const withPassage = async () => {
    const { db, rows } = fakeDb(seed());
    rows.set("biometricTerminals/term-a", { ...rows.get("biometricTerminals/term-a"), brand: "Hikvision", model: "DS-K1T", deviceId: "DEV-1", location: "Portail", notes: "Note", verificationRule: "card_or_fingerprint", clockDriftSeconds: 3, keyStatus: "active", keyIssuedAt: "2026-12-10T08:00:00.000Z" });
    await receive(db, KEY_A, body([event("1", "2026-12-14T07:10:00+01:00")]));
    return { db, rows };
  };

  it("la phrase est exactement « SUPPRIMER CE TERMINAL »", () => {
    expect(DELETE_TERMINAL_CONFIRMATION).toBe("SUPPRIMER CE TERMINAL");
  });

  it("refus 400 sans la phrase exacte : vide, minuscules, espaces en trop, autre texte — rien n'est touché", async () => {
    const { db, rows } = fakeDb(seed());
    const before = structuredClone([...rows.entries()]);
    for (const confirmation of [undefined, "", "supprimer ce terminal", "Supprimer ce terminal", " SUPPRIMER CE TERMINAL", "SUPPRIMER CE TERMINAL ", "SUPPRIMER  CE TERMINAL", "SUPPRIMER CE TÉRMINAL", "SUPPRIMER ÉCOLE", "OUI"]) {
      await expect(remove(db, { confirmation })).rejects.toMatchObject({ statusCode: 400, code: "invalid-confirmation" });
    }
    expect([...rows.entries()]).toEqual(before);
  });

  it("refus 403 pour tout autre rôle, même avec la bonne phrase — rien n'est touché", async () => {
    const { db, rows } = fakeDb(seed());
    const before = structuredClone([...rows.entries()]);
    for (const role of ["school_admin", "secretary", "cashier", "teacher", "discipline_director", "discipline", "study_director", "coordinator", "parent", "student", "pedagogical_advisor", "prefect", "", undefined]) {
      await expect(deleteTerminal({ db, caller: { uid: "x", role }, terminalId: "term-a", confirmation: DELETE_TERMINAL_CONFIRMATION, nowMs: NOW })).rejects.toMatchObject({ statusCode: 403 });
    }
    await expect(deleteTerminal({ db, caller: null, terminalId: "term-a", confirmation: DELETE_TERMINAL_CONFIRMATION })).rejects.toMatchObject({ statusCode: 403 });
    expect([...rows.entries()]).toEqual(before);
  });

  it("terminal inconnu ou identifiant invalide : refus, rien n'est écrit", async () => {
    const { db, rows } = fakeDb(seed());
    const before = structuredClone([...rows.entries()]);
    await expect(remove(db, { terminalId: "term-inconnu" })).rejects.toMatchObject({ statusCode: 404 });
    await expect(remove(db, { terminalId: "../schools/school-a" })).rejects.toMatchObject({ statusCode: 400 });
    expect([...rows.entries()]).toEqual(before);
  });

  it("supprime la fiche et la clé ; passages et présences restent intacts ; l'autre école n'est pas touchée", async () => {
    const { db, rows } = await withPassage();
    const passagesBefore = passageKeys(rows).map((key) => [key, structuredClone(rows.get(key))]);
    const attendanceBefore = structuredClone(rows.get(attendancePath));
    expect(passagesBefore).toHaveLength(1);
    expect(attendanceBefore).toMatchObject({ source: "biometric", recordedBy: "terminal:term-a" });
    const otherBefore = [...rows.entries()].filter(([key]) => key.endsWith("term-b"));

    const result = await remove(db);
    expect(result).toMatchObject({ terminalId: "term-a", serialNumber: "SN-A-001" });
    expect(rows.has("biometricTerminals/term-a")).toBe(false);
    expect(rows.has("biometricTerminalKeys/term-a")).toBe(false);
    // Passages et présences : mêmes documents, mêmes valeurs, au champ près.
    expect(passageKeys(rows).map((key) => [key, rows.get(key)])).toEqual(passagesBefore);
    expect(rows.get(attendancePath)).toEqual(attendanceBefore);
    expect([...rows.entries()].filter(([key]) => key.endsWith("term-b"))).toEqual(otherBefore);
  });

  it("journal : l'école voit seulement nom, marque, modèle, n° de série, lieu ; les notes vont dans « platform » ; jamais la clé", async () => {
    const { db, rows } = await withPassage();
    await remove(db);
    const audits = [...rows.entries()].filter(([key, value]) => key.startsWith("auditLogs/") && String(value.eventType).startsWith("biometric.terminal_deleted")).map(([, value]) => value);
    expect(audits).toHaveLength(2);
    const school = audits.find((value) => value.eventType === "biometric.terminal_deleted")!;
    const notes = audits.find((value) => value.eventType === "biometric.terminal_deleted_notes")!;
    expect(school).toMatchObject({ schoolId: "school-a", actorId: "sa", actorRole: "super_admin", resourceType: "biometricTerminal", resourceId: "term-a", source: "server", createdAt: new Date(NOW).toISOString() });
    expect(school.deletedTerminal).toEqual({ terminalId: "term-a", name: "Entrée", brand: "Hikvision", model: "DS-K1T", serialNumber: "SN-A-001", location: "Portail" });
    expect(JSON.stringify(school)).not.toMatch(/notes|Note|DEV-1|deviceId/);
    expect(notes).toMatchObject({ schoolId: "platform", terminalId: "term-a", terminalSchoolId: "school-a", notes: "Note", actorId: "sa" });
    for (const audit of [school, notes]) {
      const text = JSON.stringify(audit);
      expect(text).not.toContain(hashTerminalKey(KEY_A));
      expect(text).not.toContain(KEY_A);
      expect(text).not.toMatch(/keyHash|keyStatus|keyIssuedAt/);
    }
  });

  it("sans notes : aucune entrée « platform »", async () => {
    const { db, rows } = fakeDb(seed());
    await remove(db);
    const audits = [...rows.values()].filter((value) => String(value.eventType).startsWith("biometric.terminal_deleted"));
    expect(audits.map((value) => value.eventType)).toEqual(["biometric.terminal_deleted"]);
    for (const notes of ["", "   "]) {
      const again = fakeDb(seed());
      again.rows.set("biometricTerminals/term-a", { ...again.rows.get("biometricTerminals/term-a"), notes });
      await remove(again.db);
      expect([...again.rows.values()].filter((value) => value.eventType === "biometric.terminal_deleted_notes")).toEqual([]);
    }
  });

  it("le terminal est refusé dès l'envoi suivant, et le même numéro de série peut resservir dans une autre école", async () => {
    const { db, rows } = await withPassage();
    await remove(db);
    await expect(receive(db, KEY_A, body([event("2", "2026-12-14T07:20:00+01:00")]))).rejects.toMatchObject({ statusCode: 401 });
    expect(passageKeys(rows)).toHaveLength(1);
    // Ré-enregistré dans l'école B avec le même numéro, puis nouvelle clé : il est accepté pour B.
    rows.set("biometricTerminals/term-new", { terminalId: "term-new", schoolId: "school-b", serialNumber: "SN-A-001", status: "unconfigured", name: "Nouveau" });
    const { key } = await issueTerminalKey({ db, caller: SA, terminalId: "term-new", nowMs: NOW });
    const terminals = (await db.collection("biometricTerminals").where("serialNumber", "==", "SN-A-001").get()).docs.map((doc: { id: string }) => doc.id);
    expect(terminals).toEqual(["term-new"]);
    await expect(receive(db, key, body([event("3", "2026-12-14T07:25:00+01:00", { employeeNo: "77" })]))).resolves.toMatchObject({ terminalId: "term-new" });
  });

  it("un terminal « remplacé par » celui-ci n'est pas modifié ; le lien est noté au journal", async () => {
    const { db, rows } = fakeDb(seed());
    rows.set("biometricTerminals/term-old", { terminalId: "term-old", schoolId: "school-a", serialNumber: "SN-OLD", status: "disabled", replacedByTerminalId: "term-a" });
    const oldBefore = structuredClone(rows.get("biometricTerminals/term-old"));
    await remove(db);
    expect(rows.get("biometricTerminals/term-old")).toEqual(oldBefore);
    const audits = [...rows.values()].filter((value) => value.eventType === "biometric.terminal_deleted");
    expect(audits.map((value) => value.replacedTerminalIds)).toEqual([["term-old"]]);
  });

  it("l'école voit encore le passage, avec le numéro de série du terminal supprimé", async () => {
    const { db, rows } = await withPassage();
    rows.set("users/disc-1", { schoolId: "school-a", role: "discipline_director", status: "active", sectionIds: ["primaire"], section: "primaire" });
    const before = await readBiometricOverview({ db, caller: { uid: "disc-1", role: "discipline_director", schoolId: "school-a" }, body: { schoolId: "school-a", date: "2026-12-14" } }).catch((error) => error);
    await remove(db);
    const after = await readBiometricOverview({ db, caller: { uid: "disc-1", role: "discipline_director", schoolId: "school-a" }, body: { schoolId: "school-a", date: "2026-12-14" } }).catch((error) => error);
    if (before instanceof Error) throw before;
    expect(before.passages.map((row: Row) => row.deletedTerminalSerial)).toEqual(before.passages.map(() => null));
    expect(before.passages).toHaveLength(1);
    expect(after.passages.length).toBe(before.passages.length);
    expect(after.passages.map((row: Row) => row.deletedTerminalSerial)).toEqual(after.passages.map(() => "SN-A-001"));
  });
});

describe("une clé par appareil (22/12/2026)", () => {
  const sa = { uid: "sa", role: "super_admin" };
  const keyRows = (rows: Map<string, Row>) => [...rows.keys()].filter((key) => key.startsWith("biometricTerminalKeys/"));

  it("la clé d'avant reste valable (appareil « PC ») et sa fiche n'est jamais réécrite", async () => {
    const { db, rows } = fakeDb(seed());
    const before = structuredClone(rows.get("biometricTerminalKeys/term-a"));
    await expect(receive(db, KEY_A, body([event("1", "2026-12-14T07:10:00+01:00")]))).resolves.toMatchObject({ ok: true, saved: 1 });
    expect(rows.get("biometricTerminalKeys/term-a")).toEqual(before);
    const terminal = rows.get("biometricTerminals/term-a") as Row & { keyDevices: Record<string, Row> };
    expect(terminal.keyDevices.pc.lastSyncAt).toBe(new Date(NOW).toISOString());
    expect(terminal.lastSyncDeviceId).toBe("pc");
  });

  it("deux clés (PC et Téléphone) marchent ; annuler le Téléphone laisse le PC marcher, et l'inverse", async () => {
    const { db, rows } = fakeDb(seed());
    const pcBefore = structuredClone(rows.get("biometricTerminalKeys/term-a"));
    const phone = await issueTerminalKey({ db, caller: sa, terminalId: "term-a", deviceName: "  Téléphone ", nowMs: NOW });
    expect(phone).toMatchObject({ deviceName: "Téléphone", deviceId: expect.stringMatching(/^[a-f0-9]{12}$/) });
    expect(phone.key).toMatch(/^acs_[A-Za-z0-9_-]{43}$/);
    // La clé n'est gardée nulle part en clair ; la fiche du PC n'a pas bougé.
    expect(JSON.stringify([...rows.values()])).not.toContain(phone.key);
    expect(rows.get("biometricTerminalKeys/term-a")).toEqual(pcBefore);
    expect(rows.get(`biometricTerminalKeys/term-a__${phone.deviceId}`)).toMatchObject({ terminalId: "term-a", schoolId: "school-a", deviceId: phone.deviceId, deviceName: "Téléphone", status: "active", keyHash: hashTerminalKey(phone.key) });

    await expect(receive(db, phone.key, body([event("1", "2026-12-14T07:10:00+01:00")]), NOW)).resolves.toMatchObject({ ok: true, saved: 1 });
    await expect(receive(db, KEY_A, body([event("2", "2026-12-14T07:20:00+01:00")]), NOW + 60_000)).resolves.toMatchObject({ ok: true, saved: 1 });
    let devices = (rows.get("biometricTerminals/term-a") as Row & { keyDevices: Record<string, Row> }).keyDevices;
    expect(devices[phone.deviceId]).toMatchObject({ name: "Téléphone", status: "active", lastSyncAt: new Date(NOW).toISOString() });
    expect(devices.pc.lastSyncAt).toBe(new Date(NOW + 60_000).toISOString());

    // Annulation du Téléphone seulement.
    await revokeTerminalKey({ db, caller: sa, terminalId: "term-a", deviceId: phone.deviceId, nowMs: NOW });
    await expect(receive(db, phone.key, body([]))).rejects.toMatchObject({ statusCode: 401 });
    await expect(receive(db, KEY_A, body([]))).resolves.toMatchObject({ ok: true });
    expect(rows.get(`biometricTerminalKeys/term-a__${phone.deviceId}`)).toMatchObject({ status: "revoked", keyHash: null });
    devices = (rows.get("biometricTerminals/term-a") as Row & { keyDevices: Record<string, Row> }).keyDevices;
    expect(devices[phone.deviceId]).toMatchObject({ status: "revoked", revokedAt: new Date(NOW).toISOString() });

    // Et l'inverse : un 2e téléphone, puis annulation du PC seulement.
    const tablet = await issueTerminalKey({ db, caller: sa, terminalId: "term-a", deviceName: "Tablette", nowMs: NOW });
    await revokeTerminalKey({ db, caller: sa, terminalId: "term-a", nowMs: NOW });
    await expect(receive(db, KEY_A, body([]))).rejects.toMatchObject({ statusCode: 401 });
    await expect(receive(db, tablet.key, body([]))).resolves.toMatchObject({ ok: true });
  });

  it("la règle anti-doublon ne change pas : le même passage envoyé par deux appareils n'est gardé qu'une fois", async () => {
    const { db, rows } = fakeDb(seed());
    const phone = await issueTerminalKey({ db, caller: sa, terminalId: "term-a", deviceName: "Téléphone", nowMs: NOW });
    await receive(db, KEY_A, body([event("1", "2026-12-14T07:10:00+01:00")]));
    const again = await receive(db, phone.key, body([event("1", "2026-12-14T07:10:00+01:00")]));
    expect(again.saved).toBe(0);
    expect(passageKeys(rows)).toHaveLength(1);
  });

  it("refus : pas Super admin, nom vide ou trop long, nom déjà pris, appareil inconnu, clé d'appareil d'une autre école", async () => {
    const { db, rows } = fakeDb(seed());
    await expect(issueTerminalKey({ db, caller: { uid: "x", role: "school_admin" }, terminalId: "term-a", deviceName: "Téléphone" })).rejects.toMatchObject({ statusCode: 403 });
    await expect(issueTerminalKey({ db, caller: sa, terminalId: "term-a", deviceName: "   " })).rejects.toMatchObject({ code: "invalid-device-name" });
    await expect(issueTerminalKey({ db, caller: sa, terminalId: "term-a", deviceName: "x".repeat(41) })).rejects.toMatchObject({ code: "invalid-device-name" });
    await expect(issueTerminalKey({ db, caller: sa, terminalId: "term-a", deviceName: "pc" })).rejects.toMatchObject({ code: "device-name-taken" });
    const phone = await issueTerminalKey({ db, caller: sa, terminalId: "term-a", deviceName: "Téléphone", nowMs: NOW });
    await expect(issueTerminalKey({ db, caller: sa, terminalId: "term-a", deviceName: "TÉLÉPHONE" })).rejects.toMatchObject({ code: "device-name-taken" });
    await expect(revokeTerminalKey({ db, caller: sa, terminalId: "term-a", deviceId: "abcdefabcdef" })).rejects.toMatchObject({ statusCode: 404 });
    await expect(revokeTerminalKey({ db, caller: { uid: "x", role: "school_admin" }, terminalId: "term-a", deviceId: phone.deviceId })).rejects.toMatchObject({ statusCode: 403 });
    // La clé du téléphone de l'école A ne vaut rien pour le terminal de l'école B.
    await expect(receive(db, phone.key, body([], { terminalSerial: "SN-B-001" }))).rejects.toMatchObject({ statusCode: 401 });
    // Une fiche de clé mal nommée (pas « <terminal>__<appareil> ») n'est jamais acceptée.
    rows.set("biometricTerminalKeys/autre-nom", { terminalId: "term-a", schoolId: "school-a", deviceId: "aaaaaaaaaaaa", status: "active", keyHash: hashTerminalKey("acs_fausse") });
    await expect(receive(db, "acs_fausse", body([]))).rejects.toMatchObject({ statusCode: 401 });
  });

  it("« Nouvelle clé » d'un appareil : l'ancienne est refusée, la nouvelle acceptée, les autres appareils continuent", async () => {
    const { db, rows } = fakeDb(seed());
    const phone = await issueTerminalKey({ db, caller: sa, terminalId: "term-a", deviceName: "Téléphone", nowMs: NOW });
    const tablet = await issueTerminalKey({ db, caller: sa, terminalId: "term-a", deviceName: "Tablette", nowMs: NOW });
    const before = keyRows(rows);
    const next = await issueTerminalKey({ db, caller: sa, terminalId: "term-a", deviceId: phone.deviceId, nowMs: NOW });
    expect(next).toMatchObject({ deviceId: phone.deviceId, deviceName: "Téléphone" });
    expect(next.key).not.toBe(phone.key);
    expect(keyRows(rows)).toEqual(before);
    expect(JSON.stringify([...rows.values()])).not.toContain(next.key);
    await expect(receive(db, phone.key, body([]))).rejects.toMatchObject({ statusCode: 401 });
    for (const key of [next.key, tablet.key, KEY_A]) await expect(receive(db, key, body([]))).resolves.toMatchObject({ ok: true });
  });

  it("clé d'un appareil annulée puis recréée ; refus : autre rôle, appareil inconnu, nom repris entre-temps", async () => {
    const { db } = fakeDb(seed());
    const phone = await issueTerminalKey({ db, caller: sa, terminalId: "term-a", deviceName: "Téléphone", nowMs: NOW });
    await expect(issueTerminalKey({ db, caller: { uid: "x", role: "school_admin" }, terminalId: "term-a", deviceId: phone.deviceId })).rejects.toMatchObject({ statusCode: 403 });
    for (const deviceId of ["abcdefabcdef", "constructor", "../autre"]) await expect(issueTerminalKey({ db, caller: sa, terminalId: "term-a", deviceId })).rejects.toMatchObject({ code: "device-not-found" });
    await expect(issueTerminalKey({ db, caller: sa, terminalId: "term-b", deviceId: phone.deviceId })).rejects.toMatchObject({ code: "device-not-found" });
    await revokeTerminalKey({ db, caller: sa, terminalId: "term-a", deviceId: phone.deviceId, nowMs: NOW });
    const again = await issueTerminalKey({ db, caller: sa, terminalId: "term-a", deviceId: phone.deviceId, nowMs: NOW });
    await expect(receive(db, again.key, body([]))).resolves.toMatchObject({ ok: true });
    await revokeTerminalKey({ db, caller: sa, terminalId: "term-a", deviceId: phone.deviceId, nowMs: NOW });
    await issueTerminalKey({ db, caller: sa, terminalId: "term-a", deviceName: "Téléphone", nowMs: NOW });
    await expect(issueTerminalKey({ db, caller: sa, terminalId: "term-a", deviceId: phone.deviceId, nowMs: NOW })).rejects.toMatchObject({ code: "device-name-taken" });
  });

  it("au plus 10 appareils avec une clé valable", async () => {
    const { db, rows } = fakeDb(seed());
    rows.set("biometricTerminals/term-a", { ...rows.get("biometricTerminals/term-a"), keyStatus: "active" });
    for (let index = 1; index <= 9; index += 1) await issueTerminalKey({ db, caller: sa, terminalId: "term-a", deviceName: `Appareil ${index}`, nowMs: NOW });
    await expect(issueTerminalKey({ db, caller: sa, terminalId: "term-a", deviceName: "Appareil 10", nowMs: NOW })).rejects.toMatchObject({ code: "too-many-devices" });
  });

  it("supprimer le terminal efface toutes ses clés (PC et appareils), pas celles des autres terminaux", async () => {
    const { db, rows } = fakeDb(seed());
    const phone = await issueTerminalKey({ db, caller: sa, terminalId: "term-a", deviceName: "Téléphone", nowMs: NOW });
    await deleteTerminal({ db, caller: sa, terminalId: "term-a", confirmation: DELETE_TERMINAL_CONFIRMATION, nowMs: NOW });
    expect(keyRows(rows)).toEqual(["biometricTerminalKeys/term-b"]);
    await expect(receive(db, phone.key, body([]))).rejects.toMatchObject({ statusCode: 401 });
  });
});

describe("clé refusée : date notée sur la fiche du terminal (22/12/2026)", () => {
  it("fausse clé : date du dernier refus notée (au plus toutes les 10 minutes), jamais la clé ; numéro inconnu : rien", async () => {
    const { db, rows } = fakeDb(seed());
    await expect(receive(db, "acs_cle-fausse-secrete", body([]))).rejects.toMatchObject({ statusCode: 401, code: "unauthenticated" });
    expect(rows.get("biometricTerminals/term-a")?.lastKeyRefusedAt).toBe("2026-12-14T09:00:00.000Z");
    expect(JSON.stringify([...rows.values()])).not.toContain("acs_cle-fausse-secrete");
    await expect(receive(db, "acs_cle-fausse-secrete", body([]), NOW + 5 * 60_000)).rejects.toMatchObject({ statusCode: 401 });
    expect(rows.get("biometricTerminals/term-a")?.lastKeyRefusedAt).toBe("2026-12-14T09:00:00.000Z");
    await expect(receive(db, "acs_cle-fausse-secrete", body([]), NOW + 11 * 60_000)).rejects.toMatchObject({ statusCode: 401 });
    expect(rows.get("biometricTerminals/term-a")?.lastKeyRefusedAt).toBe("2026-12-14T09:11:00.000Z");
    // Le terminal de l'autre école n'est pas touché ; un numéro de série inconnu n'écrit rien.
    expect(rows.get("biometricTerminals/term-b")).not.toHaveProperty("lastKeyRefusedAt");
    const before = JSON.stringify([...rows.entries()]);
    await expect(receive(db, KEY_A, body([], { terminalSerial: "SN-INCONNU" }))).rejects.toMatchObject({ statusCode: 401 });
    expect(JSON.stringify([...rows.entries()])).toBe(before);
    // La bonne clé passe toujours.
    await expect(receive(db, KEY_A, body([]), NOW + 12 * 60_000)).resolves.toMatchObject({ ok: true });
  });
});

describe("version d'Acadéa Sync : en-tête facultatif, gardée par appareil (oui de Pacifique, 23/12/2026)", () => {
  const sa = { uid: "sa", role: "super_admin" };
  const devices = (rows: Map<string, Row>) => (rows.get("biometricTerminals/term-a") as Row & { keyDevices: Record<string, Row> }).keyDevices;
  const passageRows = (rows: Map<string, Row>) => [...rows.keys()].filter((key) => key.startsWith("biometricPassages/")).length;

  it("nom de l'en-tête et nettoyage : lettres, chiffres, points et tirets, 32 caractères au plus", () => {
    expect(SYNC_VERSION_HEADER).toBe("x-acadea-sync-version");
    expect(cleanSyncVersion(" 1.4.2 ")).toBe("1.4.2");
    expect(cleanSyncVersion("2.0.0-beta.1")).toBe("2.0.0-beta.1");
    expect(cleanSyncVersion("A".repeat(32))).toBe("A".repeat(32));
    expect(cleanSyncVersion("1.0\n")).toBe("1.0"); // espaces et retour à la ligne au bout : enlevés
    for (const trap of ["A".repeat(33), "", "   ", "1.4.2<script>", "1.4.2; rm -rf", "1/4/2", "1 4 2", "../../x", "é1.0", "1.0\n2.0", null, undefined, 142, ["1.4.2"], { version: "1.4.2" }]) {
      expect(cleanSyncVersion(trap)).toBeNull();
    }
  });

  it("version acceptée et gardée sur l'appareil qui envoie, à côté de son dernier envoi", async () => {
    const { db, rows } = fakeDb(seed());
    const phone = await issueTerminalKey({ db, caller: sa, terminalId: "term-a", deviceName: "Téléphone", nowMs: NOW });
    await expect(receiveTerminalPassages({ db, key: KEY_A, body: body([event("1", "2026-12-14T07:10:00+01:00")]), syncVersion: "1.4.2", nowMs: NOW, rateLimit: noLimit })).resolves.toMatchObject({ ok: true, saved: 1 });
    await expect(receiveTerminalPassages({ db, key: phone.key, body: body([event("2", "2026-12-14T07:20:00+01:00")]), syncVersion: "1.5.0", nowMs: NOW, rateLimit: noLimit })).resolves.toMatchObject({ ok: true, saved: 1 });
    expect(devices(rows).pc).toMatchObject({ lastSyncAt: new Date(NOW).toISOString(), syncVersion: "1.4.2" });
    expect(devices(rows)[phone.deviceId]).toMatchObject({ lastSyncAt: new Date(NOW).toISOString(), syncVersion: "1.5.0" });
    // Jamais sur la fiche de la clé.
    expect(JSON.stringify([...rows.entries()].filter(([key]) => key.startsWith("biometricTerminalKeys/")))).not.toContain("1.4.2");
  });

  it("valeur piégée : pas gardée, et l'envoi est accepté comme avant", async () => {
    const { db, rows } = fakeDb(seed());
    await expect(receiveTerminalPassages({ db, key: KEY_A, body: body([event("1", "2026-12-14T07:10:00+01:00")]), syncVersion: "1.4.2<script>alert(1)</script>", nowMs: NOW, rateLimit: noLimit })).resolves.toMatchObject({ ok: true, saved: 1 });
    expect(devices(rows).pc.lastSyncAt).toBe(new Date(NOW).toISOString());
    expect(devices(rows).pc).not.toHaveProperty("syncVersion");
    expect(JSON.stringify([...rows.values()])).not.toContain("<script>");
  });

  it("envoi sans version (ancien Acadéa Sync) : toujours accepté, la version d'avant reste, les doublons restent refusés", async () => {
    const { db, rows } = fakeDb(seed());
    await receiveTerminalPassages({ db, key: KEY_A, body: body([event("1", "2026-12-14T07:10:00+01:00")]), syncVersion: "1.4.2", nowMs: NOW, rateLimit: noLimit });
    const count = passageRows(rows);
    await expect(receive(db, KEY_A, body([event("1", "2026-12-14T07:10:00+01:00"), event("2", "2026-12-14T07:20:00+01:00")]), NOW + 60_000)).resolves.toMatchObject({ ok: true, saved: 1, duplicates: 1 });
    expect(passageRows(rows)).toBe(count + 1);
    expect(devices(rows).pc).toMatchObject({ lastSyncAt: new Date(NOW + 60_000).toISOString(), syncVersion: "1.4.2" });
  });

  it("un champ « syncVersion » dans le corps reste refusé : la version passe seulement par l'en-tête", () => {
    expect(() => validateSyncPayload({ ...body([]), syncVersion: "1.4.2" })).toThrow(/Champ refusé : syncVersion/);
  });
});

describe("vacances : ce que reçoit Acadéa Sync, et aucun retard pour les élèves en pause (25/12/2026)", () => {
  const pause = (section: string | null, from = "2026-12-14", to = "2026-12-18") => ({ "schoolPauses/n": { schoolId: "school-a", name: "Vacances", ranges: [{ section, from, to }] } });
  const send = (db: unknown, passages: Row[] = []) => receive(db, KEY_A, body(passages), Date.parse("2026-12-14T09:00:00Z"));
  it("« schoolClosed » (remplace « schoolPause ») : dans la réponse 200 ET dans le refus « aucune année active » ; les congés du personnel ne ferment jamais", async () => {
    type Reply = { schoolClosed: { from: string; to: string; pauseUntil?: string }[] };
    const untils = (reply: unknown) => (reply as Reply).schoolClosed.map((item) => item.pauseUntil).filter(Boolean);
    const open = await send(fakeDb(seed()).db);
    expect(open).not.toHaveProperty("schoolPause");
    // Heures de cours non réglées : seulement les dimanches, aucune vacance.
    expect((open as unknown as Reply).schoolClosed.map((item) => item.from)).toEqual(["2026-12-20T00:00:00+01:00", "2026-12-27T00:00:00+01:00"]);
    expect(untils(await send(fakeDb({ ...seed(), ...pause(null) }).db))).toEqual(["2026-12-18"]);
    const leave = { "staffLeaves/c": { schoolId: "school-a", personId: "teacher-1", type: "sickness", from: "2026-12-14", to: null } };
    expect(await send(fakeDb({ ...seed(), ...leave }).db)).toMatchObject({ schoolClosed: (open as unknown as Reply).schoolClosed });
    const school = seed()["schools/school-a"];
    for (const [extra, expected] of [[pause(null), ["2026-12-18"]], [{}, []]] as const) {
      const refusal = await send(fakeDb({ ...seed(), ...extra, "schools/school-a": { ...school, activeSchoolYearId: "" } }).db).then(() => null, (error: unknown) => error as Reply & { statusCode: number });
      expect(refusal?.statusCode).toBe(409);
      expect(untils(refusal)).toEqual(expected);
    }
  });
  it("lecture ou calcul des heures de cours en panne : « schoolClosed » absent, passages reçus et présence écrite quand même", async () => {
    const late = [event("1", "2026-12-14T09:30:00+01:00")];
    const usual = await send(fakeDb(seed()).db, late), broken = fakeDb(seed()), collection = broken.db.collection;
    broken.db.collection = ((name: string) => { if (name === "schedulePeriods") throw new Error("lecture impossible"); return collection(name); }) as typeof collection;
    // Classe illisible dans la base (nombre au lieu d'un nom) : le calcul tombe, pas l'envoi.
    const wrong = fakeDb({ ...seed(), "classes/x": { schoolId: "school-a", schoolYearId: "year-a", name: 5 },
      "schedulePeriods/x": { schoolId: "school-a", schoolYearId: "year-a", type: "course", active: true, vacation: "morning", startTime: 730, endTime: 800 } });
    for (const base of [broken, wrong]) {
      const reply = await send(base.db, late);
      expect(reply).not.toHaveProperty("schoolClosed");
      expect(reply).toMatchObject({ received: 1, saved: (usual as unknown as { saved: number }).saved, attendanceWritten: (usual as unknown as { attendanceWritten: number }).attendanceWritten });
    }
  });
  it("élève en retard un jour de pause de SA section : passage gardé, aucune présence ni retard ; une autre section compte", async () => {
    const late = [event("1", "2026-12-14T09:30:00+01:00")];
    const closed = fakeDb({ ...seed(), ...pause("Primaire") });
    await expect(send(closed.db, late)).resolves.toMatchObject({ saved: 1, notSchoolDay: 1, attendanceWritten: 0 });
    await expect(send(fakeDb({ ...seed(), ...pause("Secondaire") }).db, late)).resolves.toMatchObject({ saved: 1, notSchoolDay: 0, attendanceWritten: 1 });
  });
});

describe("le terminal a-t-il tout envoyé ? en-têtes d'Acadéa Sync (règles définitives des présences, 25/12/2026)", () => {
  const coverage = (rows: Map<string, Row>) => rows.get("biometricTerminalCoverage/term-a");
  const send = (db: unknown, headers: Record<string, unknown>, passages: Row[] = []) => receiveTerminalPassages({ db, key: KEY_A, body: body(passages), headers, nowMs: NOW, rateLimit: noLimit });
  const complete = { "x-acadea-complete-from": "2026-12-14T06:00:00+01:00", "x-acadea-complete-until": "2026-12-14T09:30:00+01:00" };

  it("envoi vide : période, état et coupures gardés, et « statusRecorded » le confirme", async () => {
    const { db, rows } = fakeDb(seed());
    await expect(send(db, { ...complete, "x-acadea-terminal-state": "ok", "x-acadea-unreachable-periods": "2026-12-14T07:00:00+01:00/2026-12-14T07:20:00+01:00, 2026-12-14T07:10:00+01:00/2026-12-14T07:30:00+01:00" })).resolves.toMatchObject({ ok: true, statusRecorded: true });
    expect(coverage(rows)).toEqual({
      terminalId: "term-a", schoolId: "school-a", updatedAt: new Date(NOW).toISOString(), state: "ok", stateAt: new Date(NOW).toISOString(),
      covered: [{ from: "2026-12-14T05:00:00.000Z", to: "2026-12-14T08:30:00.000Z" }],
      unreachable: [{ from: "2026-12-14T06:00:00.000Z", to: "2026-12-14T06:30:00.000Z" }],
    });
  });

  it("envoi VIDE : jamais « premier envoi », même avec l'état « ok » ; l'école ne devient pas connectée", async () => {
    for (const headers of [{}, { ...complete, "x-acadea-terminal-state": "ok" }]) {
      const { db, rows } = fakeDb(seed());
      await send(db, headers);
      expect(rows.get("biometricTerminals/term-a")).not.toHaveProperty("firstSync");
      expect(await readAttendanceConnection({ db, schoolId: "school-a", timeZone: "Africa/Kinshasa" } as never)).toMatchObject({ connected: false });
      await send(db, {}, [event("1", "2026-12-14T07:10:00+01:00")]);
      expect(rows.get("biometricTerminals/term-a")).toMatchObject({ status: "connected", firstSync: { schoolId: "school-a", at: new Date(NOW).toISOString() } });
      expect(await readAttendanceConnection({ db, schoolId: "school-a", timeZone: "Africa/Kinshasa" } as never)).toMatchObject({ connected: true, since: "2026-12-14" });
    }
  });

  it("envoi VIDE : le terminal ne passe « connecté » et « dernier envoi » n'avance que si les en-têtes disent « ok »", async () => {
    const before = { ...seed()["biometricTerminals/term-a"], status: "unconfigured", lastSyncAt: "2026-12-13T08:00:00.000Z", firstSync: { schoolId: "school-a", at: "2026-12-10T08:00:00.000Z" } };
    const after = async (headers: Record<string, unknown>) => { const { db, rows } = fakeDb({ ...seed(), "biometricTerminals/term-a": before }); await send(db, headers); return rows.get("biometricTerminals/term-a") as Row & { keyDevices: Record<string, Row> }; };
    for (const headers of [{}, { "x-acadea-terminal-state": "unreachable" }, { "x-acadea-terminal-state": "password-refused" }, { "x-acadea-terminal-state": "clock-wrong" }, { ...complete, "x-acadea-complete-until": "faux", "x-acadea-terminal-state": "ok" }]) {
      const terminal = await after(headers);
      expect(terminal).toMatchObject({ status: "unconfigured", lastSyncAt: "2026-12-13T08:00:00.000Z" });
      expect(terminal.keyDevices.pc).toEqual({ lastContactAt: new Date(NOW).toISOString() });
    }
    expect(await after({ ...complete, "x-acadea-terminal-state": "ok" })).toMatchObject({ status: "connected", lastSyncAt: new Date(NOW).toISOString() });
  });

  it("réunit les périodes sans combler un trou, et garde l'état d'avant si le code est inconnu", async () => {
    const { db, rows } = fakeDb(seed());
    await send(db, { "x-acadea-complete-from": "2026-12-13T06:00:00+01:00", "x-acadea-complete-until": "2026-12-13T09:00:00+01:00", "x-acadea-terminal-state": "unreachable" });
    await send(db, { "x-acadea-complete-from": "2026-12-13T08:00:00+01:00", "x-acadea-complete-until": "2026-12-13T10:00:00+01:00" });
    await expect(send(db, { ...complete, "x-acadea-terminal-state": "autre" })).resolves.toMatchObject({ statusRecorded: true });
    expect(coverage(rows)).toMatchObject({ state: "unreachable", covered: [{ from: "2026-12-13T05:00:00.000Z", to: "2026-12-13T09:00:00.000Z" }, { from: "2026-12-14T05:00:00.000Z", to: "2026-12-14T08:30:00.000Z" }] });
  });

  it("en-têtes mal formés ou heure future : rien de gardé, l'envoi reste accepté", async () => {
    const period = "2026-12-14T07:00:00+01:00/2026-12-14T07:20:00+01:00";
    for (const headers of [
      { ...complete, "x-acadea-complete-until": "2026-12-14T10:01:00+01:00" },
      { ...complete, "x-acadea-complete-until": "2026-12-14T05:00:00+01:00" },
      { "x-acadea-complete-from": "2026-12-14T06:00:00+01:00" },
      { ...complete, "x-acadea-complete-from": "2026-12-14 06:00" },
      { ...complete, "x-acadea-unreachable-periods": "2026-12-14T07:00:00+01:00" },
      { ...complete, "x-acadea-unreachable-periods": Array(21).fill(period).join(",") },
      { ...complete, "x-acadea-terminal-state": ["ok", "ok"] },
    ]) {
      const { db, rows } = fakeDb(seed());
      await expect(send(db, headers)).resolves.toMatchObject({ ok: true, statusRecorded: false });
      expect(coverage(rows)).toBeUndefined();
    }
  });

  it("sans en-tête, ou avec des passages : ignoré, aucune confirmation", async () => {
    const { db, rows } = fakeDb(seed());
    expect(await send(db, {})).not.toHaveProperty("statusRecorded");
    expect(await send(db, complete, [event("1", "2026-12-14T07:10:00+01:00")])).not.toHaveProperty("statusRecorded");
    expect(coverage(rows)).toBeUndefined();
  });

  it("terminal passé dans une autre école : ses anciennes périodes ne comptent plus", async () => {
    const { db, rows } = fakeDb({ ...seed(), "biometricTerminalCoverage/term-a": { terminalId: "term-a", schoolId: "school-b", covered: [{ from: "2026-12-01T05:00:00.000Z", to: "2026-12-02T05:00:00.000Z" }], unreachable: [], state: "unreachable" } });
    await send(db, complete);
    expect(coverage(rows)).toMatchObject({ schoolId: "school-a", state: null, covered: [{ from: "2026-12-14T05:00:00.000Z" }] });
  });
});

describe("horloge du terminal douteuse (« clock-unreliable »)", () => {
  it("passage gardé « à vérifier » : ni présence, ni heure proposée, même avec un écart énorme", async () => {
    const { db, rows } = fakeDb(seed());
    const wrong = event("9", "1970-01-01T01:12:00+01:00", { flags: ["clock-unreliable"], clockDriftSeconds: -1_797_000_000 });
    await expect(receive(db, KEY_A, body([wrong]))).resolves.toMatchObject({ saved: 1, toCheck: 1, attendanceWritten: 0, clockNeedsCheck: true });
    const passage = byNo(rows, "9")!;
    expect(passage).toMatchObject({ outcome: "to_check", personId: "stu-1" });
    expect(passage.flags).toContain("clock_unreliable");
    expect(passage).not.toHaveProperty("correctedLocalTime");
    expect([...rows.keys()].filter((key) => key.startsWith("attendance/"))).toEqual([]);
    expect([...rows.keys()].filter((key) => key.includes("__person__"))).toEqual([]);
    expect(rows.get("biometricTerminals/term-a")).not.toHaveProperty("lastClockOffsetSeconds");
  });

  it("même heure plausible et petit écart : la marque suffit, jamais une présence automatique", async () => {
    const { db } = fakeDb(seed());
    await expect(receive(db, KEY_A, body([event("10", "2026-12-14T07:10:00+01:00", { flags: ["clock-unreliable"] })]))).resolves.toMatchObject({ toCheck: 1, attendanceWritten: 0 });
  });
});

describe("école active après son premier VRAI passage (heure sûre, Pacifique, 26/12/2026)", () => {
  const DAY_2 = Date.parse("2026-12-15T09:00:00Z"), DAY_3 = Date.parse("2026-12-16T09:00:00Z");
  const old2000 = (no: string, time = "01:12") => event(no, `2000-01-01T${time}:00+01:00`, { flags: ["clock-unreliable"], clockDriftSeconds: -850_000_000 });
  const connection = (db: unknown) => readAttendanceConnection({ db, schoolId: "school-a", timeZone: "Africa/Kinshasa" } as never);
  const first = (rows: Map<string, Row>) => rows.get("biometricTerminals/term-a")?.firstSync;
  it("terminal neuf à l'an 2000 : école pas active ; puis un passage à l'heure sûre : active à partir de ce jour", async () => {
    const { db, rows } = fakeDb(seed());
    await receive(db, KEY_A, body([old2000("1")]));
    expect([first(rows), await connection(db)]).toEqual([{ schoolId: "school-a", at: null, sure: true }, { connected: false, since: null }]);
    await receive(db, KEY_A, body([old2000("2", "02:12")]), DAY_2);
    expect(await connection(db)).toEqual({ connected: false, since: null });
    await receive(db, KEY_A, body([old2000("3", "03:12"), event("4", "2026-12-16T07:10:00+01:00")]), DAY_3);
    expect([first(rows), await connection(db)]).toEqual([{ schoolId: "school-a", at: new Date(DAY_3).toISOString(), sure: true }, { connected: true, since: "2026-12-16" }]);
  });
  it("école déjà active, puis un passage douteux : rien ne change", async () => {
    const { db, rows } = fakeDb(seed());
    await receive(db, KEY_A, body([event("1", "2026-12-14T07:10:00+01:00")]));
    await receive(db, KEY_A, body([old2000("2")]), DAY_2);
    expect([first(rows), await connection(db)]).toEqual([{ schoolId: "school-a", at: new Date(NOW).toISOString(), sure: true }, { connected: true, since: "2026-12-14" }]);
  });
  it("écart d'horloge à vérifier et heure future : pas de vrai passage non plus", async () => {
    for (const doubtful of [event("1", "2026-12-14T07:10:00+01:00", { clockDriftSeconds: 3600 }), event("1", "2026-12-14T15:10:00+01:00")]) {
      const { db } = fakeDb(seed());
      await expect(receive(db, KEY_A, body([doubtful]))).resolves.toMatchObject({ saved: 1, toCheck: 1 });
      expect(await connection(db)).toEqual({ connected: false, since: null });
    }
  });
});

describe("samedi : le passage d'un enseignant suit les jours de SA section (Pacifique, 25/12/2026)", () => {
  const five = ["monday", "tuesday", "wednesday", "thursday", "friday"], six = [...five, "saturday"];
  const SATURDAY = "2026-12-19T07:10:00+01:00";
  const school = (extra: Record<string, Row> = {}, settings: Row = { schoolDays: five, sectionSchoolDays: { Secondaire: six } }) => ({ ...seed(), "attendanceSettings/attendance-settings__school-a__year-a": settings, ...extra });
  const outcome = async (rows: Record<string, Row>, employeeNo = "40", at = SATURDAY) => {
    const fake = fakeDb(rows);
    await receive(fake.db, KEY_A, body([event("9", at, { employeeNo })]), Date.parse("2026-12-20T09:00:00Z"));
    return byNo(fake.rows, "9")?.outcome;
  };
  const account = (section: string) => ({ "users/teacher-1": { schoolId: "school-a", role: "teacher", status: "active", sectionIds: [section] } });

  it("école à 5 jours, Secondaire à 6 jours : présent au Secondaire, « jour sans cours » au Primaire ou sans section", async () => {
    await expect(outcome(school(account("Secondaire")))).resolves.toBe("present");
    await expect(outcome(school(account("Primaire")))).resolves.toBe("not_school_day");
    await expect(outcome(school())).resolves.toBe("not_school_day");
  });
  it("sections aussi connues par les classes attribuées, dans cette école et cette année seulement", async () => {
    const link = (extra: Row = {}) => ({
      "teachers/t1": { schoolId: "school-a", schoolYearId: "year-a", userId: "teacher-1", status: "active" },
      "pedagogicalAssignments/a1": { schoolId: "school-a", schoolYearId: "year-a", teacherId: "t1", classId: "c1", active: true, ...extra },
      "classes/c1": { schoolId: "school-a", schoolYearId: "year-a", name: "3ème Sciences", section: "Secondaire" },
    });
    await expect(outcome(school(link()))).resolves.toBe("present");
    await expect(outcome(school(link({ active: false })))).resolves.toBe("not_school_day");
    await expect(outcome(school(link({ schoolYearId: "year-z" })))).resolves.toBe("not_school_day");
  });
  it("école à 6 jours, Primaire à 5 jours : l'enseignant du Primaire n'a pas cours le samedi ; le dimanche reste fermé pour tous", async () => {
    const settings = { schoolDays: six, sectionSchoolDays: { Primaire: five } };
    await expect(outcome(school(account("Primaire"), settings))).resolves.toBe("not_school_day");
    await expect(outcome(school(account("Secondaire"), settings))).resolves.toBe("present");
    await expect(outcome(school(account("Secondaire"), settings), "40", "2026-12-20T07:10:00+01:00")).resolves.toBe("not_school_day");
  });
});

describe("avis de retard au parent, dès le passage au terminal (26/12/2026)", () => {
  const family = (extra: Record<string, Row> = {}): Record<string, Row> => ({ ...seed(), "students/stu-1": { ...seed()["students/stu-1"], nom: "FICTIF", prenom: "Grâce", sexe: "F", parentId: "par-1" }, "parents/par-1": { schoolId: "school-a", studentIds: ["stu-1"] }, ...extra });
  const notices = (rows: Map<string, Row>) => [...rows].filter(([key]) => key.startsWith("notifications/")).map(([, value]) => value);
  const lateAt = (no: string, time = "07:52") => event(no, `2026-12-14T${time}:00+01:00`);
  const at = (time: string) => Date.parse(`2026-12-14T${time}:00+01:00`);

  it("1.1 et 1.2 — tout de suite, bien avant la fin de la vacation, avec l'heure d'arrivée et la fiche pour l'alerte du téléphone", async () => {
    const { db, rows } = fakeDb(family());
    await expect(receive(db, KEY_A, body([lateAt("1")]), at("07:53"))).resolves.toMatchObject({ saved: 1, attendanceWritten: 1 });
    expect(notices(rows)).toEqual([expect.objectContaining({ id: "notif-late-attendance__school-a__year-a__stu-1__2026-12-14", recipientRole: "parent", parentId: "par-1", type: "attendance", module: "attendance", event: "student_late",
      attendanceId: "attendance__school-a__year-a__stu-1__2026-12-14", attendanceDate: "2026-12-14", arrivalTime: "07:52", title: "Retard", body: "Votre enfant FICTIF Grâce est arrivée en retard à l'école le 14/12/2026 à 07 h 52." })]);
  });
  it("un seul message : second passage, même envoi répété", async () => {
    const { db, rows } = fakeDb(family());
    for (const passages of [[lateAt("1")], [lateAt("1")], [lateAt("2", "08:30")]]) await receive(db, KEY_A, body(passages));
    expect(notices(rows)).toHaveLength(1);
  });
  it("un passage à l'heure dans le même envoi, même après l'autre : aucun message", async () => {
    const { db, rows } = fakeDb(family());
    await receive(db, KEY_A, body([lateAt("2"), lateAt("1", "07:10")]));
    expect(notices(rows)).toEqual([]);
  });
  it("1.1 et 1.3 — à l'heure, présence déjà notée à la main, pause, jour sans cours, parent d'un autre élève : aucun message", async () => {
    const manual = { "attendance/attendance__school-a__year-a__stu-1__2026-12-14": { schoolId: "school-a", schoolYearId: "year-a", studentId: "stu-1", attendanceDate: "2026-12-14", status: "present", source: "manual" } };
    const pause = { "schoolPauses/n": { schoolId: "school-a", name: "Vacances", ranges: [{ section: null, from: "2026-12-14", to: "2026-12-14" }] } };
    const closed = { "attendanceSettings/attendance-settings__school-a__year-a": { schoolDays: ["tuesday"], defaultSchedule: { monday: { lateAfter: "07:30" } } } };
    for (const [extra, time] of [[{}, "07:10"], [manual, "07:52"], [pause, "07:52"], [closed, "07:52"], [{ "parents/par-1": { schoolId: "school-a", studentIds: ["autre"] } }, "07:52"]] as [Record<string, Row>, string][]) {
      const { db, rows } = fakeDb(family(extra));
      await receive(db, KEY_A, body([lateAt("1", time)]));
      expect(notices(rows)).toEqual([]);
    }
  });
  it("école coupée : message à la reprise avec la date du retard, trois jours au plus ; jamais avant le premier passage de l'école", async () => {
    const connected = { "biometricTerminals/term-a": { ...seed()["biometricTerminals/term-a"], firstSync: { schoolId: "school-a", at: "2026-12-01T06:00:00.000Z" } },
      "biometricPassages/vrai": { schoolId: "school-a", terminalId: "term-a", receivedAt: "2026-12-01T06:00:00.000Z" } };
    const after = async (extra: Record<string, Row>, day: string) => { const { db, rows } = fakeDb(family(extra)); await receive(db, KEY_A, body([lateAt("1")]), Date.parse(`${day}T09:00:00Z`)); return notices(rows).map((note) => note.body); };
    expect(await after(connected, "2026-12-17")).toEqual(["Votre enfant FICTIF Grâce est arrivée en retard à l'école le 14/12/2026 à 07 h 52."]);
    expect(await after(connected, "2026-12-18")).toEqual([]);
    expect(await after({}, "2026-12-17")).toEqual([]);
  });
  it("un avis en échec ne change pas la réponse au terminal ; l'envoi répété le rattrape", async () => {
    const base = fakeDb(family()), batch = base.db.batch;
    base.db.batch = () => ({ ...batch(), commit: async () => { throw new Error("panne"); } });
    await expect(receive(base.db, KEY_A, body([lateAt("1")]))).resolves.toMatchObject({ ok: true, saved: 1, attendanceWritten: 1 });
    expect(notices(base.rows)).toEqual([]);
    base.db.batch = batch;
    await expect(receive(base.db, KEY_A, body([lateAt("1")]))).resolves.toMatchObject({ ok: true, duplicates: 1 });
    expect(notices(base.rows)).toHaveLength(1);
  });
});

// 30/12/2026 (Pacifique) : un passage reçu en retard se juge avec les heures de cours de SON jour. Lundi 14 : 07:30-12:30.
// Un horaire publié le mardi 15 met les mêmes cours de 10:00 à 16:00. À 13:00 le lundi, les cours étaient finis.
describe("passage reçu en retard, pour un jour passé", () => {
  const OLD = { startTime: "07:30", endTime: "12:30" }, NEW = { startTime: "10:00", endTime: "16:00" }, scope = { schoolId: "school-a", schoolYearId: "year-a" };
  const MONDAY = Date.parse("2026-12-14T12:10:00Z"), TUESDAY = Date.parse("2026-12-15T09:00:00Z"), STAMP = "2026-12-15T06:00:00.000Z";
  const course = { ...scope, type: "course", active: true, vacation: "morning", dayScope: "weekdays" };
  const base = (hours: Row): Record<string, Row> => ({ ...seed(), "classes/c": { ...scope, name: "1ère année primaire", vacation: "morning", active: true }, "schedulePeriods/m": { ...course, ...hours },
    "users/dd": { schoolId: "school-a", role: "discipline_director", status: "active", sectionIds: ["Primaire"] } });
  const timetables: Record<string, Row> = {
    "timetables/v1": { ...scope, status: "PUBLISHED", activePublished: false, updatedAt: STAMP },
    "timetables/v2": { ...scope, status: "PUBLISHED", activePublished: true, publishedAt: STAMP, updatedAt: STAMP },
  };
  const changed = () => ({ ...base({ ...NEW, publishedHours: { v1: OLD } }), ...timetables });
  const at13 = (extra: Row = {}) => event("1", "2026-12-14T13:00:00+01:00", extra);
  const read = async (data: Record<string, Row>, nowMs: number, passage = at13()) => { const { db, rows } = fakeDb(data); await receive(db, KEY_A, body([passage]), nowMs); return { db, rows, outcome: byNo(rows, "1")?.outcome, record: rows.get(attendancePath) }; };

  it("lu le lendemain : jugé comme s'il avait été lu le jour même", async () => {
    const sameDay = await read(base(OLD), MONDAY), nextDay = await read(base(OLD), TUESDAY);
    expect([sameDay.outcome, sameDay.record]).toEqual(["after_classes", undefined]);
    expect([nextDay.outcome, nextDay.record]).toEqual(["after_classes", undefined]);
  });
  it("horaire changé entre-temps : les heures du jour de l'élève, pas les nouvelles", async () => {
    const late = await read(changed(), TUESDAY);
    expect([late.outcome, late.record]).toEqual(["after_classes", undefined]);
  });
  it("ancien horaire introuvable, ou lecture en panne : les heures actuelles, rien n'est inventé, le passage est reçu", async () => {
    const usual = await read(base(NEW), TUESDAY);
    expect(usual.outcome).toBe("late");
    const { "timetables/v1": _gone, ...without } = changed();
    for (const data of [without, { ...changed(), "timetables/v2": { ...timetables["timetables/v2"], publishedAt: null } }]) expect((await read(data, TUESDAY)).record).toEqual(usual.record);
    const broken = fakeDb(changed()), collection = broken.db.collection;
    broken.db.collection = ((name: string) => { if (name === "timetables") throw new Error("lecture impossible"); return collection(name); }) as typeof collection;
    await expect(receive(broken.db, KEY_A, body([at13()]), TUESDAY)).resolves.toMatchObject({ saved: 1, attendanceWritten: 1 });
    expect(broken.rows.get(attendancePath)).toEqual(usual.record);
  });
  it("le jour même est identique, et l'ancien horaire n'est même pas lu", async () => {
    for (const time of ["07:10", "07:45", "09:50", "13:00", "16:10"]) {
      const today = () => event("1", `2026-12-15T${time}:00+01:00`), now = Date.parse(`2026-12-15T${time}:00+01:00`) + 60_000, asked: string[] = [];
      const kept = fakeDb(changed()), usual = fakeDb({ ...base(NEW), ...timetables }), collection = kept.db.collection;
      // Seule la réception est regardée : le tour des présences lit aussi les horaires, mais seulement sur un envoi vide.
      kept.db.collection = ((name: string) => { asked.push(name); return collection(name); }) as typeof collection;
      for (const { db } of [kept, usual]) await receive(db, KEY_A, body([today()]), now);
      expect(byNo(kept.rows, "1"), time).toEqual(byNo(usual.rows, "1"));
      expect(kept.rows.get(attendancePath.replace("12-14", "12-15")), time).toEqual(usual.rows.get(attendancePath.replace("12-14", "12-15")));
      expect(asked).not.toContain("timetables");
    }
  });
  it("une présence déjà enregistrée n'est pas touchée : passage renvoyé, passage plus tard dans la journée, saisie à la main", async () => {
    const terminal = { ...scope, status: "present", source: "biometric", recordedAt: "2026-12-14T06:20:00.000Z", biometricPassageId: "ancien" };
    const manual = { ...scope, status: "absent", source: "manual", recordedAt: "2026-12-14T15:00:00.000Z" };
    for (const record of [terminal, manual]) for (const passage of [at13(), event("1", "2026-12-14T08:30:00+01:00")]) {
      const { db, rows } = fakeDb({ ...changed(), [attendancePath]: record });
      await receive(db, KEY_A, body([passage]), TUESDAY); await receive(db, KEY_A, body([passage]), TUESDAY);
      expect(rows.get(attendancePath)).toEqual(record);
    }
    // Déjà reçu et enregistré « en retard » avant le changement d'horaire : le même passage renvoyé ensuite ne change rien.
    const first = await read(base(NEW), MONDAY), known = structuredClone(first.record);
    for (const [key, row] of Object.entries(changed())) if (/^(schedulePeriods|timetables)\//.test(key)) first.rows.set(key, row);
    await receive(first.db, KEY_A, body([at13()]), TUESDAY);
    expect(known).toMatchObject({ status: "late" }); expect(first.rows.get(attendancePath)).toEqual(known);
  });
  it("« Accepter l'heure corrigée » : mêmes heures du jour concerné ; introuvables, les heures actuelles", async () => {
    // Terminal en avance de 10 minutes : 13:10 affiché, 13:00 en vrai.
    const accept = async (data: Record<string, Row>) => {
      const { db, rows } = await read(data, TUESDAY, event("1", "2026-12-14T13:10:00+01:00", { clockDriftSeconds: 600 }));
      const { outcome } = await acceptPassageTime({ db, caller: { uid: "dd", role: "discipline_director", schoolId: "school-a" }, body: { schoolId: "school-a", passageId: byNo(rows, "1")!.id }, nowMs: TUESDAY });
      return [outcome, rows.has(attendancePath)];
    };
    expect(await accept(changed())).toEqual(["after_classes", false]);
    const { "timetables/v1": _gone, ...without } = changed();
    expect(await accept(without)).toEqual(["late", true]);
  });
  describe("« Les compter aussi »", () => {
    // Numéro 12 encore inconnu à la réception, puis attribué à l'élève et compté le mardi.
    const count = async (data: Record<string, Row>, time = "2026-12-14T13:00:00+01:00", nowMs = TUESDAY, extra: Record<string, Row> = {}, fail = false) => {
      const { "biometricPersonNumbers/school-a__12": number, ...unknown } = data;
      const { db, rows } = fakeDb({ ...unknown, ...extra }), collection = db.collection, asked: string[] = [];
      await receive(db, KEY_A, body([event("1", time)]), nowMs);
      expect(byNo(rows, "1")?.outcome).toBe("unknown_person");
      rows.set("biometricPersonNumbers/school-a__12", number);
      db.collection = ((name: string) => { asked.push(name); if (fail && name === "timetables") throw new Error("lecture impossible"); return collection(name); }) as typeof collection;
      const summary = await countPastPassages({ db, caller: { uid: "dd", role: "discipline_director", schoolId: "school-a" }, body: { schoolId: "school-a", number: "12" }, nowMs });
      return { asked, summary, passage: byNo(rows, "1"), outcome: byNo(rows, "1")?.outcome, record: rows.get(`attendance/attendance__school-a__year-a__stu-1__${time.slice(0, 10)}`) };
    };
    it("jour passé, horaire inchangé : jugé avec les heures de ce jour", async () => {
      const { outcome, record } = await count(base(OLD));
      expect([outcome, record]).toEqual(["after_classes", undefined]);
    });
    it("horaire changé entre-temps : les heures du jour du passage, pas les nouvelles", async () => {
      const { outcome, record } = await count(changed());
      expect([outcome, record]).toEqual(["after_classes", undefined]);
    });
    it("ancien horaire introuvable, ou lecture en panne : les heures actuelles", async () => {
      const usual = await count(base(NEW)), { "timetables/v1": _gone, ...without } = changed();
      expect(usual.record).toMatchObject({ status: "late" });
      for (const result of [await count(without), await count(changed(), undefined, undefined, {}, true)]) expect([result.outcome, result.record]).toEqual(["late", usual.record]);
    });
    it("le jour même est identique, et l'ancien horaire n'est pas lu", async () => {
      for (const time of ["07:10", "09:50", "13:00", "16:10"]) {
        const today = `2026-12-15T${time}:00+01:00`, now = Date.parse(today) + 60_000;
        const kept = await count(changed(), today, now), usual = await count({ ...base(NEW), ...timetables }, today, now);
        expect([kept.passage, kept.record], time).toEqual([usual.passage, usual.record]);
        expect(kept.asked).not.toContain("timetables");
      }
    });
    it("une présence déjà enregistrée n'est pas touchée", async () => {
      for (const record of [{ ...scope, status: "present", source: "biometric", recordedAt: "2026-12-14T06:20:00.000Z" }, { ...scope, status: "absent", source: "manual", recordedAt: "2026-12-14T15:00:00.000Z" }])
        for (const time of ["08:30", "13:00"]) expect((await count(changed(), `2026-12-14T${time}:00+01:00`, TUESDAY, { [attendancePath]: record })).record).toEqual(record);
    });
  });
});
