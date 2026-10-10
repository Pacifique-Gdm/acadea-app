// Artefact de rollback local : aucune nouvelle écriture de paie n'est autorisée.
// Les lectures et les réponses idempotentes des paiements antérieurs restent disponibles.
export const PAYROLL_WRITES_SUSPENDED = true;
