// 9/12/2026 (accord de Pacifique) : le Super admin modifie le nom, l'adresse de connexion et le mot de passe
// d'un compte. Il ne voit jamais l'ancien mot de passe (Firebase ne le donne à personne) : il en donne un nouveau.
// Un seul nom par personne : le compte Firebase, `users`, la fiche du personnel (Nom, Post-nom, Prénom) et la fiche
// parent sont écrits ensemble. Aucune donnée financière n'est lue ni renvoyée : six champs par compte seulement.
// Le journal dit qui, quand et quoi, jamais le mot de passe.
import { FieldValue } from "firebase-admin/firestore";
import { normalizeNameParts, joinPersonName, personNameEditProblem, sameNameParts, personnelGenderProblem, PERSON_GENDERS } from "./personName.js";
import { AUDIT_EVENT_TYPES, buildServerAudit } from "./serverAudit.js";

/** Les seuls champs d'un compte que le Super admin reçoit (un test vérifie cette liste). */
export const ACCOUNT_FIELDS = Object.freeze(["id", "name", "email", "role", "status", "lastLoginAt"]);
export const PERSONNEL_ACCOUNT_ROLES = Object.freeze(["school_admin", "cashier", "discipline_director", "study_director", "secretary", "teacher", "pedagogical_advisor", "orientation_advisor"]);
const SCHOOL_ACCOUNT_ROLES = new Set([...PERSONNEL_ACCOUNT_ROLES, "parent"]);
const COORDINATION_ACCOUNT_ROLES = new Set(["coordination_admin", "sub_coordination_admin"]);
export const PASSWORD_MIN_LENGTH = 6;
const PASSWORD_MAX_LENGTH = 128;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Petit lot 2 (10/12/2026) : même règle que la création d'un compte (isValidProvisioningPhone, requireServicePhone). */
export function isValidAccountPhone(phone) {
  const normalized = typeof phone === "string" ? phone.trim() : "";
  return normalized.length <= 50 && normalized.replace(/\D/g, "").length >= 6 && /^\+?[0-9][0-9 ()-]*$/.test(normalized);
}

const fail = (statusCode, code, message) => { throw Object.assign(new Error(message), { statusCode, code }); };
const text = (value, max = 150) => (typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, max) : "");
const safeId = (value) => typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);

/** Même calcul que l'écran de l'Administrateur (src/services/personnel.ts, personnelDisplayName). */
export function joinPersonnelName(parts) {
  return [parts.lastName, parts.middleName, parts.firstName].map((value) => String(value ?? "").trim()).filter(Boolean).join(" ");
}

export function publicAccount(id, data = {}) {
  return {
    id,
    name: String(data.name ?? ""),
    email: String(data.email ?? ""),
    role: String(data.role ?? ""),
    status: data.status === "inactive" || data.active === false ? "inactive" : "active",
    lastLoginAt: typeof data.lastLoginAt === "string" ? data.lastLoginAt : null,
  };
}

function isManageable(data) {
  if (!data || data.removedAt) return false;
  if (data.schoolId && SCHOOL_ACCOUNT_ROLES.has(data.role)) return true;
  return Boolean(data.coordinationId) && COORDINATION_ACCOUNT_ROLES.has(data.role);
}

/** Liste des comptes d'une école : six champs par compte, jamais de fiche du personnel, de frais ni de caisse. */
export async function listSchoolAccounts(db, schoolId) {
  if (!safeId(schoolId)) fail(400, "invalid-argument", "École invalide.");
  const snapshot = await db.collection("users").where("schoolId", "==", schoolId).get();
  return snapshot.docs
    .filter((doc) => isManageable(doc.data()))
    .map((doc) => publicAccount(doc.id, doc.data()))
    .sort((left, right) => left.name.localeCompare(right.name, "fr"));
}

async function readTarget(db, userId) {
  if (!safeId(userId)) fail(400, "invalid-argument", "Compte invalide.");
  const ref = db.doc(`users/${userId}`);
  const snapshot = await ref.get();
  const data = snapshot.exists ? snapshot.data() : null;
  if (!data) fail(404, "not-found", "Compte introuvable.");
  if (data.role === "super_admin") fail(403, "permission-denied", "Un compte Super admin se modifie par son propre Menu.");
  if (!isManageable(data)) fail(403, "permission-denied", "Ce compte ne peut pas être modifié ici.");
  return { ref, data };
}

const isPersonnel = (data) => Boolean(data.schoolId) && PERSONNEL_ACCOUNT_ROLES.includes(data.role);

const hasParts = (values) => Boolean(values && (values.lastName || values.middleName || values.firstName));
const partsOf = (values) => ({ lastName: String(values.lastName ?? ""), middleName: String(values.middleName ?? ""), firstName: String(values.firstName ?? "") });

