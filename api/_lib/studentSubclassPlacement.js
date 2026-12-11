// Liste « Élèves à placer » (11/12/2026) : l'Administrateur ou le Secrétaire de l'école place des élèves
// restés dans la classe parent dans UNE sous-classe choisie. Aucun déplacement automatique.
// Seules les références de classe changent (sous-classe, et la référence de la classe parent ou de
// l'option si elle manquait) : JAMAIS className ni option. Les frais, le dû et les arriérés
// (rattachés par className + option) ne bougent donc pas d'un centime.
import { createHash, randomUUID } from "node:crypto";
import { requireActiveSchoolYear } from "./schoolYear.js";
import { requiredStudentSection } from "./studentSection.js";
import { buildStudentChangeLog, summarizeStudentChanges } from "./studentChangeLog.js";
import { AUDIT_EVENT_TYPES, buildServerAudit } from "./serverAudit.js";
import { isHumanitiesLevel } from "../../src/utils/studentPlacement.js";

export const MAX_STUDENTS_PER_PLACEMENT = 100;
const ALLOWED_ROLES = ["school_admin", "secretary"];

function reject(message, statusCode = 400, code = "invalid-argument") {
  throw Object.assign(new Error(message), { statusCode, code });
}
const text = (value) => (typeof value === "string" ? value.trim() : "");
const safeId = (value) => (typeof value === "string" && /^[A-Za-z0-9_:.-]{1,200}$/.test(value) ? value : "");
const normalized = (value) => text(value).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").toLocaleLowerCase();
const optionOfKey = (key) => text(key).split("::").at(-1) ?? "";
const studentName = (student) => [student.nom, student.postnom, student.prenom].map(text).filter(Boolean).join(" ") || "Un élève";

export async function placeStudentsInSubclass({ db, caller, body }) {
  const schoolId = safeId(body?.schoolId);
  const schoolYearId = safeId(body?.schoolYearId);
  const subclassId = safeId(body?.subclassId);
  const ids = Array.isArray(body?.studentIds) ? body.studentIds : [];
  if (!schoolId || !schoolYearId || !subclassId) reject("École, année et sous-classe requises.");
  if (!ids.length || ids.length > MAX_STUDENTS_PER_PLACEMENT || ids.some((id) => !safeId(id)) || new Set(ids).size !== ids.length) {
    reject(`Choisissez entre 1 et ${MAX_STUDENTS_PER_PLACEMENT} élèves.`);
  }
  if (!ALLOWED_ROLES.includes(caller?.role) || caller.schoolId !== schoolId || !caller.uid) {
    reject("Placement des élèves réservé à l'Administrateur ou au Secrétaire de l'école.", 403, "permission-denied");
  }
  await requireActiveSchoolYear(db, schoolId, schoolYearId);
  const actorRef = db.doc(`users/${caller.uid}`);
  const subclassRef = db.doc(`classes/${subclassId}`);
  const studentRefs = ids.map((id) => db.doc(`students/${id}`));
  return db.runTransaction(async (transaction) => {
    const [actorSnapshot, subclassSnapshot, ...studentSnapshots] = await Promise.all([
      transaction.get(actorRef), transaction.get(subclassRef), ...studentRefs.map((ref) => transaction.get(ref)),
    ]);
    const actor = actorSnapshot.exists ? actorSnapshot.data() : undefined;
    if (!actor || actor.role !== caller.role || actor.schoolId !== schoolId || actor.status === "inactive" || actor.active === false) {
      reject("Compte utilisateur inactif ou hors périmètre.", 403, "permission-denied");
    }
    const subclass = subclassSnapshot.exists ? subclassSnapshot.data() : undefined;
    if (!subclass || subclass.schoolId !== schoolId || subclass.schoolYearId !== schoolYearId || subclass.active === false
      || !text(subclass.parentClassId) || !text(subclass.subClassLabel)) reject("Sous-classe introuvable ou hors périmètre.", 404, "not-found");
    const parentSnapshot = await transaction.get(db.doc(`classes/${subclass.parentClassId}`));
    const parent = parentSnapshot.exists ? parentSnapshot.data() : undefined;
    if (!parent || parent.schoolId !== schoolId || parent.schoolYearId !== schoolYearId || parent.parentClassId || parent.active === false) {
      reject("Classe parent invalide.", 409, "failed-precondition");
    }
    const subclassOption = normalized(subclass.option || optionOfKey(subclass.classOptionKey));
    const now = new Date().toISOString();
    const actorName = text(actor.name) || text(actor.email) || caller.uid;
    const plans = studentSnapshots.map((snapshot, index) => {
      const student = snapshot.exists ? { ...snapshot.data(), id: ids[index] } : undefined;
      if (!student || student.schoolId !== schoolId || student.schoolYearId !== schoolYearId) reject("Élève introuvable dans cette année.", 404, "not-found");
      const name = studentName(student);
      if (String(student.status ?? "ACTIVE").toUpperCase() !== "ACTIVE" || student.deletedAt || student.archivedAt) reject(`${name} n'est plus actif.`, 409, "failed-precondition");
      if (text(student.subClassId)) reject(`${name} est déjà dans une sous-classe. Actualisez la liste.`, 409, "already-placed");
      const sameParent = text(student.classId) ? student.classId === subclass.parentClassId : normalized(student.className) === normalized(parent.name);
      if (!sameParent) reject(`${name} n'est pas dans la ${text(parent.name)}.`, 409, "failed-precondition");
      if (isHumanitiesLevel(student.className)) {
        if (!text(student.option)) reject(`${name} n'a pas encore d'option : choisissez d'abord son option depuis sa fiche.`, 409, "missing-option");
        if (!subclassOption || normalized(student.option) !== subclassOption) reject(`Cette sous-classe n'est pas dans l'option de ${name}.`, 409, "failed-precondition");
      } else if (text(subclass.classOptionKey)) reject(`Cette sous-classe n'est pas dans la classe de ${name}.`, 409, "failed-precondition");
      const changes = { subClassId: subclassId };
      if (!text(student.classId)) changes.classId = subclass.parentClassId;
      if (text(subclass.classOptionKey) && student.classOptionKey !== subclass.classOptionKey) changes.classOptionKey = subclass.classOptionKey;
      if (!text(student.section)) changes.section = requiredStudentSection(student);
      return { ref: studentRefs[index], student, changes };
    });
    for (const { ref, student, changes } of plans) {
      transaction.update(ref, { ...changes, updatedAt: now, updatedBy: caller.uid });
      const logId = `stu_${createHash("sha256").update(`${caller.uid}\0${student.id}\0${now}\0${randomUUID()}`).digest("hex").slice(0, 32)}`;
      const changeLog = buildStudentChangeLog({ id: logId, actor: { uid: caller.uid, role: caller.role, name: actorName }, previous: student, student: { ...student, ...changes }, now });
      transaction.set(db.doc(`studentChangeLogs/${logId}`), changeLog);
      transaction.set(db.doc(`auditLogs/audit_${logId}`), buildServerAudit({ id: `audit_${logId}`, eventType: AUDIT_EVENT_TYPES.STUDENT_UPDATED,
        actor: { ...caller, name: actorName }, schoolId, schoolYearId, resourceType: "student", resourceId: student.id,
        metadata: { matricule: text(student.matricule), student: changeLog.studentName, fields: changeLog.fields.join(", "), changes: summarizeStudentChanges(changeLog), placement: "subclass" } }));
    }
    return { subclassId, placedCount: plans.length, studentIds: ids };
  });
}
