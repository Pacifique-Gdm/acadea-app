import { isStudentDocument, studentSearchFields } from "./studentSearch.js";

// Shared by the browser and the authoritative annual transition API. Keep this
// module Firebase-free so every business branch can be covered by unit tests.
export const CLASSES = [
  "Maternelle 1", "Maternelle 2", "Maternelle 3",
  "1ère Primaire", "2ème Primaire", "3ème Primaire", "4ème Primaire", "5ème Primaire", "6ème Primaire",
  "7ème CTEB", "8ème CTEB", "1ère Humanité", "2ème Humanité", "3ème Humanité", "4ème Humanité",
];

export const ANNUAL_TRANSITION_RESULTS = Object.freeze({
  PROMOTED: "PROMOTED",
  TERMINAL_EXIT: "TERMINAL_EXIT",
  SCHOOL_CYCLE_EXIT: "SCHOOL_CYCLE_EXIT",
  SKIPPED_INACTIVE: "SKIPPED_INACTIVE",
});

/** Motifs d'archivage posés par le passage d'année (lot 20). Partagés par le
 * serveur (écriture) et l'écran de la Secrétaire (résumé avant confirmation). */
export const ANNUAL_EXIT_KINDS = Object.freeze({
  FINALIST: "finalist",
  MISSING_CLASS: "missing-class",
  MISSING_OPTION: "missing-option",
  MISSING_CYCLE: "missing-cycle",
  /** 1.74.0 : 4ème Humanité en attente des résultats de l'Examen d'État (jamais un départ). */
  EXAM_PENDING: "exam-pending",
});

/** Motif de l'ancienne fiche pendant l'attente des résultats (1.74.0). */
export const EXAM_PENDING_REASON = "En attente des résultats de l'Examen d'État";

export function annualExitReason(kind, section) {
  if (kind === ANNUAL_EXIT_KINDS.EXAM_PENDING) return { exitReason: "Autre", exitReasonDetails: EXAM_PENDING_REASON };
  if (kind === ANNUAL_EXIT_KINDS.FINALIST) return { exitReason: "Fin de scolarité", exitReasonDetails: "Finaliste : fin du cycle secondaire" };
  if (kind === ANNUAL_EXIT_KINDS.MISSING_CYCLE) return { exitReason: "Autre", exitReasonDetails: `Fin de parcours dans l'école : cycle ${section} non organisé` };
  return { exitReason: "Autre", exitReasonDetails: "Fin de parcours dans l'école : classe suivante non organisée" };
}

export function normalizeAnnualClassName(value) {
  if (typeof value !== "string") return "";
  const normalized = value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().replace(/\s+/g, " ").toLowerCase();
  return normalized.replace(/\bcetb\b/g, "cteb").replace(/humanites/g, "humanite");
}

export function canonicalAnnualClassName(value) {
  const normalized = normalizeAnnualClassName(value);
  return CLASSES.find((item) => normalizeAnnualClassName(item) === normalized);
}

function schoolYearRange(year) {
  const named = String(year?.name ?? "").match(/^\s*(\d{4})\s*[-–/]\s*(\d{4})\s*$/);
  if (named && Number(named[2]) === Number(named[1]) + 1) return [Number(named[1]), Number(named[2])];
  const dated = String(year?.startsAt ?? "").match(/^(\d{4})-/);
  const ended = String(year?.endsAt ?? "").match(/^(\d{4})-/);
  return dated && ended && Number(ended[1]) === Number(dated[1]) + 1
    ? [Number(dated[1]), Number(ended[1])] : undefined;
}

export function isImmediatelyPreviousArchivedYear(sourceYear, activeYear) {
  if (sourceYear?.status !== "archived" || activeYear?.status !== "active" || sourceYear?.schoolId !== activeYear?.schoolId || sourceYear?.id === activeYear?.id) return false;
  const source = schoolYearRange(sourceYear), active = schoolYearRange(activeYear);
  return Boolean(source && active && source[1] === active[0]);
}

/** Recovers a canonical class name from deterministic class record ids.
 * Modern metadata remains authoritative; this only supports historical ids
 * generated from `schoolId__schoolYearId__class-name` and `base::option`. */
export function canonicalClassNameFromRecordId(value) {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const baseId = value.split("::")[0]?.trim();
  const slug = baseId?.split("__").at(-1)?.replace(/[-_]+/g, " ");
  return canonicalAnnualClassName(slug);
}

