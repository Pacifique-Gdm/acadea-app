import { collection, onSnapshot, query, where } from "@firebase/firestore";
import type { Firestore } from "@firebase/firestore";
import { db } from "../firebase";
import type { ExamPendingStudent, SchoolClassRecord, Student } from "../types";
import { formatStudentClassName } from "../utils/studentClasses";
import { normalizedClassName, schoolClassOptionKey, schoolClassRecordId, studentBelongsToOperationalClass } from "../utils/operationalClasses.js";
import { studentPlacementError } from "../utils/studentPlacement.js";

// Définition des classes ouvertes : src/utils/operationalClasses.js (partagée avec le serveur).
export { canonicalOperationalClasses, operationalSchoolClasses, schoolClassOptionKey, schoolClassRecordId, studentBelongsToOperationalClass } from "../utils/operationalClasses.js";

export interface EnrolledStudentClassReference {
  schoolId: string;
  schoolYearId: string;
  classId?: string;
  className?: string;
  subClassId?: string;
}

/** Resolves the option key even before the classes listener has emitted. */
export function studentSchoolClassOptionKey(
  classes: readonly SchoolClassRecord[],
  student: EnrolledStudentClassReference & { option?: string },
) {
  const option = student.option?.trim();
  if (!option) return undefined;
  const selectedClass = classes.find((item) => !item.parentClassId && (
    item.id === student.classId
    || normalizedClassName(item.name) === normalizedClassName(student.className ?? "")
  ));
  const parentClassId = selectedClass?.id
    || student.classId?.trim()
    || (student.className?.trim() ? schoolClassRecordId(student.schoolId, student.schoolYearId, student.className) : undefined);
  return parentClassId ? schoolClassOptionKey(parentClassId, option) : undefined;
}

export function resolveStudentParentClass(
  classes: readonly SchoolClassRecord[],
  student: EnrolledStudentClassReference,
) {
  const scopedParents = classes.filter((item) => (
    item.schoolId === student.schoolId
    && item.schoolYearId === student.schoolYearId
    && item.active !== false
    && !item.parentClassId
  ));
  const classId = student.classId?.trim();
  if (classId) {
    return scopedParents.find((item) => item.id === classId);
  }
  const className = student.className?.trim();
  if (!className) return undefined;
  return scopedParents.find((item) => normalizedClassName(item.name) === normalizedClassName(className));
}

export function resolveStudentSubclass(
  classes: readonly SchoolClassRecord[],
  student: EnrolledStudentClassReference & { classOptionKey?: string },
) {
  const subClassId = student.subClassId?.trim();
  if (!subClassId) return undefined;
  const parent = resolveStudentParentClass(classes, student);
  if (!parent) return undefined;
  const subclass = classes.find((item) => (
    item.id === subClassId
    && item.schoolId === student.schoolId
    && item.schoolYearId === student.schoolYearId
    && item.active !== false
    && item.parentClassId === parent.id
  ));
  if (!subclass) return undefined;
  if (subclass.classOptionKey && subclass.classOptionKey !== student.classOptionKey?.trim()) return undefined;
  return subclass;
}

function appendSubclassLabel(label: string, subClassLabel?: string) {
  const suffix = subClassLabel?.trim();
  if (!suffix) return label;
  const normalizedLabel = normalizedClassName(label);
  const normalizedSuffix = normalizedClassName(suffix);
  const lastToken = normalizedLabel.split(/[\s-]+/).at(-1);
  return lastToken === normalizedSuffix ? label : `${label} ${suffix}`;
}

export function formatOperationalStudentClassName(
  student: EnrolledStudentClassReference & { classOptionKey?: string; option?: string },
  classes: readonly SchoolClassRecord[],
) {
  return appendSubclassLabel(
    formatStudentClassName({ className: student.className as Student["className"], option: student.option }),
    resolveStudentSubclass(classes, student)?.subClassLabel,
  );
}

export function activeSubclasses(classes: SchoolClassRecord[], parentClassId: string, classOptionKey?: string) {
  return classes.filter((item) => item.parentClassId === parentClassId && item.active !== false && (!classOptionKey || item.classOptionKey === classOptionKey));
}

export function secondarySubclassesForOption(classes: SchoolClassRecord[], parentClassId: string, classOptionKey: string | undefined, currentSubClassId?: string) {
  return classes.filter((item) => item.parentClassId === parentClassId && item.active !== false && (
    (Boolean(classOptionKey) && item.classOptionKey === classOptionKey)
    || (item.id === currentSubClassId && !item.classOptionKey)
  ));
}

export function operationalClasses(classes: SchoolClassRecord[]) {
  const subdivided = new Set(classes.filter((item) => item.parentClassId && item.active !== false).map((item) => item.parentClassId!));
  return classes.filter((item) => item.active !== false && (item.parentClassId || !subdivided.has(item.id)));
}

