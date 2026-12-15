import { describe, expect, it } from "vitest";
import { deleteClassVisit, listClassVisits, listTeacherVisits, markTeacherVisitRead, saveClassVisit, saveTeacherVisitReply, visitDeletionAuditDetails } from "./advisors.js";
import { deleteOrientationNote, listOrientationNotes, noteDeletionAuditDetails } from "./orientationAdvisor.js";

// 15/12/2026 : fiches de visite envoyées à l'enseignant, sa réponse, suppression notée dans l'Historique.
// Décisions de Pacifique (14/12, 23 h 10) : l'enseignant voit SEULEMENT ses fiches envoyées ; Conseiller, Direction des
// études (ses sections) et Administrateur ; jamais élèves ni parents ; suppression par l'auteur ET l'Administrateur.

function fakeDb(initial: Record<string, Record<string, unknown>>) {
  const store = new Map<string, Record<string, unknown>>(Object.entries(initial));
  let counter = 0;
  const docRef = (path: string) => ({
    id: path.split("/").pop()!,
    path,
    get: async () => ({ exists: store.has(path), id: path.split("/").pop()!, data: () => store.get(path) }),
    set: async (value: Record<string, unknown>) => { store.set(path, value); },
  });
  const query = (name: string, filters: Array<[string, unknown]> = []) => ({
    where: (field: string, _op: string, value: unknown) => query(name, [...filters, [field, value]]),
    get: async () => ({
      docs: [...store.entries()]
        .filter(([path]) => path.startsWith(`${name}/`) && path.split("/").length === 2)
        .filter(([, data]) => filters.every(([field, value]) => data[field] === value))
        .map(([path, data]) => ({ id: path.split("/")[1], data: () => data })),
    }),
    doc: (id?: string) => docRef(`${name}/${id ?? `auto${++counter}`}`),
  });
  return {
    store,
    doc: docRef,
    collection: (name: string) => query(name),
    runTransaction: async (work: (transaction: unknown) => Promise<unknown>) => work({
      get: (ref: ReturnType<typeof docRef>) => ref.get(),
      set: (ref: ReturnType<typeof docRef>, value: Record<string, unknown>) => { store.set(ref.path, value); },
      create: (ref: ReturnType<typeof docRef>, value: Record<string, unknown>) => { store.set(ref.path, value); },
      delete: (ref: ReturnType<typeof docRef>) => { store.delete(ref.path); },
    }),
  };
}

const school = { status: "active", schoolType: "Mixte", educationLevels: ["Primaire", "Secondaire"] };
const base = () => ({
  "schools/s1": school,
  "schools/s2": school,
  "schoolYears/y1": { schoolId: "s1", status: "active" },
  "schoolYears/yOld": { schoolId: "s1", status: "archived" },
  "schoolYears/y2": { schoolId: "s2", status: "active" },
  "users/adv": { role: "pedagogical_advisor", schoolId: "s1", name: "Mme Mbuyi", sectionIds: ["Primaire"] },
  "users/advB": { role: "pedagogical_advisor", schoolId: "s1", name: "Autre conseiller", sectionIds: ["Primaire"] },
  "users/ori": { role: "orientation_advisor", schoolId: "s1", name: "M. Tshala", sectionIds: ["Primaire"] },
  "users/oriB": { role: "orientation_advisor", schoolId: "s1", name: "Autre orientation", sectionIds: ["Primaire"] },
  "users/dirP": { role: "study_director", schoolId: "s1", sectionIds: ["Primaire"] },
  "users/dirS": { role: "study_director", schoolId: "s1", sectionIds: ["Secondaire"] },
  "users/adm": { role: "school_admin", schoolId: "s1", name: "Administrateur" },
  "users/admOther": { role: "school_admin", schoolId: "s2", name: "Admin autre école" },
  "users/tchU1": { role: "teacher", schoolId: "s1", name: "M. Kabongo" },
  "users/tchU2": { role: "teacher", schoolId: "s1", name: "M. Lukusa" },
  "users/tchOther": { role: "teacher", schoolId: "s2", name: "Enseignant autre école" },
  "users/par": { role: "parent", schoolId: "s1" },
  "users/stu": { role: "student", schoolId: "s1" },
  "classes/cP": { schoolId: "s1", schoolYearId: "y1", name: "3ème Primaire", section: "Primaire" },
  "teachers/t1": { schoolId: "s1", schoolYearId: "y1", userId: "tchU1", sectionIds: ["Primaire"] },
  "teachers/t2": { schoolId: "s1", schoolYearId: "y1", userId: "tchU2", sectionIds: ["Primaire"] },
  "teachers/tSansCompte": { schoolId: "s1", schoolYearId: "y1", fullName: "Sans compte", sectionIds: ["Primaire"] },
  "subjects/m": { schoolId: "s1", schoolYearId: "y1", name: "Mathématiques" },
  "students/e1": { schoolId: "s1", schoolYearId: "y1", fullName: "BANZA Aline", className: "3ème Primaire", section: "Primaire" },
});
const caller = (uid: string, role: string, schoolId = "s1") => ({ uid, role, schoolId });
const scope = { schoolId: "s1", schoolYearId: "y1" };
const visit = { classId: "cP", teacherId: "t1", subjectId: "m", visitDate: "2026-12-10", strengths: "Leçon bien préparée.", improvements: "Tableau trop chargé.", advice: "Garder dix minutes.", nextVisitDate: "2027-01-20" };
const stamps = (...values: string[]) => { let index = 0; return () => values[Math.min(index++, values.length - 1)]; };
const adv = caller("adv", "pedagogical_advisor");
const teacher1 = caller("tchU1", "teacher");
const teacher2 = caller("tchU2", "teacher");

