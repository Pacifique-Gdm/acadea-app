import { randomId as uid } from "./randomId.js";
import { firebaseAdminPublicError, initAdmin } from "./firebaseAdmin.js";
import { AUDIT_EVENT_TYPES, buildServerAudit } from "./serverAudit.js";
import { API_RATE_LIMITS, enforceApiRateLimit, sendRateLimitError } from "./rateLimit.js";
import { normalizeSchoolOptions } from "./schoolOptions.js";
import { requireActiveApiUser, verifyActorIdToken } from "./activeUser.js";
import { findProvisioningReceipt, provisioningReceipt, provisioningRequestId } from "./provisioningReceipt.js";
import { createAuthUserOnce } from "./accountEmailLock.js";
import { readPersonName, requireNewAccountGender } from "./personName.js";

// Regroupement lot 3 (limite de 12 fonctions Vercel) : ancien fichier api/provision-school-admin.js.
// L’adresse /api/provision-school-admin est gardée : vercel.json la redirige vers
// /api/manage-school?route=provision-school-admin, qui appelle ce code sans rien changer aux réponses.
export const PROVISION_SCHOOL_ADMIN_ROUTE = "provision-school-admin";

const allowedPlans = new Set(["Starter", "Standard", "Premium"]);
const schoolLevels = new Map([
  ["Maternelle", ["Maternelle"]],
  ["Primaire", ["Maternelle", "Primaire"]],
  ["CTEB", ["Maternelle", "Primaire", "CTEB"]],
  ["Secondaire", ["Maternelle", "Primaire", "CTEB", "Secondaire"]],
  ["Primaire uniquement", ["Primaire"]],
  ["CTEB uniquement", ["CTEB"]],
  ["Secondaire uniquement", ["Secondaire"]],
  ["CTEB et Secondaire", ["CTEB", "Secondaire"]],
]);

function parseJsonBody(raw) {
  try { const parsed = JSON.parse(raw || "{}"); if (parsed && typeof parsed === "object") return parsed; }
  catch { /* réponse uniforme ci-dessous */ }
  throw Object.assign(new Error("Corps JSON invalide."), { statusCode: 400, code: "invalid-argument" });
}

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

function buildAcronym(value) {
  return value
    .split(" ")
    .filter(Boolean)
    .slice(0, 3)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}


function subscriptionAmount(plan) {
  if (plan === "Starter") return 29;
  if (plan === "Premium") return 99;
  return 49;
}

function publicError(error) {
  const code = error?.code ?? "";
  if (code === "auth/email-already-exists") return "Cet e-mail Firebase est déjà utilisé.";
  if (code === "auth/invalid-email") return "E-mail administrateur invalide.";
  if (code === "auth/invalid-password") return "Mot de passe administrateur invalide.";
  return "Provisionnement impossible. Vérifiez les informations et réessayez.";
}

