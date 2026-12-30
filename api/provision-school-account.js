import { createHash } from "node:crypto";
import { randomId as uid } from "./_lib/randomId.js";
import { firebaseAdminPublicError, initAdmin } from "./_lib/firebaseAdmin.js";
import { AUDIT_EVENT_TYPES, buildServerAudit } from "./_lib/serverAudit.js";
import { API_RATE_LIMITS, enforceApiRateLimit, sendRateLimitError } from "./_lib/rateLimit.js";
import { requireActiveSchoolYear } from "./_lib/schoolYear.js";
import { consultYearPassages, importArchivedStudents, reenrollTerminalStudent, resolveExamPending } from "./_lib/archivedStudentsImport.js";
import { requireActiveApiUser, verifyActorIdToken } from "./_lib/activeUser.js";
import { deleteSchoolSubclass } from "./_lib/schoolSubclassDeletion.js";
import { removeSchoolOption } from "./_lib/schoolOptionRemoval.js";
import { createSchoolSubclasses } from "./_lib/schoolSubclassCreation.js";
import { saveManualStudent } from "./_lib/manualStudentSave.js";
import { placeStudents } from "./_lib/studentSubclassPlacement.js";
import { saveStudyAssignments, setStudyAssignmentActive } from "./_lib/studyAssignmentGrants.js";
import { findProvisioningReceipt, provisioningReceipt, provisioningRequestId } from "./_lib/provisioningReceipt.js";
import { createAuthUserOnce } from "./_lib/accountEmailLock.js";
import { confirmationMatches } from "./_lib/confirmationPhrase.js";
import { recordOwnPasswordChange } from "./_lib/userAccountAdmin.js";
import { personnelGenderProblem, readPersonName } from "./_lib/personName.js";
import { FieldValue } from "firebase-admin/firestore";
import { NO_SECTION_ASSIGNED_MESSAGE, SECTIONS_REQUIRED_MESSAGE, isSectionRole } from "../src/utils/sectionRoles.js";
import { getSchoolSections as authoritySchoolSections } from "./_lib/sectionAuthority.js";
import { updateParentAccount } from "./_lib/parentAccountUpdate.js";
import { readStaffSchedule, saveStaffSchedule } from "./_lib/staffSchedule.js";
import { cancelManualDeparture, readDepartureReasons, readDepartures, recordManualDeparture } from "./_lib/manualDeparture.js";
import { requestPresenceRound } from "./_lib/presenceRound.js";
import { readStudentPresence } from "./_lib/studentPresence.js";
import { deleteSchoolLeave, readSchoolLeave, saveSchoolPause, saveStaffLeave } from "./_lib/schoolLeave.js";
import { readStudentAbsences, saveStudentAbsence } from "./_lib/studentAbsence.js";
import { recordStaffManualAttendance } from "./_lib/staffManualAttendance.js";
import { BiometricSyncError, acceptPassageTime, assignBiometricNumber, countPastPassages, ignorePassages, readBiometricConnection, readBiometricOverview, readPersonEnrollment, readPlatformPassages, readPlatformTerminals } from "./_lib/biometricSync.js";

// Lots 10 et 11 : conseillers, créés par l'administrateur de l'école seulement.
export const ADVISOR_ACCOUNT_ROLES = ["pedagogical_advisor", "orientation_advisor"];
const allowedRoles = new Set(["school_admin", "cashier", "discipline_director", "study_director", "secretary", "teacher", "parent", ...ADVISOR_ACCOUNT_ROLES]);
const parentDeleteConfirmation = "SUPPRIMER LE PARENT";
const parentLinkConfirmation = "LIER À CE PARENT";
const parentUnlinkConfirmation = "DÉLIER LE PARENT";
const parentStudentUnlinkConfirmation = "DÉLIER À CET ÉLÈVE";
const adminRemovalConfirmation = "SUPPRIMER ADMINISTRATEUR";
const internalPersonnelRoles = new Set(["school_admin", "cashier", "discipline_director", "study_director", "secretary", "teacher", ...ADVISOR_ACCOUNT_ROLES]);
const schoolSections = new Set(["Maternelle", "Primaire", "CTEB", "Secondaire"]);
const serviceJobTitles = new Set(["Vigile", "Gardien", "Agent de sécurité", "Agent d'entretien", "Personnel de ménage", "Intendant", "Jardinier", "Technicien", "Agent de maintenance"]);
const privilegedJobTitle = /\b(admin(?:istrateur)?|enseignant|professeur|directeur|caissier|secretaire|parent|coordinateur|coordination)\b/i;

export function normalizeServiceJobTitle(jobTitle, otherJobTitle) {
  const selected = normalizeText(jobTitle);
  if (serviceJobTitles.has(selected)) return selected;
  if (selected !== "Autre fonction") throw Object.assign(new Error("Fonction de service non autorisée."), { statusCode: 400, code: "invalid-argument" });
  const other = normalizeText(otherJobTitle);
  const comparable = other.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (!other || other.length > 150 || privilegedJobTitle.test(comparable)) throw Object.assign(new Error("Autre fonction de service invalide ou réservée à un compte Acadéa."), { statusCode: 400, code: "invalid-argument" });
  return other;
}

function servicePhoneKey(schoolId, phone) {
  const digits = phone.replace(/\D/g, "");
  return `${schoolId}__${createHash("sha256").update(digits).digest("hex")}`;
}

function servicePhoneDigits(value) {
  return typeof value === "string" || typeof value === "number" ? String(value).replace(/\D/g, "") : "";
}

function requireServicePhone(phone) {
  const normalized = normalizeText(phone);
  if (!/^\+?[0-9][0-9 ()-]*$/.test(normalized) || normalized.replace(/\D/g, "").length < 6 || normalized.length > 50) {
    throw Object.assign(new Error("Téléphone du personnel invalide."), { statusCode: 400, code: "invalid-argument" });
  }
  return normalized;
}

function normalizeSchoolSection(value) {
  const normalized = normalizeText(value).toLowerCase();
  if (normalized === "maternelle") return "Maternelle";
  if (normalized === "primaire") return "Primaire";
  if (normalized === "cteb" || normalized === "cetb") return "CTEB";
  if (normalized === "secondaire") return "Secondaire";
  return undefined;
}

function parseJsonBody(raw) { try { const parsed = JSON.parse(raw || "{}"); if (parsed && typeof parsed === "object") return parsed; } catch { /* réponse uniforme ci-dessous */ } throw Object.assign(new Error("Corps JSON invalide."), { statusCode: 400, code: "invalid-argument" }); }
async function readBody(req) {
  if (req.body === null) throw Object.assign(new Error("Corps JSON invalide."), { statusCode: 400, code: "invalid-argument" });
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return parseJsonBody(req.body);

  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const rawBody = Buffer.concat(chunks).toString("utf8");
  return parseJsonBody(rawBody);
}

function sendJson(res, statusCode, body) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(body));
}


function normalizeText(value) {
  return String(value ?? "").trim();
}

function normalizeEmail(value) {
  return normalizeText(value).toLowerCase();
}

function optionalText(value, maxLength = 500) {
  const normalized = normalizeText(value);
  if (normalized.length > maxLength) throw Object.assign(new Error("Une information administrative est trop longue."), { statusCode: 400, code: "invalid-argument" });
  return normalized || null;
}

function normalizePersonnelProfile(value = {}) {
  const graduationYear = value.graduationYear === "" || value.graduationYear == null ? null : Number(value.graduationYear);
  if (graduationYear !== null && (!Number.isInteger(graduationYear) || graduationYear < 1900 || graduationYear > new Date().getFullYear() + 10)) throw Object.assign(new Error("Année d'obtention invalide."), { statusCode: 400, code: "invalid-argument" });
  const gender = optionalText(value.gender, 20);
  if (gender && !["F", "M", "Autre"].includes(gender)) throw Object.assign(new Error("Sexe invalide."), { statusCode: 400, code: "invalid-argument" });
  return {
    photoUrl: optionalText(value.photoUrl, 2000), photoPath: optionalText(value.photoPath, 500),
    lastName: optionalText(value.lastName, 150), middleName: optionalText(value.middleName, 150), firstName: optionalText(value.firstName, 150),
    jobTitle: optionalText(value.jobTitle, 150), gender,
    birthDate: optionalText(value.birthDate, 10), birthPlace: optionalText(value.birthPlace, 150), address: optionalText(value.address, 500),
    engagementDate: optionalText(value.engagementDate, 10), contractType: optionalText(value.contractType, 100),
    educationLevel: optionalText(value.educationLevel, 150), diploma: optionalText(value.diploma, 200), specialty: optionalText(value.specialty, 200),
    trainingInstitution: optionalText(value.trainingInstitution, 250), graduationYear,
    emergencyContactName: optionalText(value.emergencyContactName, 200), emergencyContactRelationship: optionalText(value.emergencyContactRelationship, 100),
    emergencyContactPhone: optionalText(value.emergencyContactPhone, 50), observations: optionalText(value.observations, 3000),
  };
}

export function normalizeSectionIds(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw Object.assign(new Error("Sections invalides."), { statusCode: 400, code: "invalid-argument" });
  const normalized = [...new Set(value.map(normalizeText).filter(Boolean).map(normalizeSchoolSection))];
  if (normalized.some((section) => !section || !schoolSections.has(section))) throw Object.assign(new Error("Section invalide."), { statusCode: 400, code: "invalid-argument" });
  return normalized;
}

// Lot 2 (Direction des études) : fonctions affichées pour un compte study_director (le rôle ne change pas).
export const STUDY_FUNCTIONS = new Set(["director_of_studies", "prefect_of_studies", "primary_director", "nursery_director"]);

/** Lot 2 : un directeur qui a des sections ne crée ou ne modifie un enseignant que dans SES sections.
 * Un compte historique sans section garde son périmètre non borné (même règle que l'écran et les règles de sécurité). */
export function assertStudyDirectorSections(directorProfile, sectionIds, currentSectionIds = []) {
  const raw = Array.isArray(directorProfile?.sectionIds) && directorProfile.sectionIds.length ? directorProfile.sectionIds : (directorProfile?.section ? [directorProfile.section] : []);
  const own = raw.map(normalizeText).filter(Boolean).map(normalizeSchoolSection).filter(Boolean);
  // 14/12/2026 (oui de Pacifique) : un compte de Direction sans section n'agit sur aucun enseignant.
  if (!own.length) throw Object.assign(new Error(NO_SECTION_ASSIGNED_MESSAGE), { statusCode: 403, code: "permission-denied" });
  const outside = (list) => list.some((section) => !own.includes(normalizeSchoolSection(normalizeText(section))));
  if (!sectionIds.length || outside(sectionIds) || outside(currentSectionIds)) {
    throw Object.assign(new Error("Vous pouvez créer ou modifier un enseignant uniquement dans vos sections."), { statusCode: 403, code: "permission-denied" });
  }
}

