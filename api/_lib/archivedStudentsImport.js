import { createHash } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { buildServerAudit, AUDIT_EVENT_TYPES } from "./serverAudit.js";
import {
  ANNUAL_EXIT_KINDS,
  ANNUAL_TRANSITION_RESULTS,
  annualExitReason,
  annualStudentTransition,
  canonicalAnnualClassName,
  getClassSection,
  isImmediatelyPreviousArchivedYear,
  isEligibleForAnnualTransition,
  normalizeAnnualClassName,
  studentForPersistence,
  studentImportKey,
} from "../../src/utils/studentYearTransition.js";
import { confirmationMatches } from "./confirmationPhrase.js";
import { storedClassSection } from "../../src/utils/classSection.js";
import { knownNewClassSection, sectionsOfActiveClasses, UnknownClassSectionError } from "../../src/utils/studentSectionRequired.js";

export const ARCHIVED_IMPORT_CHUNK_SIZE = 80;
export const ARCHIVED_IMPORT_CONFIRMATION = "IMPORTER LES ÉLÈVES";
/** 1.74.0 : nouvelle phrase du « Passage d'année ». L'ancienne reste acceptée pour les téléphones pas encore à jour. */
export const YEAR_PASSAGE_CONFIRMATION = "CONFIRMER LE PASSAGE D'ANNÉE";
export const TERMINAL_REENROLLMENT_CONFIRMATION = "RÉINSCRIRE CET ÉLÈVE";
export const TERMINAL_COMPLETION_CONFIRMATION = "CONFIRMER LA FIN DE SCOLARITÉ";

const ANNUAL_COLLECTIONS = [
  "classes", "students", "studentMedicalRecords", "feeTypes", "teachers", "subjects", "rooms", "schedulePeriods",
  "teacherAvailabilities", "attendanceSettings", "pedagogicalAssignments", "classTitulars", "timetables", "timetableEntries",
];
const digest = (value) => createHash("sha256").update(value).digest("hex");
const fail = (statusCode, code, message) => { throw Object.assign(new Error(message), { statusCode, code }); };
const identifier = (value) => typeof value === "string" && value.length <= 200 && value.length > 0 && !value.includes("/");
const docs = (snapshot) => snapshot.docs.map((item) => ({ ...item.data(), id: item.id }));
const scoped = (db, collection, schoolId, yearId) => {
  const query = db.collection(collection).where("schoolId", "==", schoolId);
  return yearId ? query.where("schoolYearId", "==", yearId) : query;
};
const normalized = (value) => typeof value === "string"
  ? value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().replace(/\s+/g, " ").toLowerCase()
  : "";
const annualId = (collection, schoolId, yearId, sourceId) => `annual-${digest(`${collection}/${schoolId}/${yearId}/${sourceId}`)}`;
const withoutId = ({ id: _id, ...value }) => value;

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (!value || typeof value !== "object") return value;
  if (typeof value.toMillis === "function") return value.toMillis();
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stableValue(value[key])]));
}

function sourceSignature(rowsByCollection) {
  return digest(JSON.stringify(ANNUAL_COLLECTIONS.map((name) => [name, rowsByCollection[name].map((item) => [item.id, stableValue(withoutId(item))])])));
}

function assertChronology(sourceYear, targetYear) {
  const sourceEnd = Date.parse(sourceYear.endsAt ?? ""), targetStart = Date.parse(targetYear.startsAt ?? "");
  if (Number.isFinite(sourceEnd) && Number.isFinite(targetStart) && sourceEnd > targetStart) {
    fail(409, "failed-precondition", "L’année source doit précéder l’année scolaire active.");
  }
  const sourceName = String(sourceYear.name ?? "").match(/\d{4}/)?.[0];
  const targetName = String(targetYear.name ?? "").match(/\d{4}/)?.[0];
  if (!Number.isFinite(sourceEnd) && !Number.isFinite(targetStart) && sourceName && targetName && Number(sourceName) >= Number(targetName)) {
    fail(409, "failed-precondition", "L’année source doit précéder l’année scolaire active.");
  }
}

export function configuredSections(school, classes) {
  const values = [...(school.educationLevels ?? []), school.schoolType ?? ""].map(normalized);
  // 14/12/2026 (lot 1.74.9) : une classe active de section inconnue est refusée (avant : comptée « Primaire »).
  const sections = sectionsOfActiveClasses(classes);
  if (values.some((item) => item.includes("maternelle") || item === "mixte")) sections.add("Maternelle");
  if (values.some((item) => item.includes("primaire") || ["cteb", "cetb", "secondaire", "mixte"].includes(item))) sections.add("Primaire");
  if (values.some((item) => item.includes("cteb") || item.includes("cetb") || ["secondaire", "mixte"].includes(item))) sections.add("CTEB");
  if (values.some((item) => item.includes("secondaire") || item === "mixte")) sections.add("Secondaire");
  return sections;
}

function classKey(item, byId) {
  const parent = item.parentClassId ? byId.get(item.parentClassId) : undefined;
  return [normalizeAnnualClassName(parent?.name ?? item.name), normalized(item.option), normalized(item.subClassLabel), normalized(item.section)].join("|");
}

export function classMaps(sourceClasses, targetClasses, schoolId, yearId) {
  const sourceById = new Map(sourceClasses.map((item) => [item.id, item]));
  const targetById = new Map(targetClasses.map((item) => [item.id, item]));
  const targetByKey = new Map(targetClasses.map((item) => [classKey(item, targetById), item]));
  const ids = new Map();
  for (const source of sourceClasses) ids.set(source.id, targetByKey.get(classKey(source, sourceById))?.id ?? annualId("classes", schoolId, yearId, source.id));
  const payloads = sourceClasses.flatMap((source) => {
    const id = ids.get(source.id), existing = targetClasses.find((item) => item.id === id);
    if (existing) return [];
    const parentClassId = source.parentClassId ? ids.get(source.parentClassId) : undefined;
    let classOptionKey = source.classOptionKey;
    if (classOptionKey && source.parentClassId && parentClassId) classOptionKey = classOptionKey.replace(source.parentClassId, parentClassId);
    // 14/12/2026 : section gardée, sinon déduite avec certitude ; une classe active de section inconnue est refusée.
    const section = storedClassSection(source.section) ?? knownNewClassSection(source, { classes: sourceClasses });
    if (!section && source.active !== false) throw new UnknownClassSectionError(source.name);
    const payload = studentForPersistence({
      ...withoutId(source), ...(section ? { section } : {}), id, schoolId, schoolYearId: yearId,
      parentClassId, classOptionKey,
      annualImportSourceId: source.id, annualImportSourceSchoolYearId: source.schoolYearId,
    });
    return [{ collection: "classes", id, payload, source }];
  });
  const planned = [...targetClasses, ...payloads.map((item) => item.payload)];
  return { ids, payloads, planned };
}

function classOption(classOptionKey) {
  return classOptionKey?.split("::").at(-1)?.trim();
}

function resolveTargetClass(className, option, classes, school, sourceClasses) {
  const targetName = normalizeAnnualClassName(className);
  const parents = classes.filter((item) => item.active !== false && !item.parentClassId && normalizeAnnualClassName(item.name) === targetName);
  if (parents.length > 1) fail(409, "failed-precondition", `Plusieurs classes cibles correspondent à ${className}.`);
  if (!parents.length) {
    const section = getClassSection(className);
    if (configuredSections(school, sourceClasses).has(section)) {
      fail(409, "failed-precondition", `La classe structurée ${className} manque alors que ce cycle est configuré dans l’école.`);
    }
    return undefined;
  }
  const parent = parents[0];
  if (!option) return { classId: parent.id };
  const optionMatches = classes.filter((item) => item.active !== false && item.parentClassId === parent.id
    && normalized(item.option ?? classOption(item.classOptionKey)) === normalized(option));
  const optionKeys = [...new Set(optionMatches.map((item) => item.classOptionKey).filter(Boolean))];
  if (optionKeys.length > 1) fail(409, "failed-precondition", `Plusieurs options cibles correspondent à ${className} ${option}.`);
  const configuredOptions = Array.isArray(school.schoolOptions) ? school.schoolOptions.map(normalized).filter(Boolean) : [];
  if (!optionMatches.length && configuredOptions.length && !configuredOptions.includes(normalized(option))) {
    fail(409, "failed-precondition", `L’option ${option} n’existe plus dans la configuration de l’école.`);
  }
  return { classId: parent.id, ...(optionKeys[0] ? { classOptionKey: optionKeys[0] } : {}) };
}

function studentIdentityDocument(source, schoolId, yearId, transition, targetClass) {
  const permanent = {};
  for (const key of ["matricule", "nom", "postnom", "prenom", "sexe", "birthDate", "address", "phone", "photoUrl", "photoPath", "parentId", "biometric"]) {
    if (source[key] !== undefined) permanent[key] = source[key];
  }
  return studentForPersistence({
    ...permanent,
    id: annualId("students", schoolId, yearId, source.id), schoolId, schoolYearId: yearId, annee_scolaire_id: yearId,
    className: transition.className, section: getClassSection(transition.className), option: transition.option,
    ...targetClass, status: "ACTIVE", importedFromStudentId: source.id, importedFromSchoolYearId: source.schoolYearId,
    // Choix A : celui qui passe arrive dans la classe parent ; sa lettre de l'an dernier est seulement proposée.
    ...(!transition.repeated && source.subClassLabel ? { previousSubClassLabel: source.subClassLabel } : {}),
  });
}

export function importedStudentDocument(source, schoolId, yearId, classes, school = {}) {
  const initial = annualStudentTransition(source, true);
  if (initial.result !== ANNUAL_TRANSITION_RESULTS.PROMOTED) return undefined;
  const scopedClasses = classes.filter((item) => item.schoolId === schoolId && item.schoolYearId === yearId);
  const targetClass = resolveTargetClass(initial.className, initial.option, scopedClasses, school, scopedClasses);
  return studentIdentityDocument(source, schoolId, yearId, initial, targetClass ?? {});
}

function uniqueStudents(sources) {
  const unique = new Map();
  for (const source of sources) {
    const key = studentImportKey(source);
    if (!unique.has(key)) unique.set(key, source);
  }
  return [...unique.values()];
}

function semanticTargetMap(sourceRows, targetRows, key, collection, schoolId, yearId) {
  const targetBySource = new Map(targetRows.filter((item) => item.annualImportSourceId).map((item) => [item.annualImportSourceId, item]));
  const targetByKey = new Map(targetRows.map((item) => [key(item), item]));
  return new Map(sourceRows.map((source) => [source.id, targetBySource.get(source.id)?.id ?? targetByKey.get(key(source))?.id ?? annualId(collection, schoolId, yearId, source.id)]));
}

function remapOptionKey(value, classIds) {
  if (typeof value !== "string") return value;
  for (const [source, target] of classIds) if (value.startsWith(`${source}::`)) return `${target}${value.slice(source.length)}`;
  return value;
}

