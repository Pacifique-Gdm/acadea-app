import { createHash, randomUUID } from "node:crypto";
import { initAdmin } from "./_lib/firebaseAdmin.js";
import { API_RATE_LIMITS, enforceApiRateLimit, sendRateLimitError } from "./_lib/rateLimit.js";
import { requireActiveSchoolYear } from "./_lib/schoolYear.js";
import { authoritySectionsFor, comparableSection } from "./_lib/studySectionScope.js";
import { allowedRecipientRoles, isRelatedCoordinationRecipient, messagingSenderIdentity, normalizedMessagingRole, requireMessagingCaller } from "./_lib/messageRecipients.js";
import { personLabel, recipientsLabel, replyRoute, resolveReplyTarget, sendCoordinationReply, sendPlatformReply } from "./_lib/platformMessaging.js";

export const MAX_TOTAL_BYTES = 10 * 1024 * 1024;
const MAX_ATTACHMENTS = 10;
const FILE_POLICY = new Map([
  [".pdf", "application/pdf"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".png", "image/png"],
  [".docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
]);

function sendJson(res, statusCode, body) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(body));
}

function parseJsonBody(raw) { try { const parsed = JSON.parse(raw || "{}"); if (parsed && typeof parsed === "object") return parsed; } catch { /* réponse uniforme ci-dessous */ } throw httpError(400, "invalid-argument", "Corps JSON invalide."); }
async function readBody(req) {
  if (req.body === null) throw httpError(400, "invalid-argument", "Corps JSON invalide.");
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return parseJsonBody(req.body);
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return parseJsonBody(Buffer.concat(chunks).toString("utf8"));
}

function text(value, max = 2000) {
  return String(value ?? "").trim().slice(0, max);
}

export function normalizedRole(value) {
  return normalizedMessagingRole(value);
}

export function assertAttachmentSenderRole(caller, attachments) {
  if (attachments.length > 0 && normalizedRole(caller.role) !== "secretary") {
    throw httpError(403, "attachments-forbidden", "Seul le Secrétaire peut joindre des fichiers aux messages.");
  }
}

function httpError(statusCode, code, message) {
  return Object.assign(new Error(message), { statusCode, code });
}

function stableId(prefix, ...values) {
  return `${prefix}-${createHash("sha256").update(values.join("\u001f")).digest("hex").slice(0, 24)}`;
}

/*
 * 18/12/2026 (décision de Pacifique, « trou 1 ») : un Enseignant n'écrit pas de lui-même à un conseiller, mais il
 * RÉPOND au conseiller qui lui a écrit. Vérifié ici sur le message enregistré : même école, l'Enseignant en est
 * destinataire, l'expéditeur est un conseiller, et la réponse va à ce seul conseiller. Rien d'autre n'est ouvert.
 */
const ADVISOR_ROLES = new Set(["pedagogical_advisor", "orientation_advisor"]);
export async function replyOnlyRecipientRoles(db, caller, replyToMessageId, recipientIds) {
  const id = text(replyToMessageId, 160);
  if (!id || id.includes("/") || normalizedRole(caller.role) !== "teacher") return new Set();
  const snapshot = await db.doc(`messages/${id}`).get();
  const original = snapshot.exists ? snapshot.data() : undefined;
  const senderRole = normalizedRole(original?.senderRole);
  if (!original || !ADVISOR_ROLES.has(senderRole) || original.schoolId !== caller.schoolId) return new Set();
  if (!Array.isArray(original.recipientIds) || !original.recipientIds.includes(caller.uid)) return new Set();
  if (recipientIds.length !== 1 || recipientIds[0] !== original.senderId) return new Set();
  return new Set([senderRole]);
}