export function operationalClassOptionKey(item) {
  const explicit = typeof item?.classOptionKey === "string" ? item.classOptionKey.trim() : "";
  if (explicit) return explicit;
  // A deterministic `base::child` id may describe either a historical option
  // or a modern subclass. Explicit subclass metadata is authoritative and must
  // never be reinterpreted as an option by the legacy fallback.
  if (typeof item?.subClassLabel === "string" && item.subClassLabel.trim()) return undefined;
  const id = typeof item?.id === "string" ? item.id.trim() : "";
  return id.includes("::") ? id : undefined;
}

export function operationalBaseClassId(item) {
  const parent = typeof item?.parentClassId === "string" ? item.parentClassId.trim() : "";
  if (parent) return parent;
  return operationalClassOptionKey(item)?.split("::")[0]?.trim() || item?.id;
}

export function getClassSection(className) {
  const canonical = canonicalAnnualClassName(className) ?? className;
  if (canonical.includes("Maternelle")) return "Maternelle";
  if (canonical.includes("CTEB")) return "CTEB";
  if (/\b(scientifique|sciences)\b/i.test(canonical) || canonical.includes("Humanité")) return "Secondaire";
  // Options des Humanités écrites dans le nom de la classe (ex. « 4ème Commerciale », « 2ème Commerciale et Gestion »).
  if (/(commercia|gestion|p[ée]dagogi|litt[ée]raire|latin|technique|m[ée]canique|[ée]lectri|nutrition|agrono|v[ée]t[ée]rinaire|biochimie|math[ée]matique|physique)/i.test(canonical)) return "Secondaire";
  return "Primaire";
}

export function isEligibleForAnnualTransition(student) {
  const status = typeof student?.status === "string" ? student.status.toUpperCase() : "ACTIVE";
  return status === "ACTIVE" && !student?.deletedAt && !student?.archivedAt && student?.active !== false;
}

export function annualStudentTransition(student, targetClassAvailable = true) {
  if (!isEligibleForAnnualTransition(student)) return { result: ANNUAL_TRANSITION_RESULTS.SKIPPED_INACTIVE };
  const sourceClass = canonicalAnnualClassName(student?.className);
  if (!sourceClass) return { result: "INVALID_CLASS", sourceClassName: student?.className };
  const classIndex = CLASSES.indexOf(sourceClass);
  if (classIndex === CLASSES.length - 1) return { result: ANNUAL_TRANSITION_RESULTS.TERMINAL_EXIT, sourceClassName: sourceClass };
  const className = CLASSES[classIndex + 1];
  if (!targetClassAvailable) return { result: ANNUAL_TRANSITION_RESULTS.SCHOOL_CYCLE_EXIT, sourceClassName: sourceClass, className };
  const transition = sourceClass === CLASSES[2] ? "maternelle-primaire"
    : sourceClass === CLASSES[8] ? "primaire-cteb"
      : sourceClass === CLASSES[10] ? "cteb-humanites" : undefined;
  const optionPending = transition === "cteb-humanites";
  return {
    result: ANNUAL_TRANSITION_RESULTS.PROMOTED,
    sourceClassName: sourceClass,
    className,
    ...(!optionPending && student.option !== undefined ? { option: student.option } : {}),
    promoted: true,
    transition,
    optionPending,
  };
}

// Backward-compatible name used by existing UI helpers.
export function promoteStudentForNewYear(student) {
  const transition = annualStudentTransition(student, true);
  if (transition.result !== ANNUAL_TRANSITION_RESULTS.PROMOTED) {
    return { className: canonicalAnnualClassName(student?.className) ?? student?.className, option: student?.option, promoted: false, transition: undefined, optionPending: false, result: transition.result };
  }
  // Preserve the historical UI contract: entering Humanités exposes an
  // explicit empty option while the persistence layer continues to omit it.
  return { ...transition, option: transition.option };
}

/** Omit absent optional values, including nested ones, without changing null,
 * empty strings, Dates or Firestore Timestamp objects. Never enable the global
 * ignoreUndefinedProperties switch. */
export function studentForPersistence(value) {
  if (Array.isArray(value)) return value.filter((item) => item !== undefined).map(studentForPersistence);
  if (!value || typeof value !== "object" || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) return value;
  const sanitized = Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined).map(([key, item]) => [key, studentForPersistence(item)]));
  return isStudentDocument(sanitized) ? { ...sanitized, ...studentSearchFields(sanitized) } : sanitized;
}

export function studentImportKey(student) {
  const normalized = (value) => typeof value === "string" ? value.trim().toLowerCase() : "";
  return normalized(student.matricule) || [student.nom, student.postnom, student.prenom, student.birthDate].map(normalized).join("|");
}