export function remapPeriodTargetPairs(targetPairs, classIds) {
  if (!Array.isArray(targetPairs)) return targetPairs;
  return targetPairs.map((pair) => {
    const separator = typeof pair === "string" ? pair.lastIndexOf("|") : -1;
    if (separator < 1) fail(409, "failed-precondition", "Portée d'une période source invalide.");
    const classId = pair.slice(0, separator), day = pair.slice(separator + 1);
    const mapped = classIds.get(classId);
    if (!mapped || !["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"].includes(day)) fail(409, "failed-precondition", "Classe ou jour d'une période source introuvable.");
    return `${mapped}|${day}`;
  }).sort();
}

/** Heures gardées d'une période (F3) : la copie d'un horaire publié garde les heures de l'original. */
export function remapPublishedHours(publishedHours, timetableIds) {
  return Object.fromEntries(Object.entries(publishedHours).filter(([scheduleId]) => timetableIds.has(scheduleId)).map(([scheduleId, hours]) => [timetableIds.get(scheduleId), hours]));
}

export function mappedAssignmentScope(item, classIds, alreadyMapped = false) {
  if (!item.courseScope) return {};
  const targetOptionIds = [...new Set((item.targetOptionIds ?? []).map((value) => alreadyMapped ? value : remapOptionKey(value, classIds)).filter(identifier))].sort();
  const studentGroupKey = `${item.courseScope}--${targetOptionIds.map(encodeURIComponent).join("--")}`;
  return { courseScope: item.courseScope, targetOptionIds, studentGroupKey };
}

function genericPayload(_collection, source, id, schoolId, yearId, changes = {}) {
  void _collection;
  return studentForPersistence({
    ...withoutId(source), ...changes, id, schoolId, schoolYearId: yearId,
    annualImportSourceId: source.id, annualImportSourceSchoolYearId: source.schoolYearId,
  });
}

export const examPendingId = (schoolId, schoolYearId, sourceStudentId) => annualId("examPendingStudents", schoolId, schoolYearId, sourceStudentId);

/** Document d'attente : identité, ancienne classe et option, lien vers l'ancienne fiche. Aucun champ de frais. */
function examPendingDocument(student, { id, schoolId, schoolYearId, jobId, actor, now }) {
  const identity = {};
  for (const key of ["matricule", "nom", "postnom", "prenom", "sexe", "birthDate", "parentId"]) if (student[key] !== undefined && student[key] !== null) identity[key] = student[key];
  return studentForPersistence({
    ...identity, id, schoolId, schoolYearId, sourceStudentId: student.id, sourceSchoolYearId: student.schoolYearId, jobId,
    className: canonicalAnnualClassName(student.className) ?? student.className, section: getClassSection(canonicalAnnualClassName(student.className) ?? student.className),
    ...(student.option ? { option: student.option } : {}), ...(student.subClassLabel ? { previousSubClassLabel: student.subClassLabel } : {}),
    status: "pending", createdBy: actor, createdAt: now,
  });
}

const EXIT_RESTORE_FIELDS = ["status", "deletedAt", "exitReason", "exitReasonDetails", "searchArchived"];
const DECISIONS = new Set(["open", "leave"]);

/** Vue « avant archivage » d'une fiche archivée par CE passage d'année (lot 20) :
 * l'empreinte source et le plan restent identiques après les archivages déjà
 * écrits, ce qui permet la reprise sans doublon. */
function beforeAnnualExit(student, jobId) {
  const exit = student.annualExit;
  if (!exit || exit.jobId !== jobId) return student;
  const { annualExit: _exit, ...restored } = student;
  void _exit;
  for (const key of EXIT_RESTORE_FIELDS) {
    const previous = exit.previous?.[key];
    if (previous === null || previous === undefined) delete restored[key]; else restored[key] = previous;
  }
  return restored;
}

function parseDecisions(value) {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "object" || Array.isArray(value)) fail(400, "invalid-argument", "Décisions de passage d'année invalides.");
  const entries = Object.entries(value);
  if (entries.length > 300 || entries.some(([key, decision]) => key.length > 300 || !DECISIONS.has(decision))) fail(400, "invalid-argument", "Décisions de passage d'année invalides.");
  return Object.fromEntries(entries.sort(([a], [b]) => a.localeCompare(b)));
}

/** 1.74.0 : redoublants. Ils restent dans la même classe, la même option et la même sous-classe. */
function parseRepeaters(value) {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value) || value.length > 5000 || !value.every(identifier)) fail(400, "invalid-argument", "Liste des redoublants invalide.");
  return [...new Set(value)].sort();
}

function parseRetained(value) {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value) || value.length > 5000 || !value.every(identifier)) fail(400, "invalid-argument", "Liste des élèves gardés invalide.");
  return [...new Set(value)].sort();
}

const studentSummary = (student) => ({
  id: student.id, matricule: student.matricule ?? "", className: student.className ?? "",
  name: [student.nom, student.postnom, student.prenom].filter(Boolean).join(" "),
});
const configuredOptionLabels = (school) => Array.isArray(school.schoolOptions) ? school.schoolOptions.filter((item) => typeof item === "string" && item.trim()) : [];
const classOptionOf = (item) => item.option ?? classOption(item.classOptionKey);

/** L'option était organisée dans l'ancienne année : l'élève y est rattaché par
 * une clé d'option, ou sa classe possède une sous-classe de cette option. */
function optionOrganised(student, option, sourceClassesById) {
  if (typeof student.classOptionKey === "string" && student.classOptionKey.includes("::")) return true;
  const own = sourceClassesById.get(student.classId);
  const baseId = own?.parentClassId ?? student.classId;
  if (!baseId) return false;
  for (const item of sourceClassesById.values()) {
    if (item.active !== false && item.parentClassId === baseId && normalized(classOptionOf(item)) === normalized(option)) return true;
  }
  return false;
}

/** Comme resolveTargetClass, mais une classe, une option ou un cycle absent
 * devient un groupe de décision au lieu d'un échec ou d'une montée silencieuse. */
function locateTargetClass(transition, student, classes, school, sections, sourceClassesById) {
  const { className, option } = transition;
  const targetName = normalizeAnnualClassName(className);
  const parents = classes.filter((item) => item.active !== false && !item.parentClassId && normalizeAnnualClassName(item.name) === targetName);
  if (parents.length > 1) fail(409, "failed-precondition", `Plusieurs classes cibles correspondent à ${className}.`);
  if (!parents.length) {
    return {
      missing: sections.has(getClassSection(className)) ? ANNUAL_EXIT_KINDS.MISSING_CLASS : ANNUAL_EXIT_KINDS.MISSING_CYCLE,
      organisedOption: Boolean(option) && optionOrganised(student, option, sourceClassesById),
    };
  }
  const parent = parents[0];
  if (!option) return { resolved: { classId: parent.id } };
  const optionMatches = classes.filter((item) => item.active !== false && item.parentClassId === parent.id && normalized(classOptionOf(item)) === normalized(option));
  const optionKeys = [...new Set(optionMatches.map((item) => item.classOptionKey).filter(Boolean))];
  if (optionKeys.length > 1) fail(409, "failed-precondition", `Plusieurs options cibles correspondent à ${className} ${option}.`);
  if (optionMatches.length) return { resolved: { classId: parent.id, ...(optionKeys[0] ? { classOptionKey: optionKeys[0] } : {}) } };
  if (optionOrganised(student, option, sourceClassesById)) return { missing: ANNUAL_EXIT_KINDS.MISSING_OPTION, organisedOption: true };
  const configuredOptions = configuredOptionLabels(school).map(normalized);
  if (configuredOptions.length && !configuredOptions.includes(normalized(option))) {
    fail(409, "failed-precondition", `L’option ${option} n’existe plus dans la configuration de l’école.`);
  }
  return { resolved: { classId: parent.id } };
}

function nextSubclassLabel(siblings) {
  const used = new Set(siblings.filter((item) => item.active !== false).map((item) => normalized(item.subClassLabel)));
  for (let code = 65; code <= 90; code++) if (!used.has(normalized(String.fromCharCode(code)))) return String.fromCharCode(code);
  fail(409, "failed-precondition", "Trop de sous-classes dans la classe cible.");
}

/** « Ouvrir la classe suivante » : crée la classe (et l'option si elle était
 * organisée) dans la nouvelle année, avec la même forme que les classes reprises. */
function openGroupClasses(group, targetClasses, context) {
  const { schoolId, schoolYearId, actor, now, school } = context;
  const created = [];
  const targetName = normalizeAnnualClassName(group.targetClassName);
  let parent = targetClasses.find((item) => item.active !== false && !item.parentClassId && normalizeAnnualClassName(item.name) === targetName);
  if (!parent) {
    const id = annualId("classes", schoolId, schoolYearId, `annual-open:${targetName}`);
    parent = { id, schoolId, schoolYearId, name: group.targetClassName, section: group.section, active: true, annualImportOpened: true, createdBy: actor, createdAt: now, updatedAt: now };
    created.push(parent);
    targetClasses.push(parent);
  }
  if (group.option && group.organisedOption) {
    const exists = targetClasses.some((item) => item.active !== false && item.parentClassId === parent.id && normalized(classOptionOf(item)) === normalized(group.option));
    if (!exists) {
      const label = configuredOptionLabels(school).find((item) => normalized(item) === normalized(group.option)) ?? group.option;
      const classOptionKey = `${parent.id}::${label}`;
      const subClassLabel = nextSubclassLabel(targetClasses.filter((item) => item.parentClassId === parent.id));
      const child = {
        id: annualId("classes", schoolId, schoolYearId, `annual-open:${parent.id}::${normalized(label)}`), schoolId, schoolYearId,
        name: `${parent.name} - ${label} - ${subClassLabel}`, parentClassId: parent.id, classOptionKey, subClassLabel, section: group.section,
        active: true, annualImportOpened: true, createdBy: actor, createdAt: now, updatedAt: now,
      };
      created.push(child);
      targetClasses.push(child);
    }
  }
  return created.map((payload) => ({ collection: "classes", id: payload.id, payload, source: payload, kind: "opened-class" }));
}