export async function resolveRecipients(db, caller, recipientRoles, recipientIds, schoolYearId, replyOnlyRoles = new Set()) {
  const requestedRoles = [...new Set(recipientRoles.map(normalizedRole))];
  const allowed = new Set([...allowedRecipientRoles(caller.role), ...replyOnlyRoles]);
  if (!requestedRoles.length || requestedRoles.some((role) => !allowed.has(role))) throw httpError(400, "invalid-recipient", "Destinataire non autorisé.");
  if (!recipientIds.length || recipientIds.length > 50) throw httpError(400, "invalid-recipient", "Sélection de destinataires invalide.");
  const snapshots = await db.getAll(...recipientIds.map((id) => db.doc(`users/${id}`)));
  const recipients = snapshots.map((snapshot) => snapshot.exists ? { id: snapshot.id, ...snapshot.data() } : null);
  if (recipients.some((recipient) => !recipient)) throw httpError(400, "invalid-recipient", "Un destinataire est introuvable.");
  for (const recipient of recipients) {
    const role = normalizedRole(recipient.role);
    const isSameSchool = recipient.schoolId === caller.schoolId;
    const isRelatedCoordinator = !isSameSchool && await isRelatedCoordinationRecipient(db, caller, recipient);
    if ((!isSameSchool && !isRelatedCoordinator) || !requestedRoles.includes(role) || recipient.active === false || recipient.status === "inactive") {
      throw httpError(403, "invalid-recipient", "Un destinataire n'appartient pas à cet établissement ou n'est pas autorisé.");
    }
    if (role === "parent") {
      if (!recipient.parentId) throw httpError(403, "invalid-recipient", "Profil parent incomplet.");
      const parentSnapshot = await db.doc(`parents/${recipient.parentId}`).get();
      const parent = parentSnapshot.exists ? parentSnapshot.data() : undefined;
      if (!parent || parent.schoolId !== caller.schoolId || !Array.isArray(parent.studentIds) || parent.studentIds.length === 0) throw httpError(403, "invalid-recipient", "Parent non rattaché à cet établissement.");
      const studentSnapshots = await db.getAll(...parent.studentIds.map((id) => db.doc(`students/${id}`)));
      const activeYearStudents = studentSnapshots.filter((snapshot) => snapshot.exists && snapshot.data().schoolId === caller.schoolId && snapshot.data().schoolYearId === schoolYearId);
      if (!activeYearStudents.length) {
        throw httpError(403, "invalid-recipient", "Parent sans élève rattaché à l'année scolaire active.");
      }
      // Règle unique des sections : un compte qui couvre toute l'école n'est pas limité.
      const callerSections = new Set(await authoritySectionsFor(db, caller.profile ?? {}, caller.schoolId));
      if (["discipline_director", "study_director"].includes(normalizedRole(caller.role)) && callerSections.size > 0
        && !activeYearStudents.some((snapshot) => callerSections.has(comparableSection(snapshot.data().section)))) {
        throw httpError(403, "invalid-recipient", "Parent hors du périmètre de sections autorisé.");
      }
    }
  }
  return recipients;
}

