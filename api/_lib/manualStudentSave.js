import { createHash, randomUUID } from "node:crypto";
import { studentForPersistence } from "../../src/utils/studentYearTransition.js";
import { studentIdentityKey } from "../../src/utils/studentSearch.js";
import { CLASS_CHANGE_WITH_PAYMENTS_MESSAGE, hasYearPayments, isClassChange } from "../../src/utils/classChangeGuard.js";
import { buildStudentChangeLog, summarizeStudentChanges } from "./studentChangeLog.js";
import { resolvedStudentSection } from "./studentSection.js";
import { assertStudentPlacement } from "./studentPlacement.js";
import { officialClassPlacementError, placementChanged } from "../../src/utils/studentPlacement.js";
import { AUDIT_EVENT_TYPES, buildServerAudit } from "./serverAudit.js";
import { identityCandidatesQuery, identityIndexReady, identityIndexStateRef, identityLockId } from "./studentIdentityIndex.js";

const DUPLICATE_MESSAGE = "Un élève avec le même nom, post-nom et prénom existe déjà.";
// 21/12/2026 (oui de Pacifique) : plus de téléphone d'élève. Un « phone » envoyé est ignoré :
// jamais enregistré, ni à la création ni à la modification (un ancien numéro déjà présent reste tel quel).
const EDITABLE_FIELDS = ["nom", "postnom", "prenom", "sexe", "birthDate", "address", "className", "classId", "subClassId", "classOptionKey", "section", "option", "photoUrl", "photoPath"];
// Empreinte d'une opération rejouée : même calcul qu'avant (téléphone compris, à sa place), pour qu'une
// inscription hors ligne déjà faite avant ce changement soit reconnue sans faux conflit.
const FINGERPRINT_FIELDS = ["nom", "postnom", "prenom", "sexe", "birthDate", "address", "phone", "className", "classId", "subClassId", "classOptionKey", "section", "option", "photoUrl", "photoPath"];
const OPTIONAL_FIELDS = ["classId", "subClassId", "classOptionKey", "section", "option", "photoUrl", "photoPath"];

/** Identifiant d'élève sous lequel la photo est rangée, ou "" si le chemin n'est pas une photo de cette école. */
function photoPathOwner(path, schoolId) {
  const prefix = `schools/${schoolId}/student-photos/`;
  const match = path.startsWith(prefix) ? /^([A-Za-z0-9_-]{1,160})\/[0-9a-fA-F-]{36}\.(jpg|png|webp)$/.exec(path.slice(prefix.length)) : null;
  return match ? match[1] : "";
}

/** Une fiche ne peut pointer que vers SA photo : rangée sous son identifiant, ou
 * sous celui d'une de ses fiches des années précédentes (lien d'import remonté,
 * même école, 10 années au plus). Jamais la photo d'un autre élève. */
async function photoBelongsToStudent(transaction, db, { photoOwnerId, id, schoolId, existing }) {
  if (photoOwnerId === id) return true;
  let ancestorId = typeof existing?.importedFromStudentId === "string" ? existing.importedFromStudentId : "";
  for (let depth = 0; ancestorId && depth < 10; depth += 1) {
    if (ancestorId === photoOwnerId) return true;
    const ancestor = await transaction.get(db.doc(`students/${ancestorId}`));
    if (!ancestor.exists || ancestor.data()?.schoolId !== schoolId) return false;
    ancestorId = typeof ancestor.data()?.importedFromStudentId === "string" ? ancestor.data().importedFromStudentId : "";
  }
  return false;
}

function reject(message, statusCode = 400, code = "invalid-argument") {
  throw Object.assign(new Error(message), { statusCode, code });
}

function safeId(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,150}$/.test(value) ? value : "";
}

function boundedText(value, maxLength = 250, trim = true) {
  if (typeof value !== "string" || value.length > maxLength) reject("Fiche élève invalide.");
  return trim ? value.trim() : value;
}

