import { createHash } from "node:crypto";
import { initAdmin } from "./_lib/firebaseAdmin.js";
import { API_RATE_LIMITS, enforceApiRateLimit, sendRateLimitError } from "./_lib/rateLimit.js";
import { chunks, coordinationHttpError, requireActiveCoordinationActor, resolveCoordinationSchoolScope } from "./_lib/coordination.js";
import { displayName, personLabel, recipientsLabel, replyRoute, sendPlatformReply } from "./_lib/platformMessaging.js";

/** Envoi « Tous les … » : plafond de sécurité par envoi groupé (le plafond de 200 reste pour une liste choisie). */
export const AUDIENCE_MAX_RECIPIENTS = 5000;
const AUDIENCE_BATCH = 200;

const ALLOWED_ROLES = new Set(["school_admin", "discipline_director", "study_director", "cashier", "teacher", "parent", "secretary"]);
function sendJson(res, status, body) { res.statusCode = status; res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(body)); }
function text(value, max = 5000) { return String(value ?? "").trim().slice(0, max); }
function stableId(prefix, ...parts) { return `${prefix}-${createHash("sha256").update(parts.join("\u001f")).digest("hex").slice(0, 24)}`; }
function parseJsonBody(raw) { try { const parsed = JSON.parse(raw || "{}"); if (parsed && typeof parsed === "object") return parsed; } catch { /* réponse uniforme ci-dessous */ } throw coordinationHttpError(400, "invalid-argument", "Corps JSON invalide."); }
async function readBody(req) { if (req.body === null) throw coordinationHttpError(400, "invalid-argument", "Corps JSON invalide."); if (req.body && typeof req.body === "object") return req.body; if (typeof req.body === "string") return parseJsonBody(req.body); const parts = []; for await (const part of req) parts.push(part); return parseJsonBody(Buffer.concat(parts).toString("utf8")); }

async function loadRecipients(req, res, db, caller) {
  const schoolIds = await resolveCoordinationSchoolScope(db, caller);
  await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: caller.coordinationId, action: "coordination.message.recipients", ...API_RATE_LIMITS.MESSAGE_RECIPIENTS });
  const selectedSchoolId = String(req.query?.schoolId ?? "").trim();
  if (selectedSchoolId && !schoolIds.includes(selectedSchoolId)) throw coordinationHttpError(403, "school-outside-coordination", "École hors Coordination.");
  const group = recipientGroup(req.query?.group);
  const recipients = await scopedRecipients(db, selectedSchoolId ? [selectedSchoolId] : schoolIds, group);
  return sendJson(res, 200, { recipients });
}

/*
 * Lot lectures 2 : la liste lisait TOUS les comptes des écoles, parents compris (≈ 4 000 pour 20 écoles), même quand
 * le groupe « Parents » n'était pas choisi. L'écran demande maintenant le personnel d'abord (« staff »), et les
 * parents (« parents ») seulement quand ce groupe est choisi. Sans précision (anciennes versions de l'application,
 * script de contrôle), la réponse reste la liste complète, comme avant.
 */
const STAFF_QUERY_ROLES = [...ALLOWED_ROLES].filter((role) => role !== "parent").concat("admin");
function recipientGroup(value) { return value === "staff" || value === "parents" ? value : "all"; }
function groupRoleFilters(group) { return group === "parents" ? ["parent"] : group === "staff" ? STAFF_QUERY_ROLES : [null]; }

/** Destinataires actifs autorisés des écoles de la portée (mêmes règles que la liste affichée). */
async function scopedRecipients(db, scope, group = "all") {
  const recipients = [];
  for (const batch of chunks(scope, 30)) {
    for (const roleFilter of groupRoleFilters(group)) {
      let cursor;
      do {
        let usersQuery = db.collection("users").where("schoolId", "in", batch);
        if (roleFilter) usersQuery = usersQuery.where("role", "==", roleFilter);
        usersQuery = usersQuery.limit(500);
        if (cursor) usersQuery = usersQuery.startAfter(cursor);
        const snapshot = await usersQuery.get();
        snapshot.docs.forEach((item) => {
          const profile = item.data();
          const role = profile.role === "admin" ? "school_admin" : profile.role;
          if (ALLOWED_ROLES.has(role) && profile.active !== false && profile.status !== "inactive") recipients.push({ uid: item.id, name: String(profile.name ?? profile.displayName ?? "Utilisateur"), role, schoolId: profile.schoolId });
        });
        cursor = snapshot.docs.at(-1);
        if (snapshot.docs.length < 500) break;
      } while (cursor);
    }
  }
  recipients.sort((a, b) => a.name.localeCompare(b.name, "fr"));
  return recipients;
}