function safeOriginalName(value) {
  return text(value, 120).replace(/[\u0000-\u001f<>:"/\\|?*]/g, "-") || "fichier";
}

function fileExtension(path) {
  return path.slice(path.lastIndexOf(".")).toLowerCase();
}

export async function verifyAndMoveAttachments(bucket, caller, schoolYearId, draftId, attachments, conversationId, messageId) {
  if (!Array.isArray(attachments) || attachments.length > MAX_ATTACHMENTS) throw httpError(400, "invalid-attachments", "Pièces jointes invalides.");
  const prefix = `message-uploads/${caller.schoolId}/${caller.uid}/${draftId}/`;
  const verified = [];
  let total = 0;
  for (const item of attachments) {
    const path = text(item?.path, 500);
    if (!path.startsWith(prefix) || path.slice(prefix.length).includes("/")) throw httpError(400, "invalid-attachments", "Chemin de pièce jointe invalide.");
    const extension = fileExtension(path);
    const [metadata] = await bucket.file(path).getMetadata();
    const size = Number(metadata.size ?? 0);
    const mime = metadata.contentType ?? "";
    const custom = metadata.metadata ?? {};
    if (!FILE_POLICY.has(extension) || FILE_POLICY.get(extension) !== mime || size <= 0 || custom.schoolId !== caller.schoolId || custom.schoolYearId !== schoolYearId || custom.senderId !== caller.uid || custom.draftId !== draftId) {
      throw httpError(400, "invalid-attachments", "Une pièce jointe ne respecte pas la politique de sécurité.");
    }
    total += size;
    if (total > MAX_TOTAL_BYTES) throw httpError(400, "attachments-too-large", "La taille totale des pièces jointes ne doit pas dépasser 10 Mo.");
    verified.push({ sourcePath: path, name: safeOriginalName(custom.originalName), type: mime, size, extension });
  }
  const moved = [];
  try {
    for (const item of verified) {
      const destination = `messages/${caller.schoolId}/${conversationId}/${messageId}/${randomUUID()}${item.extension}`;
      await bucket.file(item.sourcePath).copy(bucket.file(destination), { metadata: { contentType: item.type, metadata: { schoolId: caller.schoolId, schoolYearId, conversationId, messageId, originalName: item.name } } });
      moved.push({ name: item.name, type: item.type, size: item.size, path: destination });
    }
    return moved;
  } catch (error) {
    await Promise.allSettled(moved.map((item) => bucket.file(item.path).delete({ ignoreNotFound: true })));
    throw error;
  }
}

export function createSchoolMessageDocument({ messageId, caller, schoolYearId, recipients, participantIds, conversationId, subject, messageBody, attachments, createdAt }) {
  return {
    id: messageId,
    schoolId: caller.schoolId,
    schoolYearId,
    senderId: caller.uid,
    ...messagingSenderIdentity(caller),
    recipientIds: recipients.map((recipient) => recipient.id),
    recipientLabel: recipientsLabel(recipients),
    participantIds,
    recipientParentId: "school",
    threadId: conversationId,
    conversationId,
    subject,
    body: messageBody,
    attachments,
    createdAt,
  };
}

/*
 * 17/12/2026 (demande de Pacifique) : « Transférer » un message.
 * Protections vérifiées ici, par le serveur (l'écran ne fait que les refléter) :
 * - seul le personnel de l'école transfère, conseillers compris (pas les parents, la Coordination ni le Super admin) ;
 * - transfert en chaîne sans limite : la chaîne (forwardChain) est TOUJOURS reconstruite ici, à partir du message source
 *   enregistré ; une chaîne envoyée par le client est ignorée. Seul le transfert à soi-même est refusé ;
 * - seulement un message de SA propre école, qu'il a reçu, envoyé, ou qu'il voit par sa fonction (règles de lecture) ;
 * - destinataires = personnel de la MÊME école à qui il a déjà le droit d'écrire : jamais un parent, jamais la
 *   Coordination ou la Sous-coordination, jamais le Super administrateur (aucune finance d'école ne sort ainsi) ;
 * - les pièces jointes ne sont pas transférées ; l'auteur d'origine est gardé.
 */
// 17/12/2026 : oui de Pacifique, les conseillers transfèrent aussi (vers le personnel de la même école seulement).
export const FORWARD_SENDER_ROLES = new Set(["school_admin", "cashier", "secretary", "discipline_director", "study_director", "teacher", "pedagogical_advisor", "orientation_advisor"]);
const MAX_FORWARD_CHAIN = 200;
export const FORWARD_TARGET_ROLES = new Set(["school_admin", "cashier", "secretary", "discipline_director", "study_director", "teacher", "pedagogical_advisor", "orientation_advisor"]);

function forwardSubjectText(subject) {
  const base = text(subject, 190).replace(/^(\s*tr\s*:\s*)+/i, "").trim();
  return `Tr : ${base || "Sans objet"}`.slice(0, 200);
}

function callerSeesOriginal(caller, original) {
  const uid = caller.uid;
  if (original.senderId === uid) return true;
  if (Array.isArray(original.recipientIds) && original.recipientIds.includes(uid)) return true;
  if (Array.isArray(original.participantIds) && original.participantIds.includes(uid)) return true;
  // Mêmes droits de lecture que firestore.rules (messages adressés à une fonction de l'école).
  const role = normalizedRole(caller.role);
  if (role === "school_admin") return ["admin", "both"].includes(original.schoolRecipient);
  if (role === "cashier") return ["cashier", "both"].includes(original.schoolRecipient);
  if (role === "discipline_director") return original.schoolRecipient === "discipline";
  return false;
}

export async function resolveForward(db, caller, input) {
  if (!FORWARD_SENDER_ROLES.has(normalizedRole(caller.role))) throw httpError(403, "forward-forbidden", "Votre rôle ne permet pas de transférer un message.");
  const originalId = text(input.forwardMessageId, 160);
  if (!originalId || originalId.includes("/")) throw httpError(400, "invalid-argument", "Message à transférer invalide.");
  const snapshot = await db.doc(`messages/${originalId}`).get();
  const original = snapshot.exists ? snapshot.data() : undefined;
  if (!original || original.schoolId !== caller.schoolId || !callerSeesOriginal(caller, original)) throw httpError(403, "forward-forbidden", "Ce message ne peut pas être transféré.");
  const recipientRoles = Array.isArray(input.recipientRoles) ? [...new Set(input.recipientRoles.map((item) => normalizedRole(text(item, 40))))] : [];
  const recipientIds = Array.isArray(input.recipientIds) ? [...new Set(input.recipientIds.map((item) => text(item, 128)).filter(Boolean))] : [];
  if (recipientIds.includes(caller.uid)) throw httpError(403, "forward-forbidden", "Vous ne pouvez pas vous transférer un message à vous-même.");
  if (recipientRoles.includes("parent")) throw httpError(403, "forward-forbidden", "Un message transféré ne peut pas être envoyé à un parent.");
  if (recipientRoles.some((role) => !FORWARD_TARGET_ROLES.has(role))) throw httpError(403, "forward-forbidden", "Un message transféré reste dans l'école : destinataire non autorisé.");
  const recipients = await resolveRecipients(db, caller, recipientRoles, recipientIds, text(input.schoolYearId, 120));
  for (const recipient of recipients) {
    // Double contrôle sur le compte réel : même école, personnel seulement (jamais parent, Coordination, Super admin).
    if (recipient.schoolId !== caller.schoolId || !FORWARD_TARGET_ROLES.has(normalizedRole(recipient.role)) || recipient.id === caller.uid) {
      throw httpError(403, "forward-forbidden", "Un message transféré reste dans l'école : destinataire non autorisé.");
    }
  }
  return { original: { id: originalId, ...original }, recipients };
}

/** Chaîne des transferts relue dans le message source enregistré (jamais dans la requête), puis complétée. */
export function nextForwardChain(original, caller, createdAt) {
  const previous = Array.isArray(original.forwardChain) ? original.forwardChain : [];
  const cleaned = previous
    .filter((step) => step && typeof step === "object" && typeof step.userId === "string")
    .map((step) => ({ userId: text(step.userId, 128), name: text(step.name, 160) || "Utilisateur", role: text(step.role, 40), forwardedAt: text(step.forwardedAt, 40) }));
  const identity = messagingSenderIdentity(caller);
  return [...cleaned, { userId: caller.uid, name: identity.senderName, role: identity.senderRole, forwardedAt: createdAt }].slice(-MAX_FORWARD_CHAIN);
}

export function createForwardDocument({ messageId, caller, schoolYearId, recipients, original, createdAt }) {
  const participantIds = [...new Set([caller.uid, ...recipients.map((recipient) => recipient.id)])];
  return {
    id: messageId,
    schoolId: caller.schoolId,
    schoolYearId,
    senderId: caller.uid,
    ...messagingSenderIdentity(caller),
    recipientIds: recipients.map((recipient) => recipient.id),
    recipientLabel: recipientsLabel(recipients),
    participantIds,
    recipientParentId: "school",
    threadId: messageId,
    conversationId: messageId,
    subject: forwardSubjectText(original.subject),
    body: text(original.body, 5000),
    attachments: [],
    // Auteur d'origine gardé ; un message déjà transféré garde son tout premier auteur.
    forwardedFromMessageId: original.forwardedFromMessageId ?? original.id,
    forwardedOriginalSenderName: text(original.forwardedOriginalSenderName ?? original.senderName, 160) || "Expéditeur inconnu",
    forwardedOriginalSenderRole: text(original.forwardedOriginalSenderRole ?? original.senderRole, 40),
    forwardedOriginalCreatedAt: text(original.forwardedOriginalCreatedAt ?? original.createdAt, 40),
    forwardChain: nextForwardChain(original, caller, createdAt),
    createdAt,
  };
}

async function handleForward(res, db, caller, body, idempotencyKey) {
  if (!idempotencyKey) throw httpError(400, "invalid-argument", "Clé d'idempotence requise.");
  const schoolYearId = text(body.schoolYearId, 120);
  if (!schoolYearId) throw httpError(400, "invalid-argument", "Année scolaire requise.");
  await requireActiveSchoolYear(db, caller.schoolId, schoolYearId);
  const { original, recipients } = await resolveForward(db, caller, body);
  await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: caller.schoolId, action: "school.message.send", idempotencyKey, ...API_RATE_LIMITS.SCHOOL_MESSAGE });
  const messageId = stableId("fwd", caller.uid, idempotencyKey);
  const existing = await db.doc(`messages/${messageId}`).get();
  if (existing.exists) return sendJson(res, 200, { message: existing.data(), idempotent: true });
  const createdAt = new Date().toISOString();
  const savedMessage = createForwardDocument({ messageId, caller, schoolYearId, recipients, original, createdAt });
  const batch = db.batch();
  batch.set(db.doc(`messages/${messageId}`), savedMessage);
  recipients.forEach((recipient) => {
    const notificationId = stableId("notif", messageId, recipient.id);
    batch.set(db.doc(`notifications/${notificationId}`), { id: notificationId, schoolId: caller.schoolId, schoolYearId, recipientUserId: recipient.id, audienceRoles: [normalizedRole(recipient.role)], messageId, type: "message", title: `Message transféré par ${personLabel({ name: savedMessage.senderName }, savedMessage.senderRole)}`, body: savedMessage.subject, createdAt, read: false });
  });
  await batch.commit();
  return sendJson(res, 200, { message: savedMessage });
}

