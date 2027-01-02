// Motif d'un départ anticipé, lu par le parent (Pacifique, 26/12/2026, P9 « par le serveur ») : un essai par détail. Données inventées.
import { describe, expect, it } from "vitest";
import { readReasons, reasonLines } from "../../src/components/messages/departureReasonText";
import { cancelManualDeparture, readDepartureReasons, readDepartures, recordManualDeparture } from "./manualDeparture.js";

type Row = Record<string, unknown>;
const DAY = "2026-12-15", at = (time: string) => Date.parse(`${DAY}T${time}:00+01:00`);
const year = { schoolId: "a", schoolYearId: "y" };
function fakeDb(seed: Record<string, Row>) {
  const rows = new Map(Object.entries(seed));
  const snap = (path: string) => ({ exists: rows.has(path), id: path.split("/").pop(), ref: { path }, data: () => structuredClone(rows.get(path)) });
  const write = (ref: { path: string }, data: Row) => { rows.set(ref.path, structuredClone(data)); };
  const doc = (path: string) => ({ path, id: path.split("/").pop(), get: async () => snap(path) });
  const query = (name: string, filters: [string, unknown][]): unknown => ({
    where: (field: string, _op: string, value: unknown) => query(name, [...filters, [field, value]]), limit: () => query(name, filters), doc: () => doc(`${name}/auto-${rows.size}`),
    get: async () => ({ docs: [...rows.keys()].filter((key) => key.startsWith(`${name}/`) && filters.every(([field, value]) => rows.get(key)?.[field] === value)).map(snap) }),
  });
  return { rows, db: { doc, collection: (name: string) => query(name, []), batch: () => ({ set: write, commit: async () => undefined }), runTransaction: (run: (t: unknown) => unknown) => run({ get: async (ref: { path: string }) => snap(ref.path), set: write, create: write }) } };
}
const pupil = (id: string, prenom: string, sexe: string, parentId: string) => ({ [`students/${id}`]: { ...year, nom: "FICTIF", prenom, sexe, className: "1ère année primaire", status: "ACTIVE", parentId },
  [`attendance/${id}`]: { ...year, studentId: id, attendanceDate: DAY, status: "present", source: "manual", recordedAt: `${DAY}T07:00:00Z` } });
const account = (uid: string, role: string, extra: Row = {}) => ({ [`users/${uid}`]: { role, schoolId: "a", name: uid, status: "active", ...extra } });
const seed = (): Record<string, Row> => ({
  "schools/a": { status: "active", timeZone: "Africa/Kinshasa", activeSchoolYearId: "y", educationLevels: ["Primaire"] }, "schools/b": { status: "active" },
  ...account("dd", "discipline_director", { sectionIds: ["Primaire"] }), ...account("admin", "school_admin"), ...account("caisse", "cashier"), ...account("sec", "secretary"), ...account("prof", "teacher"),
  ...account("mere", "parent", { parentId: "p1" }), ...account("autre", "parent", { parentId: "p2" }), "parents/p1": { schoolId: "a", studentIds: ["mireille", "jonathan"] }, "parents/p2": { schoolId: "a", studentIds: ["grace"] },
  "classes/p": { ...year, name: "1ère année primaire", section: "Primaire", vacation: "morning" }, "schedulePeriods/m": { ...year, startTime: "07:30", endTime: "12:30", type: "course", active: true, vacation: "morning", dayScope: "weekdays" },
  "attendanceSettings/attendance-settings__a__y": { ...year, defaultLateAfter: "07:30" },
  ...pupil("mireille", "Mireille", "F", "p1"), ...pupil("jonathan", "Jonathan", "M", "p1"), ...pupil("grace", "Grâce", "F", "p2"),
  "biometricTerminals/t": { schoolId: "a", status: "connected", lastSyncAt: `${DAY}T17:00:00Z`, firstSync: { schoolId: "a", at: "2026-12-10T06:00:00Z", sure: true } }, "biometricTerminalKeys/t": { schoolId: "a", terminalId: "t", status: "active" },
});
const callers: Record<string, Row> = { dd: { role: "discipline_director" }, admin: { role: "school_admin" }, caisse: { role: "cashier" }, sec: { role: "secretary" }, prof: { role: "teacher" }, mere: { role: "parent", parentId: "p1" }, autre: { role: "parent", parentId: "p2" } };
/** École où le Directeur de discipline a noté le départ de Mireille et Jonathan, « Renvoyé pour frais », à 10 h 40. */
async function school(personIds = ["mireille", "jonathan"], patch: Row = {}) {
  const { rows, db } = fakeDb(seed()), who = (uid: string, extra: Row = {}) => ({ uid, schoolId: "a", name: uid, ...callers[uid], ...extra });
  const save = (ids: string[], more: Row = {}, now = "10:45") => recordManualDeparture({ db, caller: who("dd"), body: { schoolId: "a", date: DAY, personIds: ids, time: "10:40", reason: "Renvoyé pour frais", ...more }, nowMs: at(now) } as never);
  const cancel = (personId: string) => cancelManualDeparture({ db, caller: who("dd"), body: { schoolId: "a", date: DAY, personId }, nowMs: at("10:50") } as never);
  await save(personIds, patch);
  const notices = (uid: string) => [...rows].filter(([key, row]) => key.startsWith("notifications/") && row.recipientUserId === uid).map(([, row]) => String(row.id));
  const read = (uid: string, id = notices("mere")[0], extra: Row = {}, body: Row = {}) => readDepartureReasons({ db, caller: who(uid, extra), body: { schoolId: "a", notificationId: id, ...body } } as never);
  return { rows, db, who, save, cancel, notices, read };
}
const NO = { statusCode: 403 };

