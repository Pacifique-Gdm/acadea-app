import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { executeStudyPeriodMutation } from "../../api/_lib/studyPeriodMutations.js";
import { applyDueTimetableChanges, executeTimetableChange } from "../../api/_lib/timetableChange.js";
import { parentNotice } from "../../api/_lib/timetableChangeNotices.js";
import { executeTimetableWorkflow } from "../../api/_lib/timetableWorkflow.js";
import { loadPresenceContext } from "../../api/_lib/presenceDay.js";

// F1 (Pacifique, 26/12/2026) : modifier un horaire déjà publié, avec une date de départ. Un essai par réponse de Pacifique.
const projectId = `demo-timetable-change-${randomUUID().slice(0, 8)}`;
const app = initializeApp({ projectId }, projectId), db = getFirestore(app);
const scope = { schoolId: "school", schoolYearId: "year" };
const director = { uid: "dir", role: "study_director", schoolId: "school" }, primary = { ...director, uid: "prim" }, whole = { ...director, uid: "whole" };
const names = ["schools", "schoolYears", "users", "teachers", "classes", "subjects", "pedagogicalAssignments", "schedulePeriods", "teacherAvailabilities", "rooms", "attendanceSettings", "timetables", "timetableEntries", "timetablePublicationStates", "timetableBlocks", "sectionSettingsManagers", "notifications", "students", "parents", "schoolPauses", "staffLeaves"];
function guard() { if (!process.env.FIRESTORE_EMULATOR_HOST?.match(/^(localhost|127\.0\.0\.1):\d+$/)) throw Error("Émulateur local requis"); }
async function cleanup() { guard(); await Promise.all(names.map(async (name) => { const snapshot = await db.collection(name).get(), batch = db.batch(); snapshot.docs.forEach((doc) => batch.delete(doc.ref)); await batch.commit(); })); }
const entry = (classId: string, assignmentId: string, teacherId: string, subjectId: string, periodId: string, scheduleId = "pub") => ({ ...scope, scheduleId, teacherId, classId, subjectId, assignmentId, periodId, dayOfWeek: "monday", roomId: null });
const assignment = (teacherId: string, classId: string, subjectId: string) => ({ ...scope, teacherId, classId, subjectId, weeklyPeriods: 1, active: true });
const period = (id: string, order: number) => ({ ...scope, id, label: `Heure ${order}`, startTime: `0${7 + order}:00`.slice(-5), endTime: `0${8 + order}:00`.slice(-5), order, type: "course", vacation: "morning", dayScope: "weekdays", active: true, createdBy: "dir", createdAt: "n", updatedAt: "n" });
const account = (role: string, extra = {}) => ({ role, schoolId: "school", active: true, status: "active", ...extra });
beforeAll(guard);
beforeEach(async () => {
  await cleanup(); const batch = db.batch();
  for (const [path, value] of Object.entries({
    "schools/school": { status: "active", activeSchoolYearId: "year", timeZone: "Africa/Kinshasa", educationLevels: ["Primaire", "CTEB"] },
    "schoolYears/year": { schoolId: "school", status: "active", endsAt: "2027-07-02" },
    "users/dir": { ...director, active: true, sectionIds: ["CTEB"] }, "users/whole": { ...whole, active: true, sectionIds: ["Primaire", "CTEB"] }, "users/prim": { ...primary, active: true, sectionIds: ["Primaire"] },
    "users/u1": account("teacher"), "users/u2": account("teacher"), "users/u3": account("teacher"),
    "users/pa7": account("parent", { parentId: "par7" }), "users/pa8": account("parent", { parentId: "par8" }),
    // Même identifiant de parent, autre école : ne reçoit jamais rien.
    "users/other": account("parent", { parentId: "par7", schoolId: "other" }),
    "teachers/t1": { ...scope, status: "active", fullName: "Jean KABEYA", userId: "u1" }, "teachers/t2": { ...scope, status: "active", fullName: "Alice MBUYI", userId: "u2" }, "teachers/t3": { ...scope, status: "active", fullName: "Samuel NTUMBA", userId: "u3" },
    "classes/c7": { ...scope, name: "7ème EB", section: "CTEB", active: true, vacation: "morning" }, "classes/c8": { ...scope, name: "8ème EB", section: "CTEB", active: true, vacation: "morning" },
    "subjects/math": { ...scope, name: "Mathématiques", active: true }, "subjects/fr": { ...scope, name: "Français", active: true },
    "pedagogicalAssignments/a1": assignment("t1", "c7", "math"), "pedagogicalAssignments/a2": assignment("t2", "c7", "fr"), "pedagogicalAssignments/a3": assignment("t1", "c8", "math"), "pedagogicalAssignments/a4": assignment("t3", "c8", "fr"),
    "schedulePeriods/p1": period("p1", 1), "schedulePeriods/p2": period("p2", 2), "schedulePeriods/p3": period("p3", 3),
    "timetables/pub": { ...scope, id: "pub", version: 1, status: "PUBLISHED", activeDraft: false, activePublished: true, sectionId: "CTEB", updatedAt: "old", publishedBy: "dir" },
    "timetableEntries/pub-1": entry("c7", "a1", "t1", "math", "p1"), "timetableEntries/pub-2": entry("c7", "a2", "t2", "fr", "p2"), "timetableEntries/pub-3": entry("c8", "a3", "t1", "math", "p2"), "timetableEntries/pub-4": entry("c8", "a4", "t3", "fr", "p1"),
    "students/s7": { ...scope, status: "ACTIVE", nom: "ILUNGA", prenom: "Grâce", classId: "c7", className: "7ème EB" }, "students/s8": { ...scope, status: "ACTIVE", nom: "KALALA", prenom: "Paul", classId: "c8", className: "8ème EB" },
    "parents/par7": { schoolId: "school", status: "active", studentIds: ["s7"] }, "parents/par8": { schoolId: "school", status: "active", studentIds: ["s8"] },
  })) batch.set(db.doc(path), value);
  await batch.commit();
}, 30000);
afterAll(async () => { await cleanup(); await deleteApp(app); }, 30000);

