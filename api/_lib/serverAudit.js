import { randomUUID } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";

export const AUDIT_EVENT_TYPES = Object.freeze({
  SCHOOL_CREATED: "school.created", SCHOOL_UPDATED: "school.updated", SCHOOL_OPTION_RENAMED: "school.option.renamed", SCHOOL_SUSPENDED: "school.suspended", SCHOOL_REACTIVATED: "school.reactivated",
  USER_CREATED: "user.created", USER_UPDATED: "user.updated", USER_DELETED: "user.deleted", USER_DISABLED: "user.disabled", USER_REACTIVATED: "user.reactivated",
  PARENT_LINKED_TO_STUDENT: "parent.linked_to_student",
  PARENT_UNLINKED_FROM_STUDENT: "parent.unlinked_from_student",
  STUDENTS_IMPORTED: "students.imported_from_archive",
  STUDENT_TERMINAL_REENROLLED: "student.terminal_reenrolled",
  STUDENT_TERMINAL_COMPLETED: "student.terminal_completed",
  STUDENT_CREATED: "student.created", STUDENT_UPDATED: "student.updated", STUDENT_CLASS_CHANGED: "student.class_changed",
  FINANCE_PAYMENT_CREATED: "finance.payment.created", FINANCE_PAYMENT_UPDATED: "finance.payment.updated", FINANCE_PAYMENT_DELETED: "finance.payment.deleted",
  FINANCE_EXPENSE_CREATED: "finance.expense.created", FINANCE_EXPENSE_UPDATED: "finance.expense.updated", FINANCE_EXPENSE_DELETED: "finance.expense.deleted",
  FINANCE_CASH_INFLOW_CREATED: "finance.cash_inflow.created",
  FINANCE_FEE_TYPE_SAVED: "finance.fee_type.saved", FINANCE_FEE_TYPE_DELETED: "finance.fee_type.deleted",
  FINANCE_ALLOCATION_DRAFT_SAVED: "finance.allocation.draft_saved", FINANCE_ALLOCATION_VERSION_PREPARED: "finance.allocation.version_prepared",
  FINANCE_ALLOCATION_SOCIAL_PART_PUBLISHED: "finance.allocation.social_part_published",
});

const labels = Object.freeze({
  [AUDIT_EVENT_TYPES.SCHOOL_CREATED]: "Création école", [AUDIT_EVENT_TYPES.SCHOOL_UPDATED]: "Modification école", [AUDIT_EVENT_TYPES.SCHOOL_OPTION_RENAMED]: "Renommage option scolaire", [AUDIT_EVENT_TYPES.SCHOOL_SUSPENDED]: "Suspension école", [AUDIT_EVENT_TYPES.SCHOOL_REACTIVATED]: "Réactivation école",
  [AUDIT_EVENT_TYPES.USER_CREATED]: "Création utilisateur", [AUDIT_EVENT_TYPES.USER_UPDATED]: "Modification utilisateur", [AUDIT_EVENT_TYPES.USER_DELETED]: "Suppression utilisateur", [AUDIT_EVENT_TYPES.USER_DISABLED]: "Désactivation utilisateur", [AUDIT_EVENT_TYPES.USER_REACTIVATED]: "Réactivation utilisateur",
  [AUDIT_EVENT_TYPES.PARENT_LINKED_TO_STUDENT]: "Liaison parent élève",
  [AUDIT_EVENT_TYPES.PARENT_UNLINKED_FROM_STUDENT]: "Déliaison parent élève",
  [AUDIT_EVENT_TYPES.STUDENTS_IMPORTED]: "Import élèves année archivée",
  [AUDIT_EVENT_TYPES.STUDENT_TERMINAL_REENROLLED]: "Réinscription terminale élève",
  [AUDIT_EVENT_TYPES.STUDENT_TERMINAL_COMPLETED]: "Fin de scolarité terminale confirmée",
  [AUDIT_EVENT_TYPES.STUDENT_CREATED]: "Création élève", [AUDIT_EVENT_TYPES.STUDENT_UPDATED]: "Modification élève", [AUDIT_EVENT_TYPES.STUDENT_CLASS_CHANGED]: "Changement de classe (paiements rattachés)",
  [AUDIT_EVENT_TYPES.FINANCE_PAYMENT_CREATED]: "Création paiement", [AUDIT_EVENT_TYPES.FINANCE_PAYMENT_UPDATED]: "Correction paiement", [AUDIT_EVENT_TYPES.FINANCE_PAYMENT_DELETED]: "Suppression paiement",
  [AUDIT_EVENT_TYPES.FINANCE_EXPENSE_CREATED]: "Création dépense", [AUDIT_EVENT_TYPES.FINANCE_EXPENSE_UPDATED]: "Modification dépense", [AUDIT_EVENT_TYPES.FINANCE_EXPENSE_DELETED]: "Suppression dépense",
  [AUDIT_EVENT_TYPES.FINANCE_CASH_INFLOW_CREATED]: "Autre entrée de caisse enregistrée",
  [AUDIT_EVENT_TYPES.FINANCE_FEE_TYPE_SAVED]: "Type de frais enregistré", [AUDIT_EVENT_TYPES.FINANCE_FEE_TYPE_DELETED]: "Suppression type de frais",
  [AUDIT_EVENT_TYPES.FINANCE_ALLOCATION_DRAFT_SAVED]: "Brouillon de répartition enregistré", [AUDIT_EVENT_TYPES.FINANCE_ALLOCATION_VERSION_PREPARED]: "Version de répartition préparée",
  [AUDIT_EVENT_TYPES.FINANCE_ALLOCATION_SOCIAL_PART_PUBLISHED]: "Partie 2 de répartition (cas sociaux) publiée",
});

const forbiddenMetadataKeys = /password|token|secret|prompt|content|medical|attachment/i;
export function sanitizeAuditMetadata(metadata = {}) {
  return Object.fromEntries(Object.entries(metadata).filter(([key, value]) => !forbiddenMetadataKeys.test(key) && ["string", "number", "boolean"].includes(typeof value)).slice(0, 12));
}

export function buildServerAudit({ eventType, actor, schoolId, schoolYearId, resourceType, resourceId, metadata, id = randomUUID() }) {
  if (!Object.values(AUDIT_EVENT_TYPES).includes(eventType)) throw new Error(`Type d'audit serveur non autorisé: ${eventType}`);
  if (!actor?.uid || !actor?.role || !schoolId || !resourceType || !resourceId) throw new Error("Contexte d'audit serveur incomplet.");
  const action = labels[eventType];
  return { id, eventType, actorId: actor.uid, actorRole: actor.role, actorName: actor.name ?? actor.email ?? actor.uid, schoolId, ...(schoolYearId ? { schoolYearId } : {}), resourceType, resourceId, source: "server", metadata: sanitizeAuditMetadata(metadata), action, details: action, createdAt: FieldValue.serverTimestamp() };
}
