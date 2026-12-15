// Phrases françaises des historiques, dans un seul endroit : écrites par le serveur et relues par les écrans
// (src/utils/auditLabels.ts) pour traduire les anciennes lignes où le code technique est dans « action ».

/** Répartition des frais (codes « fee-allocation.… »). */
export const FEE_ALLOCATION_AUDIT_LABELS = Object.freeze({ "publish-configuration": "Répartition des frais publiée", "prepare-opening": "Solde de départ proposé", "approve-opening": "Solde de départ approuvé",
  "validate-opening": "Solde de départ validé", "cancel-opening": "Solde de départ annulé", activate: "Répartition des frais activée",
  "activate-without-history": "Répartition des frais activée (aucune écriture)", resume: "Répartition des frais reprise" });

/** Événements écrits par buildServerAudit (serverAudit.js). */
export const SERVER_AUDIT_LABELS = Object.freeze({
  "school.created": "Création école",
  "school.updated": "Modification école",
  "school.option.renamed": "Renommage option scolaire",
  "school.suspended": "Suspension école",
  "school.reactivated": "Réactivation école",
  "user.created": "Création utilisateur",
  "user.updated": "Modification utilisateur",
  "user.deleted": "Suppression utilisateur",
  "user.disabled": "Désactivation utilisateur",
  "user.reactivated": "Réactivation utilisateur",
  "parent.linked_to_student": "Liaison parent élève",
  "parent.unlinked_from_student": "Déliaison parent élève",
  "students.imported_from_archive": "Import élèves année archivée",
  "student.terminal_reenrolled": "Réinscription terminale élève",
  "student.terminal_completed": "Fin de scolarité terminale confirmée",
  "student.created": "Création élève",
  "student.updated": "Modification élève",
  "student.class_changed": "Changement de classe (paiements rattachés)",
  "finance.payment.created": "Création paiement",
  "finance.payment.updated": "Correction paiement",
  "finance.payment.deleted": "Suppression paiement",
  "finance.expense.created": "Création dépense",
  "finance.expense.updated": "Modification dépense",
  "finance.expense.deleted": "Suppression dépense",
  "finance.cash_inflow.created": "Autre entrée de caisse enregistrée",
  "finance.fee_type.saved": "Type de frais enregistré",
  "finance.fee_type.deleted": "Suppression type de frais",
  "finance.allocation.draft_saved": "Brouillon de répartition enregistré",
  "finance.allocation.version_prepared": "Version de répartition préparée",
  "finance.allocation.social_part_published": "Partie 2 de répartition (cas sociaux) publiée",
  "pedagogy.class_visit.deleted": "Suppression fiche de visite",
  "pedagogy.orientation_note.deleted": "Suppression note de suivi",
});
