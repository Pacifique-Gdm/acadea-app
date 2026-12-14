// Liste « Élèves à placer » (maquette validée le 12/12/2026) : l'Administrateur ou le Secrétaire de l'école
// place des élèves dans une sous-classe OU (Humanités sans option) dans une option. Aucun déplacement automatique.
// - Sous-classe : seules les références de classe changent (sous-classe ; classe parent ou option si elles
//   manquaient), JAMAIS className ni option : frais, dû et arriérés identiques au centime.
// - Option : l'option change, donc les frais de l'option s'appliquent. L'effet « avant → après » est calculé
//   ici (mode "preview") et montré avant la confirmation. Un élève qui a déjà payé cette année est refusé :
//   seul le caissier change son option (rattachement de ses paiements).
import { createHash, randomUUID } from "node:crypto";
import { requireActiveSchoolYear } from "./schoolYear.js";
import { requiredStudentSection } from "./studentSection.js";
import { classSectionOf } from "../../src/utils/classSection.js";
import { buildStudentChangeLog } from "./studentChangeLog.js";
import { AUDIT_EVENT_TYPES, buildServerAudit } from "./serverAudit.js";
import { feeAppliesToHistoricalStudent } from "./financialTransactions.js";
import { toMoneyMinor } from "./money.js";
import { hasYearPayments } from "../../src/utils/classChangeGuard.js";
import { isHumanitiesLevel, placementClassLabel } from "../../src/utils/studentPlacement.js";

export const MAX_STUDENTS_PER_PLACEMENT = 100;
export const PAID_OPTION_MESSAGE = "a déjà payé cette année : seul le caissier peut changer son option.";
const ALLOWED_ROLES = ["school_admin", "secretary"];

function reject(message, statusCode = 400, code = "invalid-argument") {
  throw Object.assign(new Error(message), { statusCode, code });
}
const text = (value) => (typeof value === "string" ? value.trim() : "");
const safeId = (value) => (typeof value === "string" && /^[A-Za-z0-9_:.-]{1,200}$/.test(value) ? value : "");
const normalized = (value) => text(value).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").toLocaleLowerCase();
const optionOfKey = (key) => text(key).split("::").at(-1) ?? "";
const studentName = (student) => [student.nom, student.postnom, student.prenom].map(text).filter(Boolean).join(" ") || "Un élève";
const sciences = new Set(["science", "sciences", "scientifique", "section scientifique"]);
const optionIdentity = (value) => (sciences.has(normalized(value)) ? "sciences" : normalized(value));

/** Montant au format de l'écran : « 210 400,00 FC ». */
export function formatMinor(minor, currency) {
  const value = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(minor / 100).replace(/\s/g, " ");
  return currency === "USD" ? `${value} $` : `${value} FC`;
}

/** Total des frais de l'année qui s'appliquent à l'élève (rattachement par className + option, comme partout). */
export function yearFeesMinor(fees, student) {
  return fees.filter((fee) => Number(fee.amount) > 0 && feeAppliesToHistoricalStudent(fee, student))
    .reduce((sum, fee) => sum + toMoneyMinor(Number(fee.amount)), 0);
}

function parseBody(body, caller) {
  const schoolId = safeId(body?.schoolId);
  const schoolYearId = safeId(body?.schoolYearId);
  const subclassId = body?.subclassId === undefined ? "" : safeId(body.subclassId);
  const option = typeof body?.option === "string" ? body.option.trim().replace(/\s+/g, " ") : "";
  const parentClassId = body?.parentClassId === undefined ? "" : safeId(body.parentClassId);
  const mode = body?.mode === undefined ? "apply" : body.mode;
  const ids = Array.isArray(body?.studentIds) ? body.studentIds : [];
  if (!schoolId || !schoolYearId) reject("École et année requises.");
  if (!["preview", "apply"].includes(mode)) reject("Demande de placement invalide.");
  if (Boolean(subclassId) === Boolean(option)) reject("Choisissez une sous-classe ou une option.");
  if (option && (option.length > 120 || !parentClassId)) reject("Option ou classe invalide.");
  if (!ids.length || ids.length > MAX_STUDENTS_PER_PLACEMENT || ids.some((id) => !safeId(id)) || new Set(ids).size !== ids.length) {
    reject(`Choisissez entre 1 et ${MAX_STUDENTS_PER_PLACEMENT} élèves.`);
  }
  if (!ALLOWED_ROLES.includes(caller?.role) || caller.schoolId !== schoolId || !caller.uid) {
    reject("Placement des élèves réservé à l'Administrateur ou au Secrétaire de l'école.", 403, "permission-denied");
  }
  return { schoolId, schoolYearId, subclassId, option, parentClassId, mode, ids };
}

