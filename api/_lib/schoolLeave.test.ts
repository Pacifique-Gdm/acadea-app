// « Vacances et congés » (Pacifique, 25/12/2026) : qui écrit, qui voit quoi, historique, collaboration.
import { describe, expect, it } from "vitest";
import { deleteSchoolLeave, readSchoolLeave, saveSchoolPause, saveStaffLeave } from "./schoolLeave.js";

type Row = Record<string, unknown>;
const NOW = Date.parse("2026-12-25T09:00:00Z");

function fakeDb(seed: Record<string, Row>) {
  const rows = new Map(Object.entries(seed));
  const snap = (path: string) => ({ exists: rows.has(path), id: path.split("/").pop(), ref: { path }, data: () => rows.get(path) });
  const doc = (path: string) => ({ path, get: async () => snap(path) });
  const query = (name: string, filters: [string, unknown][]) => ({
    where: (field: string, _op: string, value: unknown) => query(name, [...filters, [field, value]]),
    get: async () => ({ docs: [...rows.keys()].filter((key) => key.startsWith(`${name}/`) && filters.every(([field, value]) => rows.get(key)?.[field] === value)).map(snap) }),
    doc: () => doc(`${name}/auto-${rows.size}`),
  });
  const write = (ref: { path: string }, data: Row) => { rows.set(ref.path, data); };
  return { rows, db: { doc, collection: (name: string) => query(name, []), runTransaction: (run: (t: unknown) => unknown) => run({ get: async (ref: { path?: string; get: () => Promise<unknown> }) => ref.path ? snap(ref.path) : ref.get(), set: write, create: write, delete: (ref: { path: string }) => { rows.delete(ref.path); } }) } };
}

const seed = (): Record<string, Row> => ({
  "schools/a": { status: "active", timeZone: "Africa/Lubumbashi", activeSchoolYearId: "y", educationLevels: ["Primaire", "Secondaire"] }, "schools/b": { status: "active", educationLevels: ["Primaire"] },
  "users/admin": { role: "school_admin", schoolId: "a", name: "Admin Fictif" }, "users/sec": { role: "secretary", schoolId: "a", name: "Secrétaire Fictif" },
  "users/ancien": { role: "secretary", schoolId: "a", name: "Ancien", status: "inactive" }, "users/adminb": { role: "school_admin", schoolId: "b", name: "Admin B" },
  "users/caisse": { role: "cashier", schoolId: "a", name: "Caissier Fictif" }, "users/etudes": { role: "study_director", schoolId: "a", name: "Études Fictif" },
  "users/prof1": { role: "teacher", schoolId: "a", name: "Prof Un" }, "users/parent": { role: "parent", schoolId: "a", parentId: "par", name: "Parent Fictif" },
  "students/e1": { schoolId: "a", schoolYearId: "y", parentId: "par", status: "ACTIVE", className: "1ère année primaire" },
});
const who = (uid: string, role: string, schoolId = "a") => ({ uid, role, schoolId, name: uid });
const admin = who("admin", "school_admin"), secretary = who("sec", "secretary");
const call = (run: (input: never) => Promise<unknown>, db: unknown, caller: unknown, body: Row, nowMs = NOW) => run({ db, caller, body: { schoolId: "a", ...body }, nowMs } as never) as Promise<Row>;
const noel = { name: "Vacances de Noël", ranges: [{ section: "Primaire", from: "2026-12-24", to: "2027-01-04" }, { section: "Secondaire", from: "2026-12-24", to: "2027-01-02" }] };
const sick = { personId: "caisse", type: "sickness", reason: "opération du genou", from: "2026-12-21", to: null };
type View = { pauses: Row[]; leaves: Row[]; canEdit: boolean };
const view = (db: unknown, caller: unknown, nowMs = NOW) => call(readSchoolLeave, db, caller, {}, nowMs) as unknown as Promise<View>;
const notes = (rows: Map<string, Row>) => [...rows.entries()].filter(([key]) => key.startsWith("notifications/")).map(([, value]) => value);

