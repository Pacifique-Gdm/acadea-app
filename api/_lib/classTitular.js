import { resolveClassSectionWithLookup } from "../../src/utils/classSection.js";
import { operationalBaseClassId } from "../../src/utils/studentYearTransition.js";
import { assignmentCoversClass, resolveClassTitular, singleTeacherSection } from "../../src/utils/classTitular.js";

// Qui est le titulaire d'une classe : règle dans src/utils/classTitular.js ; ici, les lectures du serveur.
export { assignmentCoversClass, resolveClassTitular, singleTeacherSection };
const rows = (snapshot) => snapshot.docs.map((item) => ({ ...item.data(), id: item.id }));

/** Section certaine de la classe, transmise par ses ascendantes (niveau → option → sous-classe). */
export function knownClassSection(db, schoolClass) {
  return resolveClassSectionWithLookup(schoolClass, async (id) => {
    const snapshot = await db.doc(`classes/${id}`).get();
    return snapshot.exists ? { ...snapshot.data(), id } : undefined;
  });
}

/** Enseignants actifs parmi ces fiches : fiche active, et compte lié actif s'il existe. Renvoie id → { name, userId }. */
export async function activeTeachers(db, schoolId, schoolYearId, teacherIds) {
  const ids = [...new Set(teacherIds.filter((id) => typeof id === "string" && id && !id.includes("/")))];
  const found = await Promise.all(ids.map(async (id) => {
    const snapshot = await db.doc(`teachers/${id}`).get();
    const teacher = snapshot.exists ? snapshot.data() : undefined;
    if (!teacher || teacher.schoolId !== schoolId || teacher.schoolYearId !== schoolYearId || teacher.status === "inactive") return undefined;
    let user;
    if (typeof teacher.userId === "string" && teacher.userId && !teacher.userId.includes("/")) {
      const account = await db.doc(`users/${teacher.userId}`).get();
      user = account.exists ? account.data() : undefined;
      if (!user || user.schoolId !== schoolId || user.role !== "teacher" || user.status === "inactive" || user.active === false) return undefined;
    }
    const name = [user?.name, teacher.fullName, [teacher.firstName, teacher.lastName].filter(Boolean).join(" ")].find((value) => typeof value === "string" && value.trim());
    return [id, { name: name?.trim() ?? "Enseignant", ...(teacher.userId ? { userId: teacher.userId } : {}) }];
  }));
  return new Map(found.filter(Boolean));
}

/** Cours actifs de la classe (affectations de la classe et de sa classe de base). */
export async function classAssignments(db, schoolId, schoolYearId, schoolClass) {
  const classIds = [...new Set([schoolClass.id, operationalBaseClassId(schoolClass)].filter(Boolean))];
  const snapshot = await db.collection("pedagogicalAssignments").where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId).where("classId", "in", classIds).get();
  return rows(snapshot).filter((item) => assignmentCoversClass(item, schoolClass));
}

/** Titulaire de la classe avec son nom, ou undefined. `schoolClass` porte son `id`. */
export async function loadClassTitular(db, schoolId, schoolYearId, schoolClass, section) {
  const snapshot = await db.collection("classTitulars").where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId).where("classId", "==", schoolClass.id).get();
  const titulars = rows(snapshot).filter((item) => item.active === true);
  const assignments = singleTeacherSection(section) ? await classAssignments(db, schoolId, schoolYearId, schoolClass) : [];
  const teachers = await activeTeachers(db, schoolId, schoolYearId, [...titulars, ...assignments].map((item) => item.teacherId));
  const titular = resolveClassTitular({ schoolClass, section, titulars, assignments, activeTeacherIds: new Set(teachers.keys()) });
  return titular && { ...titular, ...teachers.get(titular.teacherId) };
}