/** Place des élèves dans une sous-classe ou une option ; mode "preview" : rien n'est écrit, l'effet est renvoyé. */
export async function placeStudents({ db, caller, body }) {
  const { schoolId, schoolYearId, subclassId, option, parentClassId, mode, ids } = parseBody(body, caller);
  await requireActiveSchoolYear(db, schoolId, schoolYearId);
  const studentRefs = ids.map((id) => db.doc(`students/${id}`));
  return db.runTransaction(async (transaction) => {
    const [actorSnapshot, schoolSnapshot, yearSnapshot, targetSnapshot, ...studentSnapshots] = await Promise.all([
      transaction.get(db.doc(`users/${caller.uid}`)), transaction.get(db.doc(`schools/${schoolId}`)), transaction.get(db.doc(`schoolYears/${schoolYearId}`)),
      transaction.get(db.doc(`classes/${subclassId || parentClassId}`)), ...studentRefs.map((ref) => transaction.get(ref)),
    ]);
    const actor = actorSnapshot.exists ? actorSnapshot.data() : undefined;
    if (!actor || actor.role !== caller.role || actor.schoolId !== schoolId || actor.status === "inactive" || actor.active === false) {
      reject("Compte utilisateur inactif ou hors périmètre.", 403, "permission-denied");
    }
    const school = schoolSnapshot.exists ? schoolSnapshot.data() : {};
    const currency = yearSnapshot.data()?.currency === "USD" || (yearSnapshot.data()?.currency !== "CDF" && school.currency === "USD") ? "USD" : "CDF";
    const target = targetSnapshot.exists ? targetSnapshot.data() : undefined;
    let parent;
    let subclass;
    let optionLabel = "";
    let optionKey = "";
    if (subclassId) {
      subclass = target;
      if (!subclass || subclass.schoolId !== schoolId || subclass.schoolYearId !== schoolYearId || subclass.active === false
        || !text(subclass.parentClassId) || !text(subclass.subClassLabel)) reject("Sous-classe introuvable ou hors périmètre.", 404, "not-found");
      const parentSnapshot = await transaction.get(db.doc(`classes/${subclass.parentClassId}`));
      parent = parentSnapshot.exists ? { ...parentSnapshot.data(), id: subclass.parentClassId } : undefined;
    } else {
      parent = target ? { ...target, id: parentClassId } : undefined;
      if (parent && !isHumanitiesLevel(parent.name)) reject("Une option se choisit seulement en Humanités.", 409, "failed-precondition");
      optionLabel = (Array.isArray(school.schoolOptions) ? school.schoolOptions : []).filter((item) => typeof item === "string")
        .find((item) => optionIdentity(item) === optionIdentity(option)) ?? "";
      if (!optionLabel) reject("Cette option n'existe pas dans l'école.", 409, "invalid-option");
      const siblings = await transaction.get(db.collection("classes").where("parentClassId", "==", parentClassId));
      const known = siblings.docs.map((snapshot) => snapshot.data()).find((item) => item.schoolId === schoolId && item.active !== false
        && text(item.classOptionKey) && optionIdentity(item.option || optionOfKey(item.classOptionKey)) === optionIdentity(optionLabel));
      optionKey = text(known?.classOptionKey) || `${parentClassId}::${optionLabel.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLocaleLowerCase()}`;
    }
    if (!parent || parent.schoolId !== schoolId || parent.schoolYearId !== schoolYearId || parent.parentClassId || parent.active === false) {
      reject("Classe parent invalide.", 409, "failed-precondition");
    }
    const subclassOption = subclass ? optionIdentity(subclass.option || optionOfKey(subclass.classOptionKey)) : "";
    // 14/12/2026 (oui de Pacifique) : section de la classe par la règle unique des classes (jamais « Primaire » par défaut).
    const placementSection = subclass ? classSectionOf({ ...subclass, id: subclassId }, parent) : classSectionOf(parent);
    const students = studentSnapshots.map((snapshot, index) => {
      const student = snapshot.exists ? { ...snapshot.data(), id: ids[index] } : undefined;
      if (!student || student.schoolId !== schoolId || student.schoolYearId !== schoolYearId) reject("Élève introuvable dans cette année.", 404, "not-found");
      const name = studentName(student);
      if (String(student.status ?? "ACTIVE").toUpperCase() !== "ACTIVE" || student.deletedAt || student.archivedAt) reject(`${name} n'est plus actif.`, 409, "failed-precondition");
      const sameParent = text(student.classId) ? student.classId === parent.id : normalized(student.className) === normalized(parent.name);
      if (!sameParent) reject(`${name} n'est pas dans la ${text(parent.name)}.`, 409, "failed-precondition");
      if (subclass) {
        if (text(student.subClassId)) reject(`${name} est déjà dans une sous-classe. Actualisez la liste.`, 409, "already-placed");
        if (isHumanitiesLevel(student.className)) {
          if (!text(student.option)) reject(`${name} n'a pas encore d'option : choisissez d'abord son option.`, 409, "missing-option");
          if (!subclassOption || optionIdentity(student.option) !== subclassOption) reject(`Cette sous-classe n'est pas dans l'option de ${name}.`, 409, "failed-precondition");
        } else if (text(subclass.classOptionKey)) reject(`Cette sous-classe n'est pas dans la classe de ${name}.`, 409, "failed-precondition");
      } else if (text(student.option)) reject(`${name} a déjà une option. Actualisez la liste.`, 409, "already-placed");
      return student;
    });
    // Frais de l'année et paiements de l'année (lecture seule) : effet avant → après, refus des élèves qui ont payé.
    const [feesSnapshot, ...paymentChunks] = await Promise.all([
      transaction.get(db.collection("feeTypes").where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId)),
      ...(option ? Array.from({ length: Math.ceil(ids.length / 30) }, (_, index) => transaction.get(db.collection("payments").where("studentId", "in", ids.slice(index * 30, index * 30 + 30)))) : []),
    ]);
    const fees = feesSnapshot.docs.map((snapshot) => snapshot.data());
    const payments = paymentChunks.flatMap((chunk) => chunk.docs.map((snapshot) => snapshot.data()));
    const plans = students.map((student) => {
      const changes = {};
      if (subclass) {
        changes.subClassId = subclassId;
        if (!text(student.classId)) changes.classId = parent.id;
        if (text(subclass.classOptionKey) && student.classOptionKey !== subclass.classOptionKey) changes.classOptionKey = subclass.classOptionKey;
      } else {
        changes.option = optionLabel;
        changes.classOptionKey = optionKey;
        if (!text(student.classId)) changes.classId = parent.id;
      }
      if (!text(student.section)) changes.section = requiredStudentSection(student, placementSection);
      const after = { ...student, ...changes };
      return {
        student, changes,
        feesBeforeMinor: yearFeesMinor(fees, student),
        feesAfterMinor: yearFeesMinor(fees, after),
        paid: Boolean(option) && hasYearPayments(payments, student.id, schoolId, schoolYearId),
      };
    });
    const summary = plans.map((plan) => ({ id: plan.student.id, name: studentName(plan.student), matricule: text(plan.student.matricule),
      feesBeforeMinor: plan.feesBeforeMinor, feesAfterMinor: plan.feesAfterMinor, refused: plan.paid ? "paid" : undefined }));
    const targetLabel = subclass ? text(subclass.name) || `${text(parent.name)} - ${text(subclass.subClassLabel)}` : `${text(parent.name)} ${optionLabel}`;
    if (mode === "preview") return { mode, currency, target: targetLabel, students: summary };
    const paid = plans.find((plan) => plan.paid);
    if (paid) reject(`${studentName(paid.student)} ${PAID_OPTION_MESSAGE}`, 409, "paid-option-change");
    const now = new Date().toISOString();
    const actorName = text(actor.name) || text(actor.email) || caller.uid;
    for (const plan of plans) {
      const { student, changes } = plan;
      transaction.update(db.doc(`students/${student.id}`), { ...changes, updatedAt: now, updatedBy: caller.uid });
      const logId = `stu_${createHash("sha256").update(`${caller.uid}\0${student.id}\0${now}\0${randomUUID()}`).digest("hex").slice(0, 32)}`;
      const changeLog = buildStudentChangeLog({ id: logId, actor: { uid: caller.uid, role: caller.role, name: actorName }, previous: student, student: { ...student, ...changes }, now });
      const feeChange = plan.feesBeforeMinor === plan.feesAfterMinor ? "" : ` · Frais de l'année : ${formatMinor(plan.feesBeforeMinor, currency)} → ${formatMinor(plan.feesAfterMinor, currency)}`;
      transaction.set(db.doc(`studentChangeLogs/${logId}`), changeLog);
      transaction.set(db.doc(`auditLogs/audit_${logId}`), buildServerAudit({ id: `audit_${logId}`, eventType: AUDIT_EVENT_TYPES.STUDENT_UPDATED,
        actor: { ...caller, name: actorName }, schoolId, schoolYearId, resourceType: "student", resourceId: student.id,
        metadata: { matricule: text(student.matricule), student: changeLog.studentName, fields: changeLog.fields.join(", "),
          // De quelle classe à quelle classe : « 7ème CTEB → 7ème CTEB - A » (qui et quand : auteur et date de la trace).
          changes: `Élève placé — ${placementClassLabel(student)} → ${subclass ? targetLabel : placementClassLabel({ ...student, ...changes })}${feeChange}`,
          placement: subclass ? "subclass" : "option" } }));
    }
    return { mode, currency, target: targetLabel, subclassId: subclassId || undefined, option: optionLabel || undefined, placedCount: plans.length, studentIds: ids, students: summary };
  });
}

/** Nom d'origine (premier lot) : placement dans une sous-classe. */
export function placeStudentsInSubclass(input) {
  return placeStudents(input);
}
