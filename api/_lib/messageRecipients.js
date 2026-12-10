import { authoritySectionsFor, comparableSection } from "./studySectionScope.js";
import { requireActiveApiUser, verifyActorIdToken } from "./activeUser.js";
import { requireActiveSchoolYear } from "./schoolYear.js";

const ALLOWED_SENDERS = new Set(["school_admin", "admin", "cashier", "discipline_director", "study_director", "secretary", "teacher", "parent", "pedagogical_advisor", "orientation_advisor"]);

const RECIPIENTS_BY_ROLE = Object.freeze({
  // 9/12/2026 : un Administrateur écrit aussi aux AUTRES Administrateurs de SA propre école (jamais lui-même, jamais une autre école).
  school_admin: new Set(["school_admin", "cashier", "secretary", "discipline_director", "study_director", "teacher", "parent", "coordination_admin", "sub_coordination_admin", "pedagogical_advisor", "orientation_advisor"]),
  cashier: new Set(["school_admin", "secretary", "discipline_director", "study_director", "teacher", "parent"]),
  discipline_director: new Set(["school_admin", "cashier", "secretary", "study_director", "teacher", "parent"]),
  study_director: new Set(["school_admin", "cashier", "secretary", "discipline_director", "teacher", "parent", "pedagogical_advisor", "orientation_advisor"]),
  secretary: new Set(["school_admin", "cashier", "discipline_director", "study_director", "teacher", "parent"]),
  teacher: new Set(["school_admin", "cashier", "secretary", "discipline_director", "study_director", "parent"]),
  parent: new Set(["school_admin", "cashier", "discipline_director", "study_director", "secretary", "teacher"]),
  // Lots 10 et 11 : un conseiller écrit à l'administration, à la direction des études et aux enseignants ; jamais aux parents.
  pedagogical_advisor: new Set(["school_admin", "study_director", "teacher"]),
  orientation_advisor: new Set(["school_admin", "study_director", "teacher"]),
});

export function normalizedMessagingRole(value) {
  return value === "admin" ? "school_admin" : value;
}

export function messagingSenderIdentity(caller) {
  const profile = caller?.profile ?? {};
  const senderName = String(profile.displayName ?? profile.name ?? profile.fullName ?? "").trim();
  return {
    senderName: senderName || "Utilisateur administratif",
    senderRole: normalizedMessagingRole(caller?.role),
  };
}

export function allowedRecipientRoles(role) {
  return RECIPIENTS_BY_ROLE[normalizedMessagingRole(role)] ?? new Set();
}

// Règle unique des sections : vide = toute l'école (sans section, ou sections couvrant toute l'école).
async function callerSectionScope(db, caller) {
  return new Set(await authoritySectionsFor(db, caller?.profile ?? {}, caller.schoolId));
}

async function scopedParentIds(db, caller, schoolYearId) {
  if (!schoolYearId || !["discipline_director", "study_director"].includes(normalizedMessagingRole(caller.role))) return null;
  const sections = await callerSectionScope(db, caller);
  if (!sections.size) {
    await requireActiveSchoolYear(db, caller.schoolId, schoolYearId);
    return null;
  }
  const [studentSnapshot, parentSnapshot] = await Promise.all([
    db.collection("students").where("schoolId", "==", caller.schoolId).where("schoolYearId", "==", schoolYearId).get(),
    db.collection("parents").where("schoolId", "==", caller.schoolId).get(),
  ]);
  const scopedStudents = studentSnapshot.docs
    .map((document) => ({ id: document.id, ...document.data() }))
    .filter((student) => sections.has(comparableSection(student.section)));
  const scopedStudentIds = new Set(scopedStudents.map((student) => student.id));
  const parentIds = new Set(scopedStudents.map((student) => student.parentId).filter((value) => typeof value === "string" && value));
  parentSnapshot.docs.forEach((document) => {
    const parent = document.data();
    if (Array.isArray(parent.studentIds) && parent.studentIds.some((studentId) => scopedStudentIds.has(studentId))) parentIds.add(document.id);
  });
  return parentIds;
}

function isActive(value) {
  return Boolean(value) && value.active !== false && value.status !== "inactive" && value.status !== "archived";
}