function planAnnualImport({ school, schoolId, schoolYearId, source, target, parents, parentUsers, jobId, decisions = {}, retained = new Set(), repeaters = new Set(), exitedIds = new Set(), examPendingTargets = new Set(), actor, now }) {
  const classPlan = classMaps(source.classes, target.classes, schoolId, schoolYearId);
  const targetClasses = classPlan.planned;
  const students = uniqueStudents(source.students);
  const sourceClassesById = new Map(source.classes.map((item) => [item.id, item]));
  const sections = configuredSections(school, source.classes);
  const studentIds = new Map(), studentWrites = [], studentLinkWrites = [], exitWrites = [], openedWrites = [], examPendingWrites = [];
  const groups = new Map(), finalists = [], departures = [], withoutOption = [], repeated = [], roster = [], examPending = [];
  // Étape 5 (1.74.0) : résumé par classe de l'année qui se termine (classe, option, lettre).
  const byClass = new Map(), outcomes = [];
  const bump = (student, field, extra = {}) => {
    // Étape 6 : sort de chaque élève, gardé pour la consultation en lecture seule.
    outcomes.push({ ...studentSummary(student), from: [canonicalAnnualClassName(student.className) ?? student.className, student.option, student.subClassLabel ? `- ${student.subClassLabel}` : ""].filter(Boolean).join(" "), outcome: field,
      ...(extra.target ? { to: extra.target } : field === "repeated" ? { to: [canonicalAnnualClassName(student.className) ?? student.className, student.option].filter(Boolean).join(" ") } : {}), ...(extra.reason ? { reason: extra.reason } : {}) });
    const label = [canonicalAnnualClassName(student.className) ?? student.className, student.option, student.subClassLabel ? `- ${student.subClassLabel}` : ""].filter(Boolean).join(" ");
    const row = byClass.get(label) ?? { label, className: canonicalAnnualClassName(student.className) ?? student.className, promoted: 0, repeated: 0, left: 0, pending: 0, kept: 0, targets: [], opened: false, withoutOption: false };
    row[field] += 1;
    if (extra.target && !row.targets.includes(extra.target)) row.targets.push(extra.target);
    if (extra.opened) row.opened = true;
    if (extra.withoutOption) row.withoutOption = true;
    byClass.set(label, row);
  };
  const counts = { promotedCount: 0, repeatedCount: 0, terminalExitCount: 0, examPendingCount: 0, schoolCycleExitCount: 0, skippedCount: 0, archivedCount: 0, retainedCount: 0, openedClassCount: 0 };

  const promote = (student, transition, resolved, opened = false) => {
    if (transition.repeated) { counts.repeatedCount += 1; repeated.push(studentSummary(student)); bump(student, "repeated"); }
    else {
      counts.promotedCount += 1;
      bump(student, "promoted", { target: [transition.className, transition.option].filter(Boolean).join(" "), opened, withoutOption: transition.transition === "cteb-humanites" });
    }
    if (transition.transition === "cteb-humanites") withoutOption.push(studentSummary(student));
    const matchingTargets = target.students.filter((item) => studentImportKey(item) === studentImportKey(student));
    if (matchingTargets.length > 1) fail(409, "failed-precondition", "Des doublons existent déjà dans l’année cible. Aucun élève n’a été écrasé.");
    const existing = matchingTargets[0];
    const proposed = studentIdentityDocument(student, schoolId, schoolYearId, transition, resolved);
    if (existing && student.parentId && existing.parentId !== student.parentId) fail(409, "failed-precondition", "Un lien parent existant diffère de l’archive. Vérification requise sans écrasement.");
    const targetStudent = existing ?? proposed;
    studentIds.set(student.id, targetStudent.id);
    if (!existing) studentWrites.push({ collection: "students", id: proposed.id, payload: proposed, source: student, kind: "student" });
    else if (student.parentId) {
      const parent = parents.get(student.parentId);
      if (!parent) fail(409, "failed-precondition", "Un parent source est absent ou appartient à une autre école.");
      const linkedUsers = parentUsers.filter((entry) => entry.parentId === parent.id);
      const parentUser = parent.userId ? parentUsers.find((entry) => entry.id === parent.userId) : linkedUsers[0];
      if (linkedUsers.length > 1 || (parent.userId && (!parentUser || parentUser.parentId !== parent.id))) fail(409, "failed-precondition", "Le compte du parent source est incohérent.");
      if (!(parent.studentIds ?? []).includes(targetStudent.id) || (parentUser && !(parentUser.studentIds ?? []).includes(targetStudent.id))) {
        studentLinkWrites.push({ collection: "studentLinks", id: `${student.id}:${targetStudent.id}`, source: student, targetStudentId: targetStudent.id, kind: "student-link" });
      }
    }
  };

  const depart = (student, kind, section, groupKey, alreadyDecided = false) => {
    if (retained.has(student.id) && !alreadyDecided) { counts.retainedCount += 1; bump(student, kind === ANNUAL_EXIT_KINDS.FINALIST ? "pending" : "kept"); return; }
    bump(student, "left", { reason: annualExitReason(kind, section).exitReasonDetails });
    const reason = annualExitReason(kind, section);
    departures.push({ ...studentSummary(student), kind, ...reason });
    counts.archivedCount += 1;
    if (kind !== ANNUAL_EXIT_KINDS.FINALIST || alreadyDecided) counts.schoolCycleExitCount += 1;
    if (exitedIds.has(student.id)) return;
    const previous = Object.fromEntries(EXIT_RESTORE_FIELDS.map((key) => [key, student[key] ?? null]));
    exitWrites.push({
      collection: "studentExits", id: student.id, source: student, kind: "student-exit",
      payload: {
        status: "TRANSFERRED", deletedAt: now, ...reason, searchArchived: true,
        annualExit: { jobId, kind, ...(groupKey ? { groupKey } : {}), sourceSchoolYearId: student.schoolYearId, targetSchoolYearId: schoolYearId, decidedBy: actor, decidedAt: now, previous },
      },
    });
  };

  /** Étape 3 (1.74.0) : 4ème Humanité en attente des résultats de l'Examen d'État.
   * Aucune fiche dans la nouvelle année (donc aucun frais, aucun effectif) : un document
   * examPendingStudents/{id} seulement. L'ancienne fiche passe en TRANSFERRED avec le motif
   * d'attente (payable par « Paiement anciens élèves ») et garde son état d'avant dans annualExit.previous.
   * Jamais compté comme départ : ni archivedCount, ni schoolCycleExitCount. */
  const holdForExam = (student) => {
    counts.examPendingCount += 1;
    bump(student, "pending");
    examPending.push(studentSummary(student));
    if (!exitedIds.has(student.id)) {
      const previous = Object.fromEntries(EXIT_RESTORE_FIELDS.map((key) => [key, student[key] ?? null]));
      exitWrites.push({
        collection: "studentExits", id: student.id, source: student, kind: "student-exit",
        payload: {
          status: "TRANSFERRED", deletedAt: now, ...annualExitReason(ANNUAL_EXIT_KINDS.EXAM_PENDING), searchArchived: true,
          annualExit: { jobId, kind: ANNUAL_EXIT_KINDS.EXAM_PENDING, sourceSchoolYearId: student.schoolYearId, targetSchoolYearId: schoolYearId, decidedBy: actor, decidedAt: now, previous },
        },
      });
    }
    const id = examPendingId(schoolId, schoolYearId, student.id);
    if (!examPendingTargets.has(id)) examPendingWrites.push({ collection: "examPendingStudents", id, source: student, kind: "exam-pending", payload: examPendingDocument(student, { id, schoolId, schoolYearId, jobId, actor, now }) });
  };

  for (const student of students) {
    if (!student.nom || !student.prenom || !student.className || studentImportKey(student) === "|||") fail(409, "failed-precondition", "Une fiche source ne possède pas l’identité ou la classe nécessaire à l’import.");
    const transition = annualStudentTransition(student, true);
    if (transition.result === "INVALID_CLASS") fail(409, "failed-precondition", `Classe source non reconnue pour ${student.matricule || student.id}.`);
    if (transition.result === ANNUAL_TRANSITION_RESULTS.SKIPPED_INACTIVE) { counts.skippedCount += 1; continue; }
    // Finaliste déjà décidé dans l'année archivée (fin de scolarité confirmée, ou déjà réinscrit) : ce choix l'emporte toujours.
    const terminalDecision = transition.result === ANNUAL_TRANSITION_RESULTS.TERMINAL_EXIT && ["completed", "reenrolled"].includes(student.terminalDecision?.type) ? student.terminalDecision.type : undefined;
    // Liste complète, classe par classe, pour l'étape « Redoublants » de l'écran.
    if (transition.result !== "INVALID_CLASS") roster.push({ ...studentSummary(student), ...(student.option ? { option: student.option } : {}), ...(student.subClassLabel ? { subClassLabel: student.subClassLabel } : {}), nextClassName: transition.className ?? null, terminal: transition.result === ANNUAL_TRANSITION_RESULTS.TERMINAL_EXIT, ...(terminalDecision ? { terminalDecision } : {}) });
    if (terminalDecision) {
      counts.terminalExitCount += 1;
      // Fin de scolarité déjà confirmée : il part, jamais « en attente » ni redoublant.
      if (terminalDecision === "completed") depart(student, ANNUAL_EXIT_KINDS.FINALIST, undefined, undefined, true);
      // Déjà réinscrit par le workflow terminal : il est dans la nouvelle année, rien à refaire ni à archiver.
      else counts.skippedCount += 1;
      continue;
    }
    if (repeaters.has(student.id)) {
      // Redoublant : même classe, même option, même sous-classe (copiée dans la nouvelle année).
      const sourceClassName = canonicalAnnualClassName(student.className);
      const repeat = { result: ANNUAL_TRANSITION_RESULTS.PROMOTED, sourceClassName, className: sourceClassName, ...(student.option !== undefined ? { option: student.option } : {}), repeated: true };
      const resolved = resolveTargetClass(sourceClassName, student.option, targetClasses, school, source.classes);
      if (!resolved) fail(409, "failed-precondition", `La classe ${sourceClassName} n’existe pas dans la nouvelle année pour le redoublant ${student.matricule || student.id}.`);
      const sourceSubclassId = student.subClassId ?? (sourceClassesById.get(student.classId)?.parentClassId ? student.classId : undefined);
      const sourceSubclass = sourceSubclassId ? sourceClassesById.get(sourceSubclassId) : undefined;
      const subClassId = sourceSubclass ? classPlan.ids.get(sourceSubclass.id) : undefined;
      promote(student, repeat, { ...resolved, ...(subClassId ? { subClassId, subClassLabel: sourceSubclass.subClassLabel } : {}) });
      continue;
    }
    if (transition.result === ANNUAL_TRANSITION_RESULTS.TERMINAL_EXIT) {
      counts.terminalExitCount += 1;
      finalists.push(studentSummary(student));
      // L'écran envoie les finalistes qui ne redoublent pas dans retainedStudentIds : ils sont mis en attente.
      if (retained.has(student.id)) holdForExam(student);
      else depart(student, ANNUAL_EXIT_KINDS.FINALIST);
      continue;
    }
    const located = locateTargetClass(transition, student, targetClasses, school, sections, sourceClassesById);
    if (located.resolved) { promote(student, transition, located.resolved); continue; }
    const key = `${transition.sourceClassName}::${normalized(transition.option ?? "")}`;
    const option = transition.option;
    const optionAllowed = !option || !configuredOptionLabels(school).length || configuredOptionLabels(school).map(normalized).includes(normalized(option));
    const group = groups.get(key) ?? {
      key, kind: located.missing, sourceClassName: transition.sourceClassName, ...(option ? { option } : {}),
      targetClassName: transition.className, section: getClassSection(transition.className),
      ...(located.missing === ANNUAL_EXIT_KINDS.MISSING_CYCLE ? { defaultDecision: "leave" } : {}),
      canOpen: optionAllowed, ...(optionAllowed ? {} : { openBlockedReason: `L’option ${option} n’existe plus dans la configuration de l’école.` }),
      organisedOption: false, members: [],
    };
    group.organisedOption ||= located.organisedOption;
    group.members.push({ student, transition });
    groups.set(key, group);
  }

  let decisionRequired = false;
  const context = { schoolId, schoolYearId, actor, now, school };
  for (const group of [...groups.values()].sort((a, b) => a.key.localeCompare(b.key))) {
    const decision = decisions[group.key];
    if (decision === "open") {
      if (!group.canOpen) fail(409, "failed-precondition", group.openBlockedReason);
      openedWrites.push(...openGroupClasses(group, targetClasses, context));
      for (const { student, transition } of group.members) {
        const located = locateTargetClass(transition, student, targetClasses, school, sections, sourceClassesById);
        if (!located.resolved) fail(409, "failed-precondition", `Impossible d’ouvrir ${group.targetClassName}.`);
        promote(student, transition, located.resolved, true);
      }
    } else if (decision === "leave" || group.kind === ANNUAL_EXIT_KINDS.MISSING_CYCLE) {
      for (const { student } of group.members) depart(student, group.kind, group.section, group.key);
    } else if (group.members.some(({ student }) => !retained.has(student.id))) {
      group.decisionRequired = true;
      decisionRequired = true;
    } else {
      counts.retainedCount += group.members.length;
      for (const { student } of group.members) bump(student, "kept");
    }
  }
  counts.openedClassCount = openedWrites.length;
  const decisionGroups = [...groups.values()].sort((a, b) => a.key.localeCompare(b.key)).map(({ members, organisedOption: _organised, ...group }) => {
    void _organised;
    return { ...group, ...(decisions[group.key] ? { decision: decisions[group.key] } : {}), decisionRequired: Boolean(group.decisionRequired), students: members.map(({ student }) => studentSummary(student)) };
  });
  const classSummary = [...byClass.values()].sort((a, b) => a.label.localeCompare(b.label, "fr", { numeric: true }));
  outcomes.sort((a, b) => a.from.localeCompare(b.from, "fr", { numeric: true }) || a.name.localeCompare(b.name, "fr"));
  const review = { groups: decisionGroups, finalists, examPending, departures, withoutOption, repeated, roster, classSummary, outcomes, decisionRequired, openedClasses: openedWrites.map((item) => item.payload.name) };

  const teacherIds = semanticTargetMap(source.teachers, target.teachers, (item) => normalized(item.userId || item.email || item.fullName), "teachers", schoolId, schoolYearId);
  const subjectIds = semanticTargetMap(source.subjects, target.subjects, (item) => `${normalized(item.name)}|${normalized(item.section)}`, "subjects", schoolId, schoolYearId);
  const roomIds = semanticTargetMap(source.rooms, target.rooms, (item) => normalized(item.name), "rooms", schoolId, schoolYearId);
  const periodIds = semanticTargetMap(source.schedulePeriods, target.schedulePeriods, (item) => [normalized(item.label), item.startTime, item.endTime, item.type, item.vacation, item.dayScope, item.targetPairs ? JSON.stringify([...item.targetPairs].sort()) : "legacy"].join("|"), "schedulePeriods", schoolId, schoolYearId);
  const timetableIds = semanticTargetMap(source.timetables, target.timetables, (item) => `${item.version}|${item.status}`, "timetables", schoolId, schoolYearId);

  const assignmentKey = (item, mapped = false) => [
    mapped ? item.teacherId : teacherIds.get(item.teacherId), mapped ? item.subjectId : subjectIds.get(item.subjectId), mapped ? item.classId : classPlan.ids.get(item.classId),
    mappedAssignmentScope(item, classPlan.ids, mapped).studentGroupKey ?? "legacy", item.active !== false,
  ].join("|");
  const targetAssignmentsBySource = new Map(target.pedagogicalAssignments.filter((item) => item.annualImportSourceId).map((item) => [item.annualImportSourceId, item]));
  const targetAssignmentsByKey = new Map(target.pedagogicalAssignments.map((item) => [assignmentKey(item, true), item]));
  const assignmentIds = new Map(source.pedagogicalAssignments.map((item) => {
    const existing = targetAssignmentsBySource.get(item.id) ?? targetAssignmentsByKey.get(assignmentKey(item));
    const mappedScope = mappedAssignmentScope(item, classPlan.ids);
    const id = existing?.id ?? (mappedScope.studentGroupKey
      ? [schoolId, schoolYearId, teacherIds.get(item.teacherId), subjectIds.get(item.subjectId), classPlan.ids.get(item.classId), mappedScope.studentGroupKey].join("__")
      : annualId("pedagogicalAssignments", schoolId, schoolYearId, item.id));
    return [item.id, id];
  }));

  if (source.subjects.some((item) => item.classIds?.some((classId) => !classPlan.ids.has(classId)))) fail(409, "failed-precondition", "Un cours source référence une classe annuelle absente.");
  if (source.teacherAvailabilities.some((item) => !teacherIds.has(item.teacherId))) fail(409, "failed-precondition", "Une disponibilité source référence un enseignant absent.");
  if (source.pedagogicalAssignments.some((item) => !teacherIds.has(item.teacherId) || !subjectIds.has(item.subjectId) || !classPlan.ids.has(item.classId) || (item.preferredRoomId && !roomIds.has(item.preferredRoomId)))) {
    fail(409, "failed-precondition", "Une affectation pédagogique source possède une référence annuelle incohérente.");
  }
  if (source.classTitulars.some((item) => !classPlan.ids.has(item.classId) || !teacherIds.has(item.teacherId) || (item.assignmentId && !assignmentIds.has(item.assignmentId)))) {
    fail(409, "failed-precondition", "Une titularité source possède une référence annuelle incohérente.");
  }
  if (source.timetableEntries.some((item) => !timetableIds.has(item.scheduleId) || !assignmentIds.has(item.assignmentId) || !teacherIds.has(item.teacherId)
    || !subjectIds.has(item.subjectId) || !classPlan.ids.has(item.classId) || !periodIds.has(item.periodId) || (item.roomId && !roomIds.has(item.roomId)))) {
    fail(409, "failed-precondition", "Un horaire source possède une référence annuelle incohérente.");
  }

  const plans = [{ name: "classes", writes: [...classPlan.payloads, ...openedWrites] }, { name: "students", writes: studentWrites }, { name: "studentLinks", writes: studentLinkWrites }, { name: "studentExits", writes: exitWrites }, { name: "examPendingStudents", writes: examPendingWrites }];
  const addPlan = (name, sourceRows, targetRows, ids, transform) => {
    const targetIds = new Set(targetRows.map((item) => item.id));
    plans.push({ name, writes: sourceRows.flatMap((item) => {
      const id = ids.get(item.id);
      return targetIds.has(id) ? [] : [{ collection: name, id, payload: transform(item, id), source: item }];
    }) });
  };

  const medicalIds = new Map(source.studentMedicalRecords.flatMap((item) => studentIds.has(item.studentId ?? item.id) ? [[item.id, studentIds.get(item.studentId ?? item.id)]] : []));
  addPlan("studentMedicalRecords", source.studentMedicalRecords.filter((item) => medicalIds.has(item.id)), target.studentMedicalRecords, medicalIds,
    (item, id) => genericPayload("studentMedicalRecords", item, id, schoolId, schoolYearId, { studentId: id }));

  const feeIds = semanticTargetMap(source.feeTypes, target.feeTypes, (item) => [normalized(item.name), Number(item.amount), normalizeAnnualClassName(item.className), normalized(remapOptionKey(item.classOptionKey, classPlan.ids))].join("|"), "feeTypes", schoolId, schoolYearId);
  addPlan("feeTypes", source.feeTypes, target.feeTypes, feeIds, (item, id) => genericPayload("feeTypes", item, id, schoolId, schoolYearId, { classOptionKey: remapOptionKey(item.classOptionKey, classPlan.ids) }));
  addPlan("teachers", source.teachers, target.teachers, teacherIds, (item, id) => genericPayload("teachers", item, id, schoolId, schoolYearId, { storageAssignmentIds: [] }));
  addPlan("subjects", source.subjects, target.subjects, subjectIds, (item, id) => genericPayload("subjects", item, id, schoolId, schoolYearId, { classIds: item.classIds?.map((classId) => classPlan.ids.get(classId)).filter(Boolean) }));
  addPlan("rooms", source.rooms, target.rooms, roomIds, (item, id) => genericPayload("rooms", item, id, schoolId, schoolYearId));
  addPlan("schedulePeriods", source.schedulePeriods, target.schedulePeriods, periodIds, (item, id) => genericPayload("schedulePeriods", item, id, schoolId, schoolYearId, {
    targetPairs: remapPeriodTargetPairs(item.targetPairs, classPlan.ids),
    // Heures gardées pour les horaires publiés : elles suivent la copie de ces horaires.
    ...(item.publishedHours ? { publishedHours: remapPublishedHours(item.publishedHours, timetableIds) } : {}),
  }));

  const availabilityIds = semanticTargetMap(source.teacherAvailabilities, target.teacherAvailabilities, (item) => [teacherIds.get(item.teacherId) ?? item.teacherId, item.dayOfWeek, item.status, item.startTime, item.endTime, item.active !== false].join("|"), "teacherAvailabilities", schoolId, schoolYearId);
  addPlan("teacherAvailabilities", source.teacherAvailabilities.filter((item) => teacherIds.has(item.teacherId)), target.teacherAvailabilities, availabilityIds,
    (item, id) => genericPayload("teacherAvailabilities", item, id, schoolId, schoolYearId, { teacherId: teacherIds.get(item.teacherId) }));

  const attendanceIds = semanticTargetMap(source.attendanceSettings, target.attendanceSettings, () => "settings", "attendanceSettings", schoolId, schoolYearId);
  addPlan("attendanceSettings", source.attendanceSettings, target.attendanceSettings, attendanceIds, (item, id) => {
    const remapRecord = (record) => record && Object.fromEntries(Object.entries(record).flatMap(([classId, value]) => classPlan.ids.has(classId) ? [[classPlan.ids.get(classId), value]] : []));
    return genericPayload("attendanceSettings", item, id, schoolId, schoolYearId, { classSchedule: remapRecord(item.classSchedule), classLateAfter: remapRecord(item.classLateAfter) });
  });

  const validAssignments = source.pedagogicalAssignments.filter((item) => teacherIds.has(item.teacherId) && subjectIds.has(item.subjectId) && classPlan.ids.has(item.classId));
  addPlan("pedagogicalAssignments", validAssignments, target.pedagogicalAssignments, assignmentIds, (item, id) => genericPayload("pedagogicalAssignments", item, id, schoolId, schoolYearId, {
    teacherId: teacherIds.get(item.teacherId), subjectId: subjectIds.get(item.subjectId), classId: classPlan.ids.get(item.classId),
    ...mappedAssignmentScope(item, classPlan.ids),
    preferredRoomId: item.preferredRoomId ? roomIds.get(item.preferredRoomId) : item.preferredRoomId,
    titularClassId: item.titularClassId ? classPlan.ids.get(item.titularClassId) : item.titularClassId,
  }));

  const titularIds = semanticTargetMap(source.classTitulars, target.classTitulars, (item) => classPlan.ids.get(item.classId) ?? item.classId, "classTitulars", schoolId, schoolYearId);
  addPlan("classTitulars", source.classTitulars.filter((item) => classPlan.ids.has(item.classId) && teacherIds.has(item.teacherId)), target.classTitulars, titularIds,
    (item, id) => genericPayload("classTitulars", item, id, schoolId, schoolYearId, { classId: classPlan.ids.get(item.classId), teacherId: teacherIds.get(item.teacherId), assignmentId: assignmentIds.get(item.assignmentId) }));

  addPlan("timetables", source.timetables, target.timetables, timetableIds, (item, id) => genericPayload("timetables", item, id, schoolId, schoolYearId));
  const entryIds = semanticTargetMap(source.timetableEntries, target.timetableEntries, (item) => [timetableIds.get(item.scheduleId) ?? item.scheduleId, assignmentIds.get(item.assignmentId) ?? item.assignmentId, item.dayOfWeek, periodIds.get(item.periodId) ?? item.periodId].join("|"), "timetableEntries", schoolId, schoolYearId);
  const validEntries = source.timetableEntries.filter((item) => timetableIds.has(item.scheduleId) && assignmentIds.has(item.assignmentId) && teacherIds.has(item.teacherId) && subjectIds.has(item.subjectId) && classPlan.ids.has(item.classId) && periodIds.has(item.periodId));
  addPlan("timetableEntries", validEntries, target.timetableEntries, entryIds, (item, id) => genericPayload("timetableEntries", item, id, schoolId, schoolYearId, {
    scheduleId: timetableIds.get(item.scheduleId), assignmentId: assignmentIds.get(item.assignmentId), teacherId: teacherIds.get(item.teacherId), subjectId: subjectIds.get(item.subjectId), classId: classPlan.ids.get(item.classId), periodId: periodIds.get(item.periodId), roomId: item.roomId ? roomIds.get(item.roomId) ?? null : null,
    ...mappedAssignmentScope(item, classPlan.ids),
  }));

  return { plans, studentIds, counts, targetClasses, review };
}