describe("Administrateur et Secrétaire : mêmes droits, en collaboration", () => {
  it("chacun ajoute et modifie ; la carte dit par qui et quand ; l'autre est prévenu, sans le type ni le motif", async () => {
    const { db, rows } = fakeDb(seed());
    const { id } = await call(saveSchoolPause, db, secretary, noel);
    await call(saveSchoolPause, db, admin, { ...noel, name: "Noël", id, version: 1 });
    await call(saveStaffLeave, db, secretary, sick);
    const { pauses, leaves } = await view(db, admin);
    expect(pauses[0]).toMatchObject({ name: "Noël", version: 2, createdBy: { name: "Secrétaire Fictif", function: "Secrétaire" }, updatedBy: { name: "Admin Fictif", function: "Administrateur" }, updatedAt: new Date(NOW).toISOString() });
    expect(leaves[0]).toMatchObject({ personName: "Caissier Fictif", type: "sickness", reason: "opération du genou", status: { state: "current", day: 5, total: null }, updatedBy: null });
    expect(await view(db, secretary)).toEqual(await view(db, admin));
    expect(notes(rows).map((note) => [note.recipientUserId, note.body])).toEqual([
      ["admin", "Secrétaire Fictif (Secrétaire) a ajouté : Vacances de Noël, Primaire du 24/12/2026 au 04/01/2027 ; Secondaire du 24/12/2026 au 02/01/2027."],
      ["sec", "Admin Fictif (Administrateur) a modifié : Noël, Primaire du 24/12/2026 au 04/01/2027 ; Secondaire du 24/12/2026 au 02/01/2027."],
      ["admin", "Secrétaire Fictif (Secrétaire) a ajouté : congé de Caissier Fictif, depuis le 21/12/2026, fin pas encore fixée."],
    ]);
    const readable = JSON.stringify([...rows.entries()].filter(([key]) => key.startsWith("notifications/") || key.startsWith("auditLogs/")));
    for (const secret of ["genou", "sickness", "Maladie"]) expect(readable).not.toContain(secret);
  });

  it("le Secrétaire enregistre le congé de l'Administrateur, et l'inverse", async () => {
    const { db } = fakeDb(seed());
    await call(saveStaffLeave, db, secretary, { ...sick, personId: "admin" });
    await call(saveStaffLeave, db, admin, { ...sick, personId: "sec" });
    expect((await view(db, admin)).leaves.map((leave) => leave.personId).sort()).toEqual(["admin", "sec"]);
  });

  it("deux modifications en même temps : la seconde est refusée avec le nom de l'autre, rien n'est effacé", async () => {
    const { db } = fakeDb(seed());
    const { id } = await call(saveSchoolPause, db, admin, noel);
    await call(saveSchoolPause, db, secretary, { ...noel, name: "Version du Secrétaire", id, version: 1 });
    await expect(call(saveSchoolPause, db, admin, { ...noel, name: "Version en retard", id, version: 1 })).rejects.toMatchObject({ statusCode: 409, code: "stale-card", message: expect.stringContaining("Secrétaire Fictif (Secrétaire) vient de modifier") });
    await expect(call(deleteSchoolLeave, db, admin, { kind: "schoolPauses", id, version: 1 })).rejects.toMatchObject({ code: "stale-card" });
    expect((await view(db, admin)).pauses[0].name).toBe("Version du Secrétaire");
  });
});

