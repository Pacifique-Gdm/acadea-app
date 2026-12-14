import type { AppUser, AuditLog } from "../types";
import { FEE_ALLOCATION_AUDIT_LABELS, SERVER_AUDIT_LABELS } from "../../api/_lib/auditLabels.js";
import { ROLE_LABELS, roleLabel } from "./roleLabels";

// Historiques lisibles (demande de Pacifique du 7/12/2026) : jamais de code ni de numéro technique à l'écran.
// Affichage seulement : aucune ligne enregistrée n'est changée, et aucun filtre ne décide sur ces textes.

export const UNKNOWN_ACTIVITY = "Activité enregistrée";
const COORDINATOR_LABELS: Record<string, string> = {
  "update-coordination": "Coordination modifiée",
  "create-coordinator": "Coordinateur ajouté",
  "update-coordinator": "Coordinateur modifié",
  "suspend-coordinator": "Coordinateur suspendu",
  "reactivate-coordinator": "Coordinateur réactivé",
  "remove-coordinator": "Coordinateur supprimé",
};
const withPrefix = (prefix: string, labels: Readonly<Record<string, string>>) => Object.fromEntries(Object.entries(labels).map(([code, label]) => [`${prefix}${code}`, label]));

/** Tous les codes écrits un jour dans « action » ou « eventType », et leur phrase simple. */
export const AUDIT_CODE_LABELS: Readonly<Record<string, string>> = {
  ...SERVER_AUDIT_LABELS,
  ...withPrefix("fee-allocation.", FEE_ALLOCATION_AUDIT_LABELS),
  "fee-allocation.pause": "Répartition des frais mise en pause",
  ...COORDINATOR_LABELS,
  ...withPrefix("coordination.", COORDINATOR_LABELS),
  "coordination.created": "Création Coordination",
  "coordination.settings_updated": "Paramètres Coordination modifiés",
  "coordination.message.sent": "Message Coordination envoyé",
  "coordination.school.added": "École ajoutée à la Coordination",
  "coordination.school.removed": "École retirée de la Coordination",
  "coordination.personnel.transferred": "Mutation d’un personnel entre écoles",
  "coordination.allocation_template.published": "Modèle de répartition publié",
  "coordination.school-year.closed": "Années scolaires clôturées",
  "coordination.school-year.reactivated": "Années scolaires réactivées",
  "coordination.school-year.opened": "Nouvelle année scolaire ouverte",
  "subCoordination.created": "Création Sous-coordination",
  "subCoordination.archived": "Archivage Sous-coordination",
  "subCoordination.reactivated": "Réactivation Sous-coordination",
  "subCoordination.school.added": "École ajoutée à la Sous-coordination",
  "subCoordination.school.removed": "École retirée de la Sous-coordination",
  "subCoordination.school.transferred": "École transférée entre Sous-coordinations",
  "platform.message.sent": "Message Super administrateur envoyé",
  "section-admin.activate": "Utilisateur activé",
  "section-admin.deactivate": "Utilisateur désactivé",
  "section-admin.delete": "Utilisateur supprimé",
  "ai.enabled": "Assistant IA activé",
  "ai.disabled": "Assistant IA désactivé",
  "ai.limit.updated": "Limite de l'assistant IA modifiée",
  "ai.quota.reset": "Compteur de l'assistant IA remis à zéro",
  "discipline.sanction.created": "Sanction disciplinaire créée",
  "discipline.sanction.completed": "Sanction disciplinaire terminée",
  "secretary.correspondence.archived": "Courrier archivé",
  "secretary.correspondence.restored": "Courrier restauré",
  "secretary.correspondence.deleted": "Courrier supprimé",
  "secretary.report.archived": "Rapport archivé",
  "secretary.report.restored": "Rapport restauré",
  "secretary.report.deleted": "Rapport supprimé",
};
const TERMINAL_STATUS: Record<string, string> = { unconfigured: "non configuré", connected: "connecté", offline: "hors ligne", disabled: "désactivé" };
const trimmed = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** Un seul mot sans espace ni accent, commençant par une minuscule (« fee-allocation.activate ») ou EN_MAJUSCULES : un code, pas une phrase. */
export function isTechnicalCode(value: unknown) {
  return /^[a-z][A-Za-z0-9]*(?:[._:/-]+[A-Za-z0-9]+)*$|^[A-Z0-9]+(?:_[A-Z0-9]+)+$/.test(trimmed(value));
}
const codeLabel = (code: string) => (Object.keys(AUDIT_CODE_LABELS).includes(code) ? AUDIT_CODE_LABELS[code] : "");