/**
 * Ouverture du tiroir : le compte (six champs), Nom/Post-nom/Prénom et Sexe, et les dernières traces.
 * 10/12/2026 (décision de Pacifique) : pour tous les rôles. Cases de la fiche du personnel, sinon celles du compte ;
 * compte plus ancien sans cases : l'ancien nom complet dans « Nom », Post-nom et Prénom vides (rien n'est effacé).
 */
export async function readUserAccount(db, userId) {
  const { data } = await readTarget(db, userId);
  let source = data;
  if (isPersonnel(data)) {
    const profile = await db.doc(`personnelProfiles/${userId}`).get();
    // Seuls les trois champs du nom et le sexe sortent de la fiche du personnel.
    if (profile.exists && hasParts(profile.data())) source = profile.data();
  }
  const nameParts = hasParts(source) ? partsOf(source) : { lastName: String(data.name ?? ""), middleName: "", firstName: "" };
  const gender = typeof source.gender === "string" ? source.gender : typeof data.gender === "string" ? data.gender : "";
  const logs = await db.collection("auditLogs").where("resourceId", "==", userId).limit(50).get();
  const history = logs.docs
    .map((doc) => doc.data())
    .filter((log) => log.eventType === AUDIT_EVENT_TYPES.USER_UPDATED && log.metadata?.accountChange === true)
    .map((log) => ({
      at: typeof log.createdAt?.toDate === "function" ? log.createdAt.toDate().toISOString() : String(log.createdAt ?? ""),
      actorName: String(log.actorName ?? ""),
      byOwner: log.metadata?.byOwner === true,
      changes: String(log.metadata?.changes ?? ""),
    }))
    .sort((left, right) => right.at.localeCompare(left.at))
    .slice(0, 5);
  // Le téléphone du compte sort seul, à côté des six champs (petit lot 2).
  // 23/12/2026 (« Sexe obligatoire ») : marque « sexe à vérifier » du compte ou de sa fiche du personnel.
  const sexToVerify = data.sexToVerify === true || source.sexToVerify === true;
  return { account: publicAccount(userId, data), nameParts, gender, ...(sexToVerify ? { sexToVerify: true } : {}), phone: String(data.phone ?? ""), history };
}

function changeList({ nameChanged, genderChanged, phoneChanged, emailChanged, passwordChanged }) {
  return [nameChanged && "nom", genderChanged && "sexe", phoneChanged && "téléphone", emailChanged && "adresse de connexion", passwordChanged && "mot de passe"].filter(Boolean).join(", ");
}

/** Année active de l'école : l'Historique de l'école (tiroir du Super admin) montre les traces de cette année. */
async function activeSchoolYearId(db, schoolId) {
  if (!schoolId) return undefined;
  const school = await db.doc(`schools/${schoolId}`).get();
  const yearId = school.exists ? school.data()?.activeSchoolYearId : undefined;
  return typeof yearId === "string" && yearId ? yearId : undefined;
}

function accountAudit({ db, caller, target, userId, metadata, schoolYearId }) {
  const ref = db.collection("auditLogs").doc();
  if (target.schoolId) {
    return { ref, data: buildServerAudit({ id: ref.id, eventType: AUDIT_EVENT_TYPES.USER_UPDATED, actor: caller, schoolId: target.schoolId, schoolYearId, resourceType: "user", resourceId: userId, metadata }) };
  }
  // Compte de coordination : même forme que les autres traces de coordination (lues par leur Coordination).
  const base = buildServerAudit({ id: ref.id, eventType: AUDIT_EVENT_TYPES.USER_UPDATED, actor: caller, schoolId: "platform", resourceType: "user", resourceId: userId, metadata });
  const { schoolId: _platform, ...rest } = base;
  return { ref, data: { ...rest, coordinationId: target.coordinationId, ...(target.subCoordinationId ? { subCoordinationId: target.subCoordinationId } : {}) } };
}

/**
 * Modification par le Super admin. Ordre : contrôles, puis Firebase (nom, adresse, mot de passe), puis la base en une
 * transaction (compte, fiche du personnel, fiche parent, journal). Si la base échoue, le nom et l'adresse reviennent
 * en arrière dans Firebase.
 */