describe("Historique et corrections", () => {
  it("à venir : supprimable ; en cours ou terminé : jamais, mais corrigeable", async () => {
    const { db } = fakeDb(seed());
    const jour = (from: string) => ({ name: "Journée pédagogique", ranges: [{ section: null, from, to: from }] });
    const next = await call(saveSchoolPause, db, admin, jour("2027-01-15")), old = await call(saveSchoolPause, db, admin, jour("2026-11-02")), current = await call(saveSchoolPause, db, admin, noel);
    for (const { id } of [old, current]) await expect(call(deleteSchoolLeave, db, secretary, { kind: "schoolPauses", id, version: 1 })).rejects.toMatchObject({ code: "already-started" });
    await call(deleteSchoolLeave, db, secretary, { kind: "schoolPauses", id: next.id, version: 1 });
    await call(saveSchoolPause, db, secretary, { ...jour("2026-11-03"), id: old.id, version: 1 });
    expect((await view(db, admin)).pauses.map((item) => [item.name, (item.status as Row).state, item.canDelete])).toEqual([["Vacances de Noël", "current", false], ["Journée pédagogique", "ended", false]]);
  });

  it("fixer la fin d'un congé, congé après coup, congé d'un seul jour ; deux congés ne se croisent pas", async () => {
    const { db } = fakeDb(seed());
    const { id } = await call(saveStaffLeave, db, admin, sick);
    await expect(call(saveStaffLeave, db, admin, { ...sick, from: "2027-02-01", to: "2027-02-02" })).rejects.toMatchObject({ code: "leave-overlap" });
    await call(saveStaffLeave, db, admin, { ...sick, id, version: 1, to: "2026-12-28" });
    await call(saveStaffLeave, db, admin, { ...sick, from: "2027-02-01", to: "2027-02-01" });
    await call(saveStaffLeave, db, admin, { personId: "prof1", type: "bereavement", from: "2026-11-16", to: "2026-11-18" });
    expect((await view(db, admin)).leaves.map((leave) => leave.status)).toEqual([{ state: "current", day: 5, total: 8, percent: 63 }, { state: "upcoming", inDays: 38, total: 1 }, { state: "ended", total: 3 }]);
  });

  it("saisies refusées : « Autre » sans motif, dates à l'envers, section inconnue ou double, personne d'une autre école", async () => {
    const { db, rows } = fakeDb(seed());
    const before = rows.size;
    for (const patch of [{ type: "other", reason: " " }, { type: "vacances" }, { from: "2026-12-30", to: "2026-12-29" }, { from: "30/12/2026" }]) await expect(call(saveStaffLeave, db, admin, { ...sick, ...patch })).rejects.toMatchObject({ statusCode: 400 });
    await expect(call(saveStaffLeave, db, admin, { ...sick, personId: "adminb" })).rejects.toMatchObject({ statusCode: 404 });
    const range = { section: "Primaire", from: "2027-01-10", to: "2027-01-12" };
    for (const patch of [{ name: "" }, { ranges: [] }, { ranges: [{ ...range, section: "CTEB" }] }, { ranges: [range, range] }, { ranges: [range, { ...range, section: null }] }, { ranges: [{ ...range, to: null }] }]) await expect(call(saveSchoolPause, db, admin, { ...noel, ...patch })).rejects.toMatchObject({ statusCode: 400 });
    expect(rows.size).toBe(before);
  });
});