// Mercredi 06/01/2027, 10 h à Kinshasa ; départ le lundi 11/01/2027.
const NOW = Date.parse("2027-01-06T09:00:00Z"), START = "2027-01-11", MIDNIGHT = Date.parse("2027-01-10T23:00:00Z");
const read = async (path: string) => (await db.doc(path).get()).data()!;
const place = (assignmentId: string, periodId: string, day = "monday") => ({ sessionId: `${assignmentId}__0`, day, periodIds: [periodId] });
const same = [place("a1", "p1"), place("a2", "p2"), place("a3", "p2"), place("a4", "p1")];
const moved = [place("a1", "p3"), ...same.slice(1)];
async function publish(placements = moved, extra: Record<string, unknown> = {}, caller = director) {
  const base = await read("timetables/pub");
  return executeTimetableChange({ db, caller, nowMs: NOW, body: { ...scope, action: "timetable-change-publish", requestId: randomUUID(), baseIds: ["pub"], effectiveFrom: START, placements, expectedPublishedIds: ["pub"], expectedUpdatedAt: { pub: base.updatedAt }, sourceFingerprint: "v1-0123456789abcdef", ...extra } });
}
const cancel = (changeId: string, nowMs = NOW) => executeTimetableChange({ db, caller: director, nowMs, body: { ...scope, action: "timetable-change-cancel", requestId: randomUUID(), changeId } });
const active = async () => (await db.collection("timetables").where("activePublished", "==", true).get()).docs.map((doc) => ({ ...doc.data(), id: doc.id }) as Record<string, any>); // eslint-disable-line @typescript-eslint/no-explicit-any
const notices = async () => (await db.collection("notifications").get()).docs.map((doc) => doc.data()).sort((left, right) => left.recipientUserId.localeCompare(right.recipientUserId) || left.event.localeCompare(right.event));
const tick = async (nowMs: number) => applyDueTimetableChanges({ db, timetables: await active(), nowMs });