async function cleanup({ auth, db, adminUid, refs }) {
  const tasks = [];
  if (adminUid) tasks.push(auth.deleteUser(adminUid));
  for (const ref of refs) tasks.push(db.doc(ref).delete());
  await Promise.allSettled(tasks);
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    sendJson(res, 405, { error: "Méthode non autorisée." });
    return;
  }

  let adminUid = "";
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
    if (caller.role !== "super_admin") {
      sendJson(res, 403, { error: "Action réservée au super administrateur.", code: "permission-denied" });
      return;
    }
    await requireActiveApiUser(db, caller);
    const body = await readBody(req);
    const requestId = provisioningRequestId(body.clientRequestId);
    const receiptIdentity = JSON.stringify([String(body.schoolName ?? "").trim(), String(body.adminEmail ?? "").trim().toLowerCase()]);
    if (body.action === "recover-creation") {
      if (!requestId) throw Object.assign(new Error("Identifiant de demande requis."), { statusCode: 400, code: "invalid-argument" });
      const result = await findProvisioningReceipt(db, requestId, caller.uid, "school", receiptIdentity);
      sendJson(res, result ? 200 : 202, result ?? { status: "pending" });
      return;
    }
    const previousResult = await findProvisioningReceipt(db, requestId, caller.uid, "school", receiptIdentity);
    if (previousResult) { sendJson(res, 200, previousResult); return; }
    await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: "platform", action: "provision.school", ...API_RATE_LIMITS.PROVISION_SCHOOL });
    const schoolName = String(body.schoolName ?? "").trim();
    // 10/12/2026 : nom de l'Administrateur en 3 cases + sexe (adminNameParts, adminGender) ; l'ancien « adminName » reste lu.
    const { name: adminName, fields: adminNameFields } = readPersonName({ nameParts: body.adminNameParts, gender: body.adminGender, adminName: body.adminName }, "adminName");
    requireNewAccountGender(adminNameFields);
    const adminEmail = String(body.adminEmail ?? "").trim().toLowerCase();
    const adminPassword = String(body.adminPassword ?? "");
    const plan = allowedPlans.has(body.subscriptionPlan) ? body.subscriptionPlan : "Standard";
    const allowedEducationLevels = new Set(["Maternelle", "Primaire", "CTEB", "Secondaire"]);
    const normalizeEducationLevel = (level) => {
      const value = String(level).trim();
      return ["cteb", "cetb"].includes(value.toLowerCase()) ? "CTEB" : value;
    };
    const rawEducationLevels = Array.isArray(body.educationLevels)
      ? body.educationLevels.map(normalizeEducationLevel)
      : ["Primaire"];
    if (body.schoolType !== undefined && rawEducationLevels.some((level) => !allowedEducationLevels.has(level))) {
      sendJson(res, 400, { error: "Niveau d'éducation invalide.", code: "invalid-argument" });
      return;
    }
    const requestedEducationLevels = rawEducationLevels.filter((level) => allowedEducationLevels.has(level));
    const legacyEducationLevels = [...new Set(requestedEducationLevels.length > 0 ? requestedEducationLevels : ["Primaire"])];
    const requestedSchoolLevel = String(body.schoolType ?? "").trim();
    const mappedEducationLevels = schoolLevels.get(requestedSchoolLevel);
    if (body.schoolType !== undefined && !mappedEducationLevels) {
      sendJson(res, 400, { error: "Niveau de l'école invalide.", code: "invalid-argument" });
      return;
    }
    if (mappedEducationLevels && (legacyEducationLevels.length !== mappedEducationLevels.length || legacyEducationLevels.some((level, index) => level !== mappedEducationLevels[index]))) {
      sendJson(res, 400, { error: "Le niveau de l'école et les niveaux d'éducation sont incohérents.", code: "invalid-argument" });
      return;
    }
    const uniqueEducationLevels = mappedEducationLevels ?? legacyEducationLevels;
    const schoolType = mappedEducationLevels ? requestedSchoolLevel : uniqueEducationLevels.length === 1 ? uniqueEducationLevels[0] : "Mixte";
    const schoolOptions = uniqueEducationLevels.includes("Secondaire") ? normalizeSchoolOptions(body.schoolOptions) : [];
    const currency = body.currency === undefined || body.currency === "USD" ? "USD" : body.currency === "CDF" ? "CDF" : "INVALID";

    if (currency === "INVALID") {
      sendJson(res, 400, { error: "Devise invalide. Valeurs autorisées : USD, CDF.", code: "invalid-argument" });
      return;
    }
    if (!schoolName || !adminName || !adminEmail || adminPassword.length < 6) {
      sendJson(res, 400, { error: "Nom d'école, e-mail admin et mot de passe valide sont requis.", code: "invalid-argument" });
      return;
    }

    const schoolId = uid("school");
    const yearId = uid("year");
    const auditId = uid("audit");
    const now = new Date().toISOString();
    const amount = subscriptionAmount(plan);

    const school = {
      id: schoolId,
      schoolId,
      name: schoolName,
      address: "",
      phone: "",
      email: adminEmail,
      currency,
      activeSchoolYearId: yearId,
      logoUrl: "",
      acronym: buildAcronym(schoolName),
      educationLevels: uniqueEducationLevels,
      schoolOptions,
      schoolType,
      createdAt: now,
      createdBy: caller.uid,
      mainAdminId: "",
      status: "active",
      subscriptionPlan: plan,
      subscriptionStatus: "active",
      subscriptionAmount: amount,
    };
    const year = {
      id: yearId,
      schoolId,
      name: "2026-2027",
      startsAt: "2026-09-01",
      endsAt: "2027-07-15",
      status: "active",
      currency,
    };

    await db.doc(`schools/${schoolId}`).create(school);
    createdRefs.push(`schools/${schoolId}`);
    await db.doc(`schoolYears/${yearId}`).create(year);
    createdRefs.push(`schoolYears/${yearId}`);

    const adminUserRecord = await createAuthUserOnce(auth, db, {
      email: adminEmail,
      password: adminPassword,
      displayName: adminName,
      disabled: false,
    });
    adminUid = adminUserRecord.uid;

    const adminUser = {
      id: adminUid,
      name: adminName,
      ...adminNameFields,
      email: adminEmail,
      role: "school_admin",
      schoolId,
      activeSchoolYearId: yearId,
      status: "active",
      createdAt: now,
    };

    await db.doc(`users/${adminUid}`).create(adminUser);
    createdRefs.push(`users/${adminUid}`);
    await auth.setCustomUserClaims(adminUid, { role: "school_admin", schoolId });
    await db.doc(`schools/${schoolId}`).update({ mainAdminId: adminUid });
    school.mainAdminId = adminUid;

    const auditLog = buildServerAudit({ id: auditId, eventType: AUDIT_EVENT_TYPES.SCHOOL_CREATED, actor: caller, schoolId, schoolYearId: yearId, resourceType: "school", resourceId: schoolId, metadata: { subscriptionPlan: plan } });
    const result = {
      school,
      schoolYear: year,
      adminUser,
      auditLog,
    };
    const batch = db.batch();
    batch.create(db.doc(`auditLogs/${auditId}`), auditLog);
    if (requestId) batch.create(db.doc(`provisioningReceipts/${requestId}`), provisioningReceipt(requestId, caller.uid, "school", receiptIdentity, schoolId, result));
    await batch.commit();
    creationCommitted = true;

    sendJson(res, 200, result);
  } catch (error) {
    if (!creationCommitted && adminAuth && adminDb) {
      await cleanup({ auth: adminAuth, db: adminDb, adminUid, refs: createdRefs });
    }
    if (sendRateLimitError(res, error)) return;
    if (error?.code === 6 || error?.code === "already-exists") {
      sendJson(res, 409, { error: "Un identifiant de création est déjà utilisé. Aucune ressource existante n'a été remplacée.", code: "already-exists" });
      return;
    }
    if (error?.statusCode === 400 && !error?.code) return sendJson(res, 400, { error: "Corps JSON invalide.", code: "invalid-argument" });
    if (error?.statusCode === 400 || error?.statusCode === 401 || error?.statusCode === 409 || (error?.statusCode === 403 && error?.code === "permission-denied")) {
      sendJson(res, error.statusCode, { error: error.message, code: error.code });
      return;
    }
    const diagnostic = firebaseAdminPublicError(error, "provision-school-admin");
    sendJson(res, 500, {
      error: diagnostic.message,
      code: diagnostic.code,
      ...(diagnostic.correlationId ? { correlationId: diagnostic.correlationId } : {}),
    });
  }
}