function importResult({ job, sourceCount, uniqueCount, plan, selected, sourceYearId, schoolYearId, complete }) {
  const pending = plan.plans.reduce((total, phase) => total + phase.writes.length, 0);
  const remaining = Math.max(0, pending - selected.length);
  const phase = plan.plans.find((item) => item.writes.length > selected.filter((write) => write.collection === item.name).length)?.name ?? "complete";
  const pendingStudentWrites = plan.plans.find((item) => item.name === "students").writes.length;
  const selectedStudentWrites = selected.filter((item) => item.collection === "students").length;
  const existingCount = plan.counts.promotedCount + plan.counts.repeatedCount - pendingStudentWrites;
  const previousCollections = job?.result?.importedCollections ?? {};
  return {
    status: complete ? "complete" : job ? "partial" : "ready", sourceCount, uniqueCount,
    importedCount: (job?.result?.importedCount ?? 0) + selectedStudentWrites, existingCount,
    remaining, complete, sourceYearId, schoolYearId, phase, ...plan.counts,
    importedCollections: Object.fromEntries(plan.plans.map((item) => [item.name,
      (previousCollections[item.name] ?? 0) + selected.filter((write) => write.collection === item.name).length,
    ])),
    // Total prévu (déjà repris + encore à reprendre) : l'écran l'affiche avant la confirmation.
    plannedCollections: Object.fromEntries(plan.plans.map((item) => [item.name, (previousCollections[item.name] ?? 0) + item.writes.length])),
  };
}