function validatedFields(input, allowEmptyClass = false) {
  if (!input || typeof input !== "object" || Array.isArray(input)) reject("Fiche élève invalide.");
  const result = {};
  for (const field of EDITABLE_FIELDS) {
    if (field in input) result[field] = boundedText(input[field], field === "photoUrl" ? 900_000 : 250, !["nom", "postnom", "prenom"].includes(field));
  }
  if (!result.nom?.trim() || (!result.className && !allowEmptyClass)) reject("Le nom et la classe de l’élève sont obligatoires.");
  // 20/12/2026 (session mère) : noms réservés du langage refusés.
  if (["nom", "postnom", "prenom"].some((field) => ["__proto__", "constructor", "prototype"].includes(String(result[field] ?? "").trim().toLowerCase()))) reject("Nom d’élève invalide.");
  // 23/12/2026 (Pacifique, « Sexe obligatoire ») : jamais d'élève enregistré sans sexe, à l'inscription comme à la modification.
  if (!["M", "F"].includes(result.sexe)) reject("Le sexe de l’élève est obligatoire : choisissez Masculin ou Féminin.");
  if (result.photoPath === "") delete result.photoPath;
  return result;
}

// Garde l'ordre réel des champs (un élève « à placer » a sa classe en dernier) et remet le téléphone
// à la place qu'il avait avant, juste avant le premier champ qui le suivait.
function fingerprintFields(input, fields) {
  const result = {};
  const phoneIndex = FINGERPRINT_FIELDS.indexOf("phone");
  let phoneDone = typeof input.phone !== "string";
  for (const [field, value] of Object.entries(fields)) {
    if (!phoneDone && FINGERPRINT_FIELDS.indexOf(field) > phoneIndex) { result.phone = input.phone.trim(); phoneDone = true; }
    result[field] = value;
  }
  if (!phoneDone) result.phone = input.phone.trim();
  return result;
}

export async function validClassReferences(transaction, db, student, offline = false) {
  let parent;
  if (student.classId) {
    const snapshot = await transaction.get(db.doc(`classes/${student.classId}`));
    parent = snapshot.exists ? snapshot.data() : undefined;
    if (!parent || parent.schoolId !== student.schoolId || parent.schoolYearId !== student.schoolYearId || parent.parentClassId || parent.active === false) reject("Classe hors périmètre.", 403, "permission-denied");
    if (offline && parent.name !== student.className) reject("Le libellé de la classe a changé depuis la saisie locale.", 409, "offline-conflict");
  }
  let subclass;
  if (student.subClassId) {
    const snapshot = await transaction.get(db.doc(`classes/${student.subClassId}`));
    subclass = snapshot.exists ? snapshot.data() : undefined;
    if (!parent || !subclass || subclass.schoolId !== student.schoolId || subclass.schoolYearId !== student.schoolYearId || subclass.parentClassId !== student.classId || subclass.active === false || (subclass.classOptionKey && subclass.classOptionKey !== student.classOptionKey)) reject("Sous-classe hors périmètre.", 403, "permission-denied");
  }
  if (offline && student.classOptionKey && subclass?.classOptionKey !== student.classOptionKey) {
    const optionSnapshot = await transaction.get(db.doc(`classes/${student.classOptionKey}`));
    const option = optionSnapshot.exists ? optionSnapshot.data() : undefined;
    if (!parent || !option || option.schoolId !== student.schoolId || option.schoolYearId !== student.schoolYearId
      || option.active === false || option.parentClassId !== parent.id || option.classOptionKey !== student.classOptionKey) {
      reject("L'option de la classe a changé depuis la saisie locale.", 409, "offline-conflict");
    }
  }
}