/** Exporté pour les tests sur l'émulateur (lot 23). */
export async function sendMessage(req, res, db, caller) {
  const input = await readBody(req);
  const subject = text(input.subject, 200); const messageBody = text(input.body); const idempotencyKey = text(req.headers["x-idempotency-key"], 128);
  // Seule une réponse au Super administrateur prend ce chemin ; une réponse à un
  // Administrateur d'école garde l'envoi normal de la Coordination (régression corrigée).
  if (input.replyToMessageId && (await replyRoute(db, input.replyToMessageId)) === "platform") {
    // Lot 23 : réponse de la Coordination au Super administrateur.
    await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: caller.coordinationId, action: "coordination.message.send", idempotencyKey, ...API_RATE_LIMITS.SCHOOL_MESSAGE });
    return sendJson(res, 200, await sendPlatformReply(db, caller, { ...input, idempotencyKey }));
  }
  const audience = input.audience && typeof input.audience === "object" ? { role: text(input.audience.role, 40), schoolId: text(input.audience.schoolId, 128) } : null;
  const recipientIds = Array.isArray(input.recipientIds) ? [...new Set(input.recipientIds.map((item) => text(item, 128)).filter(Boolean))] : [];
  if (!subject || !messageBody || !idempotencyKey || (!audience && (!recipientIds.length || recipientIds.length > 200)) || (audience && !ALLOWED_ROLES.has(audience.role))) throw coordinationHttpError(400, "invalid-argument", "Objet, message et destinataires sont requis.");
  const schoolIds = await resolveCoordinationSchoolScope(db, caller);
  const selectedSchoolId = audience ? audience.schoolId : text(input.schoolId, 128);
  if (selectedSchoolId && !schoolIds.includes(selectedSchoolId)) throw coordinationHttpError(403, "school-outside-coordination", "École hors Coordination.");
  await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: caller.coordinationId, action: "coordination.message.send", idempotencyKey, ...API_RATE_LIMITS.SCHOOL_MESSAGE });
  let recipients;
  if (audience) {
    // « Tous les … » : la liste est calculée par le serveur (droits et séparation entre écoles), sans doublon.
    const listed = (await scopedRecipients(db, selectedSchoolId ? [selectedSchoolId] : schoolIds, audience.role === "parent" ? "parents" : "staff")).filter((item) => item.role === audience.role);
    if (!listed.length) throw coordinationHttpError(400, "invalid-recipient", "Aucun destinataire dans cette catégorie.");
    if (listed.length > AUDIENCE_MAX_RECIPIENTS) throw coordinationHttpError(400, "too-many-recipients", `Envoi limité à ${AUDIENCE_MAX_RECIPIENTS} destinataires.`);
    const snapshots = [];
    for (const batch of chunks(listed.map((item) => item.uid), 100)) snapshots.push(...await db.getAll(...batch.map((id) => db.doc(`users/${id}`))));
    recipients = snapshots.filter((snapshot) => snapshot.exists).map((snapshot) => ({ id: snapshot.id, ...snapshot.data() }));
  } else {
    const recipientSnapshots = [];
    for (const batch of chunks(recipientIds, 100)) recipientSnapshots.push(...await db.getAll(...batch.map((id) => db.doc(`users/${id}`))));
    recipients = recipientSnapshots.map((snapshot) => snapshot.exists ? { id: snapshot.id, ...snapshot.data() } : null);
    if (recipients.some((item) => !item)) throw coordinationHttpError(400, "invalid-recipient", "Un destinataire est introuvable.");
  }
  for (const recipient of recipients) {
    const role = recipient.role === "admin" ? "school_admin" : recipient.role;
    if (!schoolIds.includes(recipient.schoolId) || (selectedSchoolId && recipient.schoolId !== selectedSchoolId) || !ALLOWED_ROLES.has(role) || recipient.active === false || recipient.status === "inactive") throw coordinationHttpError(403, "invalid-recipient", "Destinataire hors périmètre ou non autorisé.");
  }
  const requestId = stableId("coord-request", caller.uid, idempotencyKey);
  const requestRef = db.doc(`coordinationMessageRequests/${requestId}`);
  const existing = await requestRef.get();
  if (existing.exists) return sendJson(res, 200, { messageIds: existing.data().messageIds ?? [], idempotent: true });
  const schoolSnapshots = await db.getAll(...schoolIds.map((id) => db.doc(`schools/${id}`)));
  const activeYears = new Map(schoolSnapshots.filter((item) => item.exists).map((item) => [item.id, item.data().activeSchoolYearId]));
  const now = new Date().toISOString(); const messageIds = [];
  const batches = []; let batch = db.batch(); let pending = 0;
  for (const recipient of recipients) {
    if (pending === AUDIENCE_BATCH) { batches.push(batch); batch = db.batch(); pending = 0; }
    pending += 1;
    const schoolYearId = activeYears.get(recipient.schoolId);
    if (!schoolYearId) throw coordinationHttpError(409, "school-year-missing", "Une école ne possède aucune année scolaire active.");
    const messageId = stableId("coord-msg", caller.uid, idempotencyKey, recipient.id); messageIds.push(messageId);
    batch.set(db.doc(`messages/${messageId}`), { id: messageId, coordinationId: caller.coordinationId, ...(caller.subCoordinationId ? { subCoordinationId: caller.subCoordinationId } : {}), schoolId: recipient.schoolId, schoolYearId, senderId: caller.uid, senderName: displayName(caller.profile, caller.role), senderRole: caller.role, recipientIds: [recipient.id], participantIds: audience ? [recipient.id] : [caller.uid, recipient.id], recipientLabel: personLabel(recipient, recipient.role), ...(audience ? { groupId: requestId } : {}), recipientParentId: "school", subject, body: messageBody, createdAt: now, idempotencyKeyHash: stableId("key", caller.uid, idempotencyKey) });
    const notificationId = stableId("notif", messageId, recipient.id);
    batch.set(db.doc(`notifications/${notificationId}`), { id: notificationId, coordinationId: caller.coordinationId, ...(caller.subCoordinationId ? { subCoordinationId: caller.subCoordinationId } : {}), schoolId: recipient.schoolId, schoolYearId, recipientUserId: recipient.id, audienceRoles: [recipient.role === "admin" ? "school_admin" : recipient.role], messageId, type: "message", title: `Nouveau message de ${personLabel(caller.profile, caller.role)}`, body: subject, createdAt: now, read: false });
  }
  const auditRef = db.doc(`auditLogs/${stableId("coord-audit", caller.uid, idempotencyKey)}`);
  if (audience) {
    // Lot 25 : une seule copie dans la messagerie de l'expéditeur : « À : 412 parents ».
    const copySchoolId = selectedSchoolId || recipients[0].schoolId;
    const copyId = stableId("coord-copy", caller.uid, idempotencyKey);
    batch.set(db.doc(`messages/${copyId}`), { id: copyId, coordinationId: caller.coordinationId, ...(caller.subCoordinationId ? { subCoordinationId: caller.subCoordinationId } : {}), schoolId: copySchoolId, schoolYearId: activeYears.get(copySchoolId), senderId: caller.uid, senderName: displayName(caller.profile, caller.role), senderRole: caller.role, recipientIds: [], participantIds: [caller.uid], senderCopy: true, groupId: requestId, recipientLabel: `${recipientsLabel(recipients)}${selectedSchoolId ? "" : " (toutes les écoles)"}`, recipientCount: recipients.length, recipientParentId: "school", subject, body: messageBody, createdAt: now });
  }
  batches.push(batch);
  // Les messages ont des identifiants stables : une reprise après coupure réécrit les mêmes documents, sans doublon.
  for (let index = 0; index < batches.length; index += 5) await Promise.all(batches.slice(index, index + 5).map((item) => item.commit()));
  batch = db.batch();
  batch.set(auditRef, { id: auditRef.id, eventType: "coordination.message.sent", coordinationId: caller.coordinationId, ...(caller.subCoordinationId ? { subCoordinationId: caller.subCoordinationId } : {}), actorId: caller.uid, actorRole: caller.role, actorName: caller.profile.name ?? "Coordinateur", action: "Message Coordination envoyé", source: "server", createdAt: now, metadata: { recipientCount: recipients.length, ...(audience ? { audienceRole: audience.role, audienceSchoolId: selectedSchoolId || "toutes" } : {}) } });
  batch.create(requestRef, { id: requestId, coordinationId: caller.coordinationId, ...(caller.subCoordinationId ? { subCoordinationId: caller.subCoordinationId } : {}), actorId: caller.uid, messageCount: messageIds.length, ...(messageIds.length <= 500 ? { messageIds } : {}), createdAt: now });
  await batch.commit();
  return sendJson(res, 200, { messageIds: messageIds.length <= 500 ? messageIds : [], recipientCount: messageIds.length, idempotent: false });
}

export default async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "POST") return sendJson(res, 405, { error: "method-not-allowed", message: "Méthode non autorisée." });
  try {
    const token = req.headers.authorization?.startsWith("Bearer ") ? req.headers.authorization.slice(7) : "";
    if (!token) throw coordinationHttpError(401, "not-authenticated", "Authentification requise.");
    const { auth, db } = initAdmin();
    const caller = await requireActiveCoordinationActor(auth, db, token);
    return await (req.method === "GET" ? loadRecipients(req, res, db, caller) : sendMessage(req, res, db, caller));
  } catch (error) {
    if (sendRateLimitError(res, error)) return;
    if (error?.statusCode === 400 && !error?.code) return sendJson(res, 400, { error: "invalid-argument", message: "Corps JSON invalide." });
    const status = Number(error?.statusCode) || 500;
    return sendJson(res, status, { error: error?.code || "server-error", message: status >= 500 ? (req.method === "GET" ? "Destinataires indisponibles." : "Message non envoyé.") : error.message });
  }
}