async function sentVisit(db: ReturnType<typeof fakeDb>) {
  const { visit: saved } = await saveClassVisit({ db, caller: adv, body: { ...scope, visit, send: true }, now: () => "2026-12-10T09:00:00.000Z" });
  return saved.id as string;
}

describe("Fiches de visite : envoi à l'enseignant (droits)", () => {
  it("« Enregistrer » : la fiche n'est PAS visible par l'enseignant ; « Envoyer » : seulement par SON enseignant", async () => {
    const db = fakeDb(base());
    await saveClassVisit({ db, caller: adv, body: { ...scope, visit } });
    expect((await listTeacherVisits({ db, caller: teacher1, body: scope })).visits).toHaveLength(0);
    const id = await sentVisit(db);
    const mine = await listTeacherVisits({ db, caller: teacher1, body: scope });
    expect(mine.visits.map((item: { id: string }) => item.id)).toEqual([id]);
    expect(mine.unread).toBe(1);
    expect((await listTeacherVisits({ db, caller: teacher2, body: scope })).visits).toHaveLength(0);
  });

  it("une fiche sans enseignant, ou d'un enseignant sans compte, ne peut pas être envoyée", async () => {
    const db = fakeDb(base());
    await expect(saveClassVisit({ db, caller: adv, body: { ...scope, visit: { ...visit, teacherId: "" }, send: true } })).rejects.toMatchObject({ status: 400 });
    await expect(saveClassVisit({ db, caller: adv, body: { ...scope, visit: { ...visit, teacherId: "tSansCompte" }, send: true } })).rejects.toMatchObject({ status: 400 });
  });

  it("une fiche envoyée garde son enseignant (sinon un autre lirait la réponse)", async () => {
    const db = fakeDb(base());
    const id = await sentVisit(db);
    await expect(saveClassVisit({ db, caller: adv, body: { ...scope, visitId: id, visit: { ...visit, teacherId: "t2" } } })).rejects.toMatchObject({ status: 409 });
    await expect(saveClassVisit({ db, caller: adv, body: { ...scope, visitId: id, visit: { ...visit, advice: "Nouveau conseil" } } })).resolves.toBeTruthy();
    expect(db.store.get(`classVisits/${id}`)?.sentAt).toBe("2026-12-10T09:00:00.000Z");
  });

  it("élève, parent, enseignant d'une autre école : refusés ; l'enseignant ne lit jamais la liste du Conseiller", async () => {
    const db = fakeDb(base());
    await sentVisit(db);
    for (const who of [caller("par", "parent"), caller("stu", "student")]) {
      await expect(listTeacherVisits({ db, caller: who, body: scope })).rejects.toMatchObject({ status: 403 });
      await expect(listClassVisits({ db, caller: who, body: scope })).rejects.toMatchObject({ status: 403 });
    }
    await expect(listTeacherVisits({ db, caller: caller("tchOther", "teacher", "s2"), body: scope })).rejects.toMatchObject({ status: 403 });
    await expect(listClassVisits({ db, caller: teacher1, body: scope })).rejects.toMatchObject({ status: 403 });
    await expect(listOrientationNotes({ db, caller: teacher1, body: scope })).rejects.toMatchObject({ status: 403 });
  });
});

