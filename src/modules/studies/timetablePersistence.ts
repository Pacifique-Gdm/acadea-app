import { doc, writeBatch, type Firestore } from "@firebase/firestore";
import type { AppUser, SchoolSection } from "../../types";
import type { Timetable, TimetableEntry, TimetableHourPlan } from "./studyTypes";
import { timetableInScope } from "./sectionTimetable";

export interface PersistGeneratedTimetableInput {
  user: AppUser;
  schoolId: string;
  schoolYearId: string;
  version: number;
  entries: TimetableEntry[];
  existing: Timetable[];
  metadata: Timetable["generationMetadata"];
  /** Lot R5 : brouillon d'une section ; absent = brouillon de toute l'école (comme avant). */
  sectionId?: SchoolSection;
  /** Heures réservées et heures libres figées avec ce brouillon (recalculées par le serveur à la validation). */
  hourPlan?: TimetableHourPlan;
}

const MAX_ENTRY_REFERENCE_PATHS_PER_BATCH = 4;

function entryReferencePaths(entry: TimetableEntry) {
  return [
    `assignment:${entry.assignmentId}`,
    `period:${entry.periodId}`,
    ...(entry.roomId ? [`room:${entry.roomId}`] : []),
  ];
}

export function timetableEntryBatches(entries: TimetableEntry[]) {
  const batches: TimetableEntry[][] = [];
  let current: TimetableEntry[] = [];
  let references = new Set<string>();
  for (const entry of entries) {
    const nextReferences = new Set([...references, ...entryReferencePaths(entry)]);
    if (current.length > 0 && (nextReferences.size > MAX_ENTRY_REFERENCE_PATHS_PER_BATCH || current.length >= 400)) {
      batches.push(current);
      current = [];
      references = new Set<string>();
    }
    current.push(entry);
    entryReferencePaths(entry).forEach((path) => references.add(path));
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

async function cleanupPendingTimetable(database: Firestore, scheduleId: string, entries: TimetableEntry[]) {
  for (let index = 0; index < entries.length; index += 400) {
    const batch = writeBatch(database);
    entries.slice(index, index + 400).forEach((entry) => batch.delete(doc(database, "timetableEntries", entry.id)));
    await batch.commit();
  }
  const batch = writeBatch(database);
  batch.delete(doc(database, "timetables", scheduleId));
  await batch.commit();
}

export async function persistGeneratedTimetable(database: Firestore, input: PersistGeneratedTimetableInput) {
  if (input.entries.length > 498) throw new Error("L’horaire dépasse la capacité d’enregistrement (498 créneaux).");
  const id = input.sectionId ? `${input.schoolId}__${input.schoolYearId}__${input.sectionId}__v${input.version}` : `${input.schoolId}__${input.schoolYearId}__v${input.version}`;
  if (input.existing.some((item) => item.id === id)) throw new Error("Cette version d’horaire existe déjà.");
  const now = new Date().toISOString();
  const pendingSchedule: Timetable = { id, schoolId: input.schoolId, schoolYearId: input.schoolYearId, version: input.version, status: "DRAFT", activeDraft: false, persistenceState: "PENDING", createdBy: input.user.id, createdAt: now, updatedAt: now, generationMetadata: input.metadata, ...(input.sectionId ? { sectionId: input.sectionId } : {}), ...(input.hourPlan ? { hourPlan: input.hourPlan } : {}) };
  const savedEntries = input.entries.map((entry) => ({ ...entry, id: `${id}__${entry.id}`, scheduleId: id, createdAt: now, updatedAt: now }));
  const creation = writeBatch(database);
  creation.set(doc(database, "timetables", id), pendingSchedule);
  await creation.commit();
  const persistedEntries: TimetableEntry[] = [];
  try {
    for (const entries of timetableEntryBatches(savedEntries)) {
      const batch = writeBatch(database);
      entries.forEach((entry) => batch.set(doc(database, "timetableEntries", entry.id), entry));
      await batch.commit();
      persistedEntries.push(...entries);
    }
    const finalization = writeBatch(database);
    // Un brouillon ne remplace que le brouillon actif du même périmètre (même section, ou toute l'école).
    input.existing.filter((item) => item.status === "DRAFT" && item.activeDraft && timetableInScope(item, input.sectionId)).forEach((item) => finalization.update(doc(database, "timetables", item.id), { activeDraft: false, updatedAt: now }));
    finalization.update(doc(database, "timetables", id), { activeDraft: true, persistenceState: "COMPLETE", updatedAt: now });
    await finalization.commit();
    return { ...pendingSchedule, activeDraft: true, persistenceState: "COMPLETE" };
  } catch {
    try {
      await cleanupPendingTimetable(database, id, persistedEntries);
    } catch {
      // Un brouillon PENDING reste invisible et pourra être diagnostiqué sans
      // jamais remplacer un horaire actif si le nettoyage réseau échoue aussi.
    }
    throw new Error("L’horaire a été calculé mais n’a pas pu être enregistré. Aucun horaire partiel n’a été activé.");
  }
}

export interface PersistGroupTimetableInput extends Omit<PersistGeneratedTimetableInput, "sectionId" | "hourPlan" | "entries"> {
  /** Lot 4 : une partie par section du groupe (créneaux et heures de cette section seulement). */
  parts: Array<{ sectionId: SchoolSection; entries: TimetableEntry[]; hourPlan?: TimetableHourPlan }>;
}

/**
 * Lot 4 : horaire CTEB + Secondaire. Un document par section (`sectionId`, comme avant),
 * même version, reliés par `sectionGroup`. Les deux restent PENDING (invisibles) tant que
 * tous les créneaux ne sont pas écrits, puis sont activés ensemble dans UN SEUL lot :
 * jamais une moitié d'horaire active. Les règles de la base sont celles des horaires de section.
 */
export async function persistGroupTimetable(database: Firestore, input: PersistGroupTimetableInput) {
  const now = new Date().toISOString();
  const parts = input.parts.map((part) => {
    if (part.entries.length > 498) throw new Error(`L’horaire de la section ${part.sectionId} dépasse la capacité d’enregistrement (498 créneaux).`);
    const id = `${input.schoolId}__${input.schoolYearId}__${part.sectionId}__v${input.version}`;
    if (input.existing.some((item) => item.id === id)) throw new Error("Cette version d’horaire existe déjà.");
    const schedule: Timetable = { id, schoolId: input.schoolId, schoolYearId: input.schoolYearId, version: input.version, status: "DRAFT", activeDraft: false, persistenceState: "PENDING", createdBy: input.user.id, createdAt: now, updatedAt: now, generationMetadata: input.metadata, sectionId: part.sectionId, sectionGroup: "CTEB+Secondaire", ...(part.hourPlan ? { hourPlan: part.hourPlan } : {}) };
    return { schedule, entries: part.entries.map((entry) => ({ ...entry, id: `${id}__${entry.id}`, scheduleId: id, createdAt: now, updatedAt: now })) };
  });
  const creation = writeBatch(database);
  parts.forEach((part) => creation.set(doc(database, "timetables", part.schedule.id), part.schedule));
  await creation.commit();
  const persisted = new Map<string, TimetableEntry[]>(parts.map((part) => [part.schedule.id, []]));
  try {
    for (const part of parts) for (const entries of timetableEntryBatches(part.entries)) {
      const batch = writeBatch(database);
      entries.forEach((entry) => batch.set(doc(database, "timetableEntries", entry.id), entry));
      await batch.commit();
      persisted.get(part.schedule.id)!.push(...entries);
    }
    const finalization = writeBatch(database);
    const sections = parts.map((part) => part.schedule.sectionId);
    input.existing.filter((item) => item.status === "DRAFT" && item.activeDraft && sections.some((section) => timetableInScope(item, section))).forEach((item) => finalization.update(doc(database, "timetables", item.id), { activeDraft: false, updatedAt: now }));
    parts.forEach((part) => finalization.update(doc(database, "timetables", part.schedule.id), { activeDraft: true, persistenceState: "COMPLETE", updatedAt: now }));
    await finalization.commit();
    return parts.map((part) => ({ ...part.schedule, activeDraft: true, persistenceState: "COMPLETE" as const }));
  } catch {
    for (const part of parts) {
      try { await cleanupPendingTimetable(database, part.schedule.id, persisted.get(part.schedule.id) ?? []); } catch { /* reste PENDING, donc invisible */ }
    }
    throw new Error("L’horaire a été calculé mais n’a pas pu être enregistré. Aucun horaire partiel n’a été activé.");
  }
}
