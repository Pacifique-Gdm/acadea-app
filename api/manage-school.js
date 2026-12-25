import { randomUUID } from "node:crypto";
import { firebaseAdminPublicError, initAdmin } from "./_lib/firebaseAdmin.js";
import { deleteSchoolCompletely } from "./_lib/schoolDeletion.js";
import { AUDIT_EVENT_TYPES, buildServerAudit } from "./_lib/serverAudit.js";
import { API_RATE_LIMITS, enforceApiRateLimit, sendRateLimitError } from "./_lib/rateLimit.js";
import { requireActiveApiUser, verifyActorIdToken } from "./_lib/activeUser.js";
import { CashBalanceError, resolveRecordedCurrency } from "./_lib/cashBalance.js";
import { canonicalSchoolOption, normalizeSchoolOptions } from "./_lib/schoolOptions.js";
import { stageSchoolLogoWrite } from "./_lib/schoolLogo.js";
import { readPlatformStats } from "./_lib/platformStats.js";
import { cachedSchoolSearchEntries, searchSchoolEntries } from "./_lib/schoolSearchIndex.js";
import { isSafeSchoolScopeId, readSchoolDrawerSummary, readSchoolHistoryPage } from "./_lib/schoolDrawerSummary.js";
import { readLoginImage, saveLoginImage, validateLoginImageRequest } from "./_lib/loginImage.js";
import provisionSchoolAdminHandler, { PROVISION_SCHOOL_ADMIN_ROUTE } from "./_lib/provisionSchoolAdminHandler.js";
import { confirmationMatches } from "./_lib/confirmationPhrase.js";
import { listSchoolAccounts, readUserAccount, updateUserAccount } from "./_lib/userAccountAdmin.js";
import { BiometricSyncError, SYNC_VERSION_HEADER, TERMINAL_KEY_HEADER, deleteTerminal, issueTerminalKey, receiveTerminalPassages, revokeTerminalKey, setTerminalVerificationRule } from "./_lib/biometricSync.js";

export const YEAR_CURRENCY_LOCKED_MESSAGE = "La monnaie ne peut plus changer : cette année a déjà des paiements, des dépenses ou des entrées de caisse.";

export const maxDuration = 300;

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

function normalizeText(value) {
  return String(value ?? "").trim();
}

const SCHOOL_INFORMATION_CONFIRMATION = "MODIFIER INFORMATIONS ÉCOLE";
const SCHOOL_OPTION_RENAME_CONFIRMATION = "CHANGER LE NOM DE CETTE OPTION";
const SCHOOL_DELETE_CONFIRMATION = "SUPPRIMER ÉCOLE";

