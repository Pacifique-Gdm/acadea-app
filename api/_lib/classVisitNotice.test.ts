import { describe, expect, it } from "vitest";
import { deleteClassVisit, saveClassVisit, saveTeacherVisitReply } from "./advisors.js";

// 28/12/2026 (chantier F5) : l'enseignant qui reçoit une fiche de visite est prévenu dans la cloche.
// Un seul message par fiche, seulement pour SON enseignant, dans SON école, sans le contenu de la fiche.

function fakeDb(initial: Record<string, Record<string, unknown>>) {
  const store = new Map<string, Record<string, unknown>>(Object.entries(initial));
  let counter = 0;
  const docRef = (path: string) => ({
    id: path.split("/").pop()!,
    path,
    get: async () => ({ exists: store.has(path), id: path.split("/").pop()!, data: () => store.get(path) }),
    set: async (value: Record<string, unknown>) => { store.set(path, value); },
  });
  type Ref = ReturnType<typeof docRef>;
  return {
    store,
    doc: docRef,
    collection: (name: string) => ({ doc: (id?: string) => docRef(`${name}/${id ?? `auto${++counter}`}`) }),
    runTransaction: async (work: (transaction: unknown) => Promise<unknown>) => work({
      get: (ref: Ref) => ref.get(),
      set: (ref: Ref, value: Record<string, unknown>) => { store.set(ref.path, value); },
      create: (ref: Ref, value: Record<string, unknown>) => { store.set(ref.path, value); },
      delete: (ref: Ref) => { store.delete(ref.path); },
    }),
  };
}

const school = { status: "active", schoolType: "Mixte", educationLevels: ["Primaire", "Secondaire"] };
const base = () => ({
  "schools/s1": school,
  "schools/s2": school,
  "schoolYears/y1": { schoolId: "s1", status: "active" },
  "users/adv": { role: "pedagogical_advisor", schoolId: "s1", name: "Mme Mbuyi", sectionIds: ["Primaire"] },
  "users/pref": { role: "study_director", studyFunction: "prefect_of_studies", schoolId: "s1", name: "M. Ilunga", sectionIds: ["Primaire"] },
  "users/tchU1": { role: "teacher", schoolId: "s1", name: "M. Kabongo" },
  "users/tchU2": { role: "teacher", schoolId: "s1", name: "M. Lukusa" },
  "users/tchOther": { role: "teacher", schoolId: "s2", name: "Enseignant autre école" },
  "classes/cP": { schoolId: "s1", schoolYearId: "y1", name: "3ème Primaire", section: "Primaire" },
  "teachers/t1": { schoolId: "s1", schoolYearId: "y1", userId: "tchU1", sectionIds: ["Primaire"] },
  "teachers/t2": { schoolId: "s1", schoolYearId: "y1", userId: "tchU2", sectionIds: ["Primaire"] },
  "teachers/tMelange": { schoolId: "s1", schoolYearId: "y1", userId: "tchOther", sectionIds: ["Primaire"] },
  "teachers/tAutreEcole": { schoolId: "s2", schoolYearId: "y2", userId: "tchOther", sectionIds: ["Primaire"] },
  "subjects/m": { schoolId: "s1", schoolYearId: "y1", name: "Mathématiques" },
});
const scope = { schoolId: "s1", schoolYearId: "y1" };
const visit = { classId: "cP", teacherId: "t1", subjectId: "m", visitDate: "2026-12-10", strengths: "Leçon bien préparée.", improvements: "Tableau trop chargé.", advice: "Garder dix minutes.", nextVisitDate: "" };
const adv = { uid: "adv", role: "pedagogical_advisor", schoolId: "s1" };
const pref = { uid: "pref", role: "study_director", schoolId: "s1" };
const notices = (db: ReturnType<typeof fakeDb>) => [...db.store.entries()].filter(([path]) => path.startsWith("notifications/")).map(([, value]) => value);
const save = (db: ReturnType<typeof fakeDb>, body: Record<string, unknown> = {}, caller = adv, stamp = "2026-12-10T09:00:00.000Z") =>
  saveClassVisit({ db, caller, body: { ...scope, visit, ...body }, now: () => stamp });

describe("Cloche de l'enseignant : fiche de visite reçue (F5)", () => {
  it("« Envoyer » prévient le bon enseignant, une fois, avec de quoi ouvrir la fiche", async () => {
    const db = fakeDb(base());
    const { visit: sent } = await save(db, { send: true });
    expect(notices(db)).toEqual([{
      id: `class_visit_sent_${sent.id}`, schoolId: "s1", schoolYearId: "y1", recipientUserId: "tchU1", visitId: sent.id, type: "class_visit",
      title: "Nouvelle fiche de visite", body: "Une fiche de visite vous a été envoyée. Ouvrez-la pour la lire et y répondre.",
      createdAt: "2026-12-10T09:00:00.000Z", read: false,
    }]);
  });

  it("la Direction qui envoie une fiche prévient aussi l'enseignant", async () => {
    const db = fakeDb(base());
    await save(db, { send: true, visit: { ...visit, teacherId: "t2" } }, pref);
    expect(notices(db).map((item) => item.recipientUserId)).toEqual(["tchU2"]);
  });

  it("« Enregistrer » sans envoyer : aucun message ; il arrive au premier envoi", async () => {
    const db = fakeDb(base());
    const { visit: draft } = await save(db);
    expect(notices(db)).toHaveLength(0);
    await save(db, { visitId: draft.id, send: true });
    expect(notices(db).map((item) => item.visitId)).toEqual([draft.id]);
  });

  it("corriger, renvoyer ou répondre : toujours un seul message, et un message lu reste lu", async () => {
    const db = fakeDb(base());
    const { visit: sent } = await save(db, { send: true });
    const path = `notifications/class_visit_sent_${sent.id}`;
    db.store.set(path, { ...db.store.get(path), read: true });
    await save(db, { visitId: sent.id, visit: { ...visit, advice: "Nouveau conseil" } }, adv, "2026-12-11T09:00:00.000Z");
    await save(db, { visitId: sent.id, send: true }, adv, "2026-12-12T09:00:00.000Z");
    await saveTeacherVisitReply({ db, caller: { uid: "tchU1", role: "teacher", schoolId: "s1" }, body: { ...scope, visitId: sent.id, reply: "Merci." } });
    expect(notices(db)).toHaveLength(1);
    expect(db.store.get(path)).toMatchObject({ read: true, createdAt: "2026-12-10T09:00:00.000Z" });
  });

  it("autre école ou envoi refusé : aucun message", async () => {
    const db = fakeDb(base());
    for (const teacherId of ["tMelange", "tAutreEcole", ""]) {
      await expect(save(db, { send: true, visit: { ...visit, teacherId } })).rejects.toMatchObject({ status: 400 });
    }
    expect(notices(db)).toHaveLength(0);
  });

  it("le message ne dit rien de la fiche : ni contenu, ni classe, ni cours, ni auteur", async () => {
    const db = fakeDb(base());
    await save(db, { send: true });
    expect(JSON.stringify(notices(db))).not.toMatch(/préparée|chargé|dix minutes|Primaire|Mathématiques|Mbuyi|Kabongo/);
  });

  it("fiche supprimée : son message disparaît, celui d'une autre fiche reste", async () => {
    const db = fakeDb(base());
    const { visit: first } = await save(db, { send: true });
    const { visit: second } = await save(db, { send: true, visit: { ...visit, teacherId: "t2" } });
    await deleteClassVisit({ db, caller: adv, body: { ...scope, visitId: first.id } });
    expect(notices(db).map((item) => item.visitId)).toEqual([second.id]);
  });
});