/**
 * 14/12/2026 (oui de Pacifique) : archiver ou réactiver un enseignant, même contrôle de section que créer et modifier.
 * Un Directeur (ou le Préfet) qui couvre toutes les sections de l'école agit pour toute l'école ;
 * sinon l'enseignant doit avoir au moins une section, toutes dans les sections du Directeur.
 * Un compte de Direction sans section n'agit sur aucun enseignant (oui de Pacifique du 14/12/2026).
 */
export function assertStudyDirectorTeacherStatusScope(directorProfile, school, teacherSectionIds = []) {
  const raw = Array.isArray(directorProfile?.sectionIds) && directorProfile.sectionIds.length ? directorProfile.sectionIds : (directorProfile?.section ? [directorProfile.section] : []);
  const own = raw.map(normalizeText).filter(Boolean).map(normalizeSchoolSection).filter(Boolean);
  if (!own.length) throw Object.assign(new Error(NO_SECTION_ASSIGNED_MESSAGE), { statusCode: 403, code: "permission-denied" });
  const schoolSections = authoritySchoolSections(school ?? {});
  if (schoolSections.length && schoolSections.every((section) => own.includes(section))) return;
  const teacherSections = teacherSectionIds.map(normalizeText).filter(Boolean).map(normalizeSchoolSection).filter(Boolean);
  if (!teacherSections.length || teacherSections.some((section) => !own.includes(section))) {
    throw Object.assign(new Error("Vous pouvez archiver ou réactiver un enseignant uniquement dans vos sections."), { statusCode: 403, code: "permission-denied" });
  }
}

/** Lot A : seul l'administrateur de l'école change les sections d'un compte existant.
 * La Direction des études peut modifier le reste de la fiche d'un enseignant, pas ses sections. */
export function assertSectionsUnchangedByStudyDirector(sectionIds, currentSectionIds = []) {
  const clean = (list) => [...new Set(list.map(normalizeText).filter(Boolean).map(normalizeSchoolSection).filter(Boolean))].sort();
  if (clean(sectionIds).join("|") !== clean(currentSectionIds).join("|")) {
    throw Object.assign(new Error("Seul l'administrateur de l'école peut modifier les sections d'un enseignant existant."), { statusCode: 403, code: "permission-denied" });
  }
}

function configuredSchoolSections(school = {}) {
  const canonical = (value) => {
    const normalized = normalizeText(value).toLowerCase();
    if (normalized === "maternelle uniquement") return "Maternelle uniquement";
    if (normalized === "primaire uniquement") return "Primaire uniquement";
    if (normalized === "cteb uniquement" || normalized === "cetb uniquement") return "CTEB uniquement";
    if (normalized === "secondaire uniquement") return "Secondaire uniquement";
    if (normalized === "cteb et secondaire") return "CTEB et Secondaire";
    return normalizeSchoolSection(value) ?? normalized;
  };
  const levels = Array.isArray(school.educationLevels) ? school.educationLevels.map(canonical) : [];
  const type = canonical(school.schoolType);
  if (type === "mixte" || levels.includes("mixte")) return [...schoolSections];
  const mapped = [...schoolSections].filter((section) => levels.includes(section));
  if (mapped.length) return mapped;
  if (type === "Secondaire") return ["Maternelle", "Primaire", "CTEB", "Secondaire"];
  if (type === "CTEB") return ["Maternelle", "Primaire", "CTEB"];
  if (type === "CTEB et Secondaire") return ["CTEB", "Secondaire"];
  if (type === "Primaire") return ["Maternelle", "Primaire"];
  const only = type.replace(" uniquement", "");
  return schoolSections.has(only) ? [only] : [...schoolSections];
}

function assertSectionsBelongToSchool(sectionIds, school) {
  const available = configuredSchoolSections(school);
  if (sectionIds.some((section) => !available.includes(section))) throw Object.assign(new Error("Une section ne fait pas partie de cette école."), { statusCode: 400, code: "invalid-argument" });
}

async function commitBatches(db, refs, buildUpdate) {
  let deletedCount = 0;
  for (let index = 0; index < refs.length; index += 450) {
    const batch = db.batch();
    refs.slice(index, index + 450).forEach((ref) => {
      buildUpdate(batch, ref);
      deletedCount += 1;
    });
    await batch.commit();
  }
  return deletedCount;
}

// 19/12/2026 (demande de Pacifique) : tout NOUVEAU compte du personnel reçoit son matricule PER-NNNNNN dès la
// création, pris dans le compteur de l'école (le même que pour le personnel de service et la modification).
// Le compteur et la fiche du personnel sont écrits dans une seule transaction : jamais deux fois le même numéro.
// Jamais de matricule pour un parent, un élève, la Coordination ou le Super admin (ils ne passent pas par ici).
export const formatPersonnelMatricule = (next) => `PER-${String(next).padStart(6, "0")}`;

export async function allocatePersonnelMatricule(db, { schoolId, personnelId, callerUid, now }) {
  const counterRef = db.doc(`schools/${schoolId}/counters/personnelMatricules`);
  const profileRef = db.doc(`personnelProfiles/${personnelId}`);
  return db.runTransaction(async (transaction) => {
    const [counterSnapshot, profileSnapshot] = await Promise.all([transaction.get(counterRef), transaction.get(profileRef)]);
    const existing = profileSnapshot?.exists ? profileSnapshot.data?.() : undefined;
    if (existing?.matricule) return existing.matricule;
    const next = Number(counterSnapshot?.data?.()?.lastNumber ?? 0) + 1;
    const matricule = formatPersonnelMatricule(next);
    transaction.set(counterRef, { lastNumber: next, updatedAt: now, updatedBy: callerUid }, { merge: true });
    transaction.create(profileRef, { id: personnelId, schoolId, personnelId, matricule, createdAt: now, createdBy: callerUid, updatedAt: now, updatedBy: callerUid });
    return matricule;
  });
}

async function cleanup({ auth, db, authUid, refs }) {
  const tasks = [];
  if (authUid) tasks.push(auth.deleteUser(authUid));
  for (const ref of refs) tasks.push(db.doc(ref).delete());
  await Promise.allSettled(tasks);
}

// Lot C : allowCashier ouvre au caissier les actions de la fiche élève (mêmes droits que le secrétaire).
async function assertAuthorizedCaller({ db, caller, schoolId, allowSecretary = false, allowCashier = false, allowStudyDirectorTeacher = false, targetRole = "" }) {
  const studyDirectorTeacher = allowStudyDirectorTeacher && targetRole === "teacher" && caller.role === "study_director";
  if (caller.role !== "school_admin" && caller.role !== "super_admin" && !(allowSecretary && caller.role === "secretary") && !(allowCashier && caller.role === "cashier") && !studyDirectorTeacher) {
    throw Object.assign(new Error("Action réservée à un administrateur autorisé."), { statusCode: 403 });
  }

  if ((caller.role === "school_admin" || caller.role === "secretary" || caller.role === "cashier" || studyDirectorTeacher) && caller.schoolId !== schoolId) {
    throw Object.assign(new Error("Action refusée pour cette école."), { statusCode: 403 });
  }

  const schoolSnapshot = await db.doc(`schools/${schoolId}`).get();
  if (!schoolSnapshot.exists) {
    throw Object.assign(new Error("École introuvable."), { statusCode: 400 });
  }
  if (["deleting", "inactive", "suspended"].includes(schoolSnapshot.data()?.status)) {
    throw Object.assign(new Error("Cette école n'accepte plus de nouveaux comptes."), { statusCode: 409, code: "failed-precondition" });
  }
  if (studyDirectorTeacher) {
    const callerSnapshot = await db.doc(`users/${caller.uid}`).get();
    const profile = callerSnapshot.data();
    if (!callerSnapshot.exists || profile?.role !== "study_director" || profile?.schoolId !== schoolId || profile?.status === "inactive" || profile?.active === false) {
      throw Object.assign(new Error("Compte Directeur des études non autorisé."), { statusCode: 403, code: "permission-denied" });
    }
    return profile;
  }
}

async function deleteParentAccount({ auth, db, caller, body }) {
  const schoolId = normalizeText(body.schoolId);
  const parentId = normalizeText(body.parentId);
  const confirmation = normalizeText(body.confirmation);

  if (!schoolId || !parentId) {
    throw Object.assign(new Error("École et parent requis."), { statusCode: 400 });
  }
  if (confirmation !== parentDeleteConfirmation) {
    throw Object.assign(new Error("Confirmation de suppression invalide."), { statusCode: 400 });
  }

  await assertAuthorizedCaller({ db, caller, schoolId, allowSecretary: true });

  const parentRef = db.doc(`parents/${parentId}`);
  const parentSnapshot = await parentRef.get();
  if (!parentSnapshot.exists) {
    throw Object.assign(new Error("Parent introuvable."), { statusCode: 404 });
  }
  const parent = parentSnapshot.data();
  if (parent.schoolId !== schoolId) {
    throw Object.assign(new Error("Parent hors de cette école."), { statusCode: 403 });
  }

  const authUid = normalizeText(parent.userId);
  let authStatus = authUid ? "skipped" : "missing-uid";
  let authError = "";
  if (authUid) {
    try {
      await auth.deleteUser(authUid);
      authStatus = "deleted";
    } catch (error) {
      if (error?.code === "auth/user-not-found") {
        authStatus = "already-missing";
      } else {
        authStatus = "failed";
        authError = error?.code ?? error?.message ?? "auth-delete-failed";
      }
    }
  }

  const userRefs = [];
  if (authUid) userRefs.push(db.doc(`users/${authUid}`));
  const linkedUserSnapshots = await db.collection("users").where("schoolId", "==", schoolId).where("parentId", "==", parentId).get();
  linkedUserSnapshots.docs.forEach((docSnapshot) => {
    if (!userRefs.some((ref) => ref.path === docSnapshot.ref.path)) userRefs.push(docSnapshot.ref);
  });

  const studentSnapshots = await db.collection("students").where("schoolId", "==", schoolId).where("parentId", "==", parentId).get();
  let firestoreUpdatedCount = 0;
  if (!studentSnapshots.empty) {
    firestoreUpdatedCount += await commitBatches(db, studentSnapshots.docs.map((docSnapshot) => docSnapshot.ref), (batch, ref) => {
      batch.update(ref, { parentId: null });
    });
  }

  const deleteRefs = [parentRef, ...userRefs];
  firestoreUpdatedCount += await commitBatches(db, deleteRefs, (batch, ref) => {
    batch.delete(ref);
  });

  const auditRef = db.collection("auditLogs").doc(uid("audit"));
  await auditRef.create(buildServerAudit({ eventType: AUDIT_EVENT_TYPES.USER_DELETED, actor: caller, schoolId, resourceType: "parent", resourceId: parentId, metadata: { authStatus } }));

  const status = authStatus === "failed" ? "partial" : "complete";
  return {
    status,
    parentId,
    authUid: authUid || undefined,
    authStatus,
    authError: authError || undefined,
    firestoreDeletedCount: deleteRefs.length,
    firestoreUpdatedCount,
  };
}