describe("P9 — motif lu par le parent, par le serveur", () => {
  it("le parent lit le motif de SES enfants, accordé (Renvoyée, Renvoyé)", async () => {
    const { read } = await school();
    await expect(read("mere")).resolves.toEqual({ reasons: [{ firstName: "Mireille", reason: "Renvoyée pour frais" }, { firstName: "Jonathan", reason: "Renvoyé pour frais" }] });
  });
  it("le motif n'est écrit nulle part ailleurs que dans la fiche fermée : ni message, ni alerte, ni historique", async () => {
    const { rows } = await school(["mireille"], { reason: "Autre", other: "Opération secrète" });
    expect([...rows].filter(([, row]) => JSON.stringify(row).includes("Opération secrète")).map(([key]) => key)).toEqual([`staffAttendance/departure__a__${DAY}__student__mireille`]);
    expect([...rows.keys()].some((key) => key.startsWith("notifications/")) && [...rows.keys()].some((key) => key.startsWith("auditLogs/"))).toBe(true);
  });
  it("autre parent : refusé, même avec le numéro du message", async () => {
    const { read } = await school();
    await expect(read("autre")).rejects.toMatchObject(NO);
  });
  it("parent qui se dit d'une autre famille que celle de son compte : refusé", async () => {
    const { read } = await school();
    await expect(read("autre", undefined, { parentId: "p1" })).rejects.toMatchObject(NO);
  });
  it("autre école : refusée, dans la demande comme dans le compte", async () => {
    const { read } = await school();
    await expect(read("mere", undefined, {}, { schoolId: "b" })).rejects.toMatchObject(NO);
    await expect(read("mere", undefined, { schoolId: "b" }, { schoolId: "b" })).rejects.toMatchObject(NO);
  });
  for (const [uid, name] of [["admin", "Administrateur"], ["caisse", "Caissier"], ["sec", "Secrétaire"], ["prof", "enseignant"], ["dd", "Directeur de discipline (il garde sa liste)"]] as const)
    it(`${name} : refusé`, async () => {
      const { read } = await school();
      await expect(read(uid)).rejects.toMatchObject(NO);
    });
  it("Directeur de discipline : sa lecture ne change pas ; l'Administrateur ne reçoit aucun départ d'élève", async () => {
    const { db, who } = await school(["mireille"]), list = (uid: string) => readDepartures({ db, caller: who(uid), body: { schoolId: "a", schoolYearId: "y", dates: [DAY] }, nowMs: at("11:00") } as never);
    await expect(list("dd")).resolves.toEqual({ departures: { [DAY]: { mireille: [{ time: "10:40", source: "manual", reason: "Renvoyé pour frais" }] } } });
    await expect(list("admin")).resolves.toEqual({ departures: {} });
  });
  it("compte du parent désactivé, ou école fermée : refusé", async () => {
    for (const [path, change] of [["users/mere", { status: "inactive" }], ["users/mere", { active: false }], ["parents/p1", { status: "inactive" }], ["schools/a", { status: "suspended" }]] as const) {
      const { read, rows } = await school();
      rows.set(path, { ...rows.get(path), ...change });
      await expect(read("mere")).rejects.toMatchObject(NO);
    }
  });
  it("enfant changé de parent : l'ancien parent ne lit plus son motif, mais garde celui de son autre enfant", async () => {
    const { read, rows } = await school();
    rows.set("students/mireille", { ...rows.get("students/mireille"), parentId: "p2" });
    await expect(read("mere")).resolves.toEqual({ reasons: [{ firstName: "Jonathan", reason: "Renvoyé pour frais" }] });
    rows.set("parents/p1", { schoolId: "a", studentIds: [] });
    await expect(read("mere")).rejects.toMatchObject(NO);
  });
  it("départ annulé : plus de motif ; noté de nouveau à une autre heure : l'ancien message ne prend pas le nouveau motif", async () => {
    const { read, cancel, save, notices } = await school(["mireille"]), first = notices("mere")[0];
    await cancel("mireille");
    await expect(read("mere", first)).resolves.toEqual({ reasons: [{ firstName: "Mireille", reason: null }] });
    await save(["mireille"], { time: "11:00", reason: "Malade" }, "11:05");
    const second = notices("mere").find((id) => id !== first);
    await expect(read("mere", first)).resolves.toEqual({ reasons: [{ firstName: "Mireille", reason: null }] });
    await expect(read("mere", second)).resolves.toEqual({ reasons: [{ firstName: "Mireille", reason: "Malade" }] });
  });
  it("message inconnu, d'un autre sujet, ou numéro mal écrit : refusé", async () => {
    const { read, rows } = await school();
    rows.set("notifications/autre-sujet", { schoolId: "a", recipientUserId: "mere", event: "student_absent", attendanceDate: DAY, departuresWithReason: [{ studentId: "mireille", time: "10:40" }] });
    await expect(read("mere", "inconnu")).rejects.toMatchObject(NO);
    await expect(read("mere", "autre-sujet")).rejects.toMatchObject(NO);
    await expect(read("mere", "a/b")).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe("P9 — écran du parent", () => {
  const notice = { id: "n", schoolId: "a" }, answer = { reasons: [{ firstName: "Mireille", reason: "Malade" }] };
  it("hors ligne : le serveur n'est pas appelé, « Motif visible avec une connexion. »", async () => {
    let asked = 0;
    const state = await readReasons(notice, async () => { asked += 1; return answer; }, () => false);
    expect([asked, reasonLines(state)]).toEqual([0, ["Motif visible avec une connexion."]]);
  });
  it("connexion perdue pendant la lecture : même phrase", async () => {
    let online = true;
    expect(await readReasons(notice, async () => { online = false; throw new Error("Failed to fetch"); }, () => online)).toBe("offline");
  });
  it("service en panne ou trop lent : une phrase simple, aucune erreur technique", async () => {
    expect(reasonLines(await readReasons(notice, async () => { throw new Error("HTTP 500"); }, () => true))).toEqual(["Motif non disponible pour le moment."]);
    expect(reasonLines(await readReasons(notice, () => new Promise(() => undefined), () => true, 20))).toEqual(["Motif non disponible pour le moment."]);
  });
  it("motif d'un enfant, de deux enfants, et départ annulé", async () => {
    expect(reasonLines(await readReasons(notice, async () => answer, () => true))).toEqual(["Motif : Malade."]);
    expect(reasonLines([{ firstName: "Mireille", reason: "Renvoyée pour frais" }, { firstName: "Jonathan", reason: null }])).toEqual(["Motif pour Mireille : Renvoyée pour frais.", "Motif pour Jonathan retiré par l'école."]);
    expect(reasonLines([{ firstName: "Mireille", reason: null }])).toEqual(["Motif retiré par l'école."]);
  });
});