export async function saveManualStudent({ db, caller, body }) {
  const input = body?.student;
  const id = safeId(input?.id);
  const schoolId = safeId(input?.schoolId);
  const schoolYearId = safeId(input?.schoolYearId);
  if (!id || !schoolId || !schoolYearId) reject("Identifiants de la fiche élève invalides.");
  if (!["school_admin", "secretary", "cashier"].includes(caller?.role) || caller.schoolId !== schoolId || !caller.uid) reject("Enregistrement de l’élève non autorisé.", 403, "permission-denied");
  // Import Excel, variante B (20/12/2026, maquette validée par Pacifique) : une classe inconnue du fichier crée l'élève
  // SANS classe, « à placer ». Seulement à la création ; la classe du fichier est gardée pour l'afficher.
  const intentEarly = body?.intent ?? "create";
  const toPlaceCreate = body?.toPlace === true;
  if (toPlaceCreate && (intentEarly !== "create" || body?.offlineOperationId !== undefined)) reject("Élève à placer : création seulement.");
  const fields = validatedFields(input, toPlaceCreate || intentEarly === "update");
  let importedClassLabel = "";
  if (toPlaceCreate) {
    importedClassLabel = boundedText(input.importedClassLabel ?? "", 120);
    for (const key of ["className", "classId", "subClassId", "classOptionKey", "option"]) delete fields[key];
    fields.className = "";
    if (!fields.section) reject("Élève à placer : section obligatoire.");
  }
  // Forme du chemin : même école obligatoire. L'appartenance à CET élève est
  // vérifiée dans la transaction (lui-même ou ses fiches des années précédentes).
  const photoOwnerId = fields.photoPath === undefined ? undefined : photoPathOwner(fields.photoPath, schoolId);
  if (fields.photoPath !== undefined && !photoOwnerId) reject("Photo de l'élève invalide.");
  const offlineOperationId = body?.offlineOperationId;
  // Missing intent is creation-only: an older client must never turn a collision into an edit.
  const intent = body?.intent ?? "create";
  if (!["create", "update"].includes(intent) || (offlineOperationId && intent !== "create")) reject("Intention d'enregistrement invalide.");
  if (offlineOperationId !== undefined && (typeof offlineOperationId !== "string"
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(offlineOperationId)
    || id !== `student-${offlineOperationId}` || input.status !== "ACTIVE")) {
    reject("Identifiant d'inscription locale invalide.");
  }
  const clientRequestId = body?.clientRequestId;
  if (clientRequestId !== undefined && (intent !== "create" || offlineOperationId || typeof clientRequestId !== "string" || !/^[a-f0-9]{32}$/.test(clientRequestId))) {
    reject("Identifiant de demande élève invalide.");
  }
  const operationId = offlineOperationId || clientRequestId;
  const fingerprint = operationId ? createHash("sha256").update(JSON.stringify({ schoolId, schoolYearId, id, fields: fingerprintFields(input, fields) })).digest("hex") : "";
  const receiptRef = operationId ? db.doc(`${offlineOperationId ? "offlineOperationReceipts" : "manualStudentReceipts"}/${createHash("sha256")
    .update(`${caller.uid}\0${schoolId}\0${operationId}`).digest("hex")}`) : null;
  const studentRef = db.doc(`students/${id}`);
  const actorRef = db.doc(`users/${caller.uid}`);
  const schoolRef = db.doc(`schools/${schoolId}`);
  const yearRef = db.doc(`schoolYears/${schoolYearId}`);
  const counterRef = db.doc(`studentMatriculeCounters/${schoolId}__${schoolYearId}`);
  const schoolStudentsQuery = db.collection("students").where("schoolId", "==", schoolId);
  return db.runTransaction(async (transaction) => {
    const [actorSnapshot, schoolSnapshot, yearSnapshot, existingSnapshot, receiptSnapshot, indexStateSnapshot] = await Promise.all([
      transaction.get(actorRef), transaction.get(schoolRef), transaction.get(yearRef), transaction.get(studentRef),
      receiptRef ? transaction.get(receiptRef) : Promise.resolve(null), transaction.get(identityIndexStateRef(db, schoolId)),
    ]);
    // École migrée : verrous + candidats au même nom trié, sans relire toute l'école.
    // École non migrée : ancienne vérification complète, inchangée.
    const indexed = identityIndexReady(indexStateSnapshot);
    const actor = actorSnapshot.exists ? actorSnapshot.data() : undefined;
    if (!actor || actor.role !== caller.role || actor.schoolId !== schoolId || actor.status === "inactive" || actor.active === false) reject("Compte utilisateur inactif ou hors périmètre.", 403, "permission-denied");
    if (!schoolSnapshot.exists || ["deleting", "inactive", "suspended"].includes(schoolSnapshot.data()?.status)) reject("École inactive ou introuvable.", 409, "failed-precondition");
    if (!yearSnapshot.exists || yearSnapshot.data()?.schoolId !== schoolId || yearSnapshot.data()?.status !== "active") reject("Année scolaire inactive ou hors périmètre.", 409, "failed-precondition");
    if (receiptSnapshot?.exists) {
      if (receiptSnapshot.data()?.actorId !== caller.uid || receiptSnapshot.data()?.fingerprint !== fingerprint
        || receiptSnapshot.data()?.schoolId !== schoolId) reject("Opération locale réutilisée avec d'autres données.", 409, "offline-conflict");
      const savedStudent = existingSnapshot.data();
      if (!savedStudent || savedStudent.schoolId !== schoolId || savedStudent.schoolYearId !== schoolYearId) reject("Inscription locale introuvable ou transférée.", 409, "offline-conflict");
      return { student: savedStudent, idempotent: true };
    }
    const existing = existingSnapshot.exists ? existingSnapshot.data() : undefined;
    if (offlineOperationId && existing) reject("Cette inscription a déjà été modifiée ou son identifiant est occupé.", 409, "offline-conflict");
    if (existing && (existing.schoolId !== schoolId || existing.schoolYearId !== schoolYearId || existing.deletedAt || existing.status !== "ACTIVE")) reject("Élève hors périmètre ou archivé.", 403, "permission-denied");
    if (intent === "create" && existing) reject("Cet identifiant d'élève est déjà utilisé. Actualisez la liste avant de réessayer.", 409, "already-exists");
    if (intent === "update" && !existing) reject("L'élève à modifier n'existe plus.", 404, "not-found");
    if (!existing && (!id.startsWith("student-") || input.status !== "ACTIVE")) reject("Création d’élève invalide.");
    if (photoOwnerId && !(await photoBelongsToStudent(transaction, db, { photoOwnerId, id, schoolId, existing }))) reject("Photo de l'élève invalide.");
    const next = existing ? { ...existing, ...fields } : {
      id, schoolId, schoolYearId, annee_scolaire_id: schoolYearId,
      matricule: "", status: "ACTIVE",
      postnom: "", prenom: "", sexe: "M", birthDate: "", address: "",
      ...fields,
      biometric: input.biometric && typeof input.biometric === "object" && !Array.isArray(input.biometric) ? input.biometric : undefined,
    };
    if (existing) for (const key of OPTIONAL_FIELDS) if (!(key in fields)) delete next[key];
    // Marque « sexe à vérifier » (import Excel sans sexe : Masculin par défaut). Gardée seulement si l'écran la renvoie ;
    // l'écran la retire quand l'école choisit le sexe (confirmé ou corrigé) : elle disparaît alors de la fiche.
    if (input.sexToVerify === true) next.sexToVerify = true;
    else delete next.sexToVerify;
    // Sans classe : seulement un élève importé « à placer » (création) ou déjà à placer (modification sans classe).
    if (!next.className && !toPlaceCreate && !(existing?.toPlace === true)) reject("Le nom et la classe de l’élève sont obligatoires.");
    if (toPlaceCreate) { next.toPlace = true; if (importedClassLabel) next.importedClassLabel = importedClassLabel; }
    // Élève placé dans une vraie classe : il n'est plus « à placer ».
    if (next.className) { delete next.toPlace; delete next.importedClassLabel; }
    // 19/12/2026 (demande de Pacifique) : à l'inscription ou au changement de classe, seulement une classe officielle
    // (jamais un nom tapé ou ancien) et, en Humanités, une option qui correspond à la classe choisie.
    if (!toPlaceCreate && placementChanged(existing, next) && next.className) {
      const classError = officialClassPlacementError(next);
      if (classError) reject(classError.message, 400, classError.code);
    }
    // Section obligatoire : calculée d'après la classe si elle manque, refusée si inconnue.
    next.section = await resolvedStudentSection(transaction, db, next);
    // Protection provisoire : un élève qui a déjà au moins un paiement cette année ne change pas de classe
    // (rattachement des paiements et remboursement du trop-perçu pas encore en ligne).
    if (existing && isClassChange(existing, next)) {
      const paid = await transaction.get(db.collection("payments").where("studentId", "==", id));
      if (hasYearPayments(paid.docs.map((snapshot) => snapshot.data()), id, schoolId, schoolYearId)) reject(CLASS_CHANGE_WITH_PAYMENTS_MESSAGE, 409, "failed-precondition");
    }
    await validClassReferences(transaction, db, next, Boolean(offlineOperationId));
    // Inscription ou changement de classe : option (Humanités) et sous-classe obligatoires.
    if (next.className && placementChanged(existing, next)) await assertStudentPlacement(transaction, db, next);
    const oldKey = existing ? studentIdentityKey(existing) : "";
    const newKey = studentIdentityKey(next);
    const identityChanged = !existing || oldKey !== newKey;
    let oldLockRef;
    let oldLockSnapshot;
    let newLockRef;
    let students;
    if (identityChanged) {
      students = await transaction.get(indexed ? identityCandidatesQuery(db, schoolId, next) : schoolStudentsQuery);
      if (students.docs.some((snapshot) => snapshot.id !== id && studentIdentityKey(snapshot.data()) === newKey)) reject(DUPLICATE_MESSAGE, 409, "duplicate-student");
      newLockRef = db.doc(`studentIdentityLocks/${identityLockId(schoolId, newKey)}`);
      const newLockSnapshot = await transaction.get(newLockRef);
      if (newLockSnapshot.exists && newLockSnapshot.data()?.studentId !== id) reject(DUPLICATE_MESSAGE, 409, "duplicate-student");
      if (existing) {
        oldLockRef = db.doc(`studentIdentityLocks/${identityLockId(schoolId, oldKey)}`);
        oldLockSnapshot = await transaction.get(oldLockRef);
        const oldKeyHolders = indexed ? await transaction.get(identityCandidatesQuery(db, schoolId, existing)) : students;
        if (oldLockSnapshot.exists && oldLockSnapshot.data()?.studentId === id && !oldKeyHolders.docs.some((snapshot) => snapshot.id !== id && studentIdentityKey(snapshot.data()) === oldKey)) transaction.delete(oldLockRef);
      }
    }
    let sequence, matriculePrefixCounter = null;
    if (!existing) {
      const yearName = yearSnapshot.data()?.name;
      if (typeof yearName !== "string" || !/^\d{4}/.test(yearName)) reject("Année scolaire invalide.", 409, "failed-precondition");
      const prefix = `ACD-${yearName.slice(2, 4)}-`;
      // Un seul compteur par école et par préfixe, toutes années confondues : deux inscriptions simultanées
      // se disputent ce document (l'une est rejouée par Firestore) ; un matricule n'est jamais donné deux fois.
      const prefixCounterRef = db.doc(`studentMatriculeCounters/${schoolId}__prefix__${prefix.slice(0, -1)}`);
      const [counterSnapshot, prefixCounterSnapshot] = await Promise.all([transaction.get(counterRef), transaction.get(prefixCounterRef)]);
      // Première utilisation de ce préfixe : plus grand numéro de toute l'école (toutes années), lu une seule fois.
      // Lecture ciblée (index école + matricule) : seulement les matricules de ce préfixe, jamais toute l'école.
      const schoolHighest = prefixCounterSnapshot.exists ? 0 : (await transaction.get(db.collection("students").where("schoolId", "==", schoolId)
        .where("matricule", ">=", prefix).where("matricule", "<", `${prefix}\uf8ff`))).docs
        .reduce((maximum, snapshot) => {
          const matricule = snapshot.data().matricule;
          if (typeof matricule !== "string" || !matricule.startsWith(prefix)) return maximum;
          const suffix = matricule.slice(prefix.length);
          return /^\d+$/.test(suffix) ? Math.max(maximum, Number(suffix)) : maximum;
        }, 0);
      const prefixLast = prefixCounterSnapshot.exists ? prefixCounterSnapshot.data()?.lastAllocated : 0;
      // École migrée : seuls les matricules de l'année sont lus (pas les photos).
      const sameYear = indexed
        ? (await transaction.get(db.collection("students").where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId).select("matricule"))).docs
        : students.docs.filter((snapshot) => snapshot.data().schoolYearId === schoolYearId);
      const highestExisting = sameYear.reduce((maximum, snapshot) => {
        const matricule = snapshot.data().matricule;
        if (typeof matricule !== "string" || !matricule.startsWith(prefix)) return maximum;
        const suffix = matricule.slice(prefix.length);
        return /^\d+$/.test(suffix) ? Math.max(maximum, Number(suffix)) : maximum;
      }, 0);
      const lastAllocated = counterSnapshot.exists ? counterSnapshot.data()?.lastAllocated : 0;
      sequence = Math.max(sameYear.length, highestExisting, schoolHighest, Number.isSafeInteger(lastAllocated) && lastAllocated >= 0 ? lastAllocated : 0,
        Number.isSafeInteger(prefixLast) && prefixLast >= 0 ? prefixLast : 0) + 1;
      next.matricule = `${prefix}${String(sequence).padStart(4, "0")}`;
      matriculePrefixCounter = { ref: prefixCounterRef, value: { schoolId, prefix: prefix.slice(0, -1), lastAllocated: sequence, updatedAt: new Date().toISOString() } };
    }
    const student = studentForPersistence(next);
    // Financial projection is exclusively maintained by the support transaction.
    delete student.financialSupport;
    if (existing?.financialSupport) student.financialSupport = existing.financialSupport;
    if (existing) transaction.set(studentRef, student);
    else transaction.create(studentRef, student);
    // Lot C : qui, quand, avant / après, dans la même transaction ; rien n'est noté si rien n'a changé.
    const changedAt = new Date().toISOString();
    const logId = `stu_${createHash("sha256").update(`${caller.uid}\0${id}\0${changedAt}\0${randomUUID()}`).digest("hex").slice(0, 32)}`;
    const actorName = typeof actor.name === "string" && actor.name.trim() ? actor.name.trim() : typeof actor.email === "string" ? actor.email : caller.uid;
    // Section complétée automatiquement sur une ancienne fiche (sans section, non saisie) : pas une modification de l'utilisateur.
    const autoSection = Boolean(existing) && existing.section === undefined && !("section" in fields);
    const loggedStudent = autoSection ? Object.fromEntries(Object.entries(student).filter(([key]) => key !== "section")) : student;
    const changeLog = buildStudentChangeLog({ id: logId, actor: { uid: caller.uid, role: caller.role, name: actorName }, previous: existing, student: loggedStudent, now: changedAt });
    if (!existing || changeLog.fields.length) {
      transaction.set(db.doc(`studentChangeLogs/${logId}`), changeLog);
      transaction.set(db.doc(`auditLogs/audit_${logId}`), buildServerAudit({ id: `audit_${logId}`, eventType: existing ? AUDIT_EVENT_TYPES.STUDENT_UPDATED : AUDIT_EVENT_TYPES.STUDENT_CREATED,
        actor: { ...caller, name: actorName }, schoolId, schoolYearId, resourceType: "student", resourceId: id,
        metadata: { matricule: student.matricule ?? "", student: changeLog.studentName, fields: changeLog.fields.join(", "), changes: summarizeStudentChanges(changeLog) } }));
    }
    if (!existing) transaction.set(counterRef, { schoolId, schoolYearId, lastAllocated: sequence });
    if (matriculePrefixCounter) transaction.set(matriculePrefixCounter.ref, matriculePrefixCounter.value);
    if (identityChanged) transaction.set(newLockRef, { schoolId, studentId: id, key: newKey });
    if (receiptRef) transaction.create(receiptRef, { actorId: caller.uid, schoolId, schoolYearId,
      operationId, fingerprint, studentId: id, createdAt: new Date().toISOString() });
    return { student, ...(receiptRef ? { idempotent: false } : {}) };
  });
}
