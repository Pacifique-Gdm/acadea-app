import { describe, expect, it } from "vitest";
import { deleteClassVisit, listAdvisorStudents, listClassVisits, listTeacherVisits, loadAdvisorOverview, saveClassVisit } from "./advisors.js";
import { deleteOrientationNote, listOrientationNotes, saveOrientationNote } from "./orientationAdvisor.js";

// 17/12/2026 (lot C, décision de Pacifique) : dans beaucoup d'écoles il n'y a ni Conseiller pédagogique ni Conseiller
// d'orientation. La Direction écrit donc aussi :
// - les fiches de visite : Préfet d'études, Directeur des études, Directeur primaire, Directrice maternelle, pour LEURS sections ;
// - les notes de suivi : Préfet d'études et Directeur des études seulement, pour LEURS sections.
// « Créé par [nom, fonction] ». Le Conseiller voit aussi celles de la Direction de ses sections ; l'Administrateur voit
// tout ; l'enseignant voit seulement les fiches qu'on lui envoie ; jamais les élèves, les parents ni une autre école.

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

const school = { status: "active", schoolType: "Mixte", educationLevels: ["Maternelle", "Primaire", "Secondaire"] };
const direction = (studyFunction: string | undefined, sectionIds: string[], name: string, schoolId = "s1") =>
  ({ role: "study_director", schoolId, name, sectionIds, ...(studyFunction ? { studyFunction } : {}) });
const base = () => ({
  "schools/s1": school,
  "schools/s2": school,
  "schoolYears/y1": { schoolId: "s1", status: "active" },
  "schoolYears/y2": { schoolId: "s2", status: "active" },
  "users/pref": direction("prefect_of_studies", ["Secondaire"], "M. Ilunga"),
  "users/dirE": direction(undefined, ["Secondaire"], "Mme Kanku"),
  "users/dirPri": direction("primary_director", ["Primaire"], "M. Mutombo"),
  "users/dirMat": direction("nursery_director", ["Maternelle"], "Mme Naomie"),
  "users/dirInconnu": direction("discipline_helper", ["Secondaire"], "Fonction inconnue"),
  "users/prefSans": direction("prefect_of_studies", [], "Préfet sans section"),
  "users/pref2": direction("prefect_of_studies", ["Secondaire"], "Préfet autre école", "s2"),
  "users/advS": { role: "pedagogical_advisor", schoolId: "s1", name: "Mme Mbuyi", sectionIds: ["Secondaire"] },
  "users/advS2": { role: "pedagogical_advisor", schoolId: "s1", name: "Autre conseiller", sectionIds: ["Secondaire"] },
  "users/advP": { role: "pedagogical_advisor", schoolId: "s1", name: "Conseiller primaire", sectionIds: ["Primaire"] },
  "users/oriS": { role: "orientation_advisor", schoolId: "s1", name: "M. Tshala", sectionIds: ["Secondaire"] },
  "users/oriP": { role: "orientation_advisor", schoolId: "s1", name: "Conseiller O primaire", sectionIds: ["Primaire"] },
  "users/adm": { role: "school_admin", schoolId: "s1", name: "Administrateur" },
  "users/sec": { role: "secretary", schoolId: "s1", name: "Secrétaire" },
  "users/cash": { role: "cashier", schoolId: "s1", name: "Caissier" },
  "users/tch": { role: "teacher", schoolId: "s1", name: "Mme Secondaire" },
  "users/par": { role: "parent", schoolId: "s1", parentId: "p1" },
  "classes/cM": { schoolId: "s1", schoolYearId: "y1", name: "2ème Maternelle", section: "Maternelle" },
  "classes/cP": { schoolId: "s1", schoolYearId: "y1", name: "3ème Primaire", section: "Primaire" },
  "classes/cS": { schoolId: "s1", schoolYearId: "y1", name: "5ème A", section: "Secondaire" },
  "teachers/tS": { schoolId: "s1", schoolYearId: "y1", fullName: "Mme Secondaire", userId: "tch", sectionIds: ["Secondaire"] },
  "subjects/m": { schoolId: "s1", schoolYearId: "y1", name: "Mathématiques" },
  "students/eS": { schoolId: "s1", schoolYearId: "y1", fullName: "Kasa Paul", className: "5ème A", section: "Secondaire", balance: 30 },
  "students/eP": { schoolId: "s1", schoolYearId: "y1", fullName: "Petit Paul", className: "3ème Primaire", section: "Primaire" },
});
const caller = (uid: string, role: string, schoolId = "s1") => ({ uid, role, schoolId });
const body = { schoolId: "s1", schoolYearId: "y1" };
const visitIn = (classId: string) => ({ classId, teacherId: "", subjectId: "", visitDate: "2026-12-16", strengths: "Classe calme", improvements: "", advice: "Plus d'exercices", nextVisitDate: "" });
const noteIn = (studentId: string) => ({ studentId, noteDate: "2026-12-16", kind: "interview", content: "Entretien d'orientation." });
const denied = { status: 403 };