export async function updateUserAccount({ auth, db, caller, body }) {
  const allowedKeys = ["action", "userId", "name", "nameParts", "gender", "phone", "email", "password"];
  if (Object.keys(body).some((key) => !allowedKeys.includes(key))) fail(400, "invalid-argument", "Champ non autorisé.");
  const userId = text(body.userId, 128);
  const { ref, data: target } = await readTarget(db, userId);
  const personnel = isPersonnel(target);

  // 10/12/2026 : Nom + (Post-nom ou Prénom) + Sexe pour tous les rôles. Un sexe déjà enregistré autre que
  // Masculin/Féminin (ancienne fiche) est gardé tel quel ; l'ancienne forme (« name » seul) reste lue.
  let name;
  let nameParts = null;
  let gender = null;
  const profileRef = personnel ? db.doc(`personnelProfiles/${userId}`) : null;
  const profileSnapshot = profileRef ? await profileRef.get() : null;
  const profile = profileSnapshot?.exists ? profileSnapshot.data() : null;
  const previousGender = String((profile && hasParts(profile) ? profile.gender : target.gender) ?? "");
  // 24/12/2026 (Pacifique) : ancien compte sans cases (le nom complet s'affiche dans « Nom »). Nom non touché : sexe,
  // téléphone… s'enregistrent, et aucune case du nom n'est écrite (rien d'inventé).
  const previousSource = profile && hasParts(profile) ? profile : target;
  const previousParts = hasParts(previousSource) ? partsOf(previousSource) : { lastName: String(target.name ?? ""), middleName: "", firstName: "" };
  let keepOldName = false;
  if (body.nameParts !== undefined) {
    nameParts = normalizeNameParts(body.nameParts);
    keepOldName = !hasParts(previousSource) && sameNameParts(nameParts, previousParts);
    // Sexe absent de la demande (application de la version 1.65 encore ouverte) : seul le nom est contrôlé.
    gender = typeof body.gender === "string" ? body.gender : null;
    const keptGender = Boolean(gender) && gender === previousGender && !PERSON_GENDERS.includes(gender);
    const problem = personNameEditProblem(nameParts, previousParts, gender === null || keptGender ? "M" : gender);
    if (problem) fail(400, "invalid-argument", problem);
    // 23/12/2026 (Pacifique, « Sexe obligatoire », choix B de la mère) : sexe envoyé = Masculin ou Féminin (ancien sexe
    // gardé tel quel). Sans sexe envoyé (compte encore sans sexe), mot de passe, téléphone, adresse… s'enregistrent comme avant.
    const genderProblem = personnel && gender !== null ? personnelGenderProblem(gender, previousGender) : "";
    if (genderProblem) fail(400, "invalid-argument", genderProblem);
    name = keepOldName ? String(target.name ?? "") : joinPersonName(nameParts);
  } else {
    name = text(body.name, 200);
  }
  const email = text(body.email, 254).toLowerCase();
  const password = typeof body.password === "string" ? body.password : "";
  if (!name) fail(400, "invalid-argument", "Le nom est requis.");
  if (!EMAIL_PATTERN.test(email)) fail(400, "invalid-argument", "Adresse de connexion invalide.");
  // Téléphone : absent = inchangé ; s'il change, même règle qu'à la création du compte.
  const previousPhone = String(target.phone ?? "");
  const phone = typeof body.phone === "string" ? body.phone.trim() : previousPhone;
  const phoneChanged = phone !== previousPhone;
  if (phoneChanged && !isValidAccountPhone(phone)) fail(400, "invalid-argument", "Téléphone invalide.");
  if (password && (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH)) fail(400, "invalid-argument", `Le mot de passe doit avoir au moins ${PASSWORD_MIN_LENGTH} caractères.`);

  const previousAuth = await auth.getUser(userId);
  const previousName = String(target.name ?? "");
  const previousEmail = String(previousAuth.email ?? target.email ?? "").toLowerCase();
  const storedParts = profile && hasParts(profile) ? profile : target;
  const partsChanged = Boolean(nameParts && !keepOldName && ["lastName", "middleName", "firstName"].some((key) => String(storedParts[key] ?? "") !== nameParts[key]));
  const nameChanged = name !== previousName || partsChanged || (previousAuth.displayName ?? "") !== name;
  const genderChanged = gender !== null && gender !== previousGender;
  // Sexe choisi alors que la fiche porte « sexe à vérifier » : la marque disparaît (sexe confirmé), même sans autre changement.
  const sexConfirmed = personnel && gender !== null && (target.sexToVerify === true || profile?.sexToVerify === true);
  const emailChanged = email !== previousEmail || String(target.email ?? "").toLowerCase() !== email;
  const passwordChanged = Boolean(password);
  if (!nameChanged && !genderChanged && !sexConfirmed && !phoneChanged && !emailChanged && !passwordChanged) fail(400, "invalid-argument", "Aucun changement à enregistrer.");

  const authPatch = {
    ...(nameChanged ? { displayName: name } : {}),
    ...(email !== previousEmail ? { email } : {}),
    ...(passwordChanged ? { password } : {}),
  };
  if (Object.keys(authPatch).length) {
    try { await auth.updateUser(userId, authPatch); }
    catch (error) {
      if (error?.code === "auth/email-already-exists") fail(409, "already-exists", "Cette adresse de connexion est déjà utilisée par un autre compte.");
      if (error?.code === "auth/invalid-password") fail(400, "invalid-argument", `Le mot de passe doit avoir au moins ${PASSWORD_MIN_LENGTH} caractères.`);
      if (error?.code === "auth/invalid-email") fail(400, "invalid-argument", "Adresse de connexion invalide.");
      throw error;
    }
  }

  const now = new Date().toISOString();
  const schoolYearId = await activeSchoolYearId(db, target.schoolId).catch(() => undefined);
  const changes = changeList({ nameChanged, genderChanged, phoneChanged, emailChanged, passwordChanged });
  const metadata = {
    accountChange: true,
    byOwner: false,
    changes,
    role: String(target.role ?? ""),
    ...(nameChanged ? { previousName, newName: name } : {}),
    ...(emailChanged ? { previousEmail, newEmail: email } : {}),
    ...(phoneChanged ? { previousPhone, newPhone: phone } : {}),
  };
  try {
    await db.runTransaction(async (transaction) => {
      const parentRef = target.role === "parent" && safeId(target.parentId) ? db.doc(`parents/${target.parentId}`) : null;
      const parentSnapshot = parentRef ? await transaction.get(parentRef) : null;
      const phonePatch = phoneChanged ? { phone } : {};
      const nameFields = nameParts ? { ...(keepOldName ? {} : nameParts), ...(gender !== null ? { gender } : {}), ...(sexConfirmed ? { sexToVerify: FieldValue.delete() } : {}) } : {};
      transaction.update(ref, { name, ...nameFields, email, ...phonePatch, updatedAt: now, updatedBy: caller.uid });
      if (profile && profileRef && nameParts) transaction.update(profileRef, { ...nameFields, ...phonePatch, updatedAt: now, updatedBy: caller.uid });
      if (parentRef && parentSnapshot?.exists) transaction.update(parentRef, { fullName: name, ...nameFields, email, ...phonePatch, updatedAt: now, updatedBy: caller.uid });
      const audit = accountAudit({ db, caller, target, userId, metadata, schoolYearId });
      transaction.create(audit.ref, audit.data);
    });
  } catch (error) {
    const rollback = {};
    if (nameChanged) rollback.displayName = previousAuth.displayName ?? previousName;
    if (email !== previousEmail && previousAuth.email) rollback.email = previousAuth.email;
    if (Object.keys(rollback).length) await auth.updateUser(userId, rollback).catch(() => undefined);
    if (passwordChanged) {
      // Un mot de passe ne peut pas être remis : la trace du changement est écrite seule, et le message le dit.
      const audit = accountAudit({ db, caller, target, userId, metadata: { accountChange: true, byOwner: false, changes: "mot de passe", role: String(target.role ?? "") }, schoolYearId });
      await audit.ref.create(audit.data).catch(() => undefined);
      fail(500, "internal", "Le nouveau mot de passe est enregistré, mais le nom ou l'adresse n'ont pas pu l'être. Réessayez sans mot de passe.");
    }
    throw error;
  }
  return { account: publicAccount(userId, { ...target, name, email }), nameParts, gender, phone, changes };
}