export async function unlinkParentFromStudent({ db, caller, body }) {
  const schoolId = normalizeText(body.schoolId);
  const schoolYearId = normalizeText(body.schoolYearId);
  const studentId = normalizeText(body.studentId);
  const parentId = normalizeText(body.parentId);
  const confirmation = String(body.confirmation ?? "");

  if (!schoolId || !schoolYearId || !studentId || !parentId) {
    throw Object.assign(new Error("École, année scolaire, élève et parent requis."), { statusCode: 400, code: "invalid-argument" });
  }
  if (!confirmationMatches(confirmation, parentUnlinkConfirmation) && !confirmationMatches(confirmation, parentStudentUnlinkConfirmation)) {
    throw Object.assign(new Error("Veuillez saisir exactement la confirmation de déliaison demandée."), { statusCode: 400, code: "invalid-confirmation" });
  }
  if (!caller?.uid || !["school_admin", "secretary", "cashier"].includes(caller.role)) {
    throw Object.assign(new Error("Action réservée à un Administrateur, un Secrétaire ou un Caissier autorisé."), { statusCode: 403, code: "permission-denied" });
  }
  if (caller.schoolId !== schoolId) {
    throw Object.assign(new Error("Action refusée pour cette école."), { statusCode: 403, code: "permission-denied" });
  }

  await assertAuthorizedCaller({ db, caller, schoolId, allowSecretary: true, allowCashier: true });
  await requireActiveSchoolYear(db, schoolId, schoolYearId);

  const callerRef = db.doc(`users/${caller.uid}`);
  const studentRef = db.doc(`students/${studentId}`);
  const parentRef = db.doc(`parents/${parentId}`);
  const parentUsersQuery = db.collection("users").where("schoolId", "==", schoolId).where("parentId", "==", parentId);
  const auditRef = db.collection("auditLogs").doc(uid("audit"));
  const now = new Date().toISOString();

  return db.runTransaction(async (transaction) => {
    const [callerSnapshot, studentSnapshot, parentSnapshot, parentUsersSnapshot] = await Promise.all([
      transaction.get(callerRef),
      transaction.get(studentRef),
      transaction.get(parentRef),
      transaction.get(parentUsersQuery),
    ]);
    const callerProfile = callerSnapshot.exists ? callerSnapshot.data() : undefined;
    if (!callerProfile
      || callerProfile.schoolId !== schoolId
      || callerProfile.role !== caller.role
      || callerProfile.status === "inactive"
      || callerProfile.active === false) {
      throw Object.assign(new Error("Compte utilisateur inactif ou non autorisé."), { statusCode: 403, code: "permission-denied" });
    }
    if (!studentSnapshot.exists) {
      throw Object.assign(new Error("Élève introuvable."), { statusCode: 404, code: "student-not-found" });
    }
    if (!parentSnapshot.exists) {
      throw Object.assign(new Error("Parent introuvable."), { statusCode: 404, code: "parent-not-found" });
    }

    const student = studentSnapshot.data();
    const parent = parentSnapshot.data();
    if (student.schoolId !== schoolId || parent.schoolId !== schoolId) {
      throw Object.assign(new Error("Élève ou parent hors de cette école."), { statusCode: 403, code: "permission-denied" });
    }
    // Parent profiles predate the annual student transition and can retain the
    // source year's schoolYearId while their studentIds contains the promoted
    // student. The student is the annual authority; the relation and tenant
    // checks below still prevent cross-school or unrelated-parent mutations.
    if (student.schoolYearId !== schoolYearId) {
      throw Object.assign(new Error("Élève hors de l’année scolaire active."), { statusCode: 409, code: "school-year-mismatch" });
    }
    if (student.parentId !== parentId || !Array.isArray(parent.studentIds) || !parent.studentIds.includes(studentId)) {
      throw Object.assign(new Error("Ce parent n’est plus lié à cet élève."), { statusCode: 409, code: "parent-link-not-found" });
    }

    const remainingStudentIds = parent.studentIds.filter((linkedStudentId) => linkedStudentId !== studentId);
    transaction.update(studentRef, { parentId: null, updatedAt: now, updatedBy: caller.uid });
    transaction.update(parentRef, { studentIds: remainingStudentIds, updatedAt: now, updatedBy: caller.uid });
    parentUsersSnapshot.docs.forEach((snapshot) => {
      const userProfile = snapshot.data();
      if (userProfile.role !== "parent") return;
      const currentStudentIds = Array.isArray(userProfile.studentIds) ? userProfile.studentIds : parent.studentIds;
      transaction.update(snapshot.ref, { studentIds: currentStudentIds.filter((linkedStudentId) => linkedStudentId !== studentId), updatedAt: now });
    });
    transaction.create(auditRef, buildServerAudit({
      id: auditRef.id,
      eventType: AUDIT_EVENT_TYPES.PARENT_UNLINKED_FROM_STUDENT,
      actor: caller,
      schoolId,
      schoolYearId,
      resourceType: "student-parent-link",
      resourceId: `${studentId}:${parentId}`,
      metadata: { studentId, parentId },
    }));

    return { studentId, parentId, parentStudentIds: remainingStudentIds, auditLogId: auditRef.id };
  });
}

export async function linkParentToStudent({ db, caller, body }) {
  const schoolId = normalizeText(body.schoolId);
  const schoolYearId = normalizeText(body.schoolYearId);
  const studentId = normalizeText(body.studentId);
  const parentId = normalizeText(body.parentId);
  const confirmation = String(body.confirmation ?? "");

  if (!schoolId || !schoolYearId || !studentId || !parentId) {
    throw Object.assign(new Error("École, année scolaire, élève et parent requis."), { statusCode: 400, code: "invalid-argument" });
  }
  if (!confirmationMatches(confirmation, parentLinkConfirmation)) {
    throw Object.assign(new Error("Veuillez saisir exactement la confirmation de liaison demandée."), { statusCode: 400, code: "invalid-confirmation" });
  }
  if (!caller?.uid || !["school_admin", "secretary", "cashier"].includes(caller.role)) {
    throw Object.assign(new Error("Action réservée à un Administrateur, un Secrétaire ou un Caissier autorisé."), { statusCode: 403, code: "permission-denied" });
  }
  if (caller.schoolId !== schoolId) {
    throw Object.assign(new Error("Action refusée pour cette école."), { statusCode: 403, code: "permission-denied" });
  }

  await assertAuthorizedCaller({ db, caller, schoolId, allowSecretary: true, allowCashier: true });
  await requireActiveSchoolYear(db, schoolId, schoolYearId);

  const callerRef = db.doc(`users/${caller.uid}`);
  const studentRef = db.doc(`students/${studentId}`);
  const parentRef = db.doc(`parents/${parentId}`);
  const parentUsersQuery = db.collection("users").where("schoolId", "==", schoolId).where("role", "==", "parent");
  const auditRef = db.collection("auditLogs").doc(uid("audit"));
  const now = new Date().toISOString();

  return db.runTransaction(async (transaction) => {
    const [callerSnapshot, studentSnapshot, parentSnapshot, parentUsersSnapshot] = await Promise.all([
      transaction.get(callerRef),
      transaction.get(studentRef),
      transaction.get(parentRef),
      transaction.get(parentUsersQuery),
    ]);
    const callerProfile = callerSnapshot.exists ? callerSnapshot.data() : undefined;
    if (!callerProfile
      || callerProfile.schoolId !== schoolId
      || callerProfile.role !== caller.role
      || callerProfile.status === "inactive"
      || callerProfile.active === false) {
      throw Object.assign(new Error("Compte utilisateur inactif ou non autorisé."), { statusCode: 403, code: "permission-denied" });
    }
    if (!studentSnapshot.exists) {
      throw Object.assign(new Error("Élève introuvable."), { statusCode: 404, code: "student-not-found" });
    }
    if (!parentSnapshot.exists) {
      throw Object.assign(new Error("Parent introuvable."), { statusCode: 404, code: "parent-not-found" });
    }

    const student = studentSnapshot.data();
    const parent = parentSnapshot.data();
    if (student.schoolId !== schoolId || parent.schoolId !== schoolId) {
      throw Object.assign(new Error("Élève ou parent hors de cette école."), { statusCode: 403, code: "permission-denied" });
    }
    if (student.schoolYearId !== schoolYearId) {
      throw Object.assign(new Error("Élève hors de l’année scolaire active."), { statusCode: 409, code: "school-year-mismatch" });
    }
    if (student.status && student.status !== "ACTIVE") {
      throw Object.assign(new Error("Cet élève n’est pas actif."), { statusCode: 409, code: "failed-precondition" });
    }
    if (parent.status === "inactive") {
      throw Object.assign(new Error("Ce parent est inactif."), { statusCode: 409, code: "failed-precondition" });
    }

    const allParentUsers = parentUsersSnapshot.docs.filter((snapshot) => snapshot.data()?.role === "parent");
    const targetParentUsers = allParentUsers.filter((snapshot) => snapshot.data()?.parentId === parentId);
    const previousParentId = typeof student.parentId === "string" && student.parentId ? student.parentId : undefined;
    let previousParentSnapshot;
    if (previousParentId && previousParentId !== parentId) {
      previousParentSnapshot = await transaction.get(db.doc(`parents/${previousParentId}`));
      if (!previousParentSnapshot.exists || previousParentSnapshot.data()?.schoolId !== schoolId) {
        throw Object.assign(new Error("La relation parent existante est incohérente."), { statusCode: 409, code: "parent-link-inconsistent" });
      }
    }

    const currentParentStudentIds = Array.isArray(parent.studentIds) ? parent.studentIds : [];
    const parentStudentIds = Array.from(new Set([...currentParentStudentIds, studentId]));
    const previousParentStudentIds = previousParentSnapshot
      ? (Array.isArray(previousParentSnapshot.data()?.studentIds) ? previousParentSnapshot.data().studentIds.filter((id) => id !== studentId) : [])
      : undefined;
    const parentUserStudentIds = targetParentUsers.length
      ? Array.from(new Set(targetParentUsers.flatMap((snapshot) => Array.isArray(snapshot.data()?.studentIds) ? snapshot.data().studentIds : []).concat(studentId)))
      : undefined;
    const previousParentUsers = previousParentId && previousParentId !== parentId
      ? allParentUsers.filter((snapshot) => snapshot.data()?.parentId === previousParentId)
      : [];
    if (targetParentUsers.length > 1 || previousParentUsers.length > 1) {
      throw Object.assign(new Error("Plusieurs comptes désignent le même parent."), { statusCode: 409, code: "parent-link-inconsistent" });
    }

    transaction.update(studentRef, { parentId, updatedAt: now, updatedBy: caller.uid });
    transaction.update(parentRef, { studentIds: parentStudentIds, updatedAt: now, updatedBy: caller.uid });
    targetParentUsers.forEach((snapshot) => transaction.update(snapshot.ref, { studentIds: parentUserStudentIds, updatedAt: now }));
    if (previousParentSnapshot && previousParentStudentIds) {
      transaction.update(previousParentSnapshot.ref, { studentIds: previousParentStudentIds, updatedAt: now, updatedBy: caller.uid });
    }
    previousParentUsers.forEach((snapshot) => {
      const previousIds = Array.isArray(snapshot.data()?.studentIds) ? snapshot.data().studentIds : [];
      transaction.update(snapshot.ref, { studentIds: previousIds.filter((id) => id !== studentId), updatedAt: now });
    });
    transaction.create(auditRef, buildServerAudit({
      id: auditRef.id,
      eventType: AUDIT_EVENT_TYPES.PARENT_LINKED_TO_STUDENT,
      actor: caller,
      schoolId,
      schoolYearId,
      resourceType: "student-parent-link",
      resourceId: `${studentId}:${parentId}`,
      metadata: { studentId, parentId, previousParentId: previousParentId ?? "" },
    }));

    return {
      studentId,
      parentId,
      parentStudentIds,
      parentUserStudentIds,
      previousParentId,
      previousParentStudentIds,
      auditLogId: auditRef.id,
    };
  });
}

