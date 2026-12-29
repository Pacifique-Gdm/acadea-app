import { deleteApp, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { classLines, loadPresenceContext } from "../../api/_lib/presenceDay.js";
import { executeStudyPeriodMutation } from "../../api/_lib/studyPeriodMutations.js";
import { blocksDocumentPath } from "../../api/_lib/timetableBlocks.js";
import { applyDueTimetableChanges, executeTimetableChange } from "../../api/_lib/timetableChange.js";

// PR 435, question de Pacifique (29/12/2026) : le SERVEUR refuse chaque règle dure du générateur, même si l'écran laissait passer.
// Le dernier essai (élèves, jour passé) reste ROUGE tant que la correction n'est pas décidée : il ne doit jamais être adouci.
const projectId = `demo-timetable-rules-${randomUUID().slice(0, 8)}`;
const app = initializeApp({ projectId }, projectId), db = getFirestore(app);
const scope = { schoolId: "school", schoolYearId: "year" };
const cteb = { uid: "dir", role: "study_director", schoolId: "school" }, primary = { ...cteb, uid: "prim" }, whole = { ...cteb, uid: "whole" };
const names = ["schools", "schoolYears", "users", "teachers", "classes", "subjects", "pedagogicalAssignments", "schedulePeriods", "teacherAvailabilities", "rooms", "attendanceSettings", "timetables", "timetableEntries", "timetablePublicationStates", "timetableBlocks", "notifications", "students", "parents"];
function guard() { if (!process.env.FIRESTORE_EMULATOR_HOST?.match(/^(localhost|127\.0\.0\.1):\d+$/)) throw Error("Émulateur local requis"); }
async function cleanup() { guard(); await Promise.all(names.map(async (name) => { const snapshot = await db.collection(name).get(), batch = db.batch(); snapshot.docs.forEach((doc) => batch.delete(doc.ref)); await batch.commit(); })); }
const entry = (scheduleId: string, classId: string, assignmentId: string, teacherId: string, subjectId: string, periodId: string, extra = {}) => ({ ...scope, scheduleId, teacherId, classId, subjectId, assignmentId, periodId, dayOfWeek: "monday", roomId: null, ...extra });
const assignment = (teacherId: string, classId: string, subjectId: string, extra = {}) => ({ ...scope, teacherId, classId, subjectId, weeklyPeriods: 1, active: true, ...extra });
const period = (id: string, order: number, extra = {}) => ({ ...scope, id, label: `Heure ${order}`, startTime: `0${7 + order}:00`.slice(-5), endTime: `0${8 + order}:00`.slice(-5), order, type: "course", vacation: "morning", dayScope: "weekdays", active: true, createdBy: "dir", createdAt: "n", updatedAt: "n", ...extra });
const timetable = (id: string, sectionId: string) => ({ ...scope, id, version: 1, status: "PUBLISHED", activeDraft: false, activePublished: true, sectionId, updatedAt: "old", publishedBy: "dir" });
const teacher = (fullName: string) => ({ ...scope, status: "active", fullName });
async function write(values: Record<string, object>) { const batch = db.batch(); for (const [path, value] of Object.entries(values)) batch.set(db.doc(path), value, { merge: true }); await batch.commit(); }
beforeAll(guard);
beforeEach(async () => {
  await cleanup();
  await write({
    "schools/school": { status: "active", activeSchoolYearId: "year", timeZone: "Africa/Kinshasa", educationLevels: ["Primaire", "CTEB"] },
    "schoolYears/year": { schoolId: "school", status: "active", endsAt: "2027-07-02" },
    "users/dir": { ...cteb, active: true, sectionIds: ["CTEB"] }, "users/prim": { ...primary, active: true, sectionIds: ["Primaire"] }, "users/whole": { ...whole, active: true, sectionIds: ["Primaire", "CTEB"] },
    // t1 enseigne au CTEB et au Primaire.
    "teachers/t1": teacher("Jean KABEYA"), "teachers/t2": teacher("Alice MBUYI"), "teachers/t3": teacher("Samuel NTUMBA"), "teachers/t4": teacher("Marie ILUNGA"),
    "classes/c7": { ...scope, name: "7ème EB", section: "CTEB", active: true, vacation: "morning" }, "classes/c8": { ...scope, name: "8ème EB", section: "CTEB", active: true, vacation: "morning" }, "classes/p5": { ...scope, name: "5ème Primaire", section: "Primaire", active: true, vacation: "morning" },
    "subjects/math": { ...scope, name: "Mathématiques", active: true }, "subjects/fr": { ...scope, name: "Français", active: true }, "rooms/labo": { ...scope, name: "Labo", active: true },
    "pedagogicalAssignments/a1": assignment("t1", "c7", "math"), "pedagogicalAssignments/a2": assignment("t2", "c7", "fr"), "pedagogicalAssignments/a3": assignment("t1", "c8", "math"), "pedagogicalAssignments/a4": assignment("t3", "c8", "fr"), "pedagogicalAssignments/a5": assignment("t1", "p5", "math"), "pedagogicalAssignments/a6": assignment("t4", "p5", "fr"),
    "schedulePeriods/p1": period("p1", 1), "schedulePeriods/p2": period("p2", 2), "schedulePeriods/p3": period("p3", 3), "schedulePeriods/r": period("r", 4, { type: "recess" }), "schedulePeriods/s1": period("s1", 6, { vacation: "afternoon" }), "schedulePeriods/z": period("z", 5, { active: false }),
    "timetables/pub": timetable("pub", "CTEB"), "timetables/pri": timetable("pri", "Primaire"),
    "timetableEntries/pub-1": entry("pub", "c7", "a1", "t1", "math", "p1"), "timetableEntries/pub-2": entry("pub", "c7", "a2", "t2", "fr", "p2"), "timetableEntries/pub-3": entry("pub", "c8", "a3", "t1", "math", "p2"), "timetableEntries/pub-4": entry("pub", "c8", "a4", "t3", "fr", "p1"),
    "timetableEntries/pri-5": entry("pri", "p5", "a5", "t1", "math", "p3"), "timetableEntries/pri-6": entry("pri", "p5", "a6", "t4", "fr", "p1", { dayOfWeek: "tuesday", roomId: "labo" }),
  });
}, 30000);
afterAll(async () => { await cleanup(); await deleteApp(app); }, 30000);

const NOW = Date.parse("2027-01-06T09:00:00Z"), START = "2027-01-11", MIDNIGHT = Date.parse("2027-01-10T23:00:00Z");
const read = async (path: string) => (await db.doc(path).get()).data()!;
const place = (assignmentId: string, day: string, ...periodIds: string[]) => ({ sessionId: `${assignmentId}__0`, day, periodIds });
const SAME = [place("a1", "monday", "p1"), place("a2", "monday", "p2"), place("a3", "monday", "p2"), place("a4", "monday", "p1")];
const move = (assignmentId: string, day: string, ...periodIds: string[]) => SAME.map((item) => item.sessionId === `${assignmentId}__0` ? place(assignmentId, day, ...periodIds) : item);
const PRIMARY = [place("a5", "monday", "p3"), place("a6", "tuesday", "p1")];
async function publish(baseId: "pub" | "pri", placements: object[], extra: Record<string, unknown> = {}, caller = baseId === "pub" ? cteb : primary) {
  const base = await read(`timetables/${baseId}`);
  return executeTimetableChange({ db, caller, nowMs: NOW, body: { ...scope, action: "timetable-change-publish", requestId: randomUUID(), baseIds: [baseId], effectiveFrom: START, placements, expectedPublishedIds: ["pri", "pub"], expectedUpdatedAt: { [baseId]: base.updatedAt }, sourceFingerprint: "v1-0123456789abcdef", ...extra } }) as Promise<{ changeId: string; version: number }>;
}
const active = async () => (await db.collection("timetables").where("activePublished", "==", true).get()).docs.map((doc) => ({ ...doc.data(), id: doc.id }));
const tick = async (nowMs = MIDNIGHT) => applyDueTimetableChanges({ db, timetables: await active(), nowMs });
/** Enseignants pris deux fois à la même heure dans les horaires en place. */
async function teacherTwice() {
  const ids = new Set((await active()).map((item) => item.id)), seen = new Set<string>(), twice: string[] = [];
  for (const doc of (await db.collection("timetableEntries").get()).docs) { const item = doc.data(), key = `${item.teacherId} ${item.dayOfWeek} ${item.periodId}`; if (!ids.has(item.scheduleId)) continue; if (seen.has(key)) twice.push(key); seen.add(key); }
  return twice;
}

const weekly = (status: string, extra = {}) => ({ "teacherAvailabilities/v": { ...scope, teacherId: "t1", dayOfWeek: "tuesday", status, active: true, ...extra } });
const RULES: [string, string, object[], Record<string, object>?][] = [
  ["enseignant libre", "TEACHER_OVERLAP", [place("a1", "monday", "p2"), place("a2", "monday", "p3"), ...SAME.slice(2)]],
  ["enseignant libre, même dans une autre section", "TEACHER_UNAVAILABLE", move("a1", "monday", "p3")],
  ["classe libre", "CLASS_OVERLAP", move("a2", "monday", "p1")],
  ["salle libre", "ROOM_OVERLAP", SAME, { "pedagogicalAssignments/a1": { preferredRoomId: "labo" }, "pedagogicalAssignments/a4": { preferredRoomId: "labo" } }],
  ["salle libre, même dans une autre section", "ROOM_OVERLAP", move("a1", "tuesday", "p1"), { "pedagogicalAssignments/a1": { preferredRoomId: "labo" } }],
  ["salle active", "INVALID_ROOM", move("a1", "tuesday", "p2"), { "pedagogicalAssignments/a1": { preferredRoomId: "labo" }, "rooms/labo": { active: false } }],
  ["jour de repos", "REST_DAY", move("a1", "tuesday", "p1"), weekly("rest")],
  ["indisponibilité", "TEACHER_UNAVAILABLE", move("a1", "tuesday", "p1"), weekly("unavailable", { startTime: "08:30", endTime: "08:40" })],
  ["disponibilité", "TEACHER_UNAVAILABLE", move("a1", "tuesday", "p3"), weekly("available", { startTime: "08:00", endTime: "09:00" })],
  ["heure réservée", "BLOCKED_HOUR", move("a1", "tuesday", "p1"), { [blocksDocumentPath("school", "year")]: { ...scope, blocks: [{ id: "b", label: "Réunion", days: ["tuesday"], ranges: [{ startTime: "08:00", endTime: "09:00" }] }] } }],
  ["jour sans cours de la classe", "CLASS_VACATION", move("a1", "tuesday", "p1"), { "classes/c7": { dayVacations: { tuesday: "none" } } }],
  ["vacation", "CLASS_VACATION", move("a1", "monday", "s1")],
  ["récréation", "NON_TEACHING_PERIOD", move("a1", "monday", "r")],
  ["période fermée", "NON_TEACHING_PERIOD", move("a1", "monday", "z")],
  ["matière active", "INVALID_ASSIGNMENT", move("a1", "tuesday", "p1"), { "subjects/math": { active: false } }],
  ["nombre d'heures", "WEEKLY_VOLUME_MISMATCH", SAME, { "pedagogicalAssignments/a1": { weeklyPeriods: 2 } }],
  ["deux heures au plus par jour", "DAILY_ASSIGNMENT_LIMIT", [...["p1", "p2", "p3"].map((id, index) => ({ sessionId: `a1__${index}`, day: "tuesday", periodIds: [id] })), ...SAME.slice(1)], { "pedagogicalAssignments/a1": { weeklyPeriods: 3 } }],
  ["cours double ensemble", "DOUBLE_PERIOD_BROKEN", move("a1", "tuesday", "p1", "p3"), { "pedagogicalAssignments/a1": { weeklyPeriods: 2, blockSize: 2 } }],
];

describe("le serveur refuse chaque règle dure, sans rien écrire", () => {
  it.each(RULES)("%s (%s)", async (_rule, code, placements, values = {}) => {
    if (Object.keys(values).length) await write(values);
    const error = await publish("pub", placements).then(() => null, (cause) => cause);
    expect(error).toMatchObject({ status: 409, code: "invalid-timetable" });
    expect(error.report.errors.map((item: { code: string }) => item.code)).toContain(code);
    expect((await db.collection("timetables").get()).size).toBe(2);
  });

  it("enseignant parti : la demande est refusée", async () => {
    await write({ "teachers/t1": { status: "inactive" } });
    await expect(publish("pub", move("a1", "tuesday", "p1"))).rejects.toMatchObject({ status: 409 });
  });

  it("deux personnes en même temps, deux sections, même enseignant et même heure : une seule passe au plus", async () => {
    const results = await Promise.allSettled([publish("pub", move("a1", "tuesday", "p2")), publish("pri", [place("a5", "tuesday", "p2"), PRIMARY[1]])]);
    expect(results.filter((item) => item.status === "fulfilled").length).toBeLessThanOrEqual(1);
    await tick();
    expect(await teacherTwice()).toEqual([]);
  });

  it("deux personnes en même temps sur le même horaire : un seul changement prévu au plus", async () => {
    const results = await Promise.allSettled([publish("pub", move("a1", "tuesday", "p2")), publish("pub", move("a1", "tuesday", "p3"), {}, whole)]);
    expect(results.filter((item) => item.status === "fulfilled").length).toBeLessThanOrEqual(1);
    expect((await db.collection("timetables").where("changeState", "==", "scheduled").get()).size).toBeLessThanOrEqual(1);
  });

  it("un changement déjà prévu dans une autre section compte aussi", async () => {
    await publish("pri", [place("a5", "tuesday", "p2"), PRIMARY[1]]);
    await expect(publish("pub", move("a1", "tuesday", "p2"))).rejects.toMatchObject({ code: "invalid-timetable" });
  });
});

describe("annuler ou reporter un changement prévu", () => {
  /** Le Primaire libère t1 le lundi à la 3e heure ; le CTEB prend cette heure. */
  async function bothPlanned() {
    const freed = [place("a5", "tuesday", "p2"), PRIMARY[1]], { changeId } = await publish("pri", freed);
    await publish("pub", move("a1", "monday", "p3"));
    return { changeId, freed };
  }
  it("annuler un changement prévu ne crée jamais un enseignant pris deux fois avec une autre section", async () => {
    const { changeId } = await bothPlanned();
    // Refuser l'annulation serait aussi une bonne réponse : seul le résultat compte.
    await executeTimetableChange({ db, caller: primary, nowMs: NOW, body: { ...scope, action: "timetable-change-cancel", requestId: randomUUID(), changeId } }).catch(() => undefined);
    await tick();
    expect(await teacherTwice()).toEqual([]);
  });
  it("reporter un changement prévu à plus tard ne crée jamais un enseignant pris deux fois entre les deux dates", async () => {
    const { changeId, freed } = await bothPlanned();
    await publish("pri", freed, { replaceChangeId: changeId, effectiveFrom: "2027-01-18" }).catch(() => undefined);
    await tick();
    expect(await teacherTwice()).toEqual([]);
  });
  const cancel = (changeId: string, caller = primary) => executeTimetableChange({ db, caller, nowMs: NOW, body: { ...scope, action: "timetable-change-cancel", requestId: randomUUID(), changeId } });
  it("le refus dit qui, quand et quelle section, jamais la classe ; rien n'est écrit", async () => {
    const { changeId, freed } = await bothPlanned(), before = await read("timetables/pri");
    const errors = [await cancel(changeId).catch((cause) => cause), await publish("pri", freed, { replaceChangeId: changeId, effectiveFrom: "2027-01-18" }).catch((cause) => cause)];
    for (const error of errors) {
      expect(error).toMatchObject({ status: 409, code: "other-section-depends" });
      expect(error.message).toMatch(/Jean KABEYA aurait deux cours le lundi à 10\u00a0h\u00a000, à cause du changement prévu dans la section CTEB/);
      expect(error.message).not.toMatch(/7ème|Mathématiques/);
    }
    expect(await read("timetables/pri")).toEqual(before);
    expect((await db.collection("timetables").where("changeState", "==", "scheduled").get()).size).toBe(2);
  });
  it("permis quand l'autre section ne compte pas sur ce changement, ou a d'abord annulé le sien", async () => {
    const { changeId } = await bothPlanned(), other = (await read("timetables/pub")).nextChange.changeId;
    await cancel(other, cteb);
    expect(await cancel(changeId)).toMatchObject({ ok: true });
    const again = await publish("pri", [place("a5", "tuesday", "p2"), PRIMARY[1]]);
    await publish("pub", move("a4", "tuesday", "p3"));
    expect(await cancel(again.changeId)).toMatchObject({ ok: true });
    await tick();
    expect(await teacherTwice()).toEqual([]);
  });
  it("reporter reste permis sans autre changement prévu ; remplacer à la même date aussi", async () => {
    const freed = [place("a5", "tuesday", "p2"), PRIMARY[1]], { changeId } = await publish("pri", freed);
    const later = await publish("pri", freed, { replaceChangeId: changeId, effectiveFrom: "2027-01-18" });
    await publish("pub", move("a4", "tuesday", "p3"));
    expect(await publish("pri", [place("a5", "wednesday", "p2"), PRIMARY[1]], { replaceChangeId: later.changeId, effectiveFrom: "2027-01-18" })).toMatchObject({ ok: true });
  });
});

describe("règle souple : la place des heures libres avertit, le serveur publie quand même", () => {
  it("heure libre au milieu alors que l'école a choisi la fin de journée", async () => {
    await write({ [blocksDocumentPath("school", "year")]: { ...scope, blocks: [], freeHourPlacement: { school: "end", sections: {} } } });
    expect(await publish("pub", move("a2", "monday", "p3"))).toMatchObject({ ok: true });
  });
});

describe("manque trouvé, à décider (rouge tant que le code n'est pas corrigé)", () => {
  it("élèves : un jour passé garde ses anciennes heures de cours après un changement d'heure", async () => {
    const school = { id: "school", ...await read("schools/school") };
    // Même lecture que l'écran « Présence des élèves » et que les messages de présence : sans la date du jour jugé.
    const lastWeek = async (nowMs: number) => { const context = await loadPresenceContext({ db, schoolId: "school", school, nowMs } as never); return classLines({ ...context, date: "2027-01-04" } as never).filter((line) => line.schoolClass.id === "c7").map((line) => [line.startMs, line.endMs]); };
    const before = await lastWeek(NOW), p1 = await read("schedulePeriods/p1");
    // Heure utilisée par le CTEB seulement, pour qu'elle puisse changer.
    await write({ "schedulePeriods/p1": { targetPairs: ["c7|monday", "c8|monday"] } });
    await executeStudyPeriodMutation({ db, caller: whole, body: { ...scope, action: "study-period-save", item: { ...p1, targetPairs: ["c7|monday", "c8|monday"], startTime: "08:10" }, expectedUpdatedAt: p1.updatedAt } });
    await publish("pub", move("a1", "tuesday", "p2"));
    await tick();
    expect((await read("schedulePeriods/p1")).startTime).toBe("08:10");
    expect(before).toHaveLength(1);
    expect(await lastWeek(Date.parse("2027-01-12T09:00:00Z"))).toEqual(before);
  });
});