async function loadActiveCoordinationForSchool(db, schoolId) {
  const schoolSnapshot = await db.doc(`schools/${schoolId}`).get();
  const school = schoolSnapshot.exists ? schoolSnapshot.data() : undefined;
  const coordinationId = typeof school?.activeCoordinationId === "string" ? school.activeCoordinationId.trim() : "";
  if (!coordinationId) return null;
  const [coordinationSnapshot, relationSnapshot] = await Promise.all([
    db.doc(`coordinations/${coordinationId}`).get(),
    db.doc(`coordinationSchools/${coordinationId}__${schoolId}`).get(),
  ]);
  const coordination = coordinationSnapshot.exists ? coordinationSnapshot.data() : undefined;
  const relation = relationSnapshot.exists ? relationSnapshot.data() : undefined;
  if (!isActive(coordination) || !isActive(relation) || relation.coordinationId !== coordinationId || relation.schoolId !== schoolId) return null;
  return { id: coordinationId, ...coordination };
}

export async function isRelatedCoordinationRecipient(db, caller, recipient) {
  if (normalizedMessagingRole(caller.role) !== "school_admin") return false;
  const role = normalizedMessagingRole(recipient?.role);
  if (!isActive(recipient) || !["coordination_admin", "sub_coordination_admin"].includes(role)) return false;
  const coordination = await loadActiveCoordinationForSchool(db, caller.schoolId);
  if (!coordination || recipient.coordinationId !== coordination.id) return false;
  if (role === "coordination_admin") return coordination.principalCoordinatorUserId === recipient.id;
  const subCoordinationId = typeof recipient.subCoordinationId === "string" ? recipient.subCoordinationId : "";
  if (!subCoordinationId) return false;
  const [subSnapshot, relationSnapshot] = await Promise.all([
    db.doc(`subCoordinations/${subCoordinationId}`).get(),
    db.doc(`subCoordinationSchools/${subCoordinationId}__${caller.schoolId}`).get(),
  ]);
  const subCoordination = subSnapshot.exists ? subSnapshot.data() : undefined;
  const relation = relationSnapshot.exists ? relationSnapshot.data() : undefined;
  return isActive(subCoordination)
    && isActive(relation)
    && subCoordination.coordinationId === coordination.id
    && subCoordination.coordinatorUserId === recipient.id
    && relation.coordinationId === coordination.id
    && relation.subCoordinationId === subCoordinationId
    && relation.schoolId === caller.schoolId;
}

async function relatedCoordinationRecipients(db, caller) {
  if (normalizedMessagingRole(caller.role) !== "school_admin") return [];
  const coordination = await loadActiveCoordinationForSchool(db, caller.schoolId);
  if (!coordination) return [];
  const candidateIds = new Set();
  if (typeof coordination.principalCoordinatorUserId === "string" && coordination.principalCoordinatorUserId) {
    candidateIds.add(coordination.principalCoordinatorUserId);
  }
  const relationSnapshot = await db.collection("subCoordinationSchools")
    .where("schoolId", "==", caller.schoolId)
    .where("coordinationId", "==", coordination.id)
    .get();
  const subIds = [...new Set(relationSnapshot.docs.map((document) => document.data()).filter((relation) => relation?.coordinationId === coordination.id && isActive(relation)).map((relation) => relation.subCoordinationId).filter((value) => typeof value === "string" && value))];
  if (subIds.length) {
    const subSnapshots = await db.getAll(...subIds.map((id) => db.doc(`subCoordinations/${id}`)));
    subSnapshots.forEach((snapshot) => {
      const sub = snapshot.exists ? snapshot.data() : undefined;
      if (isActive(sub) && sub.coordinationId === coordination.id && typeof sub.coordinatorUserId === "string") candidateIds.add(sub.coordinatorUserId);
    });
  }
  if (!candidateIds.size) return [];
  const userSnapshots = await db.getAll(...[...candidateIds].map((id) => db.doc(`users/${id}`)));
  const recipients = [];
  for (const snapshot of userSnapshots) {
    const recipient = snapshot.exists ? { id: snapshot.id, ...snapshot.data() } : null;
    if (recipient && await isRelatedCoordinationRecipient(db, caller, recipient)) recipients.push(recipient);
  }
  return recipients;
}