/** Texte enregistré de la ligne, sans traduction : c'est lui, et jamais la phrase affichée, qui sert aux filtres. */
export function rawAuditAction(log: Partial<Pick<AuditLog, "action" | "eventType">>) {
  return trimmed(log.action) || trimmed(log.eventType) || UNKNOWN_ACTIVITY;
}

/** Phrase affichée pour une ligne d'historique, même si son action manque, n'est pas un texte ou est un code. */
export function auditActionLabel(log: Partial<Pick<AuditLog, "action" | "eventType">>) {
  const raw = rawAuditAction(log);
  if (isTechnicalCode(raw)) return codeLabel(raw) || codeLabel(trimmed(log.eventType)) || (raw.startsWith("fee-allocation.") ? "Répartition des frais" : UNKNOWN_ACTIVITY);
  return raw.replace(/^(Statut terminal biométrique .+): (unconfigured|connected|offline|disabled)$/, (_, start: string, status: string) => `${start} : ${TERMINAL_STATUS[status]}`);
}

const gradingSlotLabels: Record<string, string> = {
  period_1: "1ère Période", period_2: "2ème Période", semester_1_exam: "Examen 1er Semestre",
  period_3: "3ème Période", period_4: "4ème Période", semester_2_exam: "Examen 2ème Semestre",
};

/** Les lignes des cotes enregistrent le code de la période (« period_1 ») : on affiche son nom. */
const withGradingSlotNames = (details: string) => details.replace(/\b(?:period_[1-4]|semester_[12]_exam)\b/g, (code) => gradingSlotLabels[code] ?? code);

/** Texte libre de la ligne, sans code ni numéro technique. */
export function auditDetailsText(log: Partial<Pick<AuditLog, "action" | "details">>) {
  const details = trimmed(log.details);
  if (isTechnicalCode(details) && (details === trimmed(log.action) || codeLabel(details))) return "";
  // Le numéro de la sanction était écrit après le nom de l'élève.
  if (trimmed(log.action) === "Parent introuvable pour signalement disciplinaire") return details.replace(/\s+-\s+\S+$/, "");
  return withGradingSlotNames(log.details ?? "");
}

const isAccountNumber = (name: string, actorId: string) => name === actorId || /^(?=.*\d)[A-Za-z0-9]{20,}$/.test(name);

/** Nom de la personne : celui de la ligne, sinon celui de son compte s'il est connu, sinon son rôle. Jamais un numéro de compte. */
export function auditActorName(log: Partial<Pick<AuditLog, "actorId" | "actorName" | "actorRole">>, people: readonly Pick<AppUser, "id" | "name">[] = [], fallback = "Auteur inconnu") {
  const name = trimmed(log.actorName), actorId = trimmed(log.actorId);
  if (name && !isAccountNumber(name, actorId)) return name;
  return trimmed(people.find((person) => person.id === actorId)?.name) || roleLabel(log.actorRole, fallback);
}

/** Personnes nommées dans des lignes déjà lues : sert à nommer leurs autres lignes enregistrées sans nom, sans aucune nouvelle lecture. */
export function namedAuditActors(logs: readonly Partial<Pick<AuditLog, "actorId" | "actorName">>[]) {
  const generic = Object.values(ROLE_LABELS);
  return logs.flatMap((log) => {
    const id = trimmed(log.actorId), name = trimmed(log.actorName);
    return id && name && !isAccountNumber(name, id) && !generic.includes(name) ? [{ id, name }] : [];
  });
}

/** « 2026-12-07 » ou « 2026-12-07T10:00… » devient « 07/12/2026 » ; tout autre texte reste tel quel. */
export function historyDay(value: string | undefined | null) {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/.exec(value ?? "");
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value ?? "";
}