/**
 * Trace d'un changement fait par la personne elle-même depuis son Menu. Le mot de passe ne passe jamais par le
 * serveur : Firebase l'a déjà changé dans le navigateur. La trace n'est écrite que si Firebase confirme un
 * changement récent (date de validité des sessions avancée dans les 10 dernières minutes).
 */
export async function recordOwnPasswordChange({ auth, db, caller, nowMs = Date.now() }) {
  const user = await auth.getUser(caller.uid);
  const changedAt = Date.parse(String(user.tokensValidAfterTime ?? ""));
  if (!Number.isFinite(changedAt) || nowMs - changedAt > 10 * 60_000) fail(409, "failed-precondition", "Aucun changement récent du mot de passe.");
  const snapshot = await db.doc(`users/${caller.uid}`).get();
  const profile = snapshot.exists ? snapshot.data() : {};
  const target = { schoolId: profile.schoolId, coordinationId: profile.coordinationId, subCoordinationId: profile.subCoordinationId };
  const metadata = { accountChange: true, byOwner: true, changes: "mot de passe", role: String(profile.role ?? caller.role ?? "") };
  const actor = { ...caller, name: profile.name ?? caller.name };
  const audit = target.schoolId || target.coordinationId
    ? accountAudit({ db, caller: actor, target, userId: caller.uid, metadata, schoolYearId: await activeSchoolYearId(db, target.schoolId).catch(() => undefined) })
    : (() => { const ref = db.collection("auditLogs").doc(); return { ref, data: buildServerAudit({ id: ref.id, eventType: AUDIT_EVENT_TYPES.USER_UPDATED, actor, schoolId: "platform", resourceType: "user", resourceId: caller.uid, metadata }) }; })();
  await audit.ref.create(audit.data);
  return { recorded: true };
}