export function classesWithEnrolledStudents(classes: SchoolClassRecord[], students: EnrolledStudentClassReference[], schoolId: string, schoolYearId: string) {
  const scopedClasses = classes.filter((item) => item.schoolId === schoolId && item.schoolYearId === schoolYearId && item.active !== false);
  const byId = new Map(scopedClasses.map((item) => [item.id, item]));
  const byName = new Map(scopedClasses.map((item) => [normalizedClassName(item.name), item]));
  const optionParents = new Set(scopedClasses.filter((item) => item.parentClassId && (item.option || item.classOptionKey)).map((item) => item.parentClassId!));
  const selected = new Map<string, SchoolClassRecord>();
  students.filter((student) => student.schoolId === schoolId && student.schoolYearId === schoolYearId).forEach((student) => {
    const optionStudent = student as EnrolledStudentClassReference & { option?: string; classOptionKey?: string };
    const operationalOption = scopedClasses.find((item) => (item.option || item.classOptionKey) && studentBelongsToOperationalClass(optionStudent, item));
    if (operationalOption) {
      selected.set(operationalOption.id, operationalOption);
      return;
    }
    const structuredId = student.subClassId || student.classId;
    const structured = structuredId ? byId.get(structuredId) : undefined;
    const named = student.className ? byName.get(normalizedClassName(student.className)) : undefined;
    const resolved = structured ?? named;
    if (resolved) {
      if (!optionParents.has(resolved.id)) selected.set(resolved.id, resolved);
      return;
    }
    if (student.classId && optionParents.has(student.classId)) return;
    const name = student.className?.trim();
    if (!name) return;
    const normalized = normalizedClassName(name);
    const id = schoolClassRecordId(schoolId, schoolYearId, name);
    selected.set(`legacy:${normalized}`, { id, schoolId, schoolYearId, name, active: true });
  });
  return [...selected.values()].sort((first, second) => first.name.localeCompare(second.name, "fr", { numeric: true, sensitivity: "base" }));
}

export function validateSubclassLabels(labels: string[]) {
  const clean = labels.map((label) => label.trim()).filter(Boolean);
  if (clean.length < 1) return "Saisissez au moins une sous-classe.";
  const normalized = clean.map((label) => normalizedClassName(label).replace(/\s+/g, " "));
  if (new Set(normalized).size !== normalized.length) return "Les libellés des sous-classes doivent être uniques.";
  return "";
}

export function validateSubclassCreation(labels: string[], existing: SchoolClassRecord[], parent: SchoolClassRecord, classOptionKey?: string) {
  const error = validateSubclassLabels(labels);
  if (error) return error;
  const normalizedExisting = new Set(existing.filter((item) => item.schoolId === parent.schoolId
    && item.schoolYearId === parent.schoolYearId && item.parentClassId === parent.id
    && item.active !== false && (item.classOptionKey ?? "") === (classOptionKey ?? ""))
    .map((item) => normalizedClassName(item.subClassLabel ?? "").replace(/\s+/g, " ")));
  return labels.some((label) => normalizedExisting.has(normalizedClassName(label).replace(/\s+/g, " ")))
    ? "Cette sous-classe existe déjà." : "";
}

export function validateStudentAcademicSelection(
  classes: SchoolClassRecord[],
  student: EnrolledStudentClassReference & { option?: string; classOptionKey?: string; className: string },
  availableOptions: string[],
) {
  const parent = resolveStudentParentClass(classes, student);
  const isHumanity = /Humanit[ée]s?/i.test(student.className);
  const option = student.option?.trim() ?? "";
  // Règle commune écran + serveur (11/12/2026) : option en Humanités, sous-classe si la classe (ou l'option) en a.
  const placement = studentPlacementError(classes, student);
  if (placement?.code === "missing-option") return placement.message;
  if (option && !availableOptions.some((choice) => normalizedClassName(choice) === normalizedClassName(option))) return "L’option sélectionnée n’est pas disponible pour cette école.";
  if (placement) return placement.message;
  const optionKey = studentSchoolClassOptionKey(classes, student);
  const subclasses = parent ? classes.filter((item) => item.schoolId === student.schoolId
    && item.schoolYearId === student.schoolYearId && item.parentClassId === parent.id && item.active !== false
    && ((isHumanity && item.classOptionKey === optionKey) || (!isHumanity && !item.classOptionKey))) : [];
  if (subclasses.length && !student.subClassId) return "La sous-classe est obligatoire pour cette classe subdivisée.";
  if (student.subClassId && !subclasses.some((item) => item.id === student.subClassId)) return "La sous-classe sélectionnée n’appartient pas à cette classe ou option.";
  return "";
}

export function subclassCreationScopeIsValid(parent: Pick<SchoolClassRecord, "schoolId" | "schoolYearId">, schoolId: string, schoolYearId: string) {
  return Boolean(parent.schoolYearId && parent.schoolId === schoolId && parent.schoolYearId === schoolYearId);
}

/** 1.74.0 : élèves en attente de l'Examen d'État (Administrateur et Secrétaire de l'école).
 * 1.75.0 : toutes les années de l'école, pour qu'un élève jamais décidé ne disparaisse pas quand l'année change. */
export function subscribeToExamPendingStudents(schoolId: string, onData: (items: ExamPendingStudent[]) => void, onError: (error: Error) => void) {
  if (!db) return () => undefined;
  return onSnapshot(query(collection(db as Firestore, "examPendingStudents"), where("schoolId", "==", schoolId)), (snapshot) => {
    onData(snapshot.docs.map((item) => ({ ...item.data(), id: item.id }) as ExamPendingStudent).filter((item) => item.status === "pending"));
  }, onError);
}

/** Sans base (démonstration, rendu d'essai), aucune liste de classes n'arrivera : l'écran n'attend pas. */
export function schoolClassesAreLive() {
  return Boolean(db);
}

export function subscribeToSchoolClasses(schoolId: string, schoolYearId: string, onData: (items: SchoolClassRecord[]) => void, onError: (error: Error) => void) {
  if (!db) return () => undefined;
  return onSnapshot(query(collection(db as Firestore, "classes"), where("schoolId", "==", schoolId), where("schoolYearId", "==", schoolYearId)), (snapshot) => {
    onData(snapshot.docs.map((item) => ({ id: item.id, ...item.data() }) as SchoolClassRecord));
  }, onError);
}