async function createAuthUser(auth, db, { email, password, displayName }, { autoNumber = false } = {}) {
  return createAuthUserOnce(auth, db, {
    email,
    password,
    displayName,
    disabled: false,
  }, { autoNumber });
}

async function loadParentStudents(db, { studentIds, schoolId, schoolYearId, parentId }) {
  const uniqueIds = [...new Set(studentIds)];
  const snapshots = await Promise.all(uniqueIds.map((studentId) => db.doc(`students/${studentId}`).get()));
  const invalid = snapshots.find((snapshot) => !snapshot.exists || snapshot.data()?.schoolId !== schoolId || snapshot.data()?.schoolYearId !== schoolYearId || (snapshot.data()?.status && snapshot.data()?.status !== "ACTIVE") || (snapshot.data()?.parentId && snapshot.data()?.parentId !== parentId));
  if (invalid) throw Object.assign(new Error("Un élève sélectionné est introuvable, inactif ou hors de cette école et année scolaire."), { statusCode: 400, code: "invalid-student-link" });
  return snapshots;
}

export async function removeSchoolAdmin({ auth, db, caller, body }) {
  if (caller.role !== "super_admin") {
    throw Object.assign(new Error("Action réservée au Super Administrateur."), { statusCode: 403 });
  }

  const schoolId = normalizeText(body.schoolId);
  const adminId = normalizeText(body.adminId);
  const confirmation = String(body.confirmation ?? "");
  if (!schoolId || !adminId) {
    throw Object.assign(new Error("École et administrateur requis."), { statusCode: 400 });
  }
  if (confirmation !== adminRemovalConfirmation) {
    throw Object.assign(new Error("Confirmation de retrait invalide."), { statusCode: 400 });
  }

  const adminRef = db.doc(`users/${adminId}`);
  const adminSnapshot = await adminRef.get();
  if (!adminSnapshot.exists) {
    throw Object.assign(new Error("Administrateur introuvable."), { statusCode: 404 });
  }

  const admin = adminSnapshot.data() ?? {};
  if (admin.role !== "school_admin" || admin.schoolId !== schoolId) {
    throw Object.assign(new Error("Administrateur hors de cette école."), { statusCode: 403 });
  }

  const removedAt = new Date().toISOString();
  await auth.updateUser(adminId, { disabled: true });
  const auditRef = db.collection("auditLogs").doc(uid("audit"));
  const batch = db.batch();
  batch.update(adminRef, { status: "inactive", removedAt, removedBy: caller.uid });
  batch.create(auditRef, buildServerAudit({ id: auditRef.id, eventType: AUDIT_EVENT_TYPES.USER_DISABLED, actor: caller, schoolId, resourceType: "user", resourceId: adminId, metadata: { role: "school_admin" } }));
  try {
    await batch.commit();
  } catch (error) {
    await auth.updateUser(adminId, { disabled: false }).catch(() => undefined);
    throw error;
  }
  await auth.revokeRefreshTokens(adminId);
  return { adminId, status: "inactive", authStatus: "disabled", removedAt };
}

/** Désactivation réelle d'un administrateur d'école : compte Auth coupé,
 * sessions révoquées et profil marqué inactif (les règles et l'API refusent
 * alors immédiatement toute lecture ou écriture). La réactivation rouvre le compte. */
export async function setSchoolAdminStatus({ auth, db, caller, body }) {
  if (caller.role !== "super_admin") {
    throw Object.assign(new Error("Action réservée au Super Administrateur."), { statusCode: 403, code: "permission-denied" });
  }
  if (Object.keys(body).some((key) => !["action", "schoolId", "adminId", "status"].includes(key))) {
    throw Object.assign(new Error("Champs non autorisés."), { statusCode: 400, code: "invalid-argument" });
  }
  const schoolId = normalizeText(body.schoolId);
  const adminId = normalizeText(body.adminId);
  const status = body.status;
  if (!schoolId || !adminId || (status !== "active" && status !== "inactive")) {
    throw Object.assign(new Error("École, administrateur et statut requis."), { statusCode: 400, code: "invalid-argument" });
  }
  if (adminId === caller.uid) {
    throw Object.assign(new Error("Vous ne pouvez pas modifier votre propre statut."), { statusCode: 400, code: "invalid-argument" });
  }
  const adminRef = db.doc(`users/${adminId}`);
  const adminSnapshot = await adminRef.get();
  if (!adminSnapshot.exists) throw Object.assign(new Error("Administrateur introuvable."), { statusCode: 404, code: "not-found" });
  const admin = adminSnapshot.data() ?? {};
  if (admin.role !== "school_admin" || admin.schoolId !== schoolId) {
    throw Object.assign(new Error("Administrateur hors de cette école."), { statusCode: 403, code: "permission-denied" });
  }
  if (status === "active" && admin.removedAt) {
    throw Object.assign(new Error("Cet administrateur a été retiré : créez un nouveau compte."), { statusCode: 409, code: "failed-precondition" });
  }
  const changedAt = new Date().toISOString();
  const disabled = status === "inactive";
  await auth.updateUser(adminId, { disabled });
  const auditRef = db.collection("auditLogs").doc(uid("audit"));
  const batch = db.batch();
  batch.update(adminRef, disabled
    ? { status: "inactive", active: false, deactivatedAt: changedAt, deactivatedBy: caller.uid }
    : { status: "active", active: true, reactivatedAt: changedAt, reactivatedBy: caller.uid });
  batch.create(auditRef, buildServerAudit({ id: auditRef.id, eventType: disabled ? AUDIT_EVENT_TYPES.USER_DISABLED : AUDIT_EVENT_TYPES.USER_REACTIVATED, actor: caller, schoolId, resourceType: "user", resourceId: adminId, metadata: { role: "school_admin", status } }));
  try {
    await batch.commit();
  } catch (error) {
    await auth.updateUser(adminId, { disabled: !disabled }).catch(() => undefined);
    throw error;
  }
  if (disabled) await auth.revokeRefreshTokens(adminId);
  return { adminId, status, authStatus: disabled ? "disabled" : "enabled", changedAt };
}

export async function createServicePersonnel({ db, caller, body }) {
  if (Object.keys(body).some((key) => !["action", "schoolId", "name", "nameParts", "gender", "phone", "jobTitle", "otherJobTitle"].includes(key))) {
    throw Object.assign(new Error("Champs non autorisés pour une fiche sans compte Acadéa."), { statusCode: 400, code: "invalid-argument" });
  }
  const schoolId = normalizeText(body.schoolId);
  if (!schoolId || caller.schoolId !== schoolId || !["school_admin", "secretary"].includes(caller.role)) {
    throw Object.assign(new Error("Création de personnel interdite pour cette école."), { statusCode: 403, code: "permission-denied" });
  }
  const { name, fields: nameFields } = readPersonName(body);
  const phone = requireServicePhone(body.phone);
  const jobTitle = normalizeServiceJobTitle(body.jobTitle, body.otherJobTitle);
  if (!name || name.length > 250) throw Object.assign(new Error("Nom du personnel requis."), { statusCode: 400, code: "invalid-argument" });
  const schoolSnapshot = await db.doc(`schools/${schoolId}`).get();
  if (!schoolSnapshot.exists || ["inactive", "deleting", "suspended"].includes(schoolSnapshot.data()?.status)) {
    throw Object.assign(new Error("École indisponible."), { statusCode: 409, code: "failed-precondition" });
  }
  const callerSnapshot = await db.doc(`users/${caller.uid}`).get();
  if (!callerSnapshot.exists || callerSnapshot.data()?.role !== caller.role || callerSnapshot.data()?.schoolId !== schoolId || callerSnapshot.data()?.status === "inactive" || callerSnapshot.data()?.active === false) {
    throw Object.assign(new Error("Compte de création du personnel non autorisé."), { statusCode: 403, code: "permission-denied" });
  }
  // 23/12/2026 (Pacifique, « Sexe obligatoire ») : jamais de fiche de personnel sans sexe (contrôlé après les droits).
  const genderProblem = personnelGenderProblem(nameFields.gender);
  if (genderProblem) throw Object.assign(new Error(genderProblem), { statusCode: 400, code: "invalid-argument" });
  const accountSnapshot = await db.collection("users").where("schoolId", "==", schoolId).get();
  if (accountSnapshot.docs.some((snapshot) => servicePhoneDigits(snapshot.data()?.phone) === servicePhoneDigits(phone))) {
    throw Object.assign(new Error("Un compte de cette école utilise déjà ce téléphone ; vérifiez la fiche existante."), { statusCode: 409, code: "already-exists" });
  }
  const personnelRef = db.collection("personnelProfiles").doc(uid("service"));
  const lockRef = db.doc(`servicePersonnelPhoneLocks/${servicePhoneKey(schoolId, phone)}`);
  const counterRef = db.doc(`schools/${schoolId}/counters/personnelMatricules`);
  const auditRef = db.collection("auditLogs").doc(uid("audit"));
  const now = new Date().toISOString();
  return db.runTransaction(async (transaction) => {
    const [lockSnapshot, counterSnapshot] = await Promise.all([transaction.get(lockRef), transaction.get(counterRef)]);
    if (lockSnapshot.exists) throw Object.assign(new Error("Une fiche de personnel utilise déjà ce téléphone."), { statusCode: 409, code: "already-exists" });
    const next = Number(counterSnapshot.data()?.lastNumber ?? 0) + 1;
    const personnel = {
      id: personnelRef.id, personnelId: personnelRef.id, schoolId, kind: "service", name, ...nameFields, phone, jobTitle,
      matricule: formatPersonnelMatricule(next), status: "active", active: true,
      createdAt: now, createdBy: caller.uid, updatedAt: now, updatedBy: caller.uid,
    };
    transaction.create(personnelRef, personnel);
    transaction.create(lockRef, { schoolId, personnelId: personnelRef.id, createdAt: now });
    transaction.set(counterRef, { lastNumber: next, updatedAt: now, updatedBy: caller.uid }, { merge: true });
    transaction.create(auditRef, buildServerAudit({ id: auditRef.id, eventType: AUDIT_EVENT_TYPES.USER_CREATED, actor: caller, schoolId, resourceType: "personnelProfile", resourceId: personnelRef.id, metadata: { kind: "service", jobTitle } }));
    return { personnel };
  });
}