describe("Qui voit quoi", () => {
  it("autres administratifs : tous les congés en lecture seule, « En congé » et les dates ; ni type, ni motif, ni auteur", async () => {
    const { db } = fakeDb({ ...seed(), "users/disc": { role: "discipline_director", schoolId: "a", name: "Discipline Fictif" } });
    await call(saveSchoolPause, db, admin, noel);
    await call(saveStaffLeave, db, admin, sick);
    for (const caller of [who("caisse", "cashier"), who("etudes", "study_director"), who("disc", "discipline_director")]) {
      const seen = await view(db, caller);
      expect(seen).toMatchObject({ canEdit: false, leaves: [{ personName: "Caissier Fictif", from: "2026-12-21", to: null }] });
      expect(seen).not.toHaveProperty("people");
      for (const secret of ["genou", "sickness", "reason", "\"type\"", "createdBy"]) expect(JSON.stringify(seen)).not.toContain(secret);
      await expect(call(saveSchoolPause, db, caller, noel)).rejects.toMatchObject({ statusCode: 403 });
      await expect(call(saveStaffLeave, db, caller, sick)).rejects.toMatchObject({ statusCode: 403 });
    }
  });

  it("enseignant : seulement ses propres congés, avec leur motif ; rien d'un collègue, aucune modification", async () => {
    const { db } = fakeDb({ ...seed(), "users/prof2": { role: "teacher", schoolId: "a", name: "Prof Deux" } });
    await call(saveStaffLeave, db, admin, sick);
    await call(saveStaffLeave, db, admin, { personId: "prof1", type: "maternity", reason: "", from: "2026-12-01", to: "2027-03-07" });
    await call(saveStaffLeave, db, admin, { personId: "prof2", type: "other", reason: "secret du collègue", from: "2026-12-01", to: "2026-12-30" });
    const seen = await view(db, who("prof1", "teacher"));
    expect(seen).toMatchObject({ canEdit: false, leaves: [{ personId: "prof1", type: "maternity", from: "2026-12-01", to: "2027-03-07" }] });
    expect(seen.leaves).toHaveLength(1);
    for (const secret of ["genou", "Caissier", "Prof Deux", "collègue", "people", "createdBy", "canDelete"]) expect(JSON.stringify(seen)).not.toContain(secret);
    for (const run of [saveStaffLeave, saveSchoolPause]) await expect(call(run, db, who("prof1", "teacher"), run === saveStaffLeave ? sick : noel)).rejects.toMatchObject({ statusCode: 403 });
  });

  it("indisponibilité validée : visible en lecture seule avec « Validée par » ; en attente, refusée ou « chaque semaine » : jamais", async () => {
    const ask = (extra: Row) => ({ schoolId: "a", schoolYearId: "y", teacherId: "t1", userId: "prof1", requestedDate: "2027-01-12", requestType: "TIME_RANGE", startTime: "10:00", endTime: "12:00", reason: "motif privé", recurrence: "SINGLE_DATE", status: "APPROVED", reviewedByName: "Études Fictif", reviewedByFunction: "Directeur des études", reviewedAt: "2026-12-24T09:00:00Z", ...extra });
    const { db } = fakeDb({ ...seed(), "users/prof2": { role: "teacher", schoolId: "a", name: "Prof Deux" }, "teacherAvailabilityRequests/ok": ask({}), "teacherAvailabilityRequests/attente": ask({ status: "PENDING" }),
      "teacherAvailabilityRequests/refus": ask({ status: "REJECTED" }), "teacherAvailabilityRequests/semaine": ask({ recurrence: undefined }), "teacherAvailabilityRequests/ailleurs": ask({ schoolId: "b" }) });
    for (const caller of [admin, secretary, who("caisse", "cashier")]) {
      const { leaves } = await view(db, caller);
      expect(leaves).toMatchObject([{ id: "ok", kind: "unavailability", personName: "Prof Un", personFunction: "Enseignant", startTime: "10:00", endTime: "12:00", status: { state: "upcoming", inDays: 18 }, validatedBy: { name: "Études Fictif", function: "Directeur des études" } }]);
      expect(leaves[0]).not.toHaveProperty("canDelete");
      expect(JSON.stringify(leaves)).not.toContain("motif privé");
    }
    expect((await view(db, who("prof1", "teacher"))).leaves).toMatchObject([{ id: "ok", reason: "motif privé" }]);
    expect((await view(db, who("prof2", "teacher"))).leaves).toEqual([]);
    expect(await view(db, who("parent", "parent"))).not.toHaveProperty("leaves");
  });

  it("classes sans enseignant : congé toute la journée, indisponibilité seulement à ses heures ; jamais une section en vacances", async () => {
    const TUESDAY = Date.parse("2027-01-12T07:00:00Z");
    const y = { schoolId: "a", schoolYearId: "y" }, course = (id: string, extra: Row) => [`timetableEntries/${id}`, { ...y, scheduleId: "h", dayOfWeek: "tuesday", classId: "c1", subjectId: "s", active: true, ...extra }] as const;
    const { db } = fakeDb({ ...seed(), "users/prof2": { role: "teacher", schoolId: "a", name: "Prof Deux" }, "users/etudes": { role: "study_director", schoolId: "a", name: "Études Fictif", sectionIds: ["Primaire", "Secondaire"] }, "timetables/h": { ...y, status: "PUBLISHED", activePublished: true }, "subjects/s": { ...y, name: "Français" },
      "teachers/t1": { ...y, userId: "prof1" }, "teachers/t2": { ...y, userId: "prof2" }, "classes/c1": { ...y, name: "1ère année primaire", active: true }, "classes/c2": { ...y, name: "1ère Humanités", educationLevel: "Secondaire", active: true },
      "schedulePeriods/p1": { ...y, startTime: "08:00", endTime: "09:00", active: true }, "schedulePeriods/p2": { ...y, startTime: "10:00", endTime: "11:00", active: true },
      ...Object.fromEntries([course("e1", { teacherId: "t1", periodId: "p1" }), course("e2", { teacherId: "t1", periodId: "p2" }), course("e3", { teacherId: "t2", periodId: "p1" })]),
      "teacherAvailabilityRequests/ok": { ...y, teacherId: "t1", userId: "prof1", requestedDate: "2027-01-12", requestType: "TIME_RANGE", startTime: "10:00", endTime: "12:00", recurrence: "SINGLE_DATE", status: "APPROVED" } });
    await call(saveStaffLeave, db, admin, { personId: "prof2", type: "sickness", reason: "", from: "2027-01-11", to: null });
    const seen = () => call(readSchoolLeave, db, who("etudes", "study_director"), { withClasses: true }, TUESDAY) as Promise<Row>;
    expect((await seen()).uncovered).toMatchObject([{ id: "e3", start: "08:00", teacherName: "Prof Deux", reason: "Enseignant en congé" }, { id: "e2", start: "10:00", teacherName: "Prof Un", reason: "Enseignant indisponible" }]);
    await call(saveSchoolPause, db, admin, { name: "Journée pédagogique", ranges: [{ section: "Primaire", from: "2027-01-12", to: "2027-01-12" }] });
    expect((await seen()).uncovered).toEqual([]);
  });

  it("parent : seulement les vacances de la section de son enfant, avec la reprise ; jamais un congé", async () => {
    const { db } = fakeDb(seed());
    await call(saveSchoolPause, db, admin, noel);
    await call(saveSchoolPause, db, admin, { name: "Examens", ranges: [{ section: "Secondaire", from: "2027-02-01", to: "2027-02-03" }] });
    await call(saveStaffLeave, db, admin, sick);
    const seen = await view(db, who("parent", "parent"));
    expect(seen).not.toHaveProperty("leaves");
    expect(seen.pauses).toHaveLength(1);
    expect(seen.pauses[0]).toMatchObject({ name: "Vacances de Noël", ranges: [{ section: "Primaire", from: "2026-12-24", to: "2027-01-04", resume: "2027-01-05" }] });
    expect(JSON.stringify(seen)).not.toContain("Secondaire");
  });

  it("vacances finies un vendredi : reprise le samedi au Secondaire (6 jours), le lundi au Primaire (5 jours)", async () => {
    const five = ["monday", "tuesday", "wednesday", "thursday", "friday"];
    const { db } = fakeDb({ ...seed(), "attendanceSettings/attendance-settings__a__y": { schoolDays: five, sectionSchoolDays: { Secondaire: [...five, "saturday"] } } });
    await call(saveSchoolPause, db, admin, { name: "Congé de février", ranges: ["Primaire", "Secondaire"].map((section) => ({ section, from: "2027-02-08", to: "2027-02-12" })) });
    expect((await view(db, admin)).pauses[0].ranges).toMatchObject([{ section: "Primaire", resume: "2027-02-15" }, { section: "Secondaire", resume: "2027-02-13" }]);
    expect((await view(db, who("parent", "parent"))).pauses[0].ranges).toMatchObject([{ section: "Primaire", resume: "2027-02-15" }]);
  });

  it("jamais une autre école, ni un compte désactivé, ni un rôle emprunté", async () => {
    const { db } = fakeDb(seed());
    const { id } = await call(saveSchoolPause, db, admin, noel);
    for (const caller of [who("adminb", "school_admin", "b"), who("ancien", "secretary"), who("caisse", "school_admin")]) await expect(view(db, caller)).rejects.toMatchObject({ statusCode: 403 });
    await expect(call(saveSchoolPause, db, who("adminb", "school_admin", "b"), { schoolId: "b", name: "x", ranges: [{ section: null, from: "2027-01-10", to: "2027-01-10" }], id, version: 1 })).rejects.toMatchObject({ statusCode: 404 });
  });
});