/** One request writes at most 80 primary annual documents. Parent reverse links,
 * the server-owned job and its unique audit are committed in the same transaction. */
/** Étape 4 (1.74.0) : le Secrétaire ET l'Administrateur de l'école font le passage ensemble. */
const YEAR_PASSAGE_ROLES = ["secretary", "school_admin"];
const YEAR_PASSAGE_STEPS = 4;
const historyEntry = (caller, user, action, step, at) => ({ uid: caller.uid, name: typeof user?.name === "string" ? user.name : "", role: caller.role, action, ...(Number.isInteger(step) ? { step } : {}), at });

/** Repère de la dernière étape enregistrée : l'écran renvoie celui qu'il a lu. Vide = aucun passage commencé. */
function passageRevision(job) {
  if (!job) return "";
  const last = Array.isArray(job.history) ? job.history.at(-1) : undefined;
  return last ? `${last.at}|${last.uid}` : "sans-trace";
}

/** Choix écrasés (1.75.0) : refus si une autre personne a enregistré après la lecture de l'écran. Rien n'est écrit.
 * Passent quand même : un écran d'avant cette version (repère absent) et le renvoi des MÊMES choix par la même
 * personne (double clic, réponse perdue), car rien n'est alors effacé. */
function assertPassageUpToDate(storedJob, caller, revision, sent) {
  if (revision === undefined || revision === null || revision === passageRevision(storedJob)) return;
  const last = Array.isArray(storedJob?.history) ? storedJob.history.at(-1) : undefined;
  const choices = (value) => JSON.stringify([Object.entries(value.decisions ?? {}).sort(([a], [b]) => a.localeCompare(b)), [...(value.repeaterStudentIds ?? [])].sort(), [...(value.retainedStudentIds ?? [])].sort()]);
  if (last?.uid === caller.uid && choices(storedJob) === choices(sent)) return;
  const name = typeof last?.name === "string" && last.name.trim() ? last.name.trim() : "Une autre personne";
  fail(409, "choices-changed", `${name} a modifié les choix. Fermez et rouvrez pour voir la dernière version.`);
}

/** Carte « Passage d'année » de l'Accueil : une seule écriture par passage, à la première étape enregistrée.
 * Faite APRÈS l'enregistrement, hors transaction : une panne ou une lenteur de cette note ne fait jamais échouer le passage. */
async function noteYearPassageStarted(yearRef, startedAt) {
  let timer;
  try {
    await Promise.race([yearRef.update({ yearPassageStartedAt: startedAt }), new Promise((resolve) => { timer = setTimeout(resolve, 3000); })]);
  } catch { /* la prochaine étape enregistrée refera la note */ }
  finally { clearTimeout(timer); }
}