describe("Fiches de visite : réponse de l'enseignant", () => {
  it("lue, puis réponse envoyée, puis corrigée : « modifiée le … » ; vue par le Conseiller et la Direction de la section", async () => {
    const db = fakeDb(base());
    const id = await sentVisit(db);
    await markTeacherVisitRead({ db, caller: teacher1, body: { ...scope, visitId: id }, now: () => "2026-12-11T10:00:00.000Z" });
    expect((await listTeacherVisits({ db, caller: teacher1, body: scope })).unread).toBe(0);
    await saveTeacherVisitReply({ db, caller: teacher1, body: { ...scope, visitId: id, reply: "Merci pour la visite." }, now: () => "2026-12-11T15:05:00.000Z" });
    const edited = await saveTeacherVisitReply({ db, caller: teacher1, body: { ...scope, visitId: id, reply: "Merci, corrigé." }, now: () => "2026-12-12T08:10:00.000Z" });
    expect(edited.visit).toMatchObject({ replyText: "Merci, corrigé.", replySentAt: "2026-12-11T15:05:00.000Z", replyUpdatedAt: "2026-12-12T08:10:00.000Z" });
    const seenByAdvisor = (await listClassVisits({ db, caller: adv, body: scope })).visits[0];
    expect(seenByAdvisor).toMatchObject({ replyText: "Merci, corrigé.", replyUpdatedAt: "2026-12-12T08:10:00.000Z" });
    expect((await listClassVisits({ db, caller: caller("dirP", "study_director"), body: scope })).visits).toHaveLength(1);
    expect((await listClassVisits({ db, caller: caller("dirS", "study_director"), body: scope })).visits).toHaveLength(0);
  });

  it("un autre enseignant ne peut ni lire ni répondre (même réponse que « introuvable ») ; réponse vide refusée", async () => {
    const db = fakeDb(base());
    const id = await sentVisit(db);
    await expect(markTeacherVisitRead({ db, caller: teacher2, body: { ...scope, visitId: id } })).rejects.toMatchObject({ status: 404 });
    await expect(saveTeacherVisitReply({ db, caller: teacher2, body: { ...scope, visitId: id, reply: "Intrus" } })).rejects.toMatchObject({ status: 404 });
    await expect(saveTeacherVisitReply({ db, caller: teacher1, body: { ...scope, visitId: id, reply: "  " } })).rejects.toMatchObject({ status: 400 });
    expect(db.store.get(`classVisits/${id}`)?.replyText).toBeUndefined();
  });

  it("une fiche pas encore envoyée : l'enseignant ne peut pas y répondre", async () => {
    const db = fakeDb(base());
    const { visit: saved } = await saveClassVisit({ db, caller: adv, body: { ...scope, visit } });
    await expect(saveTeacherVisitReply({ db, caller: teacher1, body: { ...scope, visitId: saved.id, reply: "Réponse" } })).rejects.toMatchObject({ status: 404 });
  });
});