async function manageServicePersonnel({ db, caller, body, action, schoolId, personnelId }) {
  const personnelRef = db.doc(`personnelProfiles/${personnelId}`);
  const snapshot = await personnelRef.get();
  const previous = snapshot.exists ? snapshot.data() : undefined;
  if (!snapshot.exists || previous?.kind !== "service") return null;
  if (caller.role !== "school_admin" || caller.schoolId !== schoolId || previous.schoolId !== schoolId) {
    throw Object.assign(new Error("Gestion de ce personnel interdite."), { statusCode: 403, code: "permission-denied" });
  }
  const now = new Date().toISOString();
  const auditRef = db.collection("auditLogs").doc(uid("audit"));
  if (action !== "update-personnel") {
    const archive = action === "archive-personnel";
    const patch = { status: archive ? "inactive" : "active", active: !archive, updatedAt: now, updatedBy: caller.uid };
    await db.runTransaction(async (transaction) => {
      const current = await transaction.get(personnelRef);
      if (!current.exists || current.data()?.kind !== "service" || current.data()?.schoolId !== schoolId) throw Object.assign(new Error("Fiche de personnel introuvable."), { statusCode: 404, code: "not-found" });
      transaction.update(personnelRef, patch);
      transaction.create(auditRef, buildServerAudit({ id: auditRef.id, eventType: archive ? AUDIT_EVENT_TYPES.USER_DISABLED : AUDIT_EVENT_TYPES.USER_REACTIVATED, actor: caller, schoolId, resourceType: "personnelProfile", resourceId: personnelId, metadata: { kind: "service" } }));
    });
    return { personnel: { ...previous, ...patch }, authStatus: "not-applicable" };
  }
  const name = normalizeText(body.name);
  const phone = requireServicePhone(body.phone);
  const profile = normalizePersonnelProfile(body.profile);
  // 23/12/2026 (Pacifique, « Sexe obligatoire », choix B de la mère) : modification = sexe contrôlé quand il est envoyé ;
  // sans sexe envoyé (fiche encore sans sexe), la fiche s'enregistre comme avant (sections, téléphone…), sans sexe inventé.
  // Sexe choisi : la marque « sexe à vérifier » disparaît (sexe confirmé ou corrigé).
  const serviceGenderSent = Boolean(profile.gender);
  const serviceGenderProblem = serviceGenderSent ? personnelGenderProblem(profile.gender, String(previous.gender ?? "")) : "";
  if (serviceGenderProblem) throw Object.assign(new Error(serviceGenderProblem), { statusCode: 400, code: "invalid-argument" });
  const requestedTitle = profile.jobTitle ?? previous.jobTitle;
  const jobTitle = normalizeServiceJobTitle(serviceJobTitles.has(requestedTitle) ? requestedTitle : "Autre fonction", requestedTitle);
  if (!name || name.length > 250) throw Object.assign(new Error("Nom du personnel requis."), { statusCode: 400, code: "invalid-argument" });
  const sectionIds = normalizeSectionIds(body.sectionIds ?? []);
  const schoolSnapshot = await db.doc(`schools/${schoolId}`).get();
  assertSectionsBelongToSchool(sectionIds, schoolSnapshot.data());
  const accountSnapshot = await db.collection("users").where("schoolId", "==", schoolId).get();
  if (accountSnapshot.docs.some((item) => servicePhoneDigits(item.data()?.phone) === servicePhoneDigits(phone))) {
    throw Object.assign(new Error("Un compte de cette école utilise déjà ce téléphone."), { statusCode: 409, code: "already-exists" });
  }
  const oldLockRef = db.doc(`servicePersonnelPhoneLocks/${servicePhoneKey(schoolId, previous.phone)}`);
  const newLockRef = db.doc(`servicePersonnelPhoneLocks/${servicePhoneKey(schoolId, phone)}`);
  const patch = { ...profile, name, phone, jobTitle, section: sectionIds[0] ?? null, sectionIds, updatedAt: now, updatedBy: caller.uid };
  await db.runTransaction(async (transaction) => {
    const current = await transaction.get(personnelRef);
    if (!current.exists || current.data()?.kind !== "service" || current.data()?.schoolId !== schoolId) throw Object.assign(new Error("Fiche de personnel introuvable."), { statusCode: 404, code: "not-found" });
    if (current.data()?.phone !== previous.phone) throw Object.assign(new Error("La fiche a été modifiée entre-temps. Rechargez-la avant de réessayer."), { statusCode: 409, code: "conflict" });
    if (newLockRef.path !== oldLockRef.path) {
      const nextLock = await transaction.get(newLockRef);
      if (nextLock.exists) throw Object.assign(new Error("Une fiche utilise déjà ce téléphone."), { statusCode: 409, code: "already-exists" });
      transaction.create(newLockRef, { schoolId, personnelId, createdAt: now });
      transaction.delete(oldLockRef);
    }
    transaction.update(personnelRef, serviceGenderSent ? { ...patch, sexToVerify: FieldValue.delete() } : patch);
    transaction.create(auditRef, buildServerAudit({ id: auditRef.id, eventType: AUDIT_EVENT_TYPES.USER_UPDATED, actor: caller, schoolId, resourceType: "personnelProfile", resourceId: personnelId, metadata: { kind: "service" } }));
  });
  const shown = { ...previous, ...patch };
  if (serviceGenderSent) delete shown.sexToVerify;
  return { personnel: shown };
}