export async function importArchivedStudents({ db, caller, body }) {
  const { schoolId, schoolYearId, sourceYearId } = body;
  const perform = body.mode === "import", save = body.mode === "save";
  if (body.mode !== undefined && !["inspect", "import", "save"].includes(body.mode)) fail(400, "invalid-argument", "Mode du passage d'année invalide.");
  if (save && (!Number.isInteger(body.step) || body.step < 0 || body.step >= YEAR_PASSAGE_STEPS)) fail(400, "invalid-argument", "Étape du passage d'année invalide.");
  if (body.revision !== undefined && body.revision !== null && (typeof body.revision !== "string" || body.revision.length > 400)) fail(400, "invalid-argument", "Repère du passage d'année invalide.");
  if (![schoolId, schoolYearId, sourceYearId].every(identifier) || schoolYearId === sourceYearId) fail(400, "invalid-argument", "École et années source/cible distinctes requises.");
  if (!YEAR_PASSAGE_ROLES.includes(caller.role) || caller.schoolId !== schoolId) fail(403, "permission-denied", "Passage d'année réservé au Secrétaire et à l'Administrateur de cette école.");
  if (perform && !confirmationMatches(body.confirmation, YEAR_PASSAGE_CONFIRMATION) && !confirmationMatches(body.confirmation, ARCHIVED_IMPORT_CONFIRMATION)) fail(400, "invalid-argument", `Veuillez saisir exactement ${YEAR_PASSAGE_CONFIRMATION}.`);
  const jobId = digest(`${schoolId}/${schoolYearId}`), jobRef = db.doc(`archivedStudentImports/${jobId}`), yearRef = db.doc(`schoolYears/${schoolYearId}`);

  let startedAt;
  const response = await db.runTransaction(async (transaction) => {
    startedAt = undefined;
    const contextReads = await Promise.all([
      transaction.get(db.doc(`users/${caller.uid}`)), transaction.get(db.doc(`schools/${schoolId}`)), transaction.get(db.doc(`schoolYears/${sourceYearId}`)), transaction.get(yearRef), transaction.get(jobRef),
    ]);
    const [userSnap, schoolSnap, sourceSnap, yearSnap, jobSnap] = contextReads;
    const user = userSnap.data(), school = schoolSnap.data(), sourceYear = sourceSnap.data(), year = yearSnap.data(), storedJob = jobSnap.data();
    // Un brouillon (« en cours », avant la confirmation) ne verrouille rien : il propose seulement les choix enregistrés.
    const draft = storedJob?.status === "draft" ? storedJob : undefined, job = draft ? undefined : storedJob;
    if (!userSnap.exists || user.role !== caller.role || !YEAR_PASSAGE_ROLES.includes(user.role) || user.schoolId !== schoolId || user.status !== "active" || user.active === false || user.archivedAt) fail(403, "permission-denied", "Compte Secrétaire ou Administrateur actif requis.");
    if (!schoolSnap.exists || school.status !== "active") fail(403, "permission-denied", "École inactive ou inaccessible.");
    if (!sourceSnap.exists || !yearSnap.exists || sourceYear.schoolId !== schoolId || year.schoolId !== schoolId) fail(403, "permission-denied", "Les deux années doivent appartenir à cette école.");
    if (sourceYear.status !== "archived" || year.status !== "active" || school.activeSchoolYearId !== schoolYearId) fail(409, "failed-precondition", "Import autorisé uniquement depuis une archive vers l’année active de l’école.");
    assertChronology(sourceYear, year);
    if (storedJob && (storedJob.schoolId !== schoolId || storedJob.sourceYearId !== sourceYearId || storedJob.schoolYearId !== schoolYearId)) fail(409, "failed-precondition", "Une autre année source est déjà associée à cette année cible.");
    if (!job && year.studentsImportedFromYearId && year.studentsImportedFromYearId !== sourceYearId) fail(409, "failed-precondition", "Les données de l’année source précédente ont déjà été importées vers cette année cible.");
    const trace = { ...(storedJob?.startedBy ? { startedBy: storedJob.startedBy } : {}), ...(storedJob?.completedBy ? { completedBy: storedJob.completedBy } : {}), history: Array.isArray(storedJob?.history) ? storedJob.history : [] };
    if (save && job) fail(409, "failed-precondition", "Le passage d’année a déjà été confirmé : les choix ne peuvent plus être modifiés.");
    if (job?.status === "complete") return { ...job.result, ...trace, status: "complete", complete: true, remaining: 0 };
    if (save) {
      const at = new Date().toISOString(), entry = historyEntry(caller, user, "saved", body.step, at);
      const savedDecisions = parseDecisions(body.decisions) ?? draft?.decisions ?? {};
      const savedRepeaters = parseRepeaters(body.repeaterStudentIds) ?? draft?.repeaterStudentIds ?? [];
      const savedRetained = parseRetained(body.retainedStudentIds) ?? draft?.retainedStudentIds ?? [];
      if (savedRepeaters.some((id) => savedRetained.includes(id))) fail(400, "invalid-argument", "Un élève ne peut pas être à la fois redoublant et en attente.");
      assertPassageUpToDate(draft, caller, body.revision, { decisions: savedDecisions, repeaterStudentIds: savedRepeaters, retainedStudentIds: savedRetained });
      const startedBy = draft?.startedBy ?? entry;
      const history = [...trace.history, entry].slice(-200);
      if (!year.yearPassageStartedAt) startedAt = startedBy.at;
      transaction.set(jobRef, { version: 2, schoolId, sourceYearId, schoolYearId, status: "draft", step: body.step, decisions: savedDecisions, repeaterStudentIds: savedRepeaters, retainedStudentIds: savedRetained, startedBy, history, updatedAt: FieldValue.serverTimestamp() });
      return { status: "draft", saved: true, step: body.step, startedBy, history, revision: passageRevision({ history }), decisions: savedDecisions, repeaterStudentIds: savedRepeaters, retainedStudentIds: savedRetained };
    }

    const snapshots = await Promise.all(ANNUAL_COLLECTIONS.flatMap((name) => [
      transaction.get(scoped(db, name, schoolId, sourceYearId)), transaction.get(scoped(db, name, schoolId, schoolYearId)),
    ]));
    const source = {}, target = {};
    ANNUAL_COLLECTIONS.forEach((name, index) => { source[name] = docs(snapshots[index * 2]).sort((a, b) => a.id.localeCompare(b.id)); target[name] = docs(snapshots[index * 2 + 1]); });
    // Lot 20 : les fiches déjà archivées par CE passage d'année sont relues « avant
    // archivage » (empreinte et plan identiques) et ne sont jamais réécrites.
    const exitedIds = new Set(source.students.filter((item) => item.annualExit?.jobId === jobId).map((item) => item.id));
    source.students = source.students.map((item) => beforeAnnualExit(item, jobId));
    const bodyDecisions = parseDecisions(body.decisions), bodyRetained = parseRetained(body.retainedStudentIds), bodyRepeaters = parseRepeaters(body.repeaterStudentIds);
    const lockedDecisions = job?.decisions && typeof job.decisions === "object" ? job.decisions : undefined;
    const decisions = { ...(lockedDecisions ?? (bodyDecisions ? {} : draft?.decisions ?? {})) };
    for (const [key, value] of Object.entries(bodyDecisions ?? {})) {
      if (lockedDecisions?.[key] !== undefined && lockedDecisions[key] !== value) fail(409, "failed-precondition", "Le passage d’année a déjà commencé avec d’autres décisions. Elles ne peuvent plus être modifiées.");
      // Cycle suivant non organisé : sans décision enregistrée, les élèves quittent déjà l'école. Un écran en retard ne peut plus l'ouvrir.
      if (lockedDecisions && lockedDecisions[key] === undefined && value === "open") fail(409, "failed-precondition", "Le passage d’année a déjà commencé avec d’autres décisions. Elles ne peuvent plus être modifiées.");
      decisions[key] = value;
    }
    const lockedRetained = Array.isArray(job?.retainedStudentIds) ? [...job.retainedStudentIds].sort() : undefined;
    if (lockedRetained && bodyRetained && JSON.stringify(lockedRetained) !== JSON.stringify(bodyRetained)) fail(409, "failed-precondition", "Le passage d’année a déjà commencé avec d’autres décisions. Elles ne peuvent plus être modifiées.");
    const retainedStudentIds = lockedRetained ?? bodyRetained ?? (Array.isArray(draft?.retainedStudentIds) ? [...draft.retainedStudentIds].sort() : []);
    const lockedRepeaters = Array.isArray(job?.repeaterStudentIds) ? [...job.repeaterStudentIds].sort() : undefined;
    if (lockedRepeaters && bodyRepeaters && JSON.stringify(lockedRepeaters) !== JSON.stringify(bodyRepeaters)) fail(409, "failed-precondition", "Le passage d’année a déjà commencé avec d’autres redoublants. Ils ne peuvent plus être modifiés.");
    const repeaterStudentIds = lockedRepeaters ?? bodyRepeaters ?? (Array.isArray(draft?.repeaterStudentIds) ? [...draft.repeaterStudentIds].sort() : []);
    if (repeaterStudentIds.some((id) => retainedStudentIds.includes(id))) fail(400, "invalid-argument", "Un élève ne peut pas être à la fois redoublant et en attente.");
    // Confirmation : mêmes choix que la dernière étape lue. Un passage déjà commencé est verrouillé plus haut : sa reprise n'est pas concernée.
    if (perform && !job) assertPassageUpToDate(draft, caller, body.revision, { decisions, repeaterStudentIds, retainedStudentIds });
    if (!source.students.length) {
      if (perform) fail(409, "failed-precondition", "Aucun élève dans l’année source archivée.");
      return { status: "empty", revision: passageRevision(storedJob), sourceCount: 0, uniqueCount: 0, remaining: 0, importedCount: 0, existingCount: 0, complete: false, sourceYearId, schoolYearId, promotedCount: 0, terminalExitCount: 0, schoolCycleExitCount: 0, skippedCount: 0 };
    }
    const signature = sourceSignature(source);
    if (job && job.signature !== signature) fail(409, "failed-precondition", "Les données source ont changé depuis le début de l’import. Une vérification administrative est nécessaire.");
    const [parentRows, parentUserRows, examPendingRows] = await Promise.all([
      transaction.get(scoped(db, "parents", schoolId)), transaction.get(scoped(db, "users", schoolId).where("role", "==", "parent")),
      transaction.get(scoped(db, "examPendingStudents", schoolId, schoolYearId)),
    ]);
    const examPendingTargets = new Set(examPendingRows.docs.map((item) => item.id));
    const parents = new Map(docs(parentRows).map((item) => [item.id, item])), parentUsers = docs(parentUserRows);
    const now = new Date().toISOString();
    const plan = planAnnualImport({ school, schoolId, schoolYearId, source, target, parents, parentUsers, jobId, decisions, retained: new Set(retainedStudentIds), repeaters: new Set(repeaterStudentIds), exitedIds, examPendingTargets, actor: caller.uid, now });
    const review = { ...plan.review, decisions, retainedStudentIds, repeaterStudentIds, decisionsLocked: Boolean(job), revision: passageRevision(storedJob), ...trace, ...(draft ? { draft: { step: draft.step ?? 0 } } : {}) };
    if (perform && plan.review.decisionRequired) {
      const pending = plan.review.groups.filter((group) => group.decisionRequired).map((group) => `${group.sourceClassName}${group.option ? ` (${group.option})` : ""} → ${group.targetClassName}`);
      fail(409, "failed-precondition", `Décision requise pour : ${pending.join(", ")}. Choisissez « Ouvrir la classe suivante » ou « Les élèves quittent l’école ».`);
    }
    const selected = [];
    for (const phase of plan.plans) {
      const capacity = ARCHIVED_IMPORT_CHUNK_SIZE - selected.length;
      if (capacity <= 0) break;
      const phaseSelection = phase.writes.slice(0, capacity);
      selected.push(...phaseSelection);
      if (phase.writes.length > capacity || selected.length >= ARCHIVED_IMPORT_CHUNK_SIZE) break;
    }
    const complete = perform && plan.plans.reduce((total, phase) => total + phase.writes.length, 0) === selected.length;
    const result = importResult({ job, sourceCount: source.students.length, uniqueCount: uniqueStudents(source.students).length, plan, selected: perform ? selected : [], sourceYearId, schoolYearId, complete });
    if (!perform) return { ...result, ...review, complete: false, status: job ? "partial" : year.studentsImportedFromArchivedYear ? "legacy-incomplete" : "ready" };

    const parentLinks = new Map(), userLinks = new Map();
    const grantsByTeacher = new Map();
    for (const item of selected) {
      if (item.collection !== "pedagogicalAssignments" || item.payload.active !== true) continue;
      const ids = grantsByTeacher.get(item.payload.teacherId) ?? [];
      ids.push(item.id);
      grantsByTeacher.set(item.payload.teacherId, ids);
    }
    const newlyCreatedTeachers = new Set(selected.filter((item) => item.collection === "teachers").map((item) => item.id));
    const teacherProfilesById = new Map([...target.teachers, ...selected.filter((item) => item.collection === "teachers").map((item) => ({ ...item.payload, id: item.id }))].map((item) => [item.id, item]));
    const storageKeysByUser = new Map();
    for (const item of selected) {
      if (item.collection !== "pedagogicalAssignments" || item.payload.active !== true) continue;
      const teacherProfile = teacherProfilesById.get(item.payload.teacherId);
      if (!teacherProfile?.userId || teacherProfile.schoolId !== schoolId || teacherProfile.schoolYearId !== schoolYearId) continue;
      const keys = storageKeysByUser.get(teacherProfile.userId) ?? [];
      keys.push([schoolId, schoolYearId, item.payload.teacherId, item.id].join("/"));
      storageKeysByUser.set(teacherProfile.userId, keys);
    }
    const storageUsers = new Map();
    for (const userId of storageKeysByUser.keys()) {
      const snapshot = await transaction.get(db.doc(`users/${userId}`));
      if (snapshot.exists && snapshot.data()?.role === "teacher" && snapshot.data()?.schoolId === schoolId && snapshot.data()?.status === "active" && snapshot.data()?.active === true) {
        if (snapshot.data()?.storageAssignmentKeys !== undefined && !Array.isArray(snapshot.data().storageAssignmentKeys)) fail(409, "failed-precondition", "Droits Storage de l'enseignant incohérents.");
        storageUsers.set(userId, snapshot);
      }
    }
    for (const item of selected) {
      if (item.kind === "student-exit") { transaction.update(db.doc(`students/${item.id}`), item.payload); continue; }
      if (item.kind !== "student-link") transaction.create(db.doc(`${item.collection}/${item.id}`), item.collection === "teachers"
        ? { ...item.payload, storageAssignmentIds: grantsByTeacher.get(item.id) ?? [] }
        : item.payload);
      if (!['student', 'student-link'].includes(item.kind) || !item.source.parentId) continue;
      const parent = parents.get(item.source.parentId);
      if (!parent) fail(409, "failed-precondition", "Un parent source est absent ou appartient à une autre école.");
      const linkedUsers = parentUsers.filter((entry) => entry.parentId === parent.id);
      const parentUser = parent.userId ? parentUsers.find((entry) => entry.id === parent.userId) : linkedUsers[0];
      if (linkedUsers.length > 1 || (parent.userId && (!parentUser || parentUser.parentId !== parent.id))) fail(409, "failed-precondition", "Le compte du parent source est incohérent.");
      const targetStudentId = item.kind === "student-link" ? item.targetStudentId : item.id;
      parentLinks.set(parent.id, [...(parentLinks.get(parent.id) ?? []), targetStudentId]);
      if (parentUser) userLinks.set(parentUser.id, [...(userLinks.get(parentUser.id) ?? []), targetStudentId]);
    }
    for (const [teacherId, ids] of grantsByTeacher) {
      if (!newlyCreatedTeachers.has(teacherId)) transaction.update(db.doc(`teachers/${teacherId}`), { storageAssignmentIds: FieldValue.arrayUnion(...ids) });
    }
    for (const [userId, snapshot] of storageUsers) transaction.update(snapshot.ref, { storageAssignmentKeys: FieldValue.arrayUnion(...storageKeysByUser.get(userId)) });
    for (const [id, ids] of parentLinks) transaction.update(db.doc(`parents/${id}`), { studentIds: FieldValue.arrayUnion(...ids) });
    for (const [id, ids] of userLinks) transaction.update(db.doc(`users/${id}`), { studentIds: FieldValue.arrayUnion(...ids) });
    const processedItems = (job?.processedItems ?? 0) + selected.length;
    // Trace : la première demande de confirmation est notée une fois ; la fin du passage nomme qui l'a confirmé.
    const confirmEntry = job?.history?.findLast?.((item) => item.action === "confirmed") ?? historyEntry(caller, user, "confirmed", undefined, new Date().toISOString());
    const jobDocument = { version: 2, schoolId, sourceYearId, schoolYearId, signature, decisions, retainedStudentIds, repeaterStudentIds, status: complete ? "complete" : "in_progress", phase: result.phase, processedItems, result: { ...result, complete, status: complete ? "complete" : "partial" }, createdBy: job?.createdBy ?? caller.uid,
      startedBy: trace.startedBy ?? confirmEntry, history: job ? trace.history : [...trace.history, confirmEntry].slice(-200), ...(complete ? { completedBy: confirmEntry, classSummary: plan.review.classSummary, outcomes: plan.review.outcomes } : {}), updatedAt: FieldValue.serverTimestamp() };
    transaction.set(jobRef, jobDocument);
    if (complete) {
      transaction.update(yearRef, { studentsImportedFromArchivedYear: true, studentsImportedFromYearId: sourceYearId, studentsImportedAt: new Date().toISOString(), annualImportStatus: "COMPLETED", annualImportJobId: jobId });
      const auditRef = db.doc(`auditLogs/archived-import-${jobId}`);
      transaction.set(auditRef, buildServerAudit({ id: auditRef.id, eventType: AUDIT_EVENT_TYPES.STUDENTS_IMPORTED, actor: caller, schoolId, schoolYearId, resourceType: "schoolYear", resourceId: schoolYearId, metadata: { sourceYearId, ...plan.counts, importedItems: processedItems, importedCollections: result.importedCollections, decisions, retainedStudentIds } }));
    } else if (year.studentsImportedFromArchivedYear) transaction.update(yearRef, { studentsImportedFromArchivedYear: false, annualImportStatus: "IN_PROGRESS" });
    return { ...result, ...review, ...(complete ? { completedBy: confirmEntry } : {}), startedBy: trace.startedBy ?? confirmEntry, decisionsLocked: true, complete, status: complete ? "complete" : "partial" };
  });
  if (startedAt) await noteYearPassageStarted(yearRef, startedAt);
  return response;
}