describe("Suppression notée dans l'Historique, sans le contenu", () => {
  it("l'auteur supprime ; ligne d'historique : qui, quelle fiche, quel enseignant, jamais le contenu ni la réponse", async () => {
    const db = fakeDb(base());
    const id = await sentVisit(db);
    await saveTeacherVisitReply({ db, caller: teacher1, body: { ...scope, visitId: id, reply: "Réponse secrète" }, now: stamps("2026-12-11T15:05:00.000Z") });
    await deleteClassVisit({ db, caller: adv, body: { ...scope, visitId: id } });
    expect(db.store.has(`classVisits/${id}`)).toBe(false);
    const audit = [...db.store.entries()].find(([path]) => path.startsWith("auditLogs/"))?.[1] as Record<string, unknown>;
    expect(audit).toMatchObject({ eventType: "pedagogy.class_visit.deleted", actorId: "adv", actorName: "Mme Mbuyi", schoolId: "s1", schoolYearId: "y1", resourceId: id, action: "Suppression fiche de visite" });
    expect(audit.details).toBe("Fiche de visite : 3ème Primaire · Mathématiques · visite du 10/12/2026 · Enseignant : M. Kabongo · avec la réponse de l'enseignant");
    const written = JSON.stringify(audit);
    for (const secret of ["Leçon bien préparée", "Tableau trop chargé", "Garder dix minutes", "Réponse secrète"]) expect(written).not.toContain(secret);
  });

  it("l'Administrateur supprime aussi ; un autre Conseiller, la Direction, l'enseignant, une autre école : refusés", async () => {
    const db = fakeDb(base());
    const id = await sentVisit(db);
    for (const who of [caller("advB", "pedagogical_advisor"), caller("dirP", "study_director"), teacher1, caller("par", "parent")]) {
      await expect(deleteClassVisit({ db, caller: who, body: { ...scope, visitId: id } })).rejects.toMatchObject({ status: 403 });
    }
    await expect(deleteClassVisit({ db, caller: caller("admOther", "school_admin", "s2"), body: { ...scope, visitId: id } })).rejects.toMatchObject({ status: 403 });
    await expect(deleteClassVisit({ db, caller: caller("admOther", "school_admin", "s2"), body: { schoolId: "s2", schoolYearId: "y2", visitId: id } })).rejects.toMatchObject({ status: 404 });
    expect(db.store.has(`classVisits/${id}`)).toBe(true);
    await deleteClassVisit({ db, caller: caller("adm", "school_admin"), body: { ...scope, visitId: id } });
    expect(db.store.has(`classVisits/${id}`)).toBe(false);
  });

  it("année archivée : rien n'est supprimé ni répondu (lecture et PDF seulement)", async () => {
    const db = fakeDb({ ...base(), "classVisits/old": { schoolId: "s1", schoolYearId: "yOld", authorId: "adv", teacherUserId: "tchU1", sentAt: "2025-12-01", visitDate: "2025-12-01" } });
    const old = { schoolId: "s1", schoolYearId: "yOld" };
    await expect(deleteClassVisit({ db, caller: adv, body: { ...old, visitId: "old" } })).rejects.toBeTruthy();
    await expect(saveTeacherVisitReply({ db, caller: teacher1, body: { ...old, visitId: "old", reply: "Réponse" } })).rejects.toBeTruthy();
    expect(db.store.has("classVisits/old")).toBe(true);
    expect((await listTeacherVisits({ db, caller: teacher1, body: old })).visits).toHaveLength(1);
  });

  it("notes de suivi : l'auteur et l'Administrateur suppriment ; la Direction et un autre Conseiller non ; jamais le contenu ni le nom de l'élève", async () => {
    const note = { schoolId: "s1", schoolYearId: "y1", studentId: "e1", studentName: "BANZA Aline", className: "3ème Primaire", section: "Primaire", noteDate: "2026-12-09", kind: "interview", content: "Fatigue en classe.", authorId: "ori", authorName: "M. Tshala" };
    const db = fakeDb({ ...base(), "orientationNotes/n1": note, "orientationNotes/n2": note });
    for (const who of [caller("oriB", "orientation_advisor"), caller("dirP", "study_director"), teacher1]) {
      await expect(deleteOrientationNote({ db, caller: who, body: { ...scope, noteId: "n1" } })).rejects.toMatchObject({ status: 403 });
    }
    await deleteOrientationNote({ db, caller: caller("ori", "orientation_advisor"), body: { ...scope, noteId: "n1" } });
    await deleteOrientationNote({ db, caller: caller("adm", "school_admin"), body: { ...scope, noteId: "n2" } });
    expect(db.store.has("orientationNotes/n1") || db.store.has("orientationNotes/n2")).toBe(false);
    const audits = [...db.store.entries()].filter(([path]) => path.startsWith("auditLogs/")).map(([, value]) => value);
    expect(audits).toHaveLength(2);
    // Décision de Pacifique (15/12) : la classe et l'auteur seulement ; le nom de l'élève n'est écrit nulle part.
    expect(audits[0]).toMatchObject({ eventType: "pedagogy.orientation_note.deleted", details: "Note de suivi supprimée · Classe : 3ème Primaire · Auteur : M. Tshala", metadata: { className: "3ème Primaire", authorName: "M. Tshala" } });
    for (const secret of ["Fatigue", "BANZA", "Aline", "e1"]) expect(JSON.stringify(audits)).not.toContain(secret);
  });

  it("textes d'historique : calcul pur", () => {
    expect(visitDeletionAuditDetails({ className: "5ème", visitDate: "2026-12-03" })).toBe("Fiche de visite : 5ème · visite du 03/12/2026 · Enseignant : non précisé");
    expect(noteDeletionAuditDetails({ kind: "orientation", noteDate: "2026-12-02", studentName: "MBUYI Jean", className: "4ème Littéraire", authorName: "M. Tshala" })).toBe("Note de suivi supprimée · Classe : 4ème Littéraire · Auteur : M. Tshala");
  });
});