describe("Lot C — fiches de visite écrites par la Direction", () => {
  it("chaque fonction prévue crée une fiche dans SA section, avec « Créé par [nom, fonction] »", async () => {
    const db = fakeDb(base());
    const cases: Array<[string, string, string, string]> = [
      ["pref", "cS", "M. Ilunga", "Préfet d'études"],
      ["dirE", "cS", "Mme Kanku", "Directeur des études"],
      ["dirPri", "cP", "M. Mutombo", "Directeur primaire"],
      ["dirMat", "cM", "Mme Naomie", "Directrice maternelle"],
    ];
    for (const [uid, classId, authorName, authorFunction] of cases) {
      const { visit } = await saveClassVisit({ db, caller: caller(uid, "study_director"), body: { ...body, visit: visitIn(classId) } });
      expect(visit).toMatchObject({ classId, authorId: uid, authorName, authorRole: "study_director", authorFunction });
    }
  });

  it("refusée hors de ses sections", async () => {
    const db = fakeDb(base());
    for (const [uid, classId] of [["pref", "cP"], ["dirE", "cM"], ["dirPri", "cS"], ["dirMat", "cP"], ["prefSans", "cS"]]) {
      await expect(saveClassVisit({ db, caller: caller(uid, "study_director"), body: { ...body, visit: visitIn(classId) } })).rejects.toMatchObject(denied);
    }
  });

  it("refusée pour Secrétaire, Caissier, enseignant, parent, fonction inconnue et autre école", async () => {
    const db = fakeDb(base());
    for (const [uid, role] of [["sec", "secretary"], ["cash", "cashier"], ["tch", "teacher"], ["par", "parent"], ["dirInconnu", "study_director"]]) {
      await expect(saveClassVisit({ db, caller: caller(uid, role), body: { ...body, visit: visitIn("cS") } })).rejects.toMatchObject(denied);
    }
    // Préfet d'une autre école : refusé pour l'école s1, et sa propre école ne voit rien de s1.
    await expect(saveClassVisit({ db, caller: caller("pref2", "study_director", "s2"), body: { ...body, visit: visitIn("cS") } })).rejects.toMatchObject(denied);
    await saveClassVisit({ db, caller: caller("pref", "study_director"), body: { ...body, visit: visitIn("cS") } });
    await expect(listClassVisits({ db, caller: caller("pref2", "study_director", "s2"), body })).rejects.toMatchObject(denied);
    expect((await listClassVisits({ db, caller: caller("pref2", "study_director", "s2"), body: { schoolId: "s2", schoolYearId: "y2" } })).visits).toHaveLength(0);
  });

  it("la Direction ne modifie ni ne supprime la fiche d'un autre ; elle modifie et supprime la sienne", async () => {
    const db = fakeDb(base());
    const mine = (await saveClassVisit({ db, caller: caller("pref", "study_director"), body: { ...body, visit: visitIn("cS") } })).visit;
    const advisorVisit = (await saveClassVisit({ db, caller: caller("advS", "pedagogical_advisor"), body: { ...body, visit: visitIn("cS") } })).visit;
    await expect(saveClassVisit({ db, caller: caller("pref", "study_director"), body: { ...body, visitId: advisorVisit.id, visit: visitIn("cS") } })).rejects.toMatchObject(denied);
    await expect(saveClassVisit({ db, caller: caller("advS", "pedagogical_advisor"), body: { ...body, visitId: mine.id, visit: visitIn("cS") } })).rejects.toMatchObject(denied);
    await expect(saveClassVisit({ db, caller: caller("dirE", "study_director"), body: { ...body, visitId: mine.id, visit: visitIn("cS") } })).rejects.toMatchObject(denied);
    await expect(deleteClassVisit({ db, caller: caller("pref", "study_director"), body: { ...body, visitId: advisorVisit.id } })).rejects.toMatchObject(denied);
    const updated = await saveClassVisit({ db, caller: caller("pref", "study_director"), body: { ...body, visitId: mine.id, visit: { ...visitIn("cS"), advice: "Corrigé" } } });
    expect(updated.visit).toMatchObject({ advice: "Corrigé", authorFunction: "Préfet d'études" });
    expect(await deleteClassVisit({ db, caller: caller("pref", "study_director"), body: { ...body, visitId: mine.id } })).toEqual({ deleted: mine.id });
  });

  it("lecture : Direction de la section, Conseiller de la section et Administrateur ; l'enseignant seulement une fois envoyée ; jamais le parent", async () => {
    const db = fakeDb(base());
    const prefVisit = (await saveClassVisit({ db, caller: caller("pref", "study_director"), body: { ...body, visit: visitIn("cS") } })).visit;
    const otherAdvisor = (await saveClassVisit({ db, caller: caller("advS2", "pedagogical_advisor"), body: { ...body, visit: visitIn("cS") } })).visit;
    const ids = async (uid: string, role: string) => (await listClassVisits({ db, caller: caller(uid, role), body })).visits.map((visit: { id: string }) => visit.id).sort();
    // Le Conseiller de la section voit la fiche du Préfet (avec « Créé par »), mais toujours pas celle d'un autre conseiller.
    const seenByAdvisor = (await listClassVisits({ db, caller: caller("advS", "pedagogical_advisor"), body })).visits;
    expect(seenByAdvisor.map((visit: { id: string }) => visit.id)).toEqual([prefVisit.id]);
    expect(seenByAdvisor[0]).toMatchObject({ authorName: "M. Ilunga", authorFunction: "Préfet d'études" });
    expect(await ids("advS2", "pedagogical_advisor")).toEqual([otherAdvisor.id, prefVisit.id].sort());
    expect(await ids("advP", "pedagogical_advisor")).toEqual([]);
    expect(await ids("dirE", "study_director")).toEqual([otherAdvisor.id, prefVisit.id].sort());
    expect(await ids("dirPri", "study_director")).toEqual([]);
    expect(await ids("adm", "school_admin")).toEqual([otherAdvisor.id, prefVisit.id].sort());
    for (const [uid, role] of [["par", "parent"], ["sec", "secretary"], ["cash", "cashier"], ["tch", "teacher"]]) {
      await expect(listClassVisits({ db, caller: caller(uid, role), body })).rejects.toMatchObject(denied);
    }
    // L'enseignant : rien avant l'envoi ; la fiche envoyée par le Préfet ensuite.
    expect((await listTeacherVisits({ db, caller: caller("tch", "teacher"), body })).visits).toHaveLength(0);
    const sent = await saveClassVisit({ db, caller: caller("pref", "study_director"), body: { ...body, send: true, visit: { ...visitIn("cS"), teacherId: "tS" } } });
    const teacherView = await listTeacherVisits({ db, caller: caller("tch", "teacher"), body });
    expect(teacherView.visits.map((visit: { id: string }) => visit.id)).toEqual([sent.visit.id]);
    expect(teacherView.visits[0]).toMatchObject({ authorFunction: "Préfet d'études" });
  });

  it("les anciennes fiches (sans fonction enregistrée) restent celles du Conseiller pédagogique", async () => {
    const db = fakeDb({ ...base(), "classVisits/old": { schoolId: "s1", schoolYearId: "y1", classId: "cS", className: "5ème A", section: "Secondaire", visitDate: "2026-11-01", authorId: "advS", authorName: "Mme Mbuyi" } });
    const [old] = (await listClassVisits({ db, caller: caller("adm", "school_admin"), body })).visits;
    expect(old).toMatchObject({ authorRole: "pedagogical_advisor", authorFunction: "Conseiller pédagogique" });
    // Le Conseiller d'une autre section ne la voit pas ; celui qui l'a écrite la voit toujours.
    expect((await listClassVisits({ db, caller: caller("advS2", "pedagogical_advisor"), body })).visits).toHaveLength(0);
    expect((await listClassVisits({ db, caller: caller("advS", "pedagogical_advisor"), body })).visits).toHaveLength(1);
  });

  it("classes et enseignants du formulaire : la Direction lit SES sections seulement", async () => {
    const db = fakeDb(base());
    const overview = await loadAdvisorOverview({ db, caller: caller("dirPri", "study_director"), body });
    expect(overview.classes.map((item: { id: string }) => item.id)).toEqual(["cP"]);
    await expect(loadAdvisorOverview({ db, caller: caller("dirInconnu", "study_director"), body })).rejects.toMatchObject(denied);
    await expect(loadAdvisorOverview({ db, caller: caller("sec", "secretary"), body })).rejects.toMatchObject(denied);
  });
});