// 25/12/2026 (Pacifique) : un essai par rôle, refus compris. Le serveur décide seul : ce que l'écran envoie ne change rien.
describe("Chaque rôle, refus compris", () => {
  const LOCKED = ["cashier", "discipline_director", "study_director", "teacher", "pedagogical_advisor", "orientation_advisor", "prefect", "librarian", "parent"];
  const forbidden = ["genou", "sickness", "Maladie", "reason", "\"type\"", "createdBy", "updatedBy"];
  const prepared = async (role: string) => {
    const { db, rows } = fakeDb({ ...seed(), "users/lui": { role, schoolId: "a", name: "Compte Fictif", ...(role === "parent" ? { parentId: "par" } : {}) } });
    const pause = await call(saveSchoolPause, db, admin, { ...noel, ranges: [{ section: null, from: "2027-02-08", to: "2027-02-12" }] });
    const leave = await call(saveStaffLeave, db, admin, { ...sick, from: "2027-02-08", to: "2027-02-12" });
    return { db, rows, pause: pause.id, leave: leave.id, caller: who("lui", role) };
  };

  for (const role of LOCKED) it(`${role} : ni ajouter, ni modifier, ni supprimer ; rien ne change dans la base`, async () => {
    const { db, rows, pause, leave, caller } = await prepared(role), before = JSON.stringify([...rows]);
    for (const [run, body] of [
      [saveSchoolPause, noel], [saveSchoolPause, { ...noel, id: pause, version: 1 }], [deleteSchoolLeave, { kind: "schoolPauses", id: pause, version: 1 }],
      [saveStaffLeave, sick], [saveStaffLeave, { ...sick, id: leave, version: 1 }], [saveStaffLeave, { ...sick, personId: "lui" }], [deleteSchoolLeave, { kind: "staffLeaves", id: leave, version: 1 }],
    ] as const) await expect(call(run, db, caller, { ...body }), JSON.stringify(body)).rejects.toMatchObject({ statusCode: 403 });
    expect(JSON.stringify([...rows])).toBe(before);
    // Une autre école, demandée par l'écran : refusée aussi en lecture.
    await expect(call(readSchoolLeave, db, caller, { schoolId: "b" })).rejects.toMatchObject({ statusCode: 403 });
  });

  for (const role of LOCKED.filter((item) => item !== "teacher" && item !== "parent")) it(`${role} : voit les dates, jamais le type, le motif ni l'auteur`, async () => {
    const { db, caller } = await prepared(role), seen = await view(db, caller);
    expect(seen).toMatchObject({ canEdit: false, leaves: [{ personName: "Caissier Fictif", from: "2027-02-08", to: "2027-02-12" }] });
    expect(seen.pauses).toHaveLength(1);
    for (const secret of forbidden) expect(JSON.stringify(seen), secret).not.toContain(secret);
  });

  for (const role of ["teacher", "parent"]) it(`${role} : le congé d'un autre n'arrive jamais, même avec un identifiant envoyé par l'écran`, async () => {
    const { db, caller } = await prepared(role);
    for (const extra of [{}, { personId: "caisse" }, { userId: "caisse", uid: "caisse" }, { role: "school_admin", withClasses: true }]) {
      const seen = JSON.stringify(await call(readSchoolLeave, db, caller, extra));
      for (const secret of [...forbidden.filter((word) => word !== "reason"), "Caissier", "uncovered", "people"]) expect(seen, secret).not.toContain(secret);
    }
  });

  it("parent de plusieurs enfants : les sections de tous ses enfants, jamais celles d'un autre", async () => {
    const { db } = fakeDb({ ...seed(), "schools/a": { ...seed()["schools/a"], educationLevels: ["Maternelle", "Primaire", "Secondaire"] },
      "students/e2": { schoolId: "a", schoolYearId: "y", parentId: "par", status: "ACTIVE", className: "1ère Maternelle" }, "students/e3": { schoolId: "a", schoolYearId: "y", parentId: "autre", status: "ACTIVE", className: "3e Humanités" } });
    await call(saveSchoolPause, db, admin, { name: "Repos", ranges: ["Maternelle", "Primaire", "Secondaire"].map((section, index) => ({ section, from: `2027-02-0${index + 1}`, to: `2027-02-0${index + 1}` })) });
    const { pauses } = await view(db, who("parent", "parent"));
    expect((pauses[0].ranges as Row[]).map((range) => range.section).sort()).toEqual(["Maternelle", "Primaire"]);
  });

  it("Coordination, Sous-coordination et Super admin : aucun accès ouvert", async () => {
    const { db } = fakeDb({ ...seed(), ...Object.fromEntries(["coordination_admin", "sub_coordination_admin", "super_admin"].map((role) => [`users/${role}`, { role, schoolId: "a", name: role }])) });
    for (const role of ["coordination_admin", "sub_coordination_admin", "super_admin"]) await expect(view(db, who(role, role))).rejects.toMatchObject({ statusCode: 403 });
  });
});