export default async function handler(req, res) {
  if (req.method !== "POST") return sendJson(res, 405, { error: "method-not-allowed", message: "Méthode non autorisée." });
  let temporaryPaths = [];
  let finalPaths = [];
  try {
    const authorization = req.headers.authorization ?? "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!token) throw httpError(401, "not-authenticated", "Authentification requise.");
    const { auth, db, bucket } = initAdmin();
    const caller = await requireMessagingCaller(auth, db, token);
    const body = await readBody(req);
    if (body.forwardMessageId) {
      await handleForward(res, db, caller, body, text(req.headers["x-idempotency-key"], 128));
      return;
    }
    // Seules les réponses à la Coordination ou au Super administrateur prennent ce chemin ;
    // une réponse entre membres de l'école garde l'envoi normal (régression corrigée).
    if (body.replyToMessageId && await replyRoute(db, body.replyToMessageId)) {
      // Lot 23 : réponse du personnel à la Coordination (pas les parents) ou d'un administrateur au Super administrateur.
      const replyKey = text(req.headers["x-idempotency-key"], 128);
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: caller.schoolId, action: "school.message.send", idempotencyKey: replyKey, ...API_RATE_LIMITS.SCHOOL_MESSAGE });
      const { kind } = await resolveReplyTarget(db, caller, body.replyToMessageId);
      const input = { ...body, idempotencyKey: replyKey };
      sendJson(res, 200, kind === "platform" ? await sendPlatformReply(db, caller, input) : await sendCoordinationReply(db, caller, input));
      return;
    }
    const schoolYearId = text(body.schoolYearId, 120);
    const subject = text(body.subject, 200);
    const messageBody = text(body.body, 5000);
    const draftId = text(body.draftId, 120);
    const recipientRoles = Array.isArray(body.recipientRoles) ? body.recipientRoles.map((item) => text(item, 40)) : [];
    const recipientIds = Array.isArray(body.recipientIds) ? [...new Set(body.recipientIds.map((item) => text(item, 128)).filter(Boolean))] : [];
    if (!schoolYearId || !subject || !messageBody || !draftId) throw httpError(400, "invalid-argument", "Année, objet, message et brouillon sont requis.");
    await requireActiveSchoolYear(db, caller.schoolId, schoolYearId);
    const replyOnlyRoles = body.replyToMessageId ? await replyOnlyRecipientRoles(db, caller, body.replyToMessageId, recipientIds) : new Set();
    const recipients = await resolveRecipients(db, caller, recipientRoles, recipientIds, schoolYearId, replyOnlyRoles);
    const idempotencyKey = text(req.headers["x-idempotency-key"], 128);
    if (!idempotencyKey) throw httpError(400, "invalid-argument", "Clé d'idempotence requise.");
    await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: caller.schoolId, action: "school.message.send", idempotencyKey, ...API_RATE_LIMITS.SCHOOL_MESSAGE });
    const createdAt = new Date().toISOString();
    const messageId = stableId("msg", caller.uid, idempotencyKey);
    const conversationId = stableId("conv", caller.uid, idempotencyKey);
    const inputAttachments = Array.isArray(body.attachments) ? body.attachments : [];
    assertAttachmentSenderRole(caller, inputAttachments);
    temporaryPaths = inputAttachments.map((item) => text(item?.path, 500)).filter(Boolean);
    const existingMessage = await db.doc(`messages/${messageId}`).get();
    if (existingMessage.exists) {
      await Promise.allSettled(temporaryPaths.map((path) => bucket.file(path).delete({ ignoreNotFound: true })));
      sendJson(res, 200, { message: existingMessage.data(), idempotent: true });
      return;
    }
    const attachments = await verifyAndMoveAttachments(bucket, caller, schoolYearId, draftId, inputAttachments, conversationId, messageId);
    finalPaths = attachments.map((item) => item.path);
    const participantIds = [...new Set([caller.uid, ...recipients.map((recipient) => recipient.id)])];
    const savedMessage = createSchoolMessageDocument({ messageId, caller, schoolYearId, recipients, participantIds, conversationId, subject, messageBody, attachments, createdAt });
    const conversation = { id: conversationId, schoolId: caller.schoolId, schoolYearId, threadId: conversationId, threadParentId: "school", parentId: "school", participantIds, lastMessage: messageBody, lastMessageAt: createdAt, lastSenderId: caller.uid, lastSenderRole: caller.role, messageCount: 1, unreadParentCount: 0, unreadAdminCount: 0, unreadCashierCount: 0, unreadDisciplineCount: 0, createdAt, updatedAt: createdAt, status: "active" };
    const batch = db.batch();
    batch.set(db.doc(`messages/${messageId}`), savedMessage);
    batch.set(db.doc(`conversations/${conversationId}`), conversation);
    recipients.forEach((recipient) => {
      const notificationId = stableId("notif", messageId, recipient.id);
      batch.set(db.doc(`notifications/${notificationId}`), { id: notificationId, schoolId: caller.schoolId, schoolYearId, recipientUserId: recipient.id, audienceRoles: [normalizedRole(recipient.role)], messageId, type: "message", title: `Nouveau message de ${personLabel({ name: savedMessage.senderName }, savedMessage.senderRole)}`, body: subject, createdAt, read: false });
    });
    await batch.commit();
    await Promise.allSettled(temporaryPaths.map((path) => bucket.file(path).delete({ ignoreNotFound: true })));
    sendJson(res, 200, { message: savedMessage });
  } catch (error) {
    if (sendRateLimitError(res, error)) return;
    if (error?.statusCode === 400 && !error?.code) return sendJson(res, 400, { error: "invalid-argument", message: "Corps JSON invalide." });
    if (finalPaths.length || temporaryPaths.length) {
      try {
        const { bucket } = initAdmin();
        await Promise.allSettled([...finalPaths, ...temporaryPaths].map((path) => bucket.file(path).delete({ ignoreNotFound: true })));
      } catch { /* diagnostic principal conserve */ }
    }
    const statusCode = Number(error?.statusCode) || 500;
    const code = typeof error?.code === "string" ? error.code : "server-error";
    if (statusCode >= 500) console.error("[Acadea messaging] Envoi serveur impossible.", { code, errorName: error?.name });
    sendJson(res, statusCode, { error: code, message: statusCode >= 500 ? "Message non envoyé. Veuillez réessayer." : error.message });
  }
}