describe("Lot C — notes de suivi écrites par la Direction", () => {
  it("Préfet et Directeur des études créent une note pour un élève de LEURS sections", async () => {
    const db = fakeDb(base());
    for (const [uid, authorFunction] of [["pref", "Préfet d'études"], ["dirE", "Directeur des études"]]) {
      const { note } = await saveOrientationNote({ db, caller: caller(uid, "study_director"), body: { ...body, note: noteIn("eS") } });
      expect(note).toMatchObject({ studentId: "eS", authorId: uid, authorRole: "study_director", authorFunction });
      await expect(saveOrientationNote({ db, caller: caller(uid, "study_director"), body: { ...body, note: noteIn("eP") } })).rejects.toMatchObject(denied);
    }
    const students = await listAdvisorStudents({ db, caller: caller("pref", "study_director"), body });
    expect(students.students.map((item: { id: string }) => item.id)).toEqual(["eS"]);
    expect(JSON.stringify(students)).not.toMatch(/balance/);
  });

  it("refusées pour le Directeur primaire et la Directrice maternelle, même dans leurs sections", async () => {
    const db = fakeDb({ ...base(), "students/eM": { schoolId: "s1", schoolYearId: "y1", fullName: "Bébé", className: "2ème Maternelle", section: "Maternelle" } });
    await expect(saveOrientationNote({ db, caller: caller("dirPri", "study_director"), body: { ...body, note: noteIn("eP") } })).rejects.toMatchObject(denied);
    await expect(saveOrientationNote({ db, caller: caller("dirMat", "study_director"), body: { ...body, note: noteIn("eM") } })).rejects.toMatchObject(denied);
    await expect(listAdvisorStudents({ db, caller: caller("dirPri", "study_director"), body })).rejects.toMatchObject(denied);
    await expect(listAdvisorStudents({ db, caller: caller("dirMat", "study_director"), body })).rejects.toMatchObject(denied);
  });

  it("refusées pour Secrétaire, Caissier, enseignant, parent, Conseiller pédagogique, fonction inconnue et autre école", async () => {
    const db = fakeDb(base());
    for (const [uid, role] of [["sec", "secretary"], ["cash", "cashier"], ["tch", "teacher"], ["par", "parent"], ["advS", "pedagogical_advisor"], ["dirInconnu", "study_director"], ["prefSans", "study_director"]]) {
      await expect(saveOrientationNote({ db, caller: caller(uid, role), body: { ...body, note: noteIn("eS") } })).rejects.toMatchObject(denied);
    }
    await expect(saveOrientationNote({ db, caller: caller("pref2", "study_director", "s2"), body: { ...body, note: noteIn("eS") } })).rejects.toMatchObject(denied);
  });

  it("lecture : Conseiller d'orientation de la section, Direction de la section, Administrateur ; jamais enseignant ni parent", async () => {
    const db = fakeDb(base());
    const prefNote = (await saveOrientationNote({ db, caller: caller("pref", "study_director"), body: { ...body, note: noteIn("eS") } })).note;
    const count = async (uid: string, role: string) => (await listOrientationNotes({ db, caller: caller(uid, role), body })).notes.length;
    const seenByAdvisor = (await listOrientationNotes({ db, caller: caller("oriS", "orientation_advisor"), body })).notes;
    expect(seenByAdvisor.map((note: { id: string }) => note.id)).toEqual([prefNote.id]);
    expect(seenByAdvisor[0]).toMatchObject({ authorName: "M. Ilunga", authorFunction: "Préfet d'études" });
    expect(await count("oriP", "orientation_advisor")).toBe(0);
    expect(await count("dirE", "study_director")).toBe(1);
    expect(await count("dirPri", "study_director")).toBe(0);
    expect(await count("adm", "school_admin")).toBe(1);
    for (const [uid, role] of [["tch", "teacher"], ["par", "parent"], ["sec", "secretary"], ["cash", "cashier"]]) {
      await expect(listOrientationNotes({ db, caller: caller(uid, role), body })).rejects.toMatchObject(denied);
    }
    // Le Conseiller ne supprime pas la note du Préfet ; le Préfet supprime la sienne.
    await expect(deleteOrientationNote({ db, caller: caller("oriS", "orientation_advisor"), body: { ...body, noteId: prefNote.id } })).rejects.toMatchObject(denied);
    await expect(deleteOrientationNote({ db, caller: caller("dirE", "study_director"), body: { ...body, noteId: prefNote.id } })).rejects.toMatchObject(denied);
    expect(await deleteOrientationNote({ db, caller: caller("pref", "study_director"), body: { ...body, noteId: prefNote.id } })).toEqual({ deleted: prefNote.id });
  });
});