/** Étape 6 (1.74.0) : consultation en LECTURE SEULE des passages d'année de l'école.
 * Administrateur et Secrétaire actifs de l'école ; rien n'est écrit. */
export async function consultYearPassages({ db, caller, body }) {
  const schoolId = body?.schoolId;
  if (!identifier(schoolId)) fail(400, "invalid-argument", "École requise.");
  if (!YEAR_PASSAGE_ROLES.includes(caller.role) || caller.schoolId !== schoolId) fail(403, "permission-denied", "Consultation réservée au Secrétaire et à l'Administrateur de cette école.");
  const userSnap = await db.doc(`users/${caller.uid}`).get();
  const user = userSnap.data();
  if (!userSnap.exists || user.role !== caller.role || user.schoolId !== schoolId || user.status !== "active" || user.active === false || user.archivedAt) fail(403, "permission-denied", "Compte Secrétaire ou Administrateur actif requis.");
  const snapshot = await db.collection("archivedStudentImports").where("schoolId", "==", schoolId).get();
  const passages = snapshot.docs.map((document) => document.data()).filter((job) => job.schoolId === schoolId).map((job) => ({
    sourceYearId: job.sourceYearId, schoolYearId: job.schoolYearId, status: job.status,
    ...(job.startedBy ? { startedBy: job.startedBy } : {}), ...(job.completedBy ? { completedBy: job.completedBy } : {}),
    history: Array.isArray(job.history) ? job.history : [],
    classSummary: Array.isArray(job.classSummary) ? job.classSummary : [],
    outcomes: Array.isArray(job.outcomes) ? job.outcomes : [],
    counts: Object.fromEntries(["promotedCount", "repeatedCount", "archivedCount", "retainedCount", "examPendingCount", "openedClassCount"].map((key) => [key, Number(job.result?.[key] ?? 0)])),
  }));
  return { passages };
}

function adminRole(role) {
  return role === "school_admin" || role === "admin";
}

export async function reenrollTerminalStudent({ db, caller, body }) {
  const { schoolId, sourceStudentId } = body;
  const mode = body.mode;
  if (!["inspect", "reenroll", "complete"].includes(mode)) fail(400, "invalid-argument", "Décision terminale invalide.");
  const perform = mode !== "inspect";
  if (![schoolId, sourceStudentId].every(identifier)) fail(400, "invalid-argument", "École et élève source requis.");
  if ((!adminRole(caller.role) && caller.role !== "secretary") || caller.schoolId !== schoolId) fail(403, "permission-denied", "Réinscription réservée à l’Administrateur ou au Secrétaire de cette école.");
  const expectedConfirmation = mode === "complete" ? TERMINAL_COMPLETION_CONFIRMATION : TERMINAL_REENROLLMENT_CONFIRMATION;
  if (perform && (!confirmationMatches(body.confirmation, expectedConfirmation) || body.examResultConfirmed !== true)) fail(400, "invalid-argument", "La décision officielle doit être confirmée explicitement.");
  return db.runTransaction(async (transaction) => {
    const userRef = db.doc(`users/${caller.uid}`), schoolRef = db.doc(`schools/${schoolId}`), sourceRef = db.doc(`students/${sourceStudentId}`);
    const [userSnap, schoolSnap, sourceSnap] = await Promise.all([transaction.get(userRef), transaction.get(schoolRef), transaction.get(sourceRef)]);
    const user = userSnap.data(), school = schoolSnap.data(), source = sourceSnap.exists ? { ...sourceSnap.data(), id: sourceStudentId } : undefined;
    if (!userSnap.exists || ((!adminRole(user.role) && user.role !== "secretary")) || user.schoolId !== schoolId || user.status !== "active" || user.active === false || user.archivedAt) fail(403, "permission-denied", "Compte Administrateur ou Secrétaire actif requis.");
    if (!schoolSnap.exists || school.status !== "active" || !identifier(school.activeSchoolYearId)) fail(409, "failed-precondition", "Aucune année scolaire active n’est disponible.");
    if (!sourceSnap.exists || source.schoolId !== schoolId) fail(403, "permission-denied", "Élève historique inaccessible.");
    if (canonicalAnnualClassName(source.className) !== "4ème Humanité") fail(409, "failed-precondition", "Seuls les élèves de 4ème Humanité peuvent être réinscrits par ce workflow.");
    if (!isEligibleForAnnualTransition(source)) fail(409, "failed-precondition", "Le statut de cet élève interdit sa réinscription.");
    const targetYearId = school.activeSchoolYearId;
    if (source.schoolYearId === targetYearId) fail(409, "failed-precondition", "La fiche source doit appartenir à une année archivée.");
    const [sourceYearSnap, targetYearSnap, classesSnap, targetsSnap, parentSnap, parentUsersSnap, medicalSnap] = await Promise.all([
      transaction.get(db.doc(`schoolYears/${source.schoolYearId}`)), transaction.get(db.doc(`schoolYears/${targetYearId}`)),
      transaction.get(scoped(db, "classes", schoolId, targetYearId)), transaction.get(scoped(db, "students", schoolId, targetYearId)),
      source.parentId ? transaction.get(db.doc(`parents/${source.parentId}`)) : Promise.resolve(undefined),
      transaction.get(scoped(db, "users", schoolId).where("role", "==", "parent")), transaction.get(db.doc(`studentMedicalRecords/${sourceStudentId}`)),
    ]);
    if (!targetYearSnap.exists || targetYearSnap.data().schoolId !== schoolId || targetYearSnap.data().status !== "active") fail(409, "failed-precondition", "L’année cible active est incohérente.");
    if (!sourceYearSnap.exists || !isImmediatelyPreviousArchivedYear({ ...sourceYearSnap.data(), id: source.schoolYearId }, { ...targetYearSnap.data(), id: targetYearId })) fail(409, "failed-precondition", "Seule l’année scolaire immédiatement précédente et archivée est autorisée.");
    const id = annualId("students", schoolId, targetYearId, sourceStudentId), targets = docs(targetsSnap);
    const decision = source.terminalDecision;
    if (decision) {
      if (decision.type === "completed" && mode === "complete") return { status: "already-completed", created: false, sourceStudentId, schoolYearId: targetYearId };
      if (decision.type === "reenrolled" && mode !== "complete") return { status: "already-reenrolled", created: false, sourceStudentId, targetStudentId: decision.targetStudentId, schoolYearId: targetYearId };
      fail(409, "failed-precondition", "Une décision terminale incompatible existe déjà pour cet élève.");
    }
    const existing = targets.find((item) => item.id === id || studentImportKey(item) === studentImportKey(source));
    if (existing && mode === "complete") fail(409, "failed-precondition", "Cet élève est déjà inscrit dans l’année active.");
    if (existing) return { status: "already-reenrolled", created: false, sourceStudentId, targetStudentId: existing.id, schoolYearId: targetYearId };
    if (mode === "complete") {
      if (!perform) return { status: "ready", created: false, sourceStudentId, schoolYearId: targetYearId };
      const decidedAt = new Date().toISOString();
      transaction.update(sourceRef, { terminalDecision: { type: "completed", decidedBy: caller.uid, decidedAt, sourceSchoolYearId: source.schoolYearId } });
      const auditRef = db.doc(`auditLogs/terminal-completion-${digest(`${schoolId}/${targetYearId}/${sourceStudentId}`)}`);
      transaction.create(auditRef, buildServerAudit({ id: auditRef.id, eventType: AUDIT_EVENT_TYPES.STUDENT_TERMINAL_COMPLETED, actor: caller, schoolId, schoolYearId: source.schoolYearId, resourceType: "student", resourceId: sourceStudentId, metadata: { sourceSchoolYearId: source.schoolYearId, targetSchoolYearId: targetYearId } }));
      return { status: "completed", created: false, sourceStudentId, schoolYearId: targetYearId };
    }
    const classes = docs(classesSnap), targetClass = resolveTargetClass("4ème Humanité", source.option, classes, school, classes);
    if (!targetClass) fail(409, "failed-precondition", "La 4ème Humanité n’existe pas dans l’année active.");
    if (!perform) return { status: "ready", created: false, sourceStudentId, targetStudentId: id, schoolYearId: targetYearId };
    const transition = { className: "4ème Humanité", option: source.option };
    const target = studentIdentityDocument(source, schoolId, targetYearId, transition, targetClass);
    transaction.create(db.doc(`students/${id}`), target);
    transaction.update(sourceRef, { terminalDecision: { type: "reenrolled", decidedBy: caller.uid, decidedAt: new Date().toISOString(), sourceSchoolYearId: source.schoolYearId, targetSchoolYearId: targetYearId, targetStudentId: id } });
    if (source.parentId) {
      if (!parentSnap?.exists || parentSnap.data().schoolId !== schoolId) fail(409, "failed-precondition", "Le parent source est absent ou incohérent.");
      transaction.update(db.doc(`parents/${source.parentId}`), { studentIds: FieldValue.arrayUnion(id) });
      const users = docs(parentUsersSnap).filter((item) => item.parentId === source.parentId);
      if (users.length > 1) fail(409, "failed-precondition", "Plusieurs comptes désignent le même parent.");
      if (users[0]) transaction.update(db.doc(`users/${users[0].id}`), { studentIds: FieldValue.arrayUnion(id) });
    }
    if (medicalSnap.exists && medicalSnap.data().schoolId === schoolId && medicalSnap.data().schoolYearId === source.schoolYearId) {
      transaction.create(db.doc(`studentMedicalRecords/${id}`), studentForPersistence({ ...medicalSnap.data(), id, studentId: id, schoolId, schoolYearId: targetYearId, annualImportSourceId: sourceStudentId, annualImportSourceSchoolYearId: source.schoolYearId }));
    }
    const auditRef = db.doc(`auditLogs/terminal-reenrollment-${digest(`${schoolId}/${targetYearId}/${sourceStudentId}`)}`);
    transaction.create(auditRef, buildServerAudit({ id: auditRef.id, eventType: AUDIT_EVENT_TYPES.STUDENT_TERMINAL_REENROLLED, actor: caller, schoolId, schoolYearId: targetYearId, resourceType: "student", resourceId: id, metadata: { sourceStudentId, targetStudentId: id, sourceSchoolYearId: source.schoolYearId, targetSchoolYearId: targetYearId, className: "4ème Humanité" } }));
    return { status: "reenrolled", created: true, sourceStudentId, targetStudentId: id, schoolYearId: targetYearId };
  });
}