describe("F1 : modifier un horaire publié, sur Firestore émulé", () => {
  it("réponse 1 : demain au plus tôt ; aujourd'hui, un jour passé et après l'année sont refusés, sans rien écrire", async () => {
    for (const effectiveFrom of ["2027-01-06", "2027-01-05", "2027-07-03", "n'importe quoi"]) await expect(publish(moved, { effectiveFrom })).rejects.toMatchObject({ status: 409, code: "invalid-date" });
    expect((await db.collection("timetables").get()).size).toBe(1);
    await expect(publish(moved, { effectiveFrom: "2027-01-07" })).resolves.toMatchObject({ ok: true, version: 2 });
  });

  it("réponse 2 : un cours sans place ou un conflit empêche de publier", async () => {
    await expect(publish(same.slice(1))).rejects.toMatchObject({ status: 409, code: "invalid-timetable" });
    // t1 pris deux fois à la deuxième heure.
    await expect(publish([place("a1", "p2"), place("a2", "p3"), ...same.slice(2)])).rejects.toMatchObject({ status: 409, code: "invalid-timetable" });
    expect((await db.collection("timetables").get()).size).toBe(1);
    expect(await notices()).toEqual([]);
  });

  it("réponse 3 : un congé d'un seul jour n'empêche pas de publier", async () => {
    await db.doc("staffLeaves/l1").set({ schoolId: "school", personId: "u1", kind: "leave", from: START, to: START, status: "active" });
    await expect(publish()).resolves.toMatchObject({ ok: true });
  });

  it("réponses 4 et 5 : seuls l'enseignant et les parents touchés reçoivent un message, sans nom d'enseignant, avec le texte de la sonnerie", async () => {
    await expect(publish()).resolves.toMatchObject({ notices: { teachers: 1, parents: 1 } });
    const sent = await notices();
    expect(sent.map((item) => [item.recipientUserId, item.audience, item.type, item.event])).toEqual([["pa7", "parent", "timetable_change", "timetable_changed"], ["u1", "teacher", "timetable_change", "timetable_changed"]]);
    const [parent, teacher] = sent;
    expect(JSON.stringify(parent)).not.toMatch(/KABEYA|MBUYI|NTUMBA/);
    expect(parent.body).toContain("Grâce ILUNGA");
    expect(parent.body).toContain("lundi 11/01/2027");
    expect(`${parent.pushTitle} ${parent.pushBody}`).not.toMatch(/ILUNGA|7ème/);
    expect(teacher.timetableChange.blocks[0].items).toHaveLength(1);
    expect(teacher.pushTitle).toBe("Votre horaire change");
    expect((await active())[0].nextChange.noticesPending).toBe(false);
    // Un nouvel envoi n'écrit pas de deuxième message.
    await db.doc("timetables/pub").update({ "nextChange.noticesPending": true });
    await tick(NOW);
    expect(await notices()).toHaveLength(2);
  });

  // Pacifique, 31/12/2026 : 5 cours changés ou moins = détail ; plus de 5 = message court, le détail se lit dans Acadéa.
  const SHORT = "Un nouvel horaire commence le lundi 11/01/2027. Ouvrez Acadéa pour le voir.";
  const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday"];
  async function publishMany(count: number) {
    const before = [...DAYS.map((day) => [day, "p1"]), ["tuesday", "p2"]].slice(0, count), after = [...DAYS.map((day) => [day, "p3"]), ["tuesday", "p4"]].slice(0, count);
    const batch = db.batch();
    batch.set(db.doc("schedulePeriods/p4"), period("p4", 4)); batch.update(db.doc("pedagogicalAssignments/a1"), { weeklyPeriods: count });
    before.slice(1).forEach(([day, periodId], index) => batch.set(db.doc(`timetableEntries/pub-1-${index}`), { ...entry("c7", "a1", "t1", "math", periodId), dayOfWeek: day }));
    await batch.commit();
    return publish([...after.map(([day, periodId], index) => ({ sessionId: `a1__${index}`, day, periodIds: [periodId] })), ...same.slice(1)]);
  }
  const coursesOf = (item: Record<string, any>) => item.timetableChange.blocks.flatMap((block: { items: unknown[] }) => block.items); // eslint-disable-line @typescript-eslint/no-explicit-any
  it.each([5, 6])("message : %i cours changés, enseignant et parent, une seule fois même si l'envoi est relancé", async (count) => {
    await expect(publishMany(count)).resolves.toMatchObject({ notices: { teachers: 1, parents: 1 } });
    const sent = await notices(), [parent, teacher] = sent;
    expect(sent.map((item) => item.recipientUserId)).toEqual(["pa7", "u1"]);
    for (const item of sent) {
      expect(coursesOf(item)).toHaveLength(count);
      if (count > 5) { expect(item.body).toBe(SHORT); expect(item.pushBody).toBe(SHORT); }
      else { expect(item.body).toContain("Avant : "); expect(item.body).toContain("Après : "); expect(item.pushBody).not.toBe(SHORT); }
      expect(`${item.pushTitle} ${item.pushBody}`).not.toMatch(/ILUNGA|Grâce|7ème|KABEYA/);
    }
    expect(JSON.stringify(parent)).not.toMatch(/KABEYA|MBUYI|NTUMBA/);
    expect(parent.timetableChange.blocks[0].intro).toContain("Grâce ILUNGA");
    expect(teacher.timetableChange.blocks[0].intro).toContain(`${count} de vos cours changent`);
    // Envoi relancé : rien en double ; un message perdu est écrit seul.
    const again = async () => { await db.doc("timetables/pub").update({ "nextChange.noticesPending": true }); await tick(NOW); };
    await again(); expect(await notices()).toEqual(sent);
    await db.doc(`notifications/${parent.id}`).delete();
    await again(); expect((await notices()).map((item) => [item.id, item.body])).toEqual(sent.map((item) => [item.id, item.body]));
  });
  it("message d'un parent : les cours de tous ses enfants comptent ensemble, deux enfants de la même classe une seule fois", () => {
    const changes = (count: number) => DAYS.slice(0, count).map((day) => ({ subjectId: "math", before: { day, startTime: "08:00", endTime: "09:00" }, after: null }));
    const child = (name: string, className: string, count: number) => ({ name, className, changes: changes(count) });
    const body = (children: unknown[]) => parentNotice({ children, effectiveFrom: START, subjects: new Map() } as never)!.body;
    expect(body([child("Grâce", "7ème CTEB", 3), child("Paul", "8ème CTEB", 3)])).toBe(SHORT);
    expect(body([child("Grâce", "7ème CTEB", 5), child("Paul", "7ème CTEB", 5)])).toContain("Avant : ");
  });

  it("l'ancien horaire reste le vrai jusqu'à la veille ; à minuit, heure de l'école, le nouveau le remplace une seule fois", async () => {
    const { version } = await publish() as { version: number };
    expect((await active()).map((item) => item.id)).toEqual(["pub"]);
    await tick(MIDNIGHT - 1000);
    expect((await active()).map((item) => item.id)).toEqual(["pub"]);
    const [first, second] = await Promise.all([tick(MIDNIGHT), tick(MIDNIGHT)]);
    expect(first.map((item: { version: number }) => item.version)).toEqual([version]);
    expect(second.map((item: { version: number }) => item.version)).toEqual([version]);
    expect(await active()).toEqual([expect.objectContaining({ version, changeState: "applied", status: "PUBLISHED" })]);
    // Rien n'est effacé : l'ancienne version et ses cours restent.
    expect(await read("timetables/pub")).toMatchObject({ status: "PUBLISHED", activePublished: false, nextChange: null });
    expect((await db.collection("timetableEntries").where("scheduleId", "==", "pub").get()).size).toBe(4);
  });

  it("une nouvelle heure de période s'applique le jour du départ, pas à la publication", async () => {
    const p1 = await read("schedulePeriods/p1");
    await executeStudyPeriodMutation({ db, caller: whole, body: { ...scope, action: "study-period-save", item: { ...p1, startTime: "08:10" }, expectedUpdatedAt: p1.updatedAt } });
    await publish();
    expect(await read("schedulePeriods/p1")).toMatchObject({ startTime: "08:00", nextHours: { startTime: "08:10" } });
    // Pendant l'attente, l'heure ne change plus : les familles sont prévenues.
    const waiting = await read("schedulePeriods/p1");
    await expect(executeStudyPeriodMutation({ db, caller: whole, body: { ...scope, action: "study-period-save", item: { ...p1, startTime: "08:20" }, expectedUpdatedAt: waiting.updatedAt } })).rejects.toMatchObject({ code: "change-planned" });
    await tick(MIDNIGHT);
    expect(await read("schedulePeriods/p1")).toMatchObject({ startTime: "08:10", publishedHours: { pub: { startTime: "08:00", endTime: "09:00" } } });
    expect((await read("schedulePeriods/p1")).nextHours).toBeUndefined();
  });

  it("réponse 6 : une présence passée relit l'ancien horaire et ses heures ; aujourd'hui, le nouveau", async () => {
    const p1 = await read("schedulePeriods/p1");
    await executeStudyPeriodMutation({ db, caller: whole, body: { ...scope, action: "study-period-save", item: { ...p1, startTime: "08:10" }, expectedUpdatedAt: p1.updatedAt } });
    await publish(); await tick(MIDNIGHT);
    const school = { id: "school", ...await read("schools/school") };
    const on = async (date: string) => { const context = await loadPresenceContext({ db, schoolId: "school", school, staff: true, nowMs: Date.parse("2027-01-12T09:00:00Z"), date }) as unknown as { entries: { assignmentId: string; periodId: string }[]; periods: { id: string; startTime: string }[] };
      return [context.entries.find((item) => item.assignmentId === "a1")!.periodId, context.periods.find((item) => item.id === "p1")!.startTime]; };
    expect(await on("2027-01-04")).toEqual(["p1", "08:00"]);
    expect(await on(START)).toEqual(["p3", "08:10"]);
  });

  it("annuler : l'horaire reste, les personnes prévenues reçoivent un message, et la version annulée ne sert plus", async () => {
    const { changeId } = await publish() as { changeId: string };
    await cancel(changeId);
    const sent = (await notices()).filter((item) => item.event === "timetable_change_cancelled");
    expect(sent.map((item) => item.recipientUserId)).toEqual(["pa7", "u1"]);
    expect(sent[0].body).toContain("11/01/2027 est annulé");
    await tick(MIDNIGHT + 1000);
    expect((await active()).map((item) => item.id)).toEqual(["pub"]);
    await expect(cancel(changeId)).resolves.toMatchObject({ replayed: true });
    // Une version annulée ne se publie jamais par l'ancien chemin.
    const planned = (await db.collection("timetables").where("changeId", "==", changeId).get()).docs[0];
    await expect(executeTimetableWorkflow({ db, caller: director, body: { ...scope, action: "timetable-validate", scheduleId: planned.id, expectedUpdatedAt: planned.data().updatedAt, requestId: "x" } })).rejects.toMatchObject({ status: 409 });
  });

  it("après le départ, l'annulation est refusée ; l'ancienne version se reprend avec une nouvelle date", async () => {
    const { changeId } = await publish() as { changeId: string };
    await tick(MIDNIGHT);
    await expect(cancel(changeId, MIDNIGHT + 1000)).rejects.toMatchObject({ code: "change-started" });
    const [now] = await active();
    const result = await executeTimetableChange({ db, caller: director, nowMs: MIDNIGHT + 1000, body: { ...scope, action: "timetable-change-publish", requestId: "retour", baseIds: [now.id], effectiveFrom: "2027-01-18", placements: same, restoreIds: ["pub"], expectedPublishedIds: [now.id], expectedUpdatedAt: { [now.id]: now.updatedAt }, sourceFingerprint: "v1-0123456789abcdef" } }) as { version: number };
    expect(result.version).toBe(3);
    await tick(Date.parse("2027-01-17T23:00:00Z"));
    expect(await active()).toEqual([expect.objectContaining({ version: 3, restoredFrom: ["pub"] })]);
  });

  it("un seul changement prévu : le second demande une confirmation, puis remplace le premier", async () => {
    const { changeId } = await publish() as { changeId: string };
    await expect(publish([place("a1", "p1"), place("a2", "p3"), ...same.slice(2)])).rejects.toMatchObject({ code: "change-planned" });
    await publish([place("a1", "p1"), place("a2", "p3"), ...same.slice(2)], { replaceChangeId: changeId });
    const sent = await notices();
    // u1 n'est plus touché : annulation. Le parent reçoit le nouveau message, sans annulation en plus.
    expect(sent.filter((item) => item.recipientUserId === "u1").map((item) => item.event)).toEqual(["timetable_change_cancelled", "timetable_changed"]);
    expect(sent.filter((item) => item.recipientUserId === "pa7").map((item) => item.event)).toEqual(["timetable_changed", "timetable_changed"]);
    expect(sent.filter((item) => item.recipientUserId === "u2")).toHaveLength(1);
    await tick(MIDNIGHT);
    expect(await active()).toEqual([expect.objectContaining({ version: 3 })]);
  });

  it("une réponse perdue puis redemandée ne publie pas deux fois ; un horaire changé entre-temps est refusé", async () => {
    await publish(moved, { requestId: "r1" });
    await expect(publish(moved, { requestId: "r1" })).resolves.toMatchObject({ replayed: true });
    expect((await db.collection("timetables").get()).size).toBe(2);
    await expect(publish(moved, { expectedUpdatedAt: { pub: "old" } })).rejects.toMatchObject({ code: "schedule-conflict", modifiedBy: "dir" });
  });

  it("droits : ni une autre section, ni une autre école, ni un autre rôle", async () => {
    await expect(publish(moved, {}, primary)).rejects.toMatchObject({ status: 403 });
    await expect(publish(moved, {}, { ...director, schoolId: "other" })).rejects.toMatchObject({ status: 403 });
    await expect(publish(moved, {}, { ...director, role: "teacher" })).rejects.toMatchObject({ status: 403 });
    expect((await db.collection("timetables").get()).size).toBe(1);
  });
});