function optionNameKey(value) {
  return canonicalSchoolOption(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().replace(/\s+/g, " ").toLocaleLowerCase("fr");
}

export function validateSchoolOptionRename(school, body) {
  if (body.confirmation !== SCHOOL_OPTION_RENAME_CONFIRMATION) return { error: "Confirmation exacte requise." };
  if (typeof body.option !== "string" || typeof body.newName !== "string") return { error: "Option ou nouveau nom invalide." };
  const option = body.option.trim();
  const newName = body.newName.trim().replace(/\s+/g, " ");
  const options = normalizeSchoolOptions(school.schoolOptions);
  if (!options.includes(option)) return { error: "Cette option n'appartient pas à l'établissement." };
  if (newName.length < 2 || newName.length > 80 || /[\u0000-\u001f\u007f<>]/.test(newName)) return { error: "Le nouveau nom doit contenir de 2 à 80 caractères valides." };
  const labels = school.schoolOptionDisplayNames && typeof school.schoolOptionDisplayNames === "object" ? school.schoolOptionDisplayNames : {};
  const oldName = typeof labels[option] === "string" && labels[option] ? labels[option] : option;
  if (optionNameKey(newName) === optionNameKey(oldName)) return { error: "Le nom de l'option est inchangé." };
  if (options.some((candidate) => candidate !== option && optionNameKey(typeof labels[candidate] === "string" && labels[candidate] ? labels[candidate] : candidate) === optionNameKey(newName))) {
    return { error: "Une autre option de cet établissement porte déjà ce nom." };
  }
  return { option, oldName, newName, labels: { ...labels, [option]: newName } };
}
const SCHOOL_LEVELS = new Map([
  ["Maternelle", ["Maternelle"]],
  ["Primaire", ["Maternelle", "Primaire"]],
  ["CTEB", ["Maternelle", "Primaire", "CTEB"]],
  ["Secondaire", ["Maternelle", "Primaire", "CTEB", "Secondaire"]],
  ["Primaire uniquement", ["Primaire"]],
  ["CTEB uniquement", ["CTEB"]],
  ["Secondaire uniquement", ["Secondaire"]],
  ["CTEB et Secondaire", ["CTEB", "Secondaire"]],
]);
const ALLOWED_LOGO_DATA_URL = /^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i;

function sameValues(left, right) {
  return Array.isArray(left)
    && Array.isArray(right)
    && left.length === right.length
    && left.every((value, index) => value === right[index]);
}

function pickSchoolPatch(body) {
  const patch = {};
  for (const key of ["name", "address", "phone", "email", "motto", "logoUrl", "timeZone", "schoolType", "educationLevels", "subscriptionPlan", "subscriptionStatus", "subscriptionAmount"]) {
    if (body[key] !== undefined) patch[key] = body[key];
  }
  return patch;
}

export function validateSchoolInformationPatch(rawPatch) {
  const patch = pickSchoolPatch(rawPatch);
  for (const key of ["name", "address", "phone", "email", "motto"]) {
    if (patch[key] !== undefined) patch[key] = normalizeText(patch[key]);
  }
  if (patch.name !== undefined && !patch.name) return { error: "Le nom de l'école est requis." };
  if (typeof patch.motto === "string" && patch.motto.length > 500) return { error: "La devise de l'école est trop longue." };
  if (patch.timeZone !== undefined) {
    if (typeof patch.timeZone !== "string") return { error: "Le fuseau horaire de l'école est invalide." };
    patch.timeZone = patch.timeZone.trim();
    if (patch.timeZone) {
      try { new Intl.DateTimeFormat("en-US", { timeZone: patch.timeZone }); }
      catch { return { error: "Le fuseau horaire de l'école est invalide." }; }
    }
  }

  if (patch.logoUrl !== undefined) {
    if (typeof patch.logoUrl !== "string" || patch.logoUrl.length > 300_000) return { error: "Le logo de l'école est invalide." };
    if (patch.logoUrl && !ALLOWED_LOGO_DATA_URL.test(patch.logoUrl) && !/^https:\/\//i.test(patch.logoUrl)) {
      return { error: "Le format du logo de l'école est invalide." };
    }
  }

  if (patch.schoolType !== undefined || patch.educationLevels !== undefined) {
    const educationLevels = SCHOOL_LEVELS.get(patch.schoolType);
    if (!educationLevels || !sameValues(patch.educationLevels, educationLevels)) {
      return { error: "Le niveau de l'école est invalide." };
    }
  }
  return { patch };
}


function requestedQueryAction(req) {
  if (req.query && typeof req.query.action === "string") return req.query.action;
  try { return new URL(req.url ?? "", "http://localhost").searchParams.get("action") ?? ""; }
  catch { return ""; }
}

// Lot 9 : lecture publique de l'image de l'écran de connexion (avant toute connexion).
async function sendPublicLoginImage(res) {
  try {
    const { db } = initAdmin();
    const image = await readLoginImage(db);
    res.setHeader("Cache-Control", "public, max-age=0, s-maxage=60, stale-while-revalidate=600");
    sendJson(res, 200, image);
  } catch {
    // L'écran de connexion garde alors l'image qu'il affiche déjà.
    res.setHeader("Cache-Control", "no-store");
    sendJson(res, 503, { error: "Image de connexion indisponible.", code: "unavailable" });
  }
}

// Acadéa-Sync (17/12/2026) : le programme du PC de l'école envoie ici les passages du terminal.
// Pas de connexion Acadéa : la clé du terminal arrive dans l'en-tête, le serveur n'en garde que le hash.
export const BIOMETRIC_SYNC_ROUTE = "biometric-sync";

async function receiveBiometricSync(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return sendJson(res, 405, { error: "Méthode non autorisée." });
  try {
    const { db } = initAdmin();
    const rawKey = req.headers?.[TERMINAL_KEY_HEADER];
    const key = typeof rawKey === "string" ? rawKey : "";
    const body = await readBody(req);
    // Version d'Acadéa Sync : en-tête facultatif ; absente ou invalide, l'envoi est accepté comme avant.
    const rawVersion = req.headers?.[SYNC_VERSION_HEADER];
    const result = await receiveTerminalPassages({ db, key, body, syncVersion: typeof rawVersion === "string" ? rawVersion : undefined, headers: req.headers, rateLimit: (input) => enforceApiRateLimit({ db, ...input }) });
    sendJson(res, 200, result);
  } catch (error) {
    if (sendRateLimitError(res, error)) return;
    if (error instanceof BiometricSyncError) return sendJson(res, error.statusCode, { error: error.message, code: error.code, ...(error.schoolClosed === undefined ? {} : { schoolClosed: error.schoolClosed }) });
    if (error?.statusCode === 400) return sendJson(res, 400, { error: "Corps JSON invalide.", code: "invalid-argument" });
    const diagnostic = firebaseAdminPublicError(error, "biometric-sync");
    sendJson(res, 500, { error: diagnostic.message, code: diagnostic.code, ...(diagnostic.correlationId ? { correlationId: diagnostic.correlationId } : {}) });
  }
}

export default async function handler(req, res) {
  if (req.query?.route === BIOMETRIC_SYNC_ROUTE || requestedQueryAction(req) === BIOMETRIC_SYNC_ROUTE) {
    await receiveBiometricSync(req, res);
    return;
  }
  // Regroupement lot 3 : l’ancienne adresse /api/provision-school-admin arrive ici (vercel.json).
  // Le repère « route » est retiré avant l’appel : l’ancien code reçoit exactement la même demande qu’avant.
  if (req.query?.route === PROVISION_SCHOOL_ADMIN_ROUTE) {
    const { route: _route, ...query } = req.query;
    Object.defineProperty(req, "query", { value: query, configurable: true, enumerable: true, writable: true });
    return provisionSchoolAdminHandler(req, res);
  }
  if (req.method === "GET" && requestedQueryAction(req) === "login-image") {
    await sendPublicLoginImage(res);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, 405, { error: "Méthode non autorisée." });
    return;
  }

  try {
    const authorization = req.headers.authorization ?? "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice("Bearer ".length) : "";

    if (!token) {
      sendJson(res, 401, { error: "Authentification requise.", code: "unauthenticated" });
      return;
    }

    const { auth, db, bucket } = initAdmin();
    const caller = await verifyActorIdToken(auth, token);
    if (caller.role !== "super_admin") {
      sendJson(res, 403, { error: "Action réservée au super administrateur.", code: "permission-denied" });
      return;
    }
    await requireActiveApiUser(db, caller);

    const body = await readBody(req);
    const requestedAction = normalizeText(body.action);
    if (requestedAction === "platform-stats") {
      // Lot SA-3 : chiffres du Dashboard calculés par le serveur (comptages gardés 10 minutes).
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: "platform", action: "platform.stats", ...API_RATE_LIMITS.SCHOOL_ADMIN });
      sendJson(res, 200, { stats: await readPlatformStats(db, { force: body.force === true }) });
      return;
    }
    if (requestedAction === "login-image-save") {
      // Lot 9 : nouvelle image de l'écran de connexion, ou retour à l'image d'origine.
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: "platform", action: "platform.login-image", ...API_RATE_LIMITS.SCHOOL_ADMIN });
      const validation = validateLoginImageRequest(body);
      if (validation.error) return sendJson(res, 400, { error: validation.error, code: "invalid-argument" });
      sendJson(res, 200, { image: await saveLoginImage(db, caller, validation.imageDataUrl, { blurDataUrl: validation.blurDataUrl }) });
      return;
    }
    if (requestedAction === "search-schools") {
      // Lot SA-2 : recherche, filtres, tri et pages faits par le serveur sur la liste de recherche.
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: "platform", action: "platform.school-search", ...API_RATE_LIMITS.MESSAGE_RECIPIENTS });
      // « fresh » : juste après une création, une modification ou une suppression d'école (relecture directe).
      const entries = await cachedSchoolSearchEntries(db, body.fresh === true ? { maxAgeMs: 0 } : undefined);
      if (!entries) {
        sendJson(res, 409, { error: "Liste de recherche des écoles pas encore prête.", code: "search-index-not-ready" });
        return;
      }
      const choice = (value, allowed) => (typeof value === "string" && allowed.includes(value) ? value : allowed[0]);
      sendJson(res, 200, searchSchoolEntries(entries, {
        query: typeof body.query === "string" ? body.query.slice(0, 120) : "",
        status: choice(body.status, ["all", "active", "suspended", "pending", "inactive"]),
        schoolType: typeof body.schoolType === "string" && body.schoolType.length <= 40 ? body.schoolType : "all",
        sort: choice(body.sort, ["az", "recent", "users"]),
        page: Number.isInteger(body.page) && body.page >= 0 && body.page < 10_000 ? body.page : 0,
      }));
      return;
    }
    if (requestedAction === "school-accounts" || requestedAction === "user-account" || requestedAction === "update-user-account") {
      // 9/12/2026 : comptes d'une école, tiroir « Modifier l'utilisateur » (nom, adresse, mot de passe).
      // Six champs par compte seulement : aucune donnée financière ne sort d'ici.
      const update = requestedAction === "update-user-account";
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: "platform", action: `platform.${requestedAction}`, ...(update ? API_RATE_LIMITS.SCHOOL_ADMIN : API_RATE_LIMITS.MESSAGE_RECIPIENTS) });
      try {
        if (requestedAction === "school-accounts") sendJson(res, 200, { accounts: await listSchoolAccounts(db, normalizeText(body.schoolId)) });
        else if (requestedAction === "user-account") sendJson(res, 200, await readUserAccount(db, normalizeText(body.userId)));
        else sendJson(res, 200, await updateUserAccount({ auth, db, caller, body }));
      } catch (error) {
        // Refus prévus (adresse déjà prise, compte introuvable…) : message clair tel quel ; le reste suit la voie commune.
        if (typeof error?.statusCode === "number" && typeof error?.code === "string" && !error.code.startsWith("auth/")) {
          sendJson(res, error.statusCode, { error: error.message, code: error.code });
          return;
        }
        throw error;
      }
      return;
    }
    if (requestedAction === "terminal-key-issue" || requestedAction === "terminal-key-revoke" || requestedAction === "terminal-verification-rule" || requestedAction === "terminal-delete") {
      // Acadéa-Sync : clé d'un terminal, montrée une seule fois au Super admin ; seul son hash est gardé.
      // Réglage « Carte ou empreinte » / « Carte et empreinte », terminal par terminal.
      // Suppression complète (21/12/2026) : fiche et clé ; passages et présences gardés.
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: "platform", action: `platform.${requestedAction}`, ...API_RATE_LIMITS.SCHOOL_ADMIN });
      try {
        const input = { db, caller, terminalId: normalizeText(body.terminalId) };
        // Une clé par appareil (22/12/2026) : nom à la création ; appareil au renouvellement (24/12/2026) et à l'annulation.
        sendJson(res, 200, requestedAction === "terminal-key-issue" ? await issueTerminalKey({ ...input, deviceName: typeof body.deviceName === "string" ? body.deviceName : undefined, deviceId: typeof body.deviceId === "string" ? body.deviceId : undefined })
          : requestedAction === "terminal-key-revoke" ? await revokeTerminalKey({ ...input, deviceId: typeof body.deviceId === "string" ? body.deviceId : undefined })
            : requestedAction === "terminal-delete" ? await deleteTerminal({ ...input, confirmation: body.confirmation })
              : await setTerminalVerificationRule({ ...input, rule: body.verificationRule }));
      } catch (error) {
        if (error instanceof BiometricSyncError) return sendJson(res, error.statusCode, { error: error.message, code: error.code });
        throw error;
      }
      return;
    }
    if (requestedAction === "school-drawer" || requestedAction === "school-history") {
      // Lot SA-4 : drawer d'école léger. Nombres calculés par le serveur ; historique page par page.
      const drawerSchoolId = normalizeText(body.schoolId);
      const drawerYearId = normalizeText(body.schoolYearId);
      if (!isSafeSchoolScopeId(drawerSchoolId) || !isSafeSchoolScopeId(drawerYearId)) {
        sendJson(res, 400, { error: "École ou année scolaire invalide.", code: "invalid-argument" });
        return;
      }
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: "platform", action: `platform.${requestedAction}`, ...API_RATE_LIMITS.MESSAGE_RECIPIENTS });
      if (requestedAction === "school-history") {
        // Repère de la page suivante, donné par la page précédente (refusé s'il est mal formé).
        const cursor = typeof body.cursor === "string" && body.cursor ? body.cursor : null;
        sendJson(res, 200, { history: await readSchoolHistoryPage(db, drawerSchoolId, drawerYearId, cursor) });
        return;
      }
      const [summary, history] = await Promise.all([
        readSchoolDrawerSummary(db, drawerSchoolId, drawerYearId),
        readSchoolHistoryPage(db, drawerSchoolId, drawerYearId),
      ]);
      sendJson(res, 200, { summary, history });
      return;
    }
    const action = ["update", "change-acronym", "change-currency", "rename-option", "suspend", "reactivate", "delete"].includes(requestedAction) ? requestedAction : "invalid";
    const schoolId = normalizeText(body.schoolId);

    if (!schoolId) {
      sendJson(res, 400, { error: "schoolId requis.", code: "invalid-argument" });
      return;
    }
    const rate = action === "delete" ? API_RATE_LIMITS.SCHOOL_DELETE : API_RATE_LIMITS.SCHOOL_ADMIN;
    await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: "platform", action: `school.${action || "unknown"}`, ...rate });

    const schoolRef = db.doc(`schools/${schoolId}`);
    const schoolSnapshot = await schoolRef.get();
    if (!schoolSnapshot.exists) {
      if (action === "delete" && confirmationMatches(body.confirmation, SCHOOL_DELETE_CONFIRMATION)) {
        sendJson(res, 200, { schoolId, status: "complete", alreadyDeleted: true, deletedCount: 0, firestoreDeletedCount: 0, authDeleted: 0, storageDeleted: 0, collections: [] });
        return;
      }
      sendJson(res, 404, { error: "École introuvable.", code: "not-found" });
      return;
    }

    if (action === "rename-option") {
      // L'identité historique (schoolOptions, classOptionKey, affectations) reste inchangée.
      // Seul le libellé et la trace d'audit sont engagés atomiquement.
      const auditRef = db.collection("auditLogs").doc(`school-option-rename-${randomUUID()}`);
      const result = await db.runTransaction(async (transaction) => {
        const latest = await transaction.get(schoolRef);
        if (!latest.exists) return { status: 404, error: "École introuvable." };
        const validation = validateSchoolOptionRename(latest.data(), body);
        if (validation.error) return { status: 400, error: validation.error };
        const now = new Date().toISOString();
        transaction.update(schoolRef, { schoolOptionDisplayNames: validation.labels, updatedAt: now, updatedBy: caller.uid });
        transaction.set(auditRef, buildServerAudit({
          id: auditRef.id, eventType: AUDIT_EVENT_TYPES.SCHOOL_OPTION_RENAMED, actor: caller,
          schoolId, resourceType: "schoolOption", resourceId: validation.option,
          metadata: { option: validation.option, oldName: validation.oldName, newName: validation.newName, result: "success" },
        }));
        return { school: { id: latest.id, ...latest.data(), schoolOptionDisplayNames: validation.labels, updatedAt: now, updatedBy: caller.uid } };
      });
      if (result.error) return sendJson(res, result.status, { error: result.error, code: result.status === 404 ? "not-found" : "invalid-argument" });
      return sendJson(res, 200, result);
    }

    if (action === "change-acronym") {
      if (body.confirmation !== "MODIFIER LE SIGLE") {
        sendJson(res, 400, { error: "Confirmation exacte requise.", code: "invalid-argument" });
        return;
      }
      if (typeof body.acronym !== "string" || body.acronym.length > 100) {
        sendJson(res, 400, { error: "Sigle invalide.", code: "invalid-argument" });
        return;
      }
      const acronym = body.acronym.trim();
      const domainLabel = acronym.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
      if (!domainLabel || domainLabel.length > 63) {
        sendJson(res, 400, { error: "Le sigle doit produire un domaine e-mail valide (1 à 63 caractères).", code: "invalid-argument" });
        return;
      }
      if (acronym === schoolSnapshot.data()?.acronym) {
        sendJson(res, 400, { error: "Le sigle est inchangé.", code: "invalid-argument" });
        return;
      }
      const auditRef = db.collection("auditLogs").doc(`school-acronym-${randomUUID()}`);
      const batch = db.batch();
      batch.update(schoolRef, { acronym, updatedAt: new Date().toISOString(), updatedBy: caller.uid });
      batch.set(auditRef, buildServerAudit({ id: auditRef.id, eventType: AUDIT_EVENT_TYPES.SCHOOL_UPDATED, actor: caller, schoolId, resourceType: "school", resourceId: schoolId, metadata: { fieldsChanged: "acronym" } }));
      await batch.commit();
      const updated = await schoolRef.get();
      sendJson(res, 200, { school: { id: updated.id, ...updated.data() } });
      return;
    }

    if (action === "update") {
      if (!confirmationMatches(body.confirmation, SCHOOL_INFORMATION_CONFIRMATION)) {
        sendJson(res, 400, { error: "Confirmation exacte requise.", code: "invalid-argument" });
        return;
      }
      if (body.patch?.currency !== undefined) {
        sendJson(res, 400, { error: "Utilisez l'action sécurisée de changement de devise.", code: "invalid-argument" });
        return;
      }
      const validation = validateSchoolInformationPatch(body.patch ?? {});
      if (validation.error) {
        sendJson(res, 400, { error: validation.error, code: "invalid-argument" });
        return;
      }
      const patch = validation.patch;
      if (Object.keys(patch).length === 0) {
        sendJson(res, 400, { error: "Aucune modification valide.", code: "invalid-argument" });
        return;
      }
      const auditRef = db.collection("auditLogs").doc(`school-update-${randomUUID()}`);
      const batch = db.batch();
      const updatedAt = new Date().toISOString();
      const { logoUrl, ...schoolPatch } = patch;
      // Le logo est rangé à part : l'école ne garde que son repère logoVersion.
      const logoFields = logoUrl === undefined ? {} : stageSchoolLogoWrite(db, batch, { schoolId, logoUrl, updatedAt, updatedBy: caller.uid });
      batch.update(schoolRef, { ...schoolPatch, ...logoFields, updatedAt, updatedBy: caller.uid });
      batch.set(auditRef, buildServerAudit({ id: auditRef.id, eventType: AUDIT_EVENT_TYPES.SCHOOL_UPDATED, actor: caller, schoolId, resourceType: "school", resourceId: schoolId, metadata: { fieldsChanged: Object.keys(patch).join(",") } }));
      await batch.commit();
      const updated = await schoolRef.get();
      sendJson(res, 200, { school: { id: updated.id, ...updated.data() } });
      return;
    }

    if (action === "change-currency") {
      if (body.confirmation !== "CHANGER LA DEVISE") {
        sendJson(res, 400, { error: "Confirmation exacte requise.", code: "invalid-argument" });
        return;
      }
      const currency = body.currency;
      const schoolYearId = normalizeText(body.schoolYearId);
      const schoolData = schoolSnapshot.data() ?? {};
      if (!schoolYearId || schoolData.activeSchoolYearId !== schoolYearId) {
        sendJson(res, 409, { error: "La devise ne peut être changée que pour l'année active de l'école.", code: "failed-precondition" });
        return;
      }
      if (currency !== "USD" && currency !== "CDF") {
        sendJson(res, 400, { error: "Devise invalide. Valeurs autorisées : USD, CDF.", code: "invalid-argument" });
        return;
      }
      const yearRef = db.doc(`schoolYears/${schoolYearId}`);
      const [yearSnapshot, yearsSnapshot] = await Promise.all([
        yearRef.get(),
        db.collection("schoolYears").where("schoolId", "==", schoolId).get(),
      ]);
      const yearData = yearSnapshot.data() ?? {};
      if (!yearSnapshot.exists || yearData.schoolId !== schoolId || yearData.status !== "active") {
        sendJson(res, 409, { error: "Année scolaire active invalide.", code: "failed-precondition" });
        return;
      }
      if (yearsSnapshot.docs.length > 496) {
        sendJson(res, 409, { error: "Trop d'années scolaires pour garantir une mutation atomique.", code: "failed-precondition" });
        return;
      }
      const previousCurrency = yearData.currency === "CDF" || yearData.currency === "USD"
        ? yearData.currency
        : schoolData.currency === "CDF" ? "CDF" : "USD";
      // Changing the school fallback can reclassify legacy operations from any year.
      // Never infer their original currency from today's configuration.
      const [paymentSnapshot, expenseSnapshot] = await Promise.all([
        db.collection("payments").where("schoolId", "==", schoolId).get(),
        db.collection("expenses").where("schoolId", "==", schoolId).get(),
      ]);
      let ambiguousCount = paymentSnapshot.docs.filter((snapshot) => !["CDF", "USD"].includes(snapshot.data()?.currency)).length;
      for (const snapshot of expenseSnapshot.docs) {
        if (["CDF", "USD"].includes(snapshot.data()?.currency)) continue;
        try {
          await resolveRecordedCurrency(snapshot.data(), { db, documentId: snapshot.id, collection: "expenses" });
        } catch (error) {
          if (!(error instanceof CashBalanceError)) throw error;
          ambiguousCount++;
        }
      }
      if (ambiguousCount > 0) {
        sendJson(res, 409, { error: "La monnaie ne peut pas changer : une ancienne opération n'a pas de monnaie. Contactez l'équipe Acadéa.", code: "currency-reconciliation-required", affectedCount: ambiguousCount });
        return;
      }
      // Une école = une seule monnaie (décision de Pacifique, 5/12/2026) : dès que l'année active a une opération
      // (paiement, dépense — salaires compris — ou entrée de caisse), sa monnaie ne change plus.
      if (currency !== previousCurrency) {
        const inActiveYear = (data) => data?.schoolYearId === schoolYearId || data?.collectionSchoolYearId === schoolYearId;
        const inflowSnapshot = await db.collection("cashInflows").where("schoolId", "==", schoolId).get();
        const operationCount = [...paymentSnapshot.docs, ...expenseSnapshot.docs, ...inflowSnapshot.docs].filter((snapshot) => inActiveYear(snapshot.data())).length;
        if (operationCount > 0) {
          sendJson(res, 409, { error: YEAR_CURRENCY_LOCKED_MESSAGE, code: "year-currency-locked", affectedCount: operationCount });
          return;
        }
      }
      const now = new Date().toISOString();
      const auditRef = db.collection("auditLogs").doc(`school-currency-${randomUUID()}`);
      const batch = db.batch();
      // Matérialiser la devise des années legacy avant de modifier le fallback école
      // empêche toute requalification rétroactive des opérations historiques.
      yearsSnapshot.docs.forEach((snapshot) => {
        const data = snapshot.data() ?? {};
        if (snapshot.id !== schoolYearId && data.currency !== "USD" && data.currency !== "CDF") {
          batch.update(snapshot.ref, { currency: previousCurrency, updatedAt: now, updatedBy: caller.uid });
        }
      });
      batch.update(yearRef, { currency, updatedAt: now, updatedBy: caller.uid });
      batch.update(schoolRef, { currency, updatedAt: now, updatedBy: caller.uid });
      batch.set(auditRef, buildServerAudit({
        id: auditRef.id,
        eventType: AUDIT_EVENT_TYPES.SCHOOL_UPDATED,
        actor: caller,
        schoolId,
        schoolYearId,
        resourceType: "schoolYear",
        resourceId: schoolYearId,
        metadata: { fieldsChanged: "currency", previousCurrency, currency },
      }));
      await batch.commit();
      const [updatedSchool, updatedYear] = await Promise.all([schoolRef.get(), yearRef.get()]);
      sendJson(res, 200, {
        school: { id: updatedSchool.id, ...updatedSchool.data() },
        schoolYear: { id: updatedYear.id, ...updatedYear.data() },
      });
      return;
    }

    if (action === "suspend" || action === "reactivate") {
      const expectedConfirmation = action === "suspend" ? "SUSPENDRE CETTE ÉCOLE" : "RÉACTIVER CETTE ÉCOLE";
      if (!confirmationMatches(body.confirmation, expectedConfirmation)) {
        sendJson(res, 400, { error: "Confirmation exacte requise.", code: "invalid-argument" });
        return;
      }
      const status = action === "suspend" ? "suspended" : "active";
      const subscriptionStatus = action === "suspend" ? "suspended" : "active";
      const auditRef = db.collection("auditLogs").doc(`school-status-${randomUUID()}`);
      const batch = db.batch();
      batch.update(schoolRef, {
        status,
        subscriptionStatus,
        updatedAt: new Date().toISOString(),
        updatedBy: caller.uid,
      });
      batch.set(auditRef, buildServerAudit({ id: auditRef.id, eventType: action === "suspend" ? AUDIT_EVENT_TYPES.SCHOOL_SUSPENDED : AUDIT_EVENT_TYPES.SCHOOL_REACTIVATED, actor: caller, schoolId, resourceType: "school", resourceId: schoolId, metadata: { status } }));
      await batch.commit();
      const updated = await schoolRef.get();
      sendJson(res, 200, { school: { id: updated.id, ...updated.data() } });
      return;
    }

    if (action === "delete") {
      if (!confirmationMatches(body.confirmation, SCHOOL_DELETE_CONFIRMATION)) {
        sendJson(res, 400, { error: "Confirmation de suppression invalide.", code: "invalid-argument" });
        return;
      }
      const report = await deleteSchoolCompletely({ db, auth, bucket, schoolId, schoolData: schoolSnapshot.data(), actor: caller });
      sendJson(res, 200, {
        schoolId,
        deletedCount: report.firestore.deleted,
        firestoreDeletedCount: report.firestore.deleted,
        authUsersFound: report.auth.found,
        authDeleted: report.auth.deleted,
        authAlreadyMissing: report.auth.alreadyMissing,
        authFailed: report.auth.failed.length,
        authSkipped: report.auth.skipped,
        storageDeleted: report.storageDeleted,
        collections: report.firestore.collections,
        status: report.status,
      });
      return;
    }

    sendJson(res, 400, { error: "Action invalide.", code: "invalid-argument" });
  } catch (error) {
    if (sendRateLimitError(res, error)) return;
    if (error?.statusCode === 400 && !error?.code) return sendJson(res, 400, { error: "Corps JSON invalide.", code: "invalid-argument" });
    if (error?.statusCode === 400 || error?.statusCode === 401 || (error?.statusCode === 403 && error?.code === "permission-denied")) {
      sendJson(res, error.statusCode, { error: error.message, code: error.code });
      return;
    }
    const diagnostic = firebaseAdminPublicError(error, "manage-school");
    sendJson(res, 500, {
      error: diagnostic.message,
      code: diagnostic.code,
      ...(diagnostic.correlationId ? { correlationId: diagnostic.correlationId } : {}),
    });
  }
}