/** Étape 3 (1.74.0) : décision sur un élève de 4ème Humanité en attente de l'Examen d'État.
 * - « passed » (Réussi : fin de scolarité) : l'ancienne fiche garde TRANSFERRED, motif « Fin de scolarité » ;
 *   ses arriérés restent payables par « Paiement anciens élèves ».
 * - « resume » (Reprend l'année) : l'ancienne fiche est remise dans son état d'avant le passage, et une fiche
 *   ACTIVE est créée en 4ème Humanité, même option, sans sous-classe, liée par importedFromStudentId :
 *   les frais de la nouvelle année s'appliquent aussitôt ; les paiements faits pendant l'attente restent
 *   rattachés à l'ancienne fiche, donc l'arriéré n'est compté qu'une fois.
 * Refusé si la décision a déjà été prise, ou si l'élève existe déjà dans la nouvelle année. */
export const EXAM_PENDING_DECISIONS = Object.freeze(["passed", "resume"]);

export async function resolveExamPending({ db, caller, body }) {
  const { schoolId, pendingId, decision } = body ?? {};
  if (![schoolId, pendingId].every(identifier) || !EXAM_PENDING_DECISIONS.includes(decision)) fail(400, "invalid-argument", "Décision d'Examen d'État invalide.");
  if (!YEAR_PASSAGE_ROLES.includes(caller.role) || caller.schoolId !== schoolId) fail(403, "permission-denied", "Décision réservée au Secrétaire et à l'Administrateur de cette école.");
  return db.runTransaction(async (transaction) => {
    const pendingRef = db.doc(`examPendingStudents/${pendingId}`);
    const [userSnap, schoolSnap, pendingSnap] = await Promise.all([transaction.get(db.doc(`users/${caller.uid}`)), transaction.get(db.doc(`schools/${schoolId}`)), transaction.get(pendingRef)]);
    const user = userSnap.data(), school = schoolSnap.data(), pending = pendingSnap.data();
    if (!userSnap.exists || user.role !== caller.role || !YEAR_PASSAGE_ROLES.includes(user.role) || user.schoolId !== schoolId || user.status !== "active" || user.active === false || user.archivedAt) fail(403, "permission-denied", "Compte Secrétaire ou Administrateur actif requis.");
    if (!schoolSnap.exists || school.status !== "active") fail(403, "permission-denied", "École inactive ou inaccessible.");
    if (!pendingSnap.exists || pending.schoolId !== schoolId || !identifier(pending.sourceStudentId) || !identifier(pending.schoolYearId)) fail(404, "not-found", "Élève en attente introuvable dans cette école.");
    if (pending.status !== "pending") fail(409, "already-resolved", "La décision a déjà été prise pour cet élève : rien n'a été refait.");
    // Attente d'une année passée (1.75.0) : la décision se prend dans l'année active du moment.
    const passageYearId = pending.schoolYearId, yearId = school.activeSchoolYearId;
    if (!identifier(yearId)) fail(409, "failed-precondition", "Aucune année scolaire active n’est disponible.");
    const sourceRef = db.doc(`students/${pending.sourceStudentId}`);
    const [sourceSnap, yearSnap, jobSnap, passageYearSnap] = await Promise.all([transaction.get(sourceRef), transaction.get(db.doc(`schoolYears/${yearId}`)), transaction.get(db.doc(`archivedStudentImports/${digest(`${schoolId}/${passageYearId}`)}`)), transaction.get(db.doc(`schoolYears/${passageYearId}`))]);
    const year = yearSnap.data(), source = sourceSnap.exists ? { ...sourceSnap.data(), id: sourceSnap.id } : undefined;
    if (!yearSnap.exists || year.schoolId !== schoolId || year.status !== "active") fail(409, "failed-precondition", "L'année active est incohérente.");
    if (passageYearId !== yearId) {
      // L'année active doit venir APRÈS celle du passage : jamais de décision dans une ancienne année remise active.
      const passageYear = passageYearSnap.data();
      if (!passageYearSnap.exists || passageYear.schoolId !== schoolId) fail(409, "failed-precondition", "L'année du passage est introuvable.");
      assertChronology(passageYear, year);
    }
    if (jobSnap.data()?.status !== "complete") fail(409, "failed-precondition", "Le passage d'année doit être terminé avant cette décision.");
    if (!source || source.schoolId !== schoolId || source.status !== "TRANSFERRED" || source.annualExit?.kind !== ANNUAL_EXIT_KINDS.EXAM_PENDING) {
      fail(409, "failed-precondition", "La fiche de l'ancienne année n'est plus en attente de l'Examen d'État.");
    }
    const decidedAt = new Date().toISOString();
    const resolution = { decision, decidedBy: caller.uid, decidedByName: typeof user.name === "string" ? user.name : "", decidedByRole: caller.role, decidedAt };
    const auditRef = db.doc(`auditLogs/exam-pending-${digest(`${schoolId}/${pendingId}`)}`);
    if (decision === "passed") {
      transaction.update(sourceRef, {
        ...annualExitReason(ANNUAL_EXIT_KINDS.FINALIST), "annualExit.kind": ANNUAL_EXIT_KINDS.FINALIST, "annualExit.examResolution": resolution,
        terminalDecision: { type: "completed", decidedBy: caller.uid, decidedAt, sourceSchoolYearId: source.schoolYearId },
      });
      transaction.update(pendingRef, { status: "passed", resolution, updatedAt: decidedAt });
      transaction.create(auditRef, buildServerAudit({ id: auditRef.id, eventType: AUDIT_EVENT_TYPES.STUDENT_TERMINAL_COMPLETED, actor: caller, schoolId, schoolYearId: source.schoolYearId, resourceType: "student", resourceId: source.id, metadata: { examPending: true, pendingId, sourceSchoolYearId: source.schoolYearId, targetSchoolYearId: yearId } }));
      return { status: "passed", pendingId, sourceStudentId: source.id, schoolYearId: yearId };
    }
    const [classesSnap, targetsSnap, parentSnap, parentUsersSnap, medicalSnap] = await Promise.all([
      transaction.get(scoped(db, "classes", schoolId, yearId)), transaction.get(scoped(db, "students", schoolId, yearId)),
      source.parentId ? transaction.get(db.doc(`parents/${source.parentId}`)) : Promise.resolve(undefined),
      transaction.get(scoped(db, "users", schoolId).where("role", "==", "parent")), transaction.get(db.doc(`studentMedicalRecords/${source.id}`)),
    ]);
    // Ancienne fiche telle qu'avant le passage (statut, motif, recherche).
    const restored = { ...source };
    const restoreUpdate = { annualExit: FieldValue.delete() };
    for (const key of EXIT_RESTORE_FIELDS) {
      const previous = source.annualExit.previous?.[key];
      if (previous === null || previous === undefined) { delete restored[key]; restoreUpdate[key] = FieldValue.delete(); } else { restored[key] = previous; restoreUpdate[key] = previous; }
    }
    delete restored.annualExit;
    const id = annualId("students", schoolId, yearId, source.id), targets = docs(targetsSnap);
    if (targets.some((item) => item.id === id || studentImportKey(item) === studentImportKey(restored))) fail(409, "already-enrolled", "Cet élève est déjà inscrit dans la nouvelle année : aucun doublon n'a été créé.");
    const classes = docs(classesSnap);
    const targetClass = resolveTargetClass("4ème Humanité", restored.option, classes, school, classes);
    if (!targetClass) fail(409, "failed-precondition", "La 4ème Humanité n'existe pas dans la nouvelle année.");
    // Même option, sans sous-classe (repeated : aucune lettre proposée) ; frais de la nouvelle année dès maintenant.
    const target = studentIdentityDocument(restored, schoolId, yearId, { className: "4ème Humanité", option: restored.option, repeated: true }, targetClass);
    transaction.create(db.doc(`students/${id}`), target);
    transaction.update(sourceRef, { ...restoreUpdate, terminalDecision: { type: "reenrolled", decidedBy: caller.uid, decidedAt, sourceSchoolYearId: source.schoolYearId, targetSchoolYearId: yearId, targetStudentId: id } });
    transaction.update(pendingRef, { status: "resumed", targetStudentId: id, resolution, updatedAt: decidedAt });
    if (source.parentId) {
      if (!parentSnap?.exists || parentSnap.data().schoolId !== schoolId) fail(409, "failed-precondition", "Le parent de l'élève est absent ou incohérent.");
      transaction.update(db.doc(`parents/${source.parentId}`), { studentIds: FieldValue.arrayUnion(id) });
      const users = docs(parentUsersSnap).filter((item) => item.parentId === source.parentId);
      if (users.length > 1) fail(409, "failed-precondition", "Plusieurs comptes désignent le même parent.");
      if (users[0]) transaction.update(db.doc(`users/${users[0].id}`), { studentIds: FieldValue.arrayUnion(id) });
    }
    if (medicalSnap.exists && medicalSnap.data().schoolId === schoolId && medicalSnap.data().schoolYearId === source.schoolYearId) {
      transaction.create(db.doc(`studentMedicalRecords/${id}`), studentForPersistence({ ...medicalSnap.data(), id, studentId: id, schoolId, schoolYearId: yearId, annualImportSourceId: source.id, annualImportSourceSchoolYearId: source.schoolYearId }));
    }
    transaction.create(auditRef, buildServerAudit({ id: auditRef.id, eventType: AUDIT_EVENT_TYPES.STUDENT_TERMINAL_REENROLLED, actor: caller, schoolId, schoolYearId: yearId, resourceType: "student", resourceId: id, metadata: { examPending: true, pendingId, sourceStudentId: source.id, targetStudentId: id, sourceSchoolYearId: source.schoolYearId, targetSchoolYearId: yearId, className: "4ème Humanité" } }));
    return { status: "resumed", pendingId, sourceStudentId: source.id, targetStudentId: id, schoolYearId: yearId };
  });
}