// Nouvel écran Horaires (Pacifique, 31/12/2026) : un horaire préparé et validé se publie à une date, par la même route.
// L'ancien reste valable jusqu'à la veille, et on y revient facilement.
describe("publier à une date un horaire préparé, sur Firestore émulé", () => {
  const PREPARED = [place("a1", "p3"), place("a2", "p1"), place("a3", "p2"), place("a4", "p1")];
  const prepare = async (id: string, extra: Record<string, unknown> = {}, rowsOf = [entry("c7", "a1", "t1", "math", "p3", id), entry("c7", "a2", "t2", "fr", "p1", id), entry("c8", "a3", "t1", "math", "p2", id), entry("c8", "a4", "t3", "fr", "p1", id)]) => {
    const batch = db.batch();
    batch.set(db.doc(`timetables/${id}`), { ...scope, id, version: 5, status: "VALID", activeDraft: false, activePublished: false, sectionId: "CTEB", updatedAt: "old", validatedBy: "dir", ...extra });
    rowsOf.forEach((row, index) => batch.set(db.doc(`timetableEntries/${id}-${index}`), row));
    await batch.commit();
  };
  /** Le vrai « Valider » du serveur : c'est lui qui écrit l'empreinte des données. */
  const validate = async (id: string, extra: Record<string, unknown> = {}) => executeTimetableWorkflow({ db, caller: director, body: { ...scope, action: "timetable-validate", scheduleId: id, expectedUpdatedAt: (await read(`timetables/${id}`)).updatedAt, requestId: randomUUID(), ...extra } });
  const prepareValid = async (id: string, extra: Record<string, unknown> = {}) => { await prepare(id, { status: "DRAFT", activeDraft: true, ...extra }); await validate(id); };
  const publishPrepared = (extra: Record<string, unknown> = {}, caller = director) => publish(PREPARED, { restoreIds: ["prep"], ...extra }, caller);
  const periodsOf = async (scheduleId: string) => Object.fromEntries((await db.collection("timetableEntries").where("scheduleId", "==", scheduleId).get()).docs.map((doc) => [doc.data().assignmentId, doc.data().periodId]));

  it("l'ancien reste valable jusqu'à la veille, le préparé commence à minuit, et rien n'est effacé", async () => {
    await prepareValid("prep");
    const before = await read("timetables/prep");
    const { version } = await publishPrepared() as { version: number };
    expect(version).toBe(6);
    await tick(MIDNIGHT - 1000);
    expect((await active()).map((item) => item.id)).toEqual(["pub"]);
    await tick(MIDNIGHT);
    const [now] = await active();
    expect(await active()).toHaveLength(1);
    expect(now).toMatchObject({ version, status: "PUBLISHED", changeState: "applied", restoredFrom: ["prep"], replaces: ["pub"], sectionId: "CTEB" });
    expect(await periodsOf(now.id)).toEqual({ a1: "p3", a2: "p1", a3: "p2", a4: "p1" });
    // L'horaire préparé et l'ancien horaire gardent leurs cours et leur statut.
    expect(await read("timetables/prep")).toEqual(before);
    expect(await read("timetables/pub")).toMatchObject({ status: "PUBLISHED", activePublished: false });
    expect(await periodsOf("pub")).toEqual({ a1: "p1", a2: "p2", a3: "p2", a4: "p1" });
  });

  it("annuler avant la date : l'ancien reste, et le même horaire préparé peut être publié à une autre date", async () => {
    await prepareValid("prep");
    const { changeId } = await publishPrepared() as { changeId: string };
    await cancel(changeId, MIDNIGHT - 1000);
    await tick(MIDNIGHT + 1000);
    expect((await active()).map((item) => item.id)).toEqual(["pub"]);
    await expect(publishPrepared({ effectiveFrom: "2027-01-18" })).resolves.toMatchObject({ ok: true, version: 7 });
  });

  it("revenir à l'ancien horaire après la date, avec une nouvelle date et sans rien perdre", async () => {
    await prepareValid("prep");
    const { changeId } = await publishPrepared() as { changeId: string };
    await tick(MIDNIGHT);
    await expect(cancel(changeId, MIDNIGHT + 1000)).rejects.toMatchObject({ status: 409, code: "change-started" });
    const [now] = await active(), after = MIDNIGHT + 3_600_000;
    const back = (effectiveFrom: string) => executeTimetableChange({ db, caller: director, nowMs: after, body: { ...scope, action: "timetable-change-publish", requestId: randomUUID(), baseIds: [now.id], effectiveFrom, placements: same, expectedPublishedIds: [now.id], expectedUpdatedAt: { [now.id]: now.updatedAt }, sourceFingerprint: "v1-0123456789abcdef", restoreIds: ["pub"] } });
    await expect(back("2027-01-11")).rejects.toMatchObject({ code: "invalid-date" });
    await back("2027-01-18");
    await tick(Date.parse("2027-01-17T22:59:59Z"));
    expect((await active()).map((item) => item.id)).toEqual([now.id]);
    await tick(Date.parse("2027-01-17T23:00:00Z"));
    expect(await periodsOf((await active())[0].id)).toEqual({ a1: "p1", a2: "p2", a3: "p2", a4: "p1" });
  });

  it("aujourd'hui, un jour passé, un conflit, un cours sans place : refusé, sans rien écrire", async () => {
    await prepareValid("prep");
    for (const effectiveFrom of ["2027-01-06", "2027-01-05"]) await expect(publishPrepared({ effectiveFrom })).rejects.toMatchObject({ status: 409, code: "invalid-date" });
    await expect(publish([place("a1", "p2"), ...PREPARED.slice(1)], { restoreIds: ["prep"] })).rejects.toMatchObject({ status: 409, code: "invalid-timetable" });
    await expect(publish(PREPARED.slice(1).concat([{ ...place("a1", "p9") }]), { restoreIds: ["prep"] })).rejects.toMatchObject({ status: 409 });
    expect((await db.collection("timetables").get()).size).toBe(2);
    expect((await read("timetables/pub")).nextChange).toBeUndefined();
    expect(await notices()).toEqual([]);
  });

  it("droits : autre section, autre école, autre rôle et horaire d'une école voisine refusés", async () => {
    await prepareValid("prep");
    await expect(publishPrepared({}, primary)).rejects.toMatchObject({ status: 403 });
    await expect(publishPrepared({}, { ...director, schoolId: "other" })).rejects.toMatchObject({ status: 403 });
    for (const role of ["school_admin", "teacher", "secretary", "parent", "super_admin"]) await expect(publishPrepared({}, { ...director, role })).rejects.toMatchObject({ status: 403 });
    await prepare("voisin", { schoolId: "other" });
    await expect(publishPrepared({ restoreIds: ["voisin"] })).rejects.toMatchObject({ status: 409, code: "failed-precondition" });
    await prepare("primaire", { sectionId: "Primaire" });
    await expect(publishPrepared({ restoreIds: ["primaire"] })).rejects.toMatchObject({ status: 409, code: "failed-precondition" });
    expect((await active()).map((item) => [item.id, item.nextChange])).toEqual([["pub", undefined]]);
  });

  it("un brouillon non validé, ou un changement annulé, ne se programme jamais ; une fois validé, oui", async () => {
    for (const extra of [{ status: "DRAFT", activeDraft: true }, { status: "DRAFT", changeState: "cancelled" }]) {
      await prepare("prep", extra);
      await expect(publishPrepared()).rejects.toMatchObject({ status: 409, code: "not-validated", message: expect.stringContaining("pas encore validé") });
    }
    expect((await db.collection("timetables").get()).size).toBe(2);
    expect((await read("timetables/pub")).nextChange).toBeUndefined();
    expect(await notices()).toEqual([]);
    await prepareValid("prep");
    await expect(publishPrepared()).resolves.toMatchObject({ ok: true });
  });

  it.each([
    ["une période déplacée", "schedulePeriods/p3", { endTime: "10:15" }],
    ["une attribution", "pedagogicalAssignments/a2", { weeklyPeriods: 2 }],
    ["un enseignant devenu indisponible", "teacherAvailabilities/new", { ...scope, teacherId: "t2", dayOfWeek: "tuesday", status: "rest", active: true }],
    ["un cours de l'horaire préparé", "timetableEntries/prep-0", { dayOfWeek: "tuesday" }],
  ])("données changées après « Valider » (%s) : refusé sans rien écrire", async (_nom, path, patch) => {
    await prepareValid("prep");
    await db.doc(path).set(patch, { merge: true });
    const before = await Promise.all(["timetables", "timetableEntries", "timetablePublicationStates"].map(async (name) => (await db.collection(name).get()).docs.map((doc) => [doc.id, doc.data()])));
    await expect(publishPrepared()).rejects.toMatchObject({ status: 409, code: "stale-timetable", message: "Des données ont changé depuis la vérification. Vérifiez et validez à nouveau cet horaire, puis publiez-le." });
    expect(await Promise.all(["timetables", "timetableEntries", "timetablePublicationStates"].map(async (name) => (await db.collection(name).get()).docs.map((doc) => [doc.id, doc.data()])))).toEqual(before);
    expect(await notices()).toEqual([]);
  });

  it("valider, changer une donnée, publier : refusé ; valider à nouveau : accepté, sans régénérer", async () => {
    await prepareValid("prep");
    await db.doc("schedulePeriods/p3").update({ endTime: "10:15" });
    await expect(publishPrepared()).rejects.toMatchObject({ code: "stale-timetable" });
    // Sans demande explicite, « Valider » refuse toujours un horaire déjà validé, comme avant.
    await expect(validate("prep")).rejects.toMatchObject({ status: 409, code: "schedule-conflict" });
    await expect(validate("prep", { again: true, sourceFingerprint: "autre" })).rejects.toMatchObject({ status: 400 });
    await validate("prep", { again: true, sourceFingerprint: "v1-00000000000000aa" });
    expect(await read("timetables/prep")).toMatchObject({ status: "VALID", activePublished: false, activeDraft: false, validationFingerprint: "v1-00000000000000aa" });
    expect((await active()).map((item) => item.id)).toEqual(["pub"]);
    await expect(publishPrepared()).resolves.toMatchObject({ ok: true, version: 6 });
  });

  it("valider à nouveau refait tous les contrôles : un conflit est refusé, un brouillon et un compte sans droit aussi", async () => {
    await prepareValid("prep");
    await db.doc("timetableEntries/prep-0").update({ periodId: "p2" });
    await expect(validate("prep", { again: true })).rejects.toMatchObject({ status: 409, code: "invalid-timetable" });
    await expect(executeTimetableWorkflow({ db, caller: primary, body: { ...scope, action: "timetable-validate", again: true, scheduleId: "prep", expectedUpdatedAt: (await read("timetables/prep")).updatedAt, requestId: "x" } })).rejects.toMatchObject({ status: 403 });
    await prepare("draft", { status: "DRAFT", activeDraft: true });
    await expect(validate("draft", { again: true })).rejects.toMatchObject({ status: 409, code: "schedule-conflict" });
  });

  it("ancienne validation sans empreinte : jamais programmée telle quelle", async () => {
    await prepare("prep");
    await expect(publishPrepared()).rejects.toMatchObject({ status: 409, code: "stale-timetable" });
  });

  it("toute l'école vers une section, ou l'inverse : refusé avec un message", async () => {
    await db.doc("timetables/ecole").set({ ...scope, id: "ecole", version: 5, status: "VALID", activeDraft: false, activePublished: false, updatedAt: "old" });
    await expect(publishPrepared({ restoreIds: ["ecole"] })).rejects.toMatchObject({ status: 409, code: "failed-precondition" });
  });

  it("CTEB + Secondaire : les deux documents préparés commencent ensemble", async () => {
    const batch = db.batch(), pair = { sectionGroup: "CTEB+Secondaire" };
    batch.update(db.doc("schools/school"), { educationLevels: ["Primaire", "CTEB", "Secondaire"] });
    batch.update(db.doc("users/dir"), { sectionIds: ["CTEB", "Secondaire"] });
    batch.set(db.doc("classes/h1"), { ...scope, name: "1ère Humanité", section: "Secondaire", active: true, vacation: "morning" });
    batch.set(db.doc("pedagogicalAssignments/b1"), assignment("t2", "h1", "fr"));
    batch.update(db.doc("timetables/pub"), pair);
    batch.set(db.doc("timetables/pub-s"), { ...scope, id: "pub-s", version: 1, status: "PUBLISHED", activeDraft: false, activePublished: true, sectionId: "Secondaire", ...pair, updatedAt: "old", publishedBy: "dir" });
    batch.set(db.doc("timetableEntries/pub-s-1"), entry("h1", "b1", "t2", "fr", "p3", "pub-s"));
    await batch.commit();
    await prepare("prep", { ...pair, status: "DRAFT", activeDraft: true });
    await prepare("prep-s", { sectionId: "Secondaire", ...pair, status: "DRAFT", activeDraft: true }, [entry("h1", "b1", "t2", "fr", "p2", "prep-s")]);
    await validate("prep");
    await publishPrepared({ baseIds: ["pub", "pub-s"], restoreIds: ["prep", "prep-s"], expectedPublishedIds: ["pub", "pub-s"], expectedUpdatedAt: { pub: "old", "pub-s": "old" }, placements: [...PREPARED, place("b1", "p2")] });
    expect((await active()).map((item) => item.id).sort()).toEqual(["pub", "pub-s"]);
    await tick(MIDNIGHT);
    const now = await active();
    expect(now.map((item) => [item.sectionId, item.version, item.sectionGroup]).sort()).toEqual([["CTEB", 6, "CTEB+Secondaire"], ["Secondaire", 6, "CTEB+Secondaire"]]);
    expect(await periodsOf(now.find((item) => item.sectionId === "Secondaire")!.id)).toEqual({ b1: "p2" });
  });
});

