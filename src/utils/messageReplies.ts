import type { AppUser, Message } from "../types";

const COORDINATION_ROLES = new Set(["coordination_admin", "sub_coordination_admin"]);
const SCHOOL_STAFF = new Set(["school_admin", "admin", "secretary", "cashier", "discipline_director", "study_director", "teacher"]);
const SCHOOL_ADMIN_ROLES = new Set(["school_admin", "admin"]);
const PLATFORM_REPLIERS = new Set(["school_admin", "admin", "coordination_admin", "sub_coordination_admin"]);
const ADVISOR_ROLES = new Set(["pedagogical_advisor", "orientation_advisor"]);

/**
 * Copie, pour l'écran, de « qui peut écrire à qui » du serveur (api/_lib/messageRecipients.js, RECIPIENTS_BY_ROLE).
 * Le serveur reste le seul juge ; un test vérifie que les deux listes sont identiques.
 */
export const SCHOOL_RECIPIENTS_BY_ROLE: Readonly<Record<string, ReadonlySet<string>>> = Object.freeze({
  school_admin: new Set(["school_admin", "cashier", "secretary", "discipline_director", "study_director", "teacher", "parent", "coordination_admin", "sub_coordination_admin", "pedagogical_advisor", "orientation_advisor"]),
  cashier: new Set(["school_admin", "secretary", "discipline_director", "study_director", "teacher", "parent"]),
  discipline_director: new Set(["school_admin", "cashier", "secretary", "study_director", "teacher", "parent"]),
  study_director: new Set(["school_admin", "cashier", "secretary", "discipline_director", "teacher", "parent", "pedagogical_advisor", "orientation_advisor"]),
  secretary: new Set(["school_admin", "cashier", "discipline_director", "study_director", "teacher", "parent"]),
  teacher: new Set(["school_admin", "cashier", "secretary", "discipline_director", "study_director", "parent"]),
  parent: new Set(["school_admin", "cashier", "discipline_director", "study_director", "secretary", "teacher"]),
  pedagogical_advisor: new Set(["school_admin", "study_director", "teacher"]),
  orientation_advisor: new Set(["school_admin", "study_director", "teacher"]),
});

/** Destinataires d'un transfert : le personnel de la même école seulement (jamais parent, Coordination ni Super admin). */
export const FORWARD_TARGET_ROLES = new Set(["school_admin", "cashier", "secretary", "discipline_director", "study_director", "teacher", "pedagogical_advisor", "orientation_advisor"]);
/** Rôles qui peuvent transférer : le personnel de l'école, conseillers compris (pas les parents, la Coordination ni le Super admin). */
export const FORWARD_SENDER_ROLES = new Set(["school_admin", "cashier", "secretary", "discipline_director", "study_director", "teacher", "pedagogical_advisor", "orientation_advisor"]);

const normalizedRole = (value?: string) => (value === "admin" ? "school_admin" : String(value ?? ""));

type ReplyMessage = Pick<Message, "senderId" | "senderRole" | "recipientIds"> & { schoolId?: string; senderCopy?: boolean };
type ReplyUser = Pick<AppUser, "id" | "role"> & { schoolId?: string };

/** Un message reçu d'une vraie personne : pas le sien, pas une copie d'envoi groupé, et (s'il a une liste de destinataires) adressé à l'utilisateur. */
export function isReceivedFromPerson(message: ReplyMessage, user: ReplyUser) {
  if (!message.senderId || message.senderId === user.id || message.senderCopy) return false;
  if (Array.isArray(message.recipientIds) && !message.recipientIds.includes(user.id)) return false;
  return true;
}

/** Chemin de la réponse, ou null quand l'utilisateur n'a pas le droit d'écrire à l'expéditeur.
 * - « coordination » : réponse du personnel à la Coordination (contrôlée par le serveur) ;
 * - « platform » : réponse au Super administrateur ;
 * - « coordination-to-school » : la Coordination répond à un membre d'une de ses écoles ;
 * - « school » : envoi normal dans l'école (personnel) ; « parent » : envoi d'un parent (3 messages par 12 h). */
export type ReplyRoute = "coordination" | "platform" | "coordination-to-school" | "school" | "parent";

export function replyRouteFor(message: ReplyMessage, user: ReplyUser, senderRoleOverride?: string): ReplyRoute | null {
  if (!isReceivedFromPerson(message, user)) return null;
  const senderRole = normalizedRole(message.senderRole ?? senderRoleOverride);
  const userRole = normalizedRole(user.role);
  if (!senderRole) return null;
  if (senderRole === "super_admin") return PLATFORM_REPLIERS.has(userRole) ? "platform" : null;
  if (COORDINATION_ROLES.has(userRole)) {
    return SCHOOL_STAFF.has(senderRole) || senderRole === "parent" ? "coordination-to-school" : null;
  }
  if (COORDINATION_ROLES.has(senderRole)) {
    // Un Administrateur écrit lui-même à la Coordination ; le reste du personnel passe par le chemin de réponse du serveur.
    return SCHOOL_STAFF.has(userRole) ? "coordination" : null;
  }
  // Dans l'école : seulement la même école, et seulement si ce rôle a le droit d'écrire au rôle de l'expéditeur.
  if (!user.schoolId || message.schoolId !== user.schoolId) return null;
  // 18/12/2026 (« trou 1 », décision de Pacifique) : l'Enseignant répond au conseiller qui lui a écrit (le serveur revérifie).
  if (userRole === "teacher" && ADVISOR_ROLES.has(senderRole)) return "school";
  if (!SCHOOL_RECIPIENTS_BY_ROLE[userRole]?.has(senderRole)) return null;
  return userRole === "parent" ? "parent" : "school";
}

/** 17/12/2026 (demande de Pacifique) : « Répondre » sur tout message reçu d'une vraie personne, pour tous les rôles,
 * dès que les règles existantes permettent d'écrire à cet expéditeur. Jamais sur une notification automatique. */
export function canReplyToMessage(message: ReplyMessage, user: ReplyUser, senderRoleOverride?: string) {
  return replyRouteFor(message, user, senderRoleOverride) !== null;
}

/** 9/12/2026 : un Administrateur répond à un autre Administrateur de SA propre école (jamais d'une autre école). */
export function isSchoolAdminToSchoolAdmin(message: Pick<Message, "senderRole"> & { schoolId?: string }, user: Pick<AppUser, "role"> & { schoolId?: string }) {
  return SCHOOL_ADMIN_ROLES.has(String(message.senderRole ?? "")) && SCHOOL_ADMIN_ROLES.has(user.role)
    && Boolean(user.schoolId) && message.schoolId === user.schoolId;
}

/** « Transférer » : personnel de l'école, sur un message de sa propre école qu'il a reçu ou envoyé. */
export function canForwardMessage(message: Pick<Message, "senderId"> & { schoolId?: string; senderCopy?: boolean }, user: ReplyUser) {
  return FORWARD_SENDER_ROLES.has(normalizedRole(user.role)) && Boolean(user.schoolId) && message.schoolId === user.schoolId && Boolean(message.senderId);
}

/** Objet de la réponse : « Re : … », sans empiler « Re : Re : ». */
export function replySubject(subject?: string) {
  const base = String(subject ?? "").replace(/^(\s*re\s*:\s*)+/i, "").trim();
  return `Re : ${base || "Sans objet"}`;
}

/** Objet d'un transfert : « Tr : … », sans empiler « Tr : Tr : ». */
export function forwardSubject(subject?: string) {
  const base = String(subject ?? "").replace(/^(\s*tr\s*:\s*)+/i, "").trim();
  return `Tr : ${base || "Sans objet"}`;
}