export async function managePersonnel({ auth, db, caller, body, action }) {
  const schoolId = normalizeText(body.schoolId);
  const personnelId = normalizeText(body.personnelId);
  if (!["school_admin", "study_director"].includes(caller.role) || caller.schoolId !== schoolId) {
    throw Object.assign(new Error("Action réservée au personnel autorisé de cette école."), { statusCode: 403, code: "permission-denied" });
  }
  if (!schoolId || !personnelId) throw Object.assign(new Error("École et personnel requis."), { statusCode: 400, code: "invalid-argument" });
  const callerSnapshot = await db.doc(`users/${caller.uid}`).get();
  const callerProfile = callerSnapshot.data();
  if (!callerSnapshot.exists || callerProfile?.role !== caller.role || !["school_admin", "study_director"].includes(callerProfile?.role) || callerProfile?.schoolId !== schoolId || callerProfile?.status === "inactive" || callerProfile?.active === false) {
    throw Object.assign(new Error("Compte de gestion du personnel non autorisé."), { statusCode: 403, code: "permission-denied" });
  }
  const serviceResult = await manageServicePersonnel({ db, caller, body, action, schoolId, personnelId });
  if (serviceResult) return serviceResult;
  const targetRef = db.doc(`users/${personnelId}`);
  const targetSnapshot = await targetRef.get();
  if (!targetSnapshot.exists) throw Object.assign(new Error("Personnel introuvable."), { statusCode: 404, code: "not-found" });
  const target = targetSnapshot.data() ?? {};
  if (target.schoolId !== schoolId || !internalPersonnelRoles.has(target.role)) {
    throw Object.assign(new Error("Personnel hors de cette école ou rôle non autorisé."), { statusCode: 403, code: "permission-denied" });
  }
  if (action === "archive-personnel" && target.role === "school_admin") {
    throw Object.assign(new Error("Seul le Super Administrateur peut archiver un compte Administrateur."), { statusCode: 403, code: "permission-denied" });
  }
  if (caller.role === "study_director" && target.role !== "teacher") {
    throw Object.assign(new Error("Le Directeur des études peut gérer uniquement les enseignants de son école."), { statusCode: 403, code: "permission-denied" });
  }
  const now = new Date().toISOString();
  const auditRef = db.collection("auditLogs").doc(uid("audit"));
  if (action === "update-personnel") {
    const name = normalizeText(body.name);
    const phone = normalizeText(body.phone);
    const section = normalizeText(body.section);
    const sectionIds = normalizeSectionIds(body.sectionIds ?? (section ? [section] : []));
    const email = normalizeEmail(body.email);
    const profile = normalizePersonnelProfile(body.profile);
    // 23/12/2026 (Pacifique, « Sexe obligatoire », choix B de la mère) : sexe contrôlé quand il est envoyé ; sans sexe
    // envoyé (138 anciens comptes encore sans sexe), sections, téléphone, photo… s'enregistrent comme avant, sans sexe
    // inventé. Sexe choisi : la marque « sexe à vérifier » disparaît du compte et de la fiche.
    const accountGenderSent = Boolean(profile.gender);
    const accountGenderProblem = accountGenderSent ? personnelGenderProblem(profile.gender, String(target.gender ?? "")) : "";
    if (accountGenderProblem) throw Object.assign(new Error(accountGenderProblem), { statusCode: 400, code: "invalid-argument" });
    if (!name || !phone || !email) throw Object.assign(new Error("Nom, téléphone et e-mail sont requis."), { statusCode: 400, code: "invalid-argument" });
    if (isSectionRole(target.role) && !sectionIds.length) throw Object.assign(new Error(SECTIONS_REQUIRED_MESSAGE), { statusCode: 400, code: "invalid-argument" });
    const schoolSnapshot = await db.doc(`schools/${schoolId}`).get();
    assertSectionsBelongToSchool(sectionIds, schoolSnapshot.data());
    if (caller.role === "study_director") assertStudyDirectorSections(callerProfile, sectionIds, Array.isArray(target.sectionIds) && target.sectionIds.length ? target.sectionIds : (target.section ? [target.section] : []));
    if (caller.role === "study_director") assertSectionsUnchangedByStudyDirector(sectionIds, Array.isArray(target.sectionIds) && target.sectionIds.length ? target.sectionIds : (target.section ? [target.section] : []));
    const previousAuth = await auth.getUser(personnelId);
    await auth.updateUser(personnelId, { displayName: name, email });
    const profileRef = db.doc(`personnelProfiles/${personnelId}`);
    const counterRef = db.doc(`schools/${schoolId}/counters/personnelMatricules`);
    let savedProfile;
    try {
      savedProfile = await db.runTransaction(async (transaction) => {
        const profileSnapshot = await transaction.get(profileRef);
        const existing = profileSnapshot.data();
        let matricule = existing?.matricule;
        const counterSnapshot = matricule ? null : await transaction.get(counterRef);
        if (!matricule) {
          const next = Number(counterSnapshot.data()?.lastNumber ?? 0) + 1;
          matricule = formatPersonnelMatricule(next);
          transaction.set(counterRef, { lastNumber: next, updatedAt: now, updatedBy: caller.uid }, { merge: true });
        }
        const administrativeProfile = { id: personnelId, schoolId, personnelId, matricule, ...profile, createdAt: existing?.createdAt ?? now, createdBy: existing?.createdBy ?? caller.uid, updatedAt: now, updatedBy: caller.uid };
        // 10/12/2026 : les 3 cases du nom et le sexe de la fiche sont aussi gardés sur le compte (« Modifier l'utilisateur »).
        const nameFields = profile.lastName ? { lastName: profile.lastName, middleName: profile.middleName ?? "", firstName: profile.firstName ?? "", ...(profile.gender ? { gender: profile.gender } : {}) } : {};
        // 19/12/2026 : le matricule est aussi gardé sur le compte, pour que le Secrétaire le voie dans la liste.
        transaction.update(targetRef, { name, ...nameFields, phone, email, matricule, section: sectionIds[0] ?? null, sectionIds, ...(accountGenderSent ? { sexToVerify: FieldValue.delete() } : {}), updatedAt: now, updatedBy: caller.uid });
        // Sans sexe envoyé : la fiche garde son sexe et sa marque « sexe à vérifier » (jamais effacés en silence).
        transaction.set(profileRef, accountGenderSent ? administrativeProfile : { ...administrativeProfile, ...(existing?.gender ? { gender: existing.gender } : {}), ...(existing?.sexToVerify === true ? { sexToVerify: true } : {}) });
        transaction.create(auditRef, buildServerAudit({ id: auditRef.id, eventType: AUDIT_EVENT_TYPES.USER_UPDATED, actor: caller, schoolId, resourceType: "user", resourceId: personnelId, metadata: { role: target.role } }));
        return administrativeProfile;
      });
    } catch (error) {
      const rollback = {};
      if (previousAuth.displayName !== undefined && previousAuth.displayName !== null) rollback.displayName = previousAuth.displayName;
      if (previousAuth.email) rollback.email = previousAuth.email;
      await auth.updateUser(personnelId, rollback).catch(() => undefined);
      throw error;
    }
    return { user: { ...target, id: personnelId, name, phone, email, section: sectionIds[0], sectionIds, updatedAt: now, updatedBy: caller.uid }, profile: savedProfile };
  }
  const archive = action === "archive-personnel";
  if (caller.role === "study_director") {
    const directorSchool = (await db.doc(`schools/${schoolId}`).get()).data?.() ?? {};
    assertStudyDirectorTeacherStatusScope(callerProfile, directorSchool, Array.isArray(target.sectionIds) && target.sectionIds.length ? target.sectionIds : (target.section ? [target.section] : []));
  }
  const userAlreadyInactive = target.status === "inactive" || target.active === false;
  if (archive && userAlreadyInactive && target.role !== "teacher") return { user: { ...target, id: personnelId }, authStatus: "disabled" };
  if (!archive && !userAlreadyInactive) return { user: { ...target, id: personnelId }, authStatus: "enabled" };
  // 14/12/2026 (oui de Pacifique) : un compte d'un rôle à sections sans aucune section n'est réactivé qu'avec
  // au moins une section, choisie par l'administrateur de l'école au moment de réactiver.
  let reactivationSections = null;
  if (!archive && isSectionRole(target.role) && !(Array.isArray(target.sectionIds) && target.sectionIds.length ? target.sectionIds : [target.section]).map(normalizeText).filter(Boolean).map(normalizeSchoolSection).filter(Boolean).length) {
    const requested = normalizeSectionIds(Array.isArray(body.sectionIds) ? body.sectionIds : []);
    if (!requested.length) throw Object.assign(new Error(SECTIONS_REQUIRED_MESSAGE), { statusCode: 400, code: "invalid-argument" });
    if (caller.role !== "school_admin") throw Object.assign(new Error("Seul l'administrateur de l'école peut donner une section à ce compte avant de le réactiver."), { statusCode: 403, code: "permission-denied" });
    assertSectionsBelongToSchool(requested, (await db.doc(`schools/${schoolId}`).get()).data?.() ?? {});
    reactivationSections = requested;
  }
  const authTarget = await auth.getUser(personnelId);
  const targetClaims = authTarget.customClaims ?? {};
  const previousClaims = { ...targetClaims };
  const claimsNeedRestore = targetClaims.role !== target.role || targetClaims.schoolId !== schoolId;
  const teacherReset = !archive && target.role === "teacher";
  const teacherContextCleanup = target.role === "teacher";
  const schoolSnapshot = teacherContextCleanup ? await db.doc(`schools/${schoolId}`).get() : null;
  const currentSchoolYearId = teacherContextCleanup
    ? normalizeText(schoolSnapshot?.data?.()?.activeSchoolYearId ?? target.activeSchoolYearId)
    : "";
  if (teacherReset && !currentSchoolYearId) {
    throw Object.assign(new Error("Année scolaire active introuvable pour réinitialiser le contexte pédagogique."), { statusCode: 409, code: "failed-precondition" });
  }
  const teacherProfiles = target.role === "teacher"
    ? (await db.collection("teachers").where("userId", "==", personnelId).get()).docs
      .map((snapshot) => ({ snapshot, data: snapshot.data() ?? {} }))
      .filter(({ data }) => data.schoolId === schoolId && (!teacherReset || data.schoolYearId === currentSchoolYearId))
    : [];
  const teacherProfilesNeedingArchive = archive ? teacherProfiles.filter(({ data }) =>
    data.status !== "inactive" || data.active !== false || ("storageAssignmentIds" in data && (!Array.isArray(data.storageAssignmentIds) || data.storageAssignmentIds.length > 0))) : [];
  const teacherGrantNeedsClear = target.role === "teacher" && "storageAssignmentKeys" in target
    && (!Array.isArray(target.storageAssignmentKeys) || target.storageAssignmentKeys.length > 0);
  const oldTeacherIds = teacherProfiles.map(({ snapshot }) => snapshot.id);
  const activeTeacherProfile = teacherProfiles.find(({ data }) => data.active !== false && data.status !== "inactive") ?? teacherProfiles[0];
  const teacherContextRefs = [];
  const assignmentLockRefs = [];
  if (teacherContextCleanup && currentSchoolYearId && oldTeacherIds.length) {
    for (const collectionName of ["pedagogicalAssignments", "teacherAvailabilities", "classTitulars", "timetableEntries"]) {
      for (const oldTeacherId of oldTeacherIds) {
        const snapshots = (await db.collection(collectionName).where("teacherId", "==", oldTeacherId).get()).docs;
        const currentSnapshots = snapshots.filter((snapshot) => snapshot.data()?.teacherId === oldTeacherId && snapshot.data()?.schoolId === schoolId && snapshot.data()?.schoolYearId === currentSchoolYearId && snapshot.data()?.active !== false);
        currentSnapshots.forEach((snapshot) => teacherContextRefs.push({ ref: snapshot.ref, type: collectionName }));
        if (collectionName === "pedagogicalAssignments") {
          for (const snapshot of currentSnapshots) {
            const assignment = snapshot.data() ?? {};
            if (!assignment.subjectId || !assignment.classId) continue;
            const lockRef = db.doc(`pedagogicalAssignmentLocks/${schoolId}__${currentSchoolYearId}__${assignment.subjectId}__${assignment.classId}`);
            const lockSnapshot = await lockRef.get();
            if (lockSnapshot.exists && lockSnapshot.data()?.assignmentId === snapshot.id) assignmentLockRefs.push(lockRef);
          }
        }
      }
    }
  }
  const resetWriteCount = 2 + teacherProfiles.length + (teacherReset && !teacherProfiles.length ? 1 : 0) + teacherContextRefs.length + assignmentLockRefs.length;
  if (resetWriteCount > 500) {
    throw Object.assign(new Error("Le contexte pédagogique est trop volumineux pour une réactivation atomique."), { statusCode: 409, code: "failed-precondition" });
  }
  const desiredAuthDisabled = archive && target.role !== "teacher";
  if (archive && userAlreadyInactive && authTarget.disabled === desiredAuthDisabled && teacherProfilesNeedingArchive.length === 0 && !teacherGrantNeedsClear && teacherContextRefs.length === 0 && assignmentLockRefs.length === 0) {
    return { user: { ...target, id: personnelId }, authStatus: target.role === "teacher" ? "suspended" : "disabled" };
  }
  const authChanged = authTarget.disabled !== desiredAuthDisabled;
  if (authChanged) await auth.updateUser(personnelId, { disabled: desiredAuthDisabled });
  if (archive && (!userAlreadyInactive || authChanged)) await auth.revokeRefreshTokens(personnelId);
  const patch = archive
    ? { status: "inactive", active: false, archivedAt: now, archivedBy: caller.uid, updatedAt: now, updatedBy: caller.uid }
    : { status: "active", active: true, archivedAt: null, archivedBy: null, reactivatedAt: now, reactivatedBy: caller.uid, updatedAt: now, updatedBy: caller.uid };
  if (reactivationSections) Object.assign(patch, { section: reactivationSections[0], sectionIds: reactivationSections });
  if (target.role === "teacher") patch.storageAssignmentKeys = [];
  const batch = db.batch();
  if (!archive || !userAlreadyInactive || teacherGrantNeedsClear) batch.update(targetRef, patch);
  if (!archive && claimsNeedRestore) await auth.setCustomUserClaims(personnelId, { role: target.role, schoolId });
  if (teacherReset) {
    teacherProfiles.forEach(({ snapshot }) => batch.update(snapshot.ref, { status: snapshot.id === activeTeacherProfile?.snapshot.id ? "active" : "inactive", active: snapshot.id === activeTeacherProfile?.snapshot.id, storageAssignmentIds: [], updatedAt: now, updatedBy: caller.uid }));
    if (!teacherProfiles.length) {
      const teacherId = `${schoolId}__${currentSchoolYearId}__${personnelId}`;
      batch.set(db.doc(`teachers/${teacherId}`), { id: teacherId, userId: personnelId, schoolId, schoolYearId: currentSchoolYearId, status: "active", active: true, storageAssignmentIds: [], createdAt: now, updatedAt: now, createdBy: caller.uid });
    }
  } else if (archive && target.role === "teacher") {
    teacherProfilesNeedingArchive.forEach(({ snapshot, data }) => batch.update(snapshot.ref, { status: "inactive", active: false, ...("storageAssignmentIds" in data ? { storageAssignmentIds: [] } : {}), updatedAt: now, updatedBy: caller.uid }));
  }
  if (teacherContextCleanup) {
    teacherContextRefs.forEach(({ ref, type }) => batch.update(ref, { active: false, resetOnReactivation: true, resetAt: now, resetBy: caller.uid, updatedAt: now, ...(type === "timetableEntries" ? {} : { updatedBy: caller.uid }) }));
    assignmentLockRefs.forEach((ref) => batch.delete(ref));
  }
  batch.create(auditRef, buildServerAudit({ id: auditRef.id, eventType: archive ? AUDIT_EVENT_TYPES.USER_DISABLED : AUDIT_EVENT_TYPES.USER_REACTIVATED, actor: caller, schoolId, resourceType: "user", resourceId: personnelId, metadata: { role: target.role } }));
  try { await batch.commit(); } catch (error) {
    if (authChanged) await auth.updateUser(personnelId, { disabled: authTarget.disabled }).catch(() => undefined);
    if (!archive && claimsNeedRestore) await auth.setCustomUserClaims(personnelId, previousClaims).catch(() => undefined);
    throw error;
  }
  return { user: { ...target, id: personnelId, ...patch }, authStatus: archive ? (target.role === "teacher" ? "suspended" : "disabled") : "enabled" };
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    sendJson(res, 405, { error: "Méthode non autorisée." });
    return;
  }

  let createdAuthUid = "";
  let creationCommitted = false;
  const createdRefs = [];
  let adminAuth;
  let adminDb;

  try {
    const authorization = req.headers.authorization ?? "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice("Bearer ".length) : "";

    if (!token) {
      sendJson(res, 401, { error: "Authentification requise.", code: "unauthenticated" });
      return;
    }

    const { auth, db } = initAdmin();
    adminAuth = auth;
    adminDb = db;

    const caller = await verifyActorIdToken(auth, token);
    const body = await readBody(req);
    await requireActiveApiUser(db, caller);
    const action = normalizeText(body.action);
    if (action === "own-password-changed") {
      // 9/12/2026 : trace du changement de son propre mot de passe (Menu). Le mot de passe ne vient jamais ici.
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: String(caller.schoolId ?? "platform"), action: "account.own-password", ...API_RATE_LIMITS.PROVISION_ACCOUNT });
      sendJson(res, 200, await recordOwnPasswordChange({ auth, db, caller }));
      return;
    }
    if (action === "update-parent") {
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: String(caller.schoolId ?? "platform"), action: "account.update-parent", ...API_RATE_LIMITS.PROVISION_ACCOUNT });
      sendJson(res, 200, await updateParentAccount({ auth, db, caller, body }));
      return;
    }
    if (action === "recover-creation") {
      const role = normalizeText(body.role);
      const schoolId = normalizeText(body.schoolId);
      const schoolYearId = normalizeText(body.schoolYearId);
      const email = normalizeEmail(body.email);
      if (!allowedRoles.has(role) || !schoolId || !schoolYearId || !email) throw Object.assign(new Error("Demande de récupération invalide."), { statusCode: 400, code: "invalid-argument" });
      await assertAuthorizedCaller({ db, caller, schoolId, allowSecretary: role === "parent", allowCashier: role === "parent", allowStudyDirectorTeacher: role === "teacher", targetRole: role });
      await requireActiveSchoolYear(db, schoolId, schoolYearId);
      const requestId = provisioningRequestId(body.clientRequestId);
      if (!requestId) throw Object.assign(new Error("Identifiant de demande requis."), { statusCode: 400, code: "invalid-argument" });
      const result = await findProvisioningReceipt(db, requestId, caller.uid, "account", JSON.stringify([role, schoolId, schoolYearId, email]));
      sendJson(res, result ? 200 : 202, result ?? { status: "pending" });
      return;
    }
    if (action === "biometric-overview" || action === "biometric-connection" || action === "student-presence" || action === "student-absence-notices" || action === "record-staff-manual-attendance" || action === "record-manual-departure" || action === "cancel-manual-departure" || action === "early-departures" || action === "departure-reasons" || action === "staff-schedule" || action === "save-staff-schedule" || action === "school-leave" || action === "save-school-pause" || action === "save-staff-leave" || action === "delete-school-leave" || action === "assign-biometric-number" || action === "accept-biometric-passage" || action === "ignore-biometric-passages" || action === "count-past-biometric-passages" || action === "person-biometric-status") {
      // « person-biometric-status » : partie « Empreinte et carte » des formulaires (élève, personnel, administrateur).
      // Acadéa-Sync étape 5 : numéros simples, passages du jour, passages à traiter. Élèves : Directeur de discipline
      // (ses sections) ; enseignants : Administrateur et Secrétaire. Droits vérifiés dans biometricSync.js.
      const write = action !== "biometric-overview" && action !== "biometric-connection" && action !== "student-presence" && action !== "early-departures" && action !== "departure-reasons" && action !== "staff-schedule" && action !== "school-leave" && action !== "person-biometric-status";
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: String(caller.schoolId || "platform"), action: `biometrics.${action}`, ...(write ? API_RATE_LIMITS.PROVISION_ACCOUNT : API_RATE_LIMITS.MESSAGE_RECIPIENTS) });
      try {
        const run = { "student-presence": readStudentPresence, "student-absence-notices": requestPresenceRound, "school-leave": readSchoolLeave, "save-school-pause": saveSchoolPause, "save-staff-leave": saveStaffLeave, "delete-school-leave": deleteSchoolLeave, "staff-schedule": readStaffSchedule, "save-staff-schedule": saveStaffSchedule, "record-staff-manual-attendance": recordStaffManualAttendance, "record-manual-departure": recordManualDeparture, "cancel-manual-departure": cancelManualDeparture, "early-departures": readDepartures, "departure-reasons": readDepartureReasons, "assign-biometric-number": assignBiometricNumber, "accept-biometric-passage": acceptPassageTime, "ignore-biometric-passages": ignorePassages, "count-past-biometric-passages": countPastPassages, "biometric-overview": readBiometricOverview, "biometric-connection": readBiometricConnection, "person-biometric-status": readPersonEnrollment }[action];
        sendJson(res, 200, await run({ db, caller, body }));
      } catch (error) {
        if (error instanceof BiometricSyncError) return sendJson(res, error.statusCode, { error: error.message, code: error.code });
        throw error;
      }
      return;
    }
    if (action === "student-absences" || action === "save-student-absence") {
      // « Absence justifiée » (Pacifique, 29/12/2026) : droits de chaque rôle vérifiés dans studentAbsence.js. Les réponses du matin arrivent
      // en série : la limite serrée ne vaut que pour les parents.
      const write = action === "save-student-absence";
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: String(caller.schoolId || "platform"), action, ...(write && caller.role === "parent" ? API_RATE_LIMITS.PROVISION_ACCOUNT : API_RATE_LIMITS.MESSAGE_RECIPIENTS) });
      try {
        sendJson(res, 200, await (write ? saveStudentAbsence : readStudentAbsences)({ db, caller, body }));
      } catch (error) {
        if (error instanceof BiometricSyncError) return sendJson(res, error.statusCode, { error: error.message, code: error.code });
        throw error;
      }
      return;
    }
    if (action === "platform-biometric-passages" || action === "platform-biometric-terminals") {
      // Super admin seulement (oui de Pacifique, 22/12/2026) : passages et terminaux de toutes les écoles, en lecture
      // seule, matricule seul (jamais de nom ni d'argent). Le rôle est vérifié ici et dans biometricSync.js.
      if (caller.role !== "super_admin") return sendJson(res, 403, { error: "Lecture réservée au super administrateur.", code: "permission-denied" });
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: "platform", action: `biometrics.${action}`, ...API_RATE_LIMITS.MESSAGE_RECIPIENTS });
      try {
        sendJson(res, 200, action === "platform-biometric-passages" ? await readPlatformPassages({ db, caller, body }) : await readPlatformTerminals({ db, caller }));
      } catch (error) {
        if (error instanceof BiometricSyncError) return sendJson(res, error.statusCode, { error: error.message, code: error.code });
        throw error;
      }
      return;
    }
    if (action === "consult-year-passages") {
      sendJson(res, 200, await consultYearPassages({ db, caller, body }));
      return;
    }
    if (action === "resolve-exam-pending") {
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: String(caller.schoolId ?? ""), action: "students.resolve-exam-pending", ...API_RATE_LIMITS.PROVISION_DESTRUCTIVE });
      sendJson(res, 200, await resolveExamPending({ db, caller, body }));
      return;
    }
    if (action === "import-archived-students") {
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: String(caller.schoolId ?? ""), action: "students.import-archive", ...API_RATE_LIMITS.FINANCE_CREATE });
      sendJson(res, 200, await importArchivedStudents({ db, caller, body }));
      return;
    }
    if (action === "reenroll-terminal-student") {
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: String(caller.schoolId ?? ""), action: "students.reenroll-terminal", ...API_RATE_LIMITS.PROVISION_DESTRUCTIVE });
      sendJson(res, 200, await reenrollTerminalStudent({ db, caller, body }));
      return;
    }
    if (action === "complete-terminal-student") {
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: String(caller.schoolId ?? ""), action: "students.complete-terminal", ...API_RATE_LIMITS.PROVISION_DESTRUCTIVE });
      sendJson(res, 200, await reenrollTerminalStudent({ db, caller, body: { ...body, mode: "complete" } }));
      return;
    }
    if (action === "save-manual-student") {
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: String(caller.schoolId ?? ""), action: "students.save-manual", ...API_RATE_LIMITS.FINANCE_CREATE });
      sendJson(res, 200, await saveManualStudent({ db, caller, body }));
      return;
    }
    if (action === "place-students") {
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: String(caller.schoolId ?? ""), action: "students.place", ...API_RATE_LIMITS.FINANCE_CREATE });
      sendJson(res, 200, await placeStudents({ db, caller, body }));
      return;
    }
    if (action === "save-study-assignments" || action === "set-study-assignment-active") {
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: String(caller.schoolId ?? ""), action: `study.${action}`, ...API_RATE_LIMITS.FINANCE_CREATE });
      const result = action === "save-study-assignments"
        ? await saveStudyAssignments({ db, caller, body })
        : await setStudyAssignmentActive({ db, caller, body });
      sendJson(res, 200, result);
      return;
    }
    const destructive = action === "delete-parent" || action === "delete-school-subclass" || action === "remove-school-option" || action === "unlink-parent-from-student" || action === "remove-school-admin" || action === "set-school-admin-status" || action === "archive-personnel" || action === "reactivate-personnel";
    await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: String(caller.schoolId ?? "platform"), action: destructive ? `provision.${action}` : "provision.account", ...(destructive ? API_RATE_LIMITS.PROVISION_DESTRUCTIVE : API_RATE_LIMITS.PROVISION_ACCOUNT) });

    if (action === "delete-parent") {
      const result = await deleteParentAccount({ auth, db, caller, body });
      sendJson(res, result.status === "partial" ? 207 : 200, result);
      return;
    }

    if (action === "delete-school-subclass") {
      sendJson(res, 200, await deleteSchoolSubclass({ db, caller, body }));
      return;
    }

    if (action === "remove-school-option") {
      sendJson(res, 200, await removeSchoolOption({ db, caller, body }));
      return;
    }

    if (action === "create-school-subclasses") {
      sendJson(res, 200, await createSchoolSubclasses({ db, caller, body }));
      return;
    }

    if (action === "link-parent-to-student") {
      const result = await linkParentToStudent({ db, caller, body });
      sendJson(res, 200, result);
      return;
    }

    if (action === "unlink-parent-from-student") {
      const result = await unlinkParentFromStudent({ db, caller, body });
      sendJson(res, 200, result);
      return;
    }

    if (action === "remove-school-admin") {
      const result = await removeSchoolAdmin({ auth, db, caller, body });
      sendJson(res, 200, result);
      return;
    }

    if (action === "set-school-admin-status") {
      sendJson(res, 200, await setSchoolAdminStatus({ auth, db, caller, body }));
      return;
    }

    if (["update-personnel", "archive-personnel", "reactivate-personnel"].includes(action)) {
      const result = await managePersonnel({ auth, db, caller, body, action });
      sendJson(res, 200, result);
      return;
    }

    // 17/12/2026 (décision de Pacifique) : la case « Responsable des réglages de la section » n'existe plus.
    // Les anciens choix (sectionSettingsManagers) restent enregistrés tels quels : rien n'est écrit ni effacé.
    if (action === "set-section-settings-manager") {
      sendJson(res, 410, { code: "gone", error: "Cette case n'existe plus : le Directeur des études et le Préfet d'études règlent tous les deux leur section." });
      return;
    }

    if (action === "create-service-personnel") {
      sendJson(res, 200, await createServicePersonnel({ db, caller, body }));
      return;
    }

    const role = normalizeText(body.role);
    const schoolId = normalizeText(body.schoolId);
    const schoolYearId = normalizeText(body.schoolYearId);
    const { name, fields: nameFields } = readPersonName(body);
    const requestedEmail = normalizeEmail(body.email);
    const password = String(body.password ?? "");
    const phone = normalizeText(body.phone);
    const address = normalizeText(body.address);
    const section = normalizeText(body.section);
    const sectionIds = normalizeSectionIds(body.sectionIds ?? (section ? [section] : []));
    const now = new Date().toISOString();

    if (!allowedRoles.has(role)) {
      sendJson(res, 400, { error: "Role a provisionner invalide.", code: "invalid-argument" });
      return;
    }
    // Lots 10 et 11, puis 13/12/2026 (décision de Pacifique) : tout rôle à sections a au moins une section
    // (jamais « toute l'école » par défaut). Toute l'école = toutes les sections cochées.
    if (isSectionRole(role) && !sectionIds.length) {
      sendJson(res, 400, { error: SECTIONS_REQUIRED_MESSAGE, code: "invalid-argument" });
      return;
    }

    if (!schoolId || !schoolYearId || !name || !requestedEmail || password.length < 6) {
      sendJson(res, 400, { error: "École, année scolaire, nom, e-mail et mot de passe valide sont requis.", code: "invalid-argument" });
      return;
    }

    const directorProfile = await assertAuthorizedCaller({
      db,
      caller,
      schoolId,
      allowSecretary: role === "parent",
      allowCashier: role === "parent",
      allowStudyDirectorTeacher: role === "teacher",
      targetRole: role,
    });
    const schoolSnapshot = await db.doc(`schools/${schoolId}`).get();
    assertSectionsBelongToSchool(sectionIds, schoolSnapshot.data());
    if (directorProfile) assertStudyDirectorSections(directorProfile, sectionIds);
    const studyFunction = role === "study_director" ? normalizeText(body.studyFunction) : "";
    // 01/12/2026 (maquette validée par Pacifique) : fonction obligatoire à la création d'un compte de la Direction
    // des études. Les comptes existants, « Modifier » et les droits de chaque fonction ne changent pas.
    if (role === "study_director" && !studyFunction) {
      sendJson(res, 400, { error: "La fonction est obligatoire pour la Direction des études.", code: "invalid-argument" });
      return;
    }
    if (studyFunction && !STUDY_FUNCTIONS.has(studyFunction)) {
      sendJson(res, 400, { error: "Fonction de la direction des études invalide.", code: "invalid-argument" });
      return;
    }
    await requireActiveSchoolYear(db, schoolId, schoolYearId);

    // 23/12 puis 26/12/2026 (Pacifique, « Sexe obligatoire ») : tout compte, parent compris, est créé avec son sexe (contrôlé après
    // les droits, les sections et la fonction : un refus garde sa raison d'origine).
    const newAccountGenderProblem = personnelGenderProblem(nameFields.gender);
    if (newAccountGenderProblem) {
      sendJson(res, 400, { error: newAccountGenderProblem, code: "invalid-argument" });
      return;
    }
    const parentId = role === "parent" ? normalizeText(body.parentId) || uid("parent") : "";
    const studentIds = role === "parent" && Array.isArray(body.studentIds) ? [...new Set(body.studentIds.map(normalizeText).filter(Boolean))] : [];
    const requestId = provisioningRequestId(body.clientRequestId);
    const receiptIdentity = JSON.stringify([role, schoolId, schoolYearId, requestedEmail]);
    const previousResult = await findProvisioningReceipt(db, requestId, caller.uid, "account", receiptIdentity);
    if (previousResult) { sendJson(res, 200, previousResult); return; }
    const parentStudentSnapshots = role === "parent" ? await loadParentStudents(db, { studentIds, schoolId, schoolYearId, parentId }) : [];

    // Adresse remplie automatiquement (autoEmail) : si elle est déjà prise, lylybembo2@…, 3… au lieu de refuser.
    const authUser = await createAuthUser(auth, db, {
      email: requestedEmail,
      password,
      displayName: name,
    }, { autoNumber: body.autoEmail === true });
    createdAuthUid = authUser.uid;
    const email = normalizeEmail(authUser.email) || requestedEmail;

    if (role === "school_admin" || role === "cashier" || role === "discipline_director" || role === "study_director" || role === "secretary" || role === "teacher" || ADVISOR_ACCOUNT_ROLES.includes(role)) {
      // Matricule pris AVANT d'écrire le compte : si la suite échoue, la fiche est effacée (numéro sauté, jamais réutilisé).
      const matricule = await allocatePersonnelMatricule(db, { schoolId, personnelId: authUser.uid, callerUid: caller.uid, now });
      createdRefs.push(`personnelProfiles/${authUser.uid}`);
      const schoolUser = {
        id: authUser.uid,
        name,
        ...nameFields,
        email,
        role,
        schoolId,
        activeSchoolYearId: schoolYearId,
        phone,
        matricule,
        status: "active",
        active: true,
        createdAt: now,
        ...(sectionIds.length ? { section: sectionIds[0], sectionIds } : {}),
        ...(studyFunction ? { studyFunction } : {}),
      };

      const userRef = db.doc(`users/${authUser.uid}`);
      await auth.setCustomUserClaims(authUser.uid, { role, schoolId });
      const result = { user: schoolUser };
      if (role === "teacher") {
        const teacherId = `${schoolId}__${schoolYearId}__${authUser.uid}`;
        const teacherRef = db.doc(`teachers/${teacherId}`);
        const auditRef = db.collection("auditLogs").doc(uid("audit"));
        const batch = db.batch();
        batch.create(userRef, schoolUser);
        batch.create(teacherRef, {
          id: teacherId,
          userId: authUser.uid,
          schoolId,
          schoolYearId,
          status: "active",
          storageAssignmentIds: [],
          createdAt: now,
          updatedAt: now,
          createdBy: caller.uid,
        });
        batch.create(auditRef, buildServerAudit({ id: auditRef.id, eventType: AUDIT_EVENT_TYPES.USER_CREATED, actor: caller, schoolId, schoolYearId, resourceType: "user", resourceId: authUser.uid, metadata: { role } }));
        if (requestId) batch.create(db.doc(`provisioningReceipts/${requestId}`), provisioningReceipt(requestId, caller.uid, "account", receiptIdentity, schoolId, result));
        await batch.commit();
        creationCommitted = true;
        createdRefs.push(userRef.path, teacherRef.path);
      } else {
        const auditRef = db.collection("auditLogs").doc(uid("audit"));
        const batch = db.batch();
        batch.create(userRef, schoolUser);
        batch.create(auditRef, buildServerAudit({ id: auditRef.id, eventType: AUDIT_EVENT_TYPES.USER_CREATED, actor: caller, schoolId, schoolYearId, resourceType: "user", resourceId: authUser.uid, metadata: { role } }));
        if (requestId) batch.create(db.doc(`provisioningReceipts/${requestId}`), provisioningReceipt(requestId, caller.uid, "account", receiptIdentity, schoolId, result));
        await batch.commit();
        creationCommitted = true;
        createdRefs.push(userRef.path);
      }

      sendJson(res, 200, result);
      return;
    }

    const status = body.status === "inactive" ? "inactive" : "active";
    const parent = {
      id: parentId,
      schoolId,
      schoolYearId,
      userId: authUser.uid,
      fullName: name,
      ...nameFields,
      phone,
      email,
      address,
      studentIds,
      status,
    };
    const parentUser = {
      id: authUser.uid,
      name,
      ...nameFields,
      email,
      role: "parent",
      schoolId,
      activeSchoolYearId: schoolYearId,
      parentId,
      studentIds,
      status,
      phone,
      address,
      createdAt: now,
    };

    await auth.setCustomUserClaims(authUser.uid, { role: "parent", schoolId, parentId });
    const parentRef = db.doc(`parents/${parentId}`);
    const userRef = db.doc(`users/${authUser.uid}`);
    const batch = db.batch();
    batch.create(parentRef, parent);
    batch.create(userRef, parentUser);
    const auditRef = db.collection("auditLogs").doc(uid("audit"));
    batch.create(auditRef, buildServerAudit({ id: auditRef.id, eventType: AUDIT_EVENT_TYPES.USER_CREATED, actor: caller, schoolId, schoolYearId, resourceType: "parent", resourceId: parentId, metadata: { role: "parent" } }));
    parentStudentSnapshots.forEach((snapshot) => batch.update(snapshot.ref, { parentId }));
    const result = { parent, user: parentUser };
    if (requestId) batch.create(db.doc(`provisioningReceipts/${requestId}`), provisioningReceipt(requestId, caller.uid, "account", receiptIdentity, schoolId, result));
    await batch.commit();
    creationCommitted = true;
    createdRefs.push(parentRef.path, userRef.path);

    sendJson(res, 200, result);
  } catch (error) {
    if (!creationCommitted && adminAuth && adminDb) {
      await cleanup({ auth: adminAuth, db: adminDb, authUid: createdAuthUid, refs: createdRefs });
    }

    if (sendRateLimitError(res, error)) return;
    if (error?.code === 6 || error?.code === "already-exists") {
      sendJson(res, 409, { error: "Cet identifiant est déjà utilisé. Aucune ressource existante n'a été remplacée.", code: "already-exists" });
      return;
    }
    if (error?.statusCode === 400 && !error?.code) return sendJson(res, 400, { error: "Corps JSON invalide.", code: "invalid-argument" });
    const statusCode = typeof error?.statusCode === "number"
      ? error.statusCode
      : error?.code === "auth/email-already-exists"
        ? 409
        : 500;
    const safeAuthError = error?.code === "auth/email-already-exists";
    const diagnostic = statusCode === 500 || safeAuthError ? firebaseAdminPublicError(error, "provision-school-account") : null;
    sendJson(res, statusCode, {
      error: diagnostic ? diagnostic.message : error.message,
      code: diagnostic ? diagnostic.code : error?.code ?? (statusCode === 404 ? "not-found" : statusCode === 403 ? "permission-denied" : "invalid-argument"),
      ...(statusCode === 500 && diagnostic?.correlationId ? { correlationId: diagnostic.correlationId } : {}),
    });
  }
}