// Point 8 de Pacifique (31/12/2026) : les horaires déjà publiés avant ce lot n'ont aucun des nouveaux champs. Rien ne les change.
describe("horaires publiés avant ce lot, sur Firestore émulé", () => {
  const legacy = { version: 3, status: "PUBLISHED", activeDraft: false, activePublished: true, createdBy: "dir", createdAt: "2026-09-01T08:00:00.000Z", updatedAt: "2026-09-01T08:00:00.000Z", publishedBy: "dir", publishedAt: "2026-09-01T08:00:00.000Z" };
  const everything = async () => Object.fromEntries(await Promise.all(names.map(async (name) => [name, (await db.collection(name).get()).docs.map((doc) => [doc.id, doc.updateTime.toMillis(), doc.data()])] as const)));
  it.each([
    ["toute l'école", [{}]],
    ["une section", [{ sectionId: "CTEB" }]],
    ["CTEB + Secondaire", [{ sectionId: "CTEB", sectionGroup: "CTEB+Secondaire" }, { sectionId: "Secondaire", sectionGroup: "CTEB+Secondaire" }]],
  ] as [string, Record<string, string>[]][])("%s : le programme de 10 minutes n'écrit rien ; mêmes cours, même version, aujourd'hui et plus tard", async (_nom, parts) => {
    await db.doc("timetables/pub").delete();
    for (const [index, part] of parts.entries()) await db.doc(`timetables/ancien-${index}`).set({ ...scope, id: `ancien-${index}`, ...legacy, ...part });
    for (const id of ["pub-1", "pub-2", "pub-3", "pub-4"]) await db.doc(`timetableEntries/${id}`).update({ scheduleId: "ancien-0" });
    const before = await everything();
    for (const nowMs of [NOW, MIDNIGHT, MIDNIGHT + 86_400_000, Date.parse("2027-06-30T09:00:00Z")]) expect((await tick(nowMs)).map((item: { id: string; version: number }) => [item.id, item.version])).toEqual(parts.map((_part, index) => [`ancien-${index}`, 3]));
    expect(await everything()).toEqual(before);
    expect(await notices()).toEqual([]);
  });
});