export async function requireMessagingCaller(auth, db, token) {
  const decoded = await verifyActorIdToken(auth, token);
  const role = normalizedMessagingRole(decoded.role);
  if (!decoded.schoolId || !ALLOWED_SENDERS.has(decoded.role) || allowedRecipientRoles(role).size === 0) {
    throw Object.assign(new Error("Action non autorisée."), { statusCode: 403, code: "not-authorized" });
  }
  await requireActiveApiUser(db, decoded);
  const snapshot = await db.doc(`users/${decoded.uid}`).get();
  const profile = snapshot.exists ? snapshot.data() : undefined;
  if (!profile || normalizedMessagingRole(profile.role) !== role || profile.schoolId !== decoded.schoolId || profile.active === false || profile.status === "inactive") {
    throw Object.assign(new Error("Profil utilisateur non autorisé."), { statusCode: 403, code: "not-authorized" });
  }
  return { uid: decoded.uid, schoolId: decoded.schoolId, role, profile };
}

/*
 * Lot lectures 2 : chaque ouverture de Messages lisait TOUS les comptes de l'école, parents compris (≈ 200 par école).
 * Le personnel est maintenant lu par une requête limitée aux rôles autorisés, et les comptes « parent » seulement pour
 * les rôles dont l'écran Messages se sert de cette liste : Secrétaire, Caissier, Directeur de discipline et Directeur
 * des études. L'Administrateur et l'Enseignant écrivent aux parents à partir des données de l'année ; le Parent et les
 * conseillers n'écrivent jamais aux parents. Les règles « qui peut écrire à qui » ne changent pas.
 */
const ROLES_USING_PARENT_DIRECTORY = new Set(["secretary", "cashier", "discipline_director", "study_director"]);

function staffQueryRoles(allowed) {
  const roles = [...allowed].filter((role) => role !== "parent");
  // Ancien nom du rôle d'Administrateur d'école, toujours présent sur certains comptes.
  if (allowed.has("school_admin")) roles.push("admin");
  return roles;
}

async function loadSchoolRecipientProfiles(db, caller, allowed) {
  const staffRoles = staffQueryRoles(allowed);
  const withParents = allowed.has("parent") && ROLES_USING_PARENT_DIRECTORY.has(normalizedMessagingRole(caller.role));
  const [staffSnapshot, parentSnapshot] = await Promise.all([
    staffRoles.length ? db.collection("users").where("schoolId", "==", caller.schoolId).where("role", "in", staffRoles).get() : { docs: [] },
    withParents ? db.collection("users").where("schoolId", "==", caller.schoolId).where("role", "==", "parent").get() : { docs: [] },
  ]);
  return [...staffSnapshot.docs, ...parentSnapshot.docs].map((document) => ({ id: document.id, ...document.data() }));
}

export async function listAllowedMessageRecipients(db, caller, schoolYearId = "") {
  const allowed = allowedRecipientRoles(caller.role);
  if (allowed.size === 0) throw Object.assign(new Error("Action non autorisée."), { statusCode: 403, code: "not-authorized" });
  const schoolProfiles = await loadSchoolRecipientProfiles(db, caller, allowed);
  const relatedRecipients = await relatedCoordinationRecipients(db, caller);
  const allowedParentIds = await scopedParentIds(db, caller, schoolYearId);
  const recipients = [...schoolProfiles, ...relatedRecipients];
  return [...new Map(recipients.map((profile) => [profile.id, profile])).values()]
    .filter((profile) => profile.id !== caller.uid && profile.active !== false && profile.status !== "inactive" && allowed.has(normalizedMessagingRole(profile.role))
      && (normalizedMessagingRole(profile.role) !== "parent" || allowedParentIds === null || allowedParentIds.has(profile.parentId)))
    .map((profile) => ({
      uid: profile.id,
      name: String(profile.displayName ?? profile.name ?? "Utilisateur").trim() || "Utilisateur",
      role: normalizedMessagingRole(profile.role),
      // 01/12/2026 : fonction de la Direction des études (lecture seule), pour écrire la vraie fonction à l'écran.
      ...(profile.role === "study_director" && typeof profile.studyFunction === "string" ? { studyFunction: profile.studyFunction } : {}),
    }))
    .sort((first, second) => first.name.localeCompare(second.name, "fr"));
}
