// 10/12/2026 (accord de Pacifique) : modifier une fiche parent existante passe par le serveur. Avant, la fiche
// changeait dans la base mais pas le compte de connexion : la vraie adresse de connexion restait l'ancienne.
// Ici, en une fois : compte de connexion (adresse, nom), fiche parent et compte `users`, plus une trace sans
// mot de passe. Réservé à l'Administrateur et au Secrétariat de l'école du parent.
import { randomId as uid } from "./randomId.js";
import { AUDIT_EVENT_TYPES, buildServerAudit } from "./serverAudit.js";
import { readPersonName } from "./personName.js";

const ALLOWED_KEYS = ["action", "schoolId", "parentId", "name", "nameParts", "gender", "phone", "email", "address"];
const fail = (statusCode, code, message) => { throw Object.assign(new Error(message), { statusCode, status: statusCode, code }); };
const text = (value, max) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

export async function updateParentAccount({ auth, db, caller, body }) {
  if (Object.keys(body).some((key) => !ALLOWED_KEYS.includes(key))) fail(400, "invalid-argument", "Champ non autorisé pour la fiche parent.");
  const schoolId = text(body.schoolId, 128);
  const parentId = text(body.parentId, 128);
  if (!["school_admin", "secretary"].includes(caller.role) || !schoolId || caller.schoolId !== schoolId) fail(403, "permission-denied", "Modification réservée à l'Administrateur ou au Secrétariat de cette école.");
  if (!parentId || parentId.includes("/")) fail(400, "invalid-argument", "Parent requis.");
  const { name, fields } = readPersonName(body);
  const email = text(body.email, 254).toLowerCase();
  const phone = text(body.phone, 50);
  const address = text(body.address, 500);
  if (!name || name.length > 250) fail(400, "invalid-argument", "Le nom du parent est obligatoire.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, "invalid-argument", "Adresse de connexion invalide.");
  if (!phone) fail(400, "invalid-argument", "Le téléphone est obligatoire.");

  const parentRef = db.doc(`parents/${parentId}`);
  const parentSnapshot = await parentRef.get();
  const parent = parentSnapshot.data();
  if (!parentSnapshot.exists || parent?.schoolId !== schoolId || !parent?.userId) fail(404, "not-found", "Fiche parent introuvable dans cette école.");
  const userRef = db.doc(`users/${parent.userId}`);
  const userSnapshot = await userRef.get();
  const account = userSnapshot.data();
  if (!userSnapshot.exists || account?.role !== "parent" || account?.schoolId !== schoolId) fail(404, "not-found", "Compte du parent introuvable dans cette école.");

  const previousAuth = await auth.getUser(parent.userId);
  const emailChanged = (previousAuth.email ?? "").toLowerCase() !== email;
  const authPatch = { ...(emailChanged ? { email } : {}), ...(previousAuth.displayName !== name ? { displayName: name } : {}) };
  if (Object.keys(authPatch).length) {
    try { await auth.updateUser(parent.userId, authPatch); }
    catch (error) {
      if (error?.code === "auth/email-already-exists") fail(409, "already-exists", "Cette adresse de connexion est déjà utilisée par un autre compte.");
      throw error;
    }
  }
  const now = new Date().toISOString();
  const changes = [
    (parent.fullName ?? "") !== name && "nom",
    (parent.email ?? "").toLowerCase() !== email && "adresse de connexion",
    (parent.phone ?? "") !== phone && "téléphone",
    (parent.address ?? "") !== address && "adresse",
  ].filter(Boolean);
  const parentPatch = { fullName: name, phone, email, address, ...fields, updatedAt: now, updatedBy: caller.uid };
  const userPatch = { name, phone, email, address, ...fields, updatedAt: now, updatedBy: caller.uid };
  const auditRef = db.collection("auditLogs").doc(uid("audit"));
  try {
    await db.runTransaction(async (transaction) => {
      const current = await transaction.get(parentRef);
      if (!current.exists || current.data()?.userId !== parent.userId) fail(409, "conflict", "La fiche a été modifiée entre-temps. Rechargez-la avant de réessayer.");
      transaction.update(parentRef, parentPatch);
      transaction.update(userRef, userPatch);
      transaction.create(auditRef, buildServerAudit({ id: auditRef.id, eventType: AUDIT_EVENT_TYPES.USER_UPDATED, actor: caller, schoolId, schoolYearId: parent.schoolYearId, resourceType: "parent", resourceId: parentId, metadata: { role: "parent", changes: changes.join(", ") || "aucun" } }));
    });
  } catch (error) {
    if (Object.keys(authPatch).length) {
      await auth.updateUser(parent.userId, { ...(emailChanged ? { email: previousAuth.email } : {}), ...(authPatch.displayName !== undefined ? { displayName: previousAuth.displayName || "" } : {}) }).catch(() => undefined);
    }
    throw error;
  }
  return { parent: { ...parent, ...parentPatch, id: parentId }, user: { ...account, ...userPatch, id: parent.userId } };
}
