import { collection, doc, getDoc, onSnapshot, query, runTransaction, setDoc, where } from "@firebase/firestore";
import type { Firestore } from "@firebase/firestore";
import { db } from "../../firebase";
import type { AppUser, AttendanceSettings, SchoolSection, Student } from "../../types";
import { createUnsectionedTeacherLookup, subscribeToScopedTeacherAccounts, type TeacherReadScope } from "../../services/teacherAccounts";
import { activeAssignmentLockId, pedagogicalAssignmentId, validateWeeklyPeriods } from "./studyAssignments";
import type { AssignmentSessionPattern, ClassTitular, PedagogicalAssignment, SchedulePeriod, StudyClass, StudyDay, StudyDayVacation, StudyRoom, StudySubject, StudyTeacher, StudyVacation, TeacherAvailability, Timetable, TimetableEntry, TimetableHourPlan } from "./studyTypes";
import { plannedPeriod } from "./periodHours";
import { DAY_LABELS, detectAvailabilityConflicts, validTimeRange, validateAvailabilityRanges, validatePeriod } from "./studySchedule";
import { persistGeneratedTimetable, persistGroupTimetable, type PersistGroupTimetableInput } from "./timetablePersistence";
import { normalizeSectionIds, userSectionIds } from "../../utils/userSections";
import { normalizeSectionField } from "../../utils/schoolSections";
import { requireNewClassSection } from "../../utils/studentSectionRequired.js";
import { alreadyModifiedMessage } from "../../services/staffLabels";

// Lot R1 : même affectation, deux personnes : le premier gagne. Si une AUTRE personne l'a modifiée
// depuis son affichage, rien n'est écrit et le second reçoit « Déjà modifié par [nom, fonction], rechargez ».
export class AssignmentAlreadyModified extends Error {
  constructor(readonly updatedBy?: string) { super("Déjà modifié par une autre personne, rechargez."); }
}
export function assertAssignmentUnchanged(current: { exists(): boolean; data(): Record<string, unknown> | undefined } | undefined, expected: Pick<PedagogicalAssignment, "updatedAt"> | undefined, userId: string) {
  const data = current?.exists() ? current.data() : undefined;
  if (!expected?.updatedAt || !data || typeof data.updatedAt !== "string" || typeof data.updatedBy !== "string" || data.updatedAt === expected.updatedAt || data.updatedBy === userId) return;
  throw new AssignmentAlreadyModified(typeof data.updatedBy === "string" ? data.updatedBy : undefined);
}
async function withAlreadyModifiedMessage<T>(schoolId: string, work: () => Promise<T>): Promise<T> {
  try { return await work(); }
  catch (error) {
    if (error instanceof AssignmentAlreadyModified) throw new Error(await alreadyModifiedMessage(schoolId, error.updatedBy));
    throw error;
  }
}
import { assignmentStudentGroupKey, baseStudyClassId, classOptionId, operationalTitularClasses, validateAssignmentClassSelection, type AssignmentClassSelection } from "./studyCourseScope";
import { normalizedSessionPattern, validateAssignmentSessionPattern } from "./assignmentSessionPattern";
import { requestTimetableTransition } from "./timetableWorkflowClient";
import { conditionalFirestoreWrite } from "../../services/conditionalFirestoreWrite";
import { getCurrentFirebaseIdToken } from "../../services/auth";
import { resolveApiUrl } from "../../config/apiUrl";

function requireScope(user: AppUser, schoolId: string, schoolYearId: string) {
  if (!db || user.role !== "study_director" || user.schoolId !== schoolId || !schoolId || !schoolYearId) throw new Error("Périmètre pédagogique non autorisé.");
  return db as unknown as Firestore;
}

function updatedStorageAssignmentIds(value: unknown, additions: string[], removals: string[]): string[] | undefined {
  // Legacy profiles have no Storage grant field. Keep pedagogical assignment
  // writes available, while Storage itself remains fail-closed until migration.
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((id) => typeof id !== "string")) throw new Error("Autorisations documentaires de l'enseignant non initialisées.");
  const ids = new Set<string>(value);
  removals.forEach((id) => ids.delete(id));
  additions.forEach((id) => ids.add(id));
  return [...ids].sort();
}

function scopedSubscription<T>(collectionName: string, schoolId: string, schoolYearId: string, onData: (items: T[]) => void, onError: (error: Error) => void, sections?: string[]) {
  if (!db) return () => undefined;
  const database = db as unknown as Firestore;
  const constraints = [where("schoolId", "==", schoolId), where("schoolYearId", "==", schoolYearId)];
  if (sections?.length) constraints.push(where("section", "in", normalizeSectionIds(sections)));
  return onSnapshot(query(collection(database, collectionName), ...constraints), (snapshot) => {
    const uniqueItems = new Map(snapshot.docs.map((item) => [item.id, normalizeSectionField({ id: item.id, ...item.data() })]));
    onData([...uniqueItems.values()] as T[]);
  }, onError);
}

export function subscribeToStudyData(input: { user: AppUser; schoolId: string; schoolYearId: string; teacherScope?: TeacherReadScope; includeStudents?: boolean; onTeachers: (items: StudyTeacher[]) => void; onSubjects: (items: StudySubject[]) => void; onClasses: (items: StudyClass[]) => void; onStudents:(items:Student[])=>void;onAssignments: (items: PedagogicalAssignment[]) => void;onTitulars:(items:ClassTitular[])=>void; onAvailabilities:(items:TeacherAvailability[])=>void;onPeriods:(items:SchedulePeriod[])=>void;onTimetables:(items:Timetable[])=>void;onTimetableEntries:(items:TimetableEntry[])=>void;onRooms:(items:StudyRoom[])=>void;onAttendanceSettings?:(items:AttendanceSettings[])=>void; onError: (error: Error) => void }) {
  const database = requireScope(input.user, input.schoolId, input.schoolYearId);
  const allowedSections = userSectionIds(input.user);
  let teacherProfiles: StudyTeacher[] = [];
  let teacherUsers: AppUser[] = [];
  let profilesReady = false;
  let usersReady = false;
  // Directeur limité à ses sections : les enseignants sans section sont cherchés à part, pour n'en perdre aucun.
  const unsectioned = input.teacherScope?.kind === "sections" ? createUnsectionedTeacherLookup(database, input.schoolId, () => emitTeachers(), input.onError) : undefined;
  const emitTeachers = () => {
    if (!profilesReady || !usersReady) return;
    if (unsectioned) {
      const known = new Set(teacherUsers.map((item) => item.id));
      unsectioned.follow(teacherProfiles.flatMap((item) => item.userId && !known.has(item.userId) ? [item.userId] : []));
      if (!unsectioned.ready()) return;
    }
    input.onTeachers(mergeStudyTeachers(teacherProfiles, unsectioned ? [...teacherUsers, ...unsectioned.users()] : teacherUsers));
  };
  const teacherProfilesUnsubscribe = scopedSubscription<StudyTeacher>("teachers", input.schoolId, input.schoolYearId, (items) => {
    teacherProfiles = items;
    profilesReady = true;
    emitTeachers();
  }, input.onError);
  const onTeacherUsers = (items: AppUser[]) => {
    teacherUsers = items.map((item) => normalizeSectionField(item)) as AppUser[];
    usersReady = true;
    emitTeachers();
  };
  // 14/12/2026 : Directeur limité à ses sections : comptes enseignants lus section par section ;
  // toutes les sections = toute l'école ; sans section = aucun.
  const teacherUsersUnsubscribe = subscribeToScopedTeacherAccounts(database, input.schoolId, input.teacherScope ?? { kind: "school" }, () => onSnapshot(query(
    collection(database, "users"),
    where("schoolId", "==", input.schoolId),
    where("role", "==", "teacher"),
  ), (snapshot) => onTeacherUsers(snapshot.docs.map((item) => ({ id: item.id, ...item.data() }) as AppUser)), input.onError), onTeacherUsers, input.onError);
  return [
    teacherProfilesUnsubscribe,
    teacherUsersUnsubscribe,
    () => unsectioned?.stop(),
    scopedSubscription("subjects", input.schoolId, input.schoolYearId, input.onSubjects, input.onError),
    scopedSubscription("classes", input.schoolId, input.schoolYearId, input.onClasses, input.onError),
    ...(input.includeStudents === false ? [] : [scopedSubscription("students", input.schoolId, input.schoolYearId, input.onStudents, input.onError, allowedSections)]),
    scopedSubscription("pedagogicalAssignments", input.schoolId, input.schoolYearId, input.onAssignments, input.onError),
    scopedSubscription("classTitulars", input.schoolId, input.schoolYearId, input.onTitulars, input.onError),
    scopedSubscription("teacherAvailabilities",input.schoolId,input.schoolYearId,input.onAvailabilities,input.onError),
    scopedSubscription("schedulePeriods",input.schoolId,input.schoolYearId,input.onPeriods,input.onError),
    scopedSubscription("timetables",input.schoolId,input.schoolYearId,input.onTimetables,input.onError),
    scopedSubscription("timetableEntries",input.schoolId,input.schoolYearId,input.onTimetableEntries,input.onError),
    scopedSubscription("rooms",input.schoolId,input.schoolYearId,input.onRooms,input.onError),
    scopedSubscription("attendanceSettings",input.schoolId,input.schoolYearId,input.onAttendanceSettings??(()=>undefined),input.onError),
  ];
}

export function subscribeToStudyStudents(user: AppUser, schoolId: string, schoolYearId: string, onData: (items: Student[]) => void, onError: (error: Error) => void) {
  requireScope(user, schoolId, schoolYearId);
  const sections = userSectionIds(user);
  return scopedSubscription("students", schoolId, schoolYearId, onData, onError, sections);
}

export function mergeStudyTeachers(profiles: StudyTeacher[], users: AppUser[]) {
  const teacherAccounts = new Map(users
    .filter((user) => user.role === "teacher" && Boolean(user.schoolId))
    .map((user) => [user.id, user]));
  const linkedUsers = new Set<string>();

  return profiles.flatMap((profile) => {
    if (!profile.userId) return [profile];
    if (linkedUsers.has(profile.userId)) return [];
    const user = teacherAccounts.get(profile.userId);
    if (!user || user.schoolId !== profile.schoolId) return [];
    linkedUsers.add(profile.userId);
    const fullName = user.name.trim();
    const nameParts = fullName.split(/\s+/).filter(Boolean);
    return [{
      ...profile,
      firstName: nameParts.slice(0, -1).join(" ") || fullName,
      lastName: nameParts.length > 1 ? nameParts.at(-1) ?? "" : "",
      fullName,
      email: user.email,
      phone: user.phone,
      section: userSectionIds(user)[0],
      sectionIds: normalizeSectionIds(user.sectionIds ?? []),
      status: user.status === "inactive" || user.active === false ? "inactive" as const : "active" as const,
    }];
  });
}

export async function saveAvailability(input:{user:AppUser;item:TeacherAvailability;existing:TeacherAvailability[]}){const database=requireScope(input.user,input.item.schoolId,input.item.schoolYearId);if(input.item.status!=="rest"&&input.item.startTime&&!validTimeRange(input.item.startTime,input.item.endTime))throw new Error("Plage horaire invalide.");const next=[...input.existing.filter(x=>x.id!==input.item.id),input.item];if(detectAvailabilityConflicts(next))throw new Error("Cette disponibilité entre en conflit avec une contrainte existante.");await setDoc(doc(database,"teacherAvailabilities",input.item.id),input.item);}
export interface TeacherDayAvailabilityInput {
  dayOfWeek: TeacherAvailability["dayOfWeek"];
  status: Extract<TeacherAvailability["status"], "available" | "rest">;
  ranges: Array<{ startTime: string; endTime: string }>;
}

export async function saveTeacherWeekAvailability(input: { user: AppUser; schoolId: string; schoolYearId: string; teacherId: string; days: TeacherDayAvailabilityInput[]; existing: TeacherAvailability[] }) {
  const database = requireScope(input.user, input.schoolId, input.schoolYearId);
  if (!input.teacherId || input.days.length === 0) throw new Error("Au moins une journée doit être configurée.");
  const uniqueDays = new Set(input.days.map((item) => item.dayOfWeek));
  if (uniqueDays.size !== input.days.length) throw new Error("Une journée ne peut être configurée qu’une fois.");
  for (const day of input.days) {
    const error = validateAvailabilityRanges(day.status, day.ranges);
    if (error) throw new Error(`${DAY_LABELS[day.dayOfWeek]} : ${error}`);
  }
  const teacherScoped = input.existing.filter((item) => item.teacherId === input.teacherId && item.schoolId === input.schoolId && item.schoolYearId === input.schoolYearId);
  const byId = new Map(teacherScoped.map((item) => [item.id, item]));
  const now = new Date().toISOString();
  const created = input.days.flatMap((day) => {
    const ranges = day.status === "rest" || day.ranges.length === 0 ? [undefined] : day.ranges;
    return ranges.map((range, index): TeacherAvailability => {
      const id = `${input.schoolId}__${input.schoolYearId}__${input.teacherId}__${day.dayOfWeek}__${day.status}__${index}`;
      const previous = byId.get(id);
      return { id, schoolId: input.schoolId, schoolYearId: input.schoolYearId, teacherId: input.teacherId, dayOfWeek: day.dayOfWeek, status: day.status, ...(range ?? {}), active: true, createdBy: previous?.createdBy ?? input.user.id, createdAt: previous?.createdAt ?? now, updatedAt: now };
    });
  });
  const untouched = teacherScoped.filter((item) => !uniqueDays.has(item.dayOfWeek));
  if (detectAvailabilityConflicts([...untouched, ...created])) throw new Error("Disponibilités contradictoires.");
  const createdIds = new Set(created.map((item) => item.id));
  const stale = teacherScoped.filter((item) => item.active && uniqueDays.has(item.dayOfWeek) && !createdIds.has(item.id));
  await runTransaction(database, async (transaction) => {
    const staleRefs = stale.map((item) => doc(database, "teacherAvailabilities", item.id));
    await Promise.all(staleRefs.map((reference) => transaction.get(reference)));
    staleRefs.forEach((reference) => transaction.update(reference, { active: false, updatedAt: now }));
    created.forEach((item) => transaction.set(doc(database, "teacherAvailabilities", item.id), item));
  });
}

async function mutateStudyPeriods(body: Record<string, unknown>) {
  const token = await getCurrentFirebaseIdToken();
  const response = await fetch(resolveApiUrl("/api/manage-teacher-grading"), {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const payload = await response.json() as { error?: string };
  if (!response.ok) throw new Error(payload.error ?? "Enregistrement pédagogique impossible.");
}
export async function saveSchedulePeriod(input:{user:AppUser;item:SchedulePeriod;existing:SchedulePeriod[]}){requireScope(input.user,input.item.schoolId,input.item.schoolYearId);const error=validatePeriod(input.item,input.existing.map(plannedPeriod),input.item.id);if(error)throw new Error(error);await mutateStudyPeriods({action:"study-period-save",schoolId:input.item.schoolId,schoolYearId:input.item.schoolYearId,item:input.item,expectedUpdatedAt:input.existing.find((entry)=>entry.id===input.item.id)?.updatedAt??null});}
export async function setSchedulePeriodActive(user:AppUser,item:SchedulePeriod,active:boolean){requireScope(user,item.schoolId,item.schoolYearId);if(active)throw new Error("La réactivation nécessite une nouvelle période.");await mutateStudyPeriods({action:"study-period-active",schoolId:item.schoolId,schoolYearId:item.schoolYearId,item:{id:item.id,schoolId:item.schoolId,schoolYearId:item.schoolYearId,createdBy:item.createdBy,active:false},expectedUpdatedAt:item.updatedAt});}
export async function setStudyClassVacation(input:{user:AppUser;item:StudyClass;vacation:StudyVacation;saturdayEnabled:boolean;saturdayVacation?:StudyVacation|null;persisted:boolean;sourceClasses?:StudyClass[];students?:Student[]}){
  const database=requireScope(input.user,input.item.schoolId,input.item.schoolYearId);
  const now=new Date().toISOString();
  const vacationFields={vacation:input.vacation,saturdayEnabled:input.saturdayEnabled,saturdayVacation:input.saturdayEnabled?(input.saturdayVacation??input.vacation):null,updatedAt:now};
  if(input.persisted){await setDoc(doc(database,"classes",input.item.id),vacationFields,{merge:true});return;}
  // Section obligatoire (14/12/2026) : section certaine, sinon refus clair avant toute écriture.
  const section=requireNewClassSection(input.item,{classes:input.sourceClasses,students:input.students});
  await setDoc(doc(database,"classes",input.item.id),{id:input.item.id,schoolId:input.item.schoolId,schoolYearId:input.item.schoolYearId,name:input.item.name.trim(),section,active:true,createdBy:input.user.id,createdAt:now,...vacationFields});
}

export async function saveStudyClassDayVacations(input: { user: AppUser; classes: StudyClass[]; sourceClasses: StudyClass[]; students?: Student[]; days: readonly StudyDay[]; classDays?: Record<string, readonly StudyDay[]>; values: Record<string, Partial<Record<StudyDay, StudyDayVacation>>> }) {
  if (!input.classes.length || input.classes.length > 400 || !input.days.length) throw new Error("Sélection de classes invalide.");
  const first = input.classes[0];
  requireScope(input.user, first.schoolId, first.schoolYearId);
  const now = new Date().toISOString();
  const updates: { id: string; dayVacations: Partial<Record<StudyDay, StudyDayVacation>>; expectedUpdatedAt?: string }[] = [];
  const known = new Set(input.sourceClasses.filter((item) => item.schoolId === first.schoolId && item.schoolYearId === first.schoolYearId).map((item) => item.id));
  // Section obligatoire (14/12/2026) : toutes les sections sont vérifiées avant la première écriture.
  const scopedSources = input.sourceClasses.filter((item) => item.schoolId === first.schoolId && item.schoolYearId === first.schoolYearId);
  const newSections = new Map(input.classes.filter((item) => !known.has(item.id)).map((item) => [item.id, requireNewClassSection(item, { classes: scopedSources, students: input.students })]));
  for (const item of input.classes) {
    if (item.schoolId !== first.schoolId || item.schoolYearId !== first.schoolYearId || item.active === false) throw new Error("Classe hors périmètre.");
    const next = { ...(item.dayVacations ?? {}) };
    // Jours de cours de la section de la classe quand ils sont fournis (lot R3), sinon ceux de l'école.
    for (const day of input.classDays?.[item.id] ?? input.days) {
      const value = input.values[item.id]?.[day];
      if (!value || !["morning", "afternoon", "full", "none"].includes(value)) throw new Error("Vacation journalière invalide.");
      next[day] = value;
    }
    if (!known.has(item.id)) await conditionalFirestoreWrite("classes", item.id, { id: item.id, schoolId: item.schoolId, schoolYearId: item.schoolYearId, name: item.name.trim(), section: newSections.get(item.id), active: true, createdBy: input.user.id, createdAt: now, updatedAt: now, vacation: item.vacation ?? "morning", saturdayEnabled: item.saturdayEnabled ?? false, saturdayVacation: item.saturdayVacation ?? null }, false);
    updates.push({ id: item.id, dayVacations: next, expectedUpdatedAt: known.has(item.id) ? input.sourceClasses.find((source) => source.id === item.id)?.updatedAt : now });
  }
  await mutateStudyPeriods({action:"study-class-vacations",schoolId:first.schoolId,schoolYearId:first.schoolYearId,updates});
}

/**
 * 17/12/2026 : Directeur des études et Préfet d'études préparent le même horaire. Si l'autre a déjà
 * enregistré cette version entre-temps, la base refuse (rien n'est écrasé) et le message dit qui :
 * « Déjà modifié par [nom, fonction], rechargez. ».
 */
async function withTimetableConflictMessage<T>(database: Firestore, input: { user: AppUser; schoolId: string }, ids: readonly string[], work: () => Promise<T>): Promise<T> {
  try { return await work(); }
  catch (error) {
    const owners = await Promise.all(ids.map((id) => Promise.resolve().then(() => getDoc(doc(database, "timetables", id))).then((snapshot) => snapshot.exists() ? String(snapshot.data()?.createdBy ?? "") : null).catch(() => null)));
    const other = owners.find((owner) => owner !== null && owner !== input.user.id);
    if (other !== undefined) throw new Error(await alreadyModifiedMessage(input.schoolId, other || undefined));
    throw error;
  }
}
const generatedTimetableId = (input: { schoolId: string; schoolYearId: string; version: number }, sectionId?: SchoolSection) => sectionId ? `${input.schoolId}__${input.schoolYearId}__${sectionId}__v${input.version}` : `${input.schoolId}__${input.schoolYearId}__v${input.version}`;

export async function saveGeneratedTimetable(input:{user:AppUser;schoolId:string;schoolYearId:string;version:number;entries:TimetableEntry[];existing:Timetable[];metadata:Timetable["generationMetadata"];sectionId?:SchoolSection;hourPlan?:TimetableHourPlan}){const database=requireScope(input.user,input.schoolId,input.schoolYearId);return withTimetableConflictMessage(database,input,[generatedTimetableId(input,input.sectionId)],()=>persistGeneratedTimetable(database,input));}

/** Lot 4 : horaire CTEB + Secondaire (un document par section, activés ensemble). */
export async function saveGeneratedGroupTimetable(input: Omit<PersistGroupTimetableInput, "user"> & { user: AppUser }) { const database = requireScope(input.user, input.schoolId, input.schoolYearId); return withTimetableConflictMessage(database, input, input.parts.map((part) => generatedTimetableId(input, part.sectionId)), () => persistGroupTimetable(database, input)); }

export async function validateSavedTimetable(input:{user:AppUser;schedule:Timetable;sourceFingerprint?:string}) {
  requireScope(input.user,input.schedule.schoolId,input.schedule.schoolYearId);
  if(input.schedule.status!=="DRAFT")throw new Error("Seul un brouillon peut être validé.");
  return input.sourceFingerprint?requestTimetableTransition("timetable-validate",input.schedule,[],{sourceFingerprint:input.sourceFingerprint}):requestTimetableTransition("timetable-validate",input.schedule);
}
/** Des données ont changé après « Valider » : le serveur refait tous les contrôles, et l'horaire reste « validé », sans être publié. */
export async function revalidateSavedTimetable(input:{user:AppUser;schedule:Timetable;sourceFingerprint:string}) {
  requireScope(input.user,input.schedule.schoolId,input.schedule.schoolYearId);
  if(input.schedule.status!=="VALID")throw new Error("Seul un horaire déjà validé peut être validé à nouveau.");
  return requestTimetableTransition("timetable-validate",input.schedule,[],{sourceFingerprint:input.sourceFingerprint,again:true});
}

export async function publishTimetable(input:{user:AppUser;schedule:Timetable;existing:Timetable[]}) {
  requireScope(input.user,input.schedule.schoolId,input.schedule.schoolYearId);
  if(input.schedule.status!=="VALID")throw new Error("Seul un horaire valide peut être publié.");
  return requestTimetableTransition("timetable-publish",input.schedule,input.existing);
}

export async function saveStudyRoom(input:{user:AppUser;schoolId:string;schoolYearId:string;room?:StudyRoom;name:string}){const database=requireScope(input.user,input.schoolId,input.schoolYearId);const name=input.name.trim();if(!name)throw new Error("Le nom de la salle est obligatoire.");const now=new Date().toISOString();const id=input.room?.id??`${input.schoolId}__${input.schoolYearId}__${crypto.randomUUID()}`;const payload:StudyRoom={id,schoolId:input.schoolId,schoolYearId:input.schoolYearId,name,active:input.room?.active??true,createdBy:input.room?.createdBy??input.user.id,createdAt:input.room?.createdAt??now,updatedAt:now};await setDoc(doc(database,"rooms",id),payload);return payload;}
export async function setStudyRoomActive(user:AppUser,room:StudyRoom,active:boolean){const database=requireScope(user,room.schoolId,room.schoolYearId);await setDoc(doc(database,"rooms",room.id),{active,updatedAt:new Date().toISOString()},{merge:true});}

export async function createStudySubject(input: { user: AppUser; schoolId: string; schoolYearId: string; name: string }) {
  const database = requireScope(input.user, input.schoolId, input.schoolYearId);
  const name = input.name.trim();
  if (!name) throw new Error("Le nom du cours est obligatoire.");
  const id = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
  if (!id) throw new Error("Le nom du cours est invalide.");
  const now = new Date().toISOString();
  await setDoc(doc(database, "subjects", `${input.schoolId}__${input.schoolYearId}__${id}`), { schoolId: input.schoolId, schoolYearId: input.schoolYearId, name, active: true, createdAt: now, updatedAt: now, createdBy: input.user.id }, { merge: false });
}

export async function savePedagogicalAssignment(input: { user: AppUser; schoolId: string; schoolYearId: string; teacherId: string; subjectId: string; classId: string; weeklyPeriods: number; blockSize?: 1 | 2; sessionPattern?: AssignmentSessionPattern | null; preferredRoomId?: string | null; titularClassId?: string | null; active: boolean; current?: PedagogicalAssignment }) {
  const database = requireScope(input.user, input.schoolId, input.schoolYearId);
  if (!input.teacherId || !input.subjectId || !input.classId) throw new Error("L’enseignant, le cours et la classe sont obligatoires.");
  const periodError = validateWeeklyPeriods(input.weeklyPeriods);
  if (periodError) throw new Error(periodError);
  const sessionPattern = input.sessionPattern === undefined ? normalizedSessionPattern(input.current?.sessionPattern) : normalizedSessionPattern(input.sessionPattern);
  const patternError = validateAssignmentSessionPattern(input.weeklyPeriods, sessionPattern);
  if (patternError) throw new Error(patternError);
  const targetId = pedagogicalAssignmentId(input);
  const now = new Date().toISOString();
  await withAlreadyModifiedMessage(input.schoolId, () => runTransaction(database, async (transaction) => {
    const teacherRef = doc(database, "teachers", input.teacherId);
    const oldTeacherRef = input.current && input.current.teacherId !== input.teacherId ? doc(database, "teachers", input.current.teacherId) : undefined;
    const subjectRef = doc(database, "subjects", input.subjectId);
    const classRef = doc(database, "classes", input.classId);
    const roomRef = input.preferredRoomId ? doc(database, "rooms", input.preferredRoomId) : undefined;
    const titularClassRef = input.titularClassId ? doc(database, "classes", input.titularClassId) : undefined;
    const targetRef = doc(database, "pedagogicalAssignments", targetId);
    const lockId = activeAssignmentLockId(input);
    const lockRef = doc(database, "pedagogicalAssignmentLocks", lockId);
    const titularRef = input.titularClassId ? doc(database, "classTitulars", `${input.schoolId}__${input.schoolYearId}__${input.titularClassId}`) : undefined;
    const previousTitularRef = input.current?.titularClassId && input.current.titularClassId !== input.titularClassId ? doc(database, "classTitulars", `${input.schoolId}__${input.schoolYearId}__${input.current.titularClassId}`) : undefined;
    // Do not read a target that may not exist: tenant-scoped read rules cannot
    // authorize a missing resource. The deterministic write remains validated
    // by the assignment create/update rules and the references read below.
    const [teacher, subject, schoolClass, room, titularClass, lock, titular, previousTitular, oldTeacher] = await Promise.all([transaction.get(teacherRef), transaction.get(subjectRef), transaction.get(classRef), roomRef ? transaction.get(roomRef) : Promise.resolve(undefined), titularClassRef ? transaction.get(titularClassRef) : Promise.resolve(undefined), transaction.get(lockRef), titularRef ? transaction.get(titularRef) : Promise.resolve(undefined), previousTitularRef ? transaction.get(previousTitularRef) : Promise.resolve(undefined), oldTeacherRef ? transaction.get(oldTeacherRef) : Promise.resolve(undefined)]);
    if (input.current) assertAssignmentUnchanged(await transaction.get(doc(database, "pedagogicalAssignments", input.current.id)), input.current, input.user.id);
    const teacherData = teacher.data();
    if (teacherData?.status === "inactive") throw new Error("Cet enseignant est archivé et ne peut plus recevoir de nouvelle affectation.");
    if (typeof teacherData?.userId === "string") {
      const teacherUser = await transaction.get(doc(database, "users", teacherData.userId));
      const teacherUserData = teacherUser.data();
      if (!teacherUser.exists() || teacherUserData?.schoolId !== input.schoolId || teacherUserData?.role !== "teacher" || teacherUserData?.status === "inactive" || teacherUserData?.active === false) {
        throw new Error("Cet enseignant est archivé et ne peut plus recevoir de nouvelle affectation.");
      }
    }
    const validReference = (snapshot: typeof teacher) => { const value = snapshot.data(); return snapshot.exists() && value?.schoolId === input.schoolId && value.schoolYearId === input.schoolYearId; };
    if (!validReference(teacher) || !validReference(subject) || !validReference(schoolClass)) throw new Error("Une référence pédagogique est inconnue ou hors périmètre.");
    if (oldTeacher && !validReference(oldTeacher)) throw new Error("L'ancien profil enseignant est inconnu ou hors périmètre.");
    if (room && (!room.exists() || room.data()?.schoolId !== input.schoolId || room.data()?.schoolYearId !== input.schoolYearId || room.data()?.active !== true)) throw new Error("La salle préférée est inconnue, inactive ou hors périmètre.");
    if (titularClass && (!titularClass.exists() || titularClass.data()?.schoolId !== input.schoolId || titularClass.data()?.schoolYearId !== input.schoolYearId || titularClass.data()?.active === false)) throw new Error("La classe de titulariat est inconnue, inactive ou hors périmètre.");
    if (input.active && lock.exists() && (!input.current || lock.data()?.assignmentId !== input.current.id)) {
      const lockedAssignment = await transaction.get(doc(database, "pedagogicalAssignments", String(lock.data()?.assignmentId ?? "")));
      if (!lockedAssignment.exists() || lockedAssignment.data()?.active !== false) throw new Error("Ce cours est déjà affecté activement à cette classe.");
    }
    if (titular?.exists() && titular.data()?.assignmentId !== input.current?.id) throw new Error("Cette classe opérationnelle possède déjà un titulaire actif.");
    const payload = { id: targetId, schoolId: input.schoolId, schoolYearId: input.schoolYearId, teacherId: input.teacherId, subjectId: input.subjectId, classId: input.classId, weeklyPeriods: input.weeklyPeriods, blockSize: input.sessionPattern !== undefined ? 1 : input.blockSize ?? input.current?.blockSize ?? 1, ...(sessionPattern ? { sessionPattern } : {}), preferredRoomId: input.preferredRoomId ?? input.current?.preferredRoomId ?? null, titularClassId: input.titularClassId ?? null, active: input.active, createdAt: input.current?.createdAt ?? now, updatedAt: now, createdBy: input.current?.createdBy ?? input.user.id, updatedBy: input.user.id };
    if (input.current && input.current.id !== targetId) transaction.update(doc(database, "pedagogicalAssignments", input.current.id), { active: false, updatedAt: now, updatedBy: input.user.id });
    transaction.set(targetRef, payload);
    const storageAssignmentIds = updatedStorageAssignmentIds(teacherData?.storageAssignmentIds, input.active ? [targetId] : [], [input.current?.teacherId === input.teacherId ? input.current.id : undefined, ...(input.active ? [] : [targetId])].filter((id): id is string => Boolean(id) && id !== (input.active ? targetId : "")));
    if (storageAssignmentIds) transaction.update(teacherRef, { storageAssignmentIds });
    if (oldTeacherRef && oldTeacher && input.current) {
      const oldStorageAssignmentIds = updatedStorageAssignmentIds(oldTeacher.data()?.storageAssignmentIds, [], [input.current.id]);
      if (oldStorageAssignmentIds) transaction.update(oldTeacherRef, { storageAssignmentIds: oldStorageAssignmentIds });
    }
    if (input.active) transaction.set(lockRef, { id: lockId, schoolId: input.schoolId, schoolYearId: input.schoolYearId, subjectId: input.subjectId, classId: input.classId, teacherId: input.teacherId, assignmentId: targetId, updatedAt: now, updatedBy: input.user.id });
    if (previousTitularRef && previousTitular?.exists()) transaction.delete(previousTitularRef);
    if (titularRef) transaction.set(titularRef, { id: `${input.schoolId}__${input.schoolYearId}__${input.titularClassId}`, schoolId: input.schoolId, schoolYearId: input.schoolYearId, classId: input.titularClassId, teacherId: input.teacherId, assignmentId: targetId, active: input.active, updatedAt: now, updatedBy: input.user.id });
  }));
}

export async function renameStudySubject(input: { user: AppUser; schoolId: string; schoolYearId: string; subjectId: string; name: string }) {
  const database = requireScope(input.user, input.schoolId, input.schoolYearId);
  const name = input.name.trim();
  if (!input.subjectId) throw new Error("Sélectionnez le cours à modifier.");
  if (!name) throw new Error("Le nom du cours est obligatoire.");
  const reference = doc(database, "subjects", input.subjectId);
  await runTransaction(database, async (transaction) => {
    const snapshot = await transaction.get(reference);
    const subject = snapshot.data();
    if (!snapshot.exists() || subject?.schoolId !== input.schoolId || subject?.schoolYearId !== input.schoolYearId) throw new Error("Ce cours est inconnu ou hors périmètre.");
    if (subject.active !== true) throw new Error("Un cours inactif ne peut pas être renommé.");
    if (subject.name === name) throw new Error("Le nouveau nom est identique au nom actuel.");
    transaction.update(reference, { name, updatedAt: new Date().toISOString() });
  });
}

export async function savePedagogicalAssignments(input: { user: AppUser; schoolId: string; schoolYearId: string; teacherId: string; subjectIds: string[]; classIds: string[]; classSelections?: AssignmentClassSelection[]; knownClasses?: StudyClass[]; legacyClasses?: Array<Pick<StudyClass, "id" | "name" | "schoolId" | "schoolYearId" | "section" | "option" | "parentClassId" | "classOptionKey" | "subClassLabel" | "vacation" | "saturdayVacation" | "saturdayEnabled">>; weeklyPeriods: number; sessionPattern?: AssignmentSessionPattern | null; titularClassId?: string | null; titularClassIds?: string[]; existingTitulars?: ClassTitular[]; active: boolean; current?: PedagogicalAssignment }) {
  const database = requireScope(input.user, input.schoolId, input.schoolYearId);
  const subjectIds = [...new Set(input.subjectIds.filter(Boolean))];
  const classIds = [...new Set(input.classIds.filter(Boolean))];
  if (!input.teacherId || subjectIds.length === 0 || classIds.length === 0) throw new Error("L’enseignant, un cours et une classe sont obligatoires.");
  const periodError = validateWeeklyPeriods(input.weeklyPeriods);
  if (periodError) throw new Error(periodError);
  const sessionPattern = input.sessionPattern === undefined ? normalizedSessionPattern(input.current?.sessionPattern) : normalizedSessionPattern(input.sessionPattern);
  const patternError = validateAssignmentSessionPattern(input.weeklyPeriods, sessionPattern);
  if (patternError) throw new Error(patternError);
  const rawClassSelections: AssignmentClassSelection[] = input.classSelections?.length ? input.classSelections : classIds.map((classId) => ({ classId }));
  const classSelections: AssignmentClassSelection[] = rawClassSelections
    .map((selection) => ({ ...selection, targetOptionIds: selection.targetOptionIds ? [...new Set(selection.targetOptionIds)].sort() : undefined }));
  if (classSelections.length !== classIds.length || new Set(classSelections.map((item) => `${item.classId}|${assignmentStudentGroupKey(item) ?? "legacy"}`)).size !== classSelections.length) throw new Error("Une portée pédagogique de classe est dupliquée ou invalide.");
  if (input.knownClasses) {
    const scopeError = classSelections.map((selection) => validateAssignmentClassSelection(selection, input.knownClasses!)).find(Boolean);
    if (scopeError) throw new Error(scopeError);
  }
  const combinations = subjectIds.flatMap((subjectId) => classSelections.map((selection) => ({ subjectId, ...selection, studentGroupKey: assignmentStudentGroupKey(selection) })));
  const requestedTitularClassIds = input.titularClassIds ?? (input.titularClassId ? [input.titularClassId] : []);
  const titularClassIds = input.active ? [...new Set(requestedTitularClassIds.filter(Boolean))] : [];
  const allowedTitularClassIds = new Set(input.knownClasses
    ? operationalTitularClasses(classSelections, input.knownClasses).map((item) => item.id)
    : classIds);
  if (titularClassIds.some((id) => !allowedTitularClassIds.has(id))) throw new Error("Une classe titulaire doit faire partie des classes opérationnelles affectées.");
  const persistedClassIds = new Set([...classIds, ...titularClassIds]);
  const legacyClasses = (input.legacyClasses ?? []).filter((item, index, all) => persistedClassIds.has(item.id) && all.findIndex((candidate) => candidate.id === item.id) === index);
  if (legacyClasses.some((item) => item.schoolId !== input.schoolId || item.schoolYearId !== input.schoolYearId)) throw new Error("Une classe historique est hors périmètre.");
  const legacyClassIds = new Set(legacyClasses.map((item) => item.id));
  if (legacyClassIds.size !== legacyClasses.length || legacyClasses.some((item) => !item.name.trim())) throw new Error("Une classe historique est invalide.");
  const now = new Date().toISOString();
  const targets = combinations.map(({ subjectId, classId, courseScope, targetOptionIds, studentGroupKey }) => ({
    subjectId,
    classId,
    courseScope,
    targetOptionIds,
    studentGroupKey,
    assignmentId: pedagogicalAssignmentId({ schoolId: input.schoolId, schoolYearId: input.schoolYearId, teacherId: input.teacherId, subjectId, classId, courseScope, targetOptionIds, studentGroupKey }),
    lockId: activeAssignmentLockId({ schoolId: input.schoolId, schoolYearId: input.schoolYearId, subjectId, classId, courseScope, targetOptionIds, studentGroupKey }),
  }));
  const knownClassById = new Map((input.knownClasses ?? []).map((item) => [item.id, item]));
  const targetForTitularClass = (titularClassId: string) => {
    const titularClass = knownClassById.get(titularClassId);
    const baseClassId = titularClass ? baseStudyClassId(titularClass) : titularClassId;
    const optionId = titularClass ? classOptionId(titularClass) : undefined;
    return targets.find((target) => target.subjectId === subjectIds[0]
      && (target.classId === titularClassId || target.classId === baseClassId)
      && (!target.targetOptionIds?.length || Boolean(optionId && target.targetOptionIds.includes(optionId))));
  };
  await withAlreadyModifiedMessage(input.schoolId, () => runTransaction(database, async (transaction) => {
    const teacherRef = doc(database, "teachers", input.teacherId);
    const oldTeacherRef = input.current && input.current.teacherId !== input.teacherId ? doc(database, "teachers", input.current.teacherId) : undefined;
    const subjectRefs = subjectIds.map((id) => doc(database, "subjects", id));
    const modernClassRefs = [...persistedClassIds].filter((id) => !legacyClassIds.has(id)).map((id) => doc(database, "classes", id));
    const managedTitulars = (input.existingTitulars ?? []).filter((item) => item.schoolId === input.schoolId && item.schoolYearId === input.schoolYearId && item.active && (item.teacherId === input.teacherId || item.assignmentId === input.current?.id) && (allowedTitularClassIds.has(item.classId) || item.assignmentId === input.current?.id));
    const selectedTitularRefs = titularClassIds.map((id) => doc(database, "classTitulars", `${input.schoolId}__${input.schoolYearId}__${id}`));
    const removedTitulars = managedTitulars.filter((item) => !titularClassIds.includes(item.classId));
    const removedTitularRefs = removedTitulars.map((item) => doc(database, "classTitulars", item.id));
    const lockRefs = targets.map((target) => doc(database, "pedagogicalAssignmentLocks", target.lockId));
    const [teacher, ...references] = await Promise.all([transaction.get(teacherRef), ...subjectRefs.map((ref) => transaction.get(ref)), ...modernClassRefs.map((ref) => transaction.get(ref)), ...selectedTitularRefs.map((ref) => transaction.get(ref)), ...removedTitularRefs.map((ref) => transaction.get(ref)), ...lockRefs.map((ref) => transaction.get(ref)), ...(oldTeacherRef ? [transaction.get(oldTeacherRef)] : [])]);
    if (input.current) assertAssignmentUnchanged(await transaction.get(doc(database, "pedagogicalAssignments", input.current.id)), input.current, input.user.id);
    const oldTeacher = oldTeacherRef ? references.at(-1) : undefined;
    const validReference = (snapshot: typeof teacher) => snapshot.exists() && snapshot.data()?.schoolId === input.schoolId && snapshot.data()?.schoolYearId === input.schoolYearId;
    if (!validReference(teacher) || teacher.data()?.status === "inactive" || references.slice(0, subjectRefs.length + modernClassRefs.length).some((snapshot) => !validReference(snapshot))) throw new Error("Une référence pédagogique est inconnue, inactive ou hors périmètre.");
    if (oldTeacher && !validReference(oldTeacher)) throw new Error("L'ancien profil enseignant est inconnu ou hors périmètre.");
    if (typeof teacher.data()?.userId === "string") {
      const teacherUser = await transaction.get(doc(database, "users", teacher.data()?.userId));
      const profile = teacherUser.data();
      if (!teacherUser.exists() || profile?.schoolId !== input.schoolId || profile?.role !== "teacher" || profile?.status === "inactive" || profile?.active === false) throw new Error("Cet enseignant est archivé et ne peut plus recevoir de nouvelle affectation.");
    }
    const titularStart = subjectRefs.length + modernClassRefs.length;
    const selectedTitularSnapshots = references.slice(titularStart, titularStart + selectedTitularRefs.length);
    if (selectedTitularSnapshots.some((snapshot) => snapshot.exists() && snapshot.data()?.active !== false && snapshot.data()?.teacherId !== input.teacherId)) throw new Error("Une classe opérationnelle sélectionnée possède déjà un autre titulaire actif.");
    const removedTitularSnapshots = references.slice(titularStart + selectedTitularRefs.length, titularStart + selectedTitularRefs.length + removedTitularRefs.length);
    const lockStart = titularStart + selectedTitularRefs.length + removedTitularRefs.length;
    const lockSnapshots = references.slice(lockStart, lockStart + lockRefs.length);
    const occupiedLocks = lockSnapshots.filter((snapshot) => snapshot.exists() && (!input.current || snapshot.data()?.assignmentId !== input.current.id));
    if (input.active && occupiedLocks.length > 0) {
      const lockedAssignments = await Promise.all(occupiedLocks.map((snapshot) => transaction.get(doc(database, "pedagogicalAssignments", String(snapshot.data()?.assignmentId ?? "")))));
      if (lockedAssignments.some((snapshot) => !snapshot.exists() || snapshot.data()?.active !== false)) throw new Error("Ce cours est déjà affecté activement à cette classe.");
    }
    legacyClasses.forEach((schoolClass) => transaction.set(doc(database, "classes", schoolClass.id), {
      id: schoolClass.id,
      schoolId: input.schoolId,
      schoolYearId: input.schoolYearId,
      name: schoolClass.name.trim(),
      active: true,
      ...(schoolClass.parentClassId ? { parentClassId: schoolClass.parentClassId } : {}),
      ...(schoolClass.classOptionKey ? { classOptionKey: schoolClass.classOptionKey } : {}),
      ...(schoolClass.subClassLabel ? { subClassLabel: schoolClass.subClassLabel } : {}),
      ...(schoolClass.option ? { option: schoolClass.option } : {}),
      ...(schoolClass.vacation ? { vacation: schoolClass.vacation } : {}),
      ...(schoolClass.saturdayEnabled !== undefined ? { saturdayEnabled: schoolClass.saturdayEnabled } : {}),
      ...(schoolClass.saturdayVacation !== undefined ? { saturdayVacation: schoolClass.saturdayVacation } : {}),
      createdBy: input.user.id,
      createdAt: now,
      updatedAt: now,
    }));
    const targetIds = new Set(targets.map((target) => target.assignmentId));
    if (input.current && !targetIds.has(input.current.id)) transaction.update(doc(database, "pedagogicalAssignments", input.current.id), { active: false, updatedAt: now, updatedBy: input.user.id, titularClassId: null });
    const revokedIds = [input.current?.teacherId === input.teacherId ? input.current.id : undefined, ...(!input.active ? [...targetIds] : [])]
      .filter((id): id is string => typeof id === "string" && id.length > 0)
      .filter((id) => !input.active || !targetIds.has(id));
    const storageAssignmentIds = updatedStorageAssignmentIds(teacher.data()?.storageAssignmentIds, input.active ? [...targetIds] : [], revokedIds);
    if (storageAssignmentIds) transaction.update(teacherRef, { storageAssignmentIds });
    if (oldTeacherRef && oldTeacher && input.current) {
      const oldStorageAssignmentIds = updatedStorageAssignmentIds(oldTeacher.data()?.storageAssignmentIds, [], [input.current.id]);
      if (oldStorageAssignmentIds) transaction.update(oldTeacherRef, { storageAssignmentIds: oldStorageAssignmentIds });
    }
    removedTitularRefs.forEach((reference, index) => {
      if (removedTitularSnapshots[index]?.exists() && removedTitularSnapshots[index].data()?.teacherId === removedTitulars[index].teacherId) transaction.delete(reference);
    });
    combinations.forEach(({ subjectId, classId, courseScope, targetOptionIds, studentGroupKey }) => {
      const id = pedagogicalAssignmentId({ schoolId: input.schoolId, schoolYearId: input.schoolYearId, teacherId: input.teacherId, subjectId, classId, courseScope, targetOptionIds, studentGroupKey });
      const titularClassId = subjectId === subjectIds[0]
        ? titularClassIds.find((candidate) => targetForTitularClass(candidate)?.assignmentId === id) ?? null
        : null;
      transaction.set(doc(database, "pedagogicalAssignments", id), { id, schoolId: input.schoolId, schoolYearId: input.schoolYearId, teacherId: input.teacherId, subjectId, classId, ...(courseScope ? { courseScope, targetOptionIds, studentGroupKey } : {}), weeklyPeriods: input.weeklyPeriods, blockSize: input.sessionPattern !== undefined ? 1 : id === input.current?.id ? input.current.blockSize ?? 1 : 1, ...(sessionPattern ? { sessionPattern } : {}), preferredRoomId: id === input.current?.id ? input.current.preferredRoomId ?? null : null, titularClassId, active: input.active, createdAt: id === input.current?.id ? input.current.createdAt : now, updatedAt: now, createdBy: id === input.current?.id ? input.current.createdBy : input.user.id, updatedBy: input.user.id });
    });
    targets.forEach((target, index) => {
      const lockRef = lockRefs[index];
      if (input.active) transaction.set(lockRef, { id: target.lockId, schoolId: input.schoolId, schoolYearId: input.schoolYearId, subjectId: target.subjectId, classId: target.classId, ...(target.studentGroupKey ? { courseScope: target.courseScope, targetOptionIds: target.targetOptionIds, studentGroupKey: target.studentGroupKey } : {}), teacherId: input.teacherId, assignmentId: target.assignmentId, updatedAt: now, updatedBy: input.user.id });
    });
    titularClassIds.forEach((classId, index) => {
      const id = `${input.schoolId}__${input.schoolYearId}__${classId}`;
      const assignmentId = targetForTitularClass(classId)?.assignmentId;
      if (!assignmentId) throw new Error("L’affectation titulaire est introuvable.");
      transaction.set(selectedTitularRefs[index], { id, schoolId: input.schoolId, schoolYearId: input.schoolYearId, classId, teacherId: input.teacherId, assignmentId, active: true, updatedAt: now, updatedBy: input.user.id });
    });
  }));
  return combinations.length;
}

export async function savePrimaryHomeroomAssignments(input: { user: AppUser; schoolId: string; schoolYearId: string; teacherId: string; subjectIds: string[]; classId: string; knownClasses?: StudyClass[]; legacyClass?: Pick<StudyClass, "id" | "name" | "schoolId" | "schoolYearId">; legacyClasses?: Array<Pick<StudyClass, "id" | "name" | "schoolId" | "schoolYearId" | "section" | "option" | "parentClassId" | "classOptionKey" | "subClassLabel" | "vacation" | "saturdayVacation" | "saturdayEnabled">>; titularClassIds?: string[]; existingTitulars?: ClassTitular[]; weeklyPeriods: number; sessionPattern?: AssignmentSessionPattern | null; active: boolean }) {
  const [firstSubjectId, ...remainingSubjectIds] = [...new Set(input.subjectIds.filter(Boolean))];
  if (!firstSubjectId) throw new Error("Aucun cours applicable à cette classe.");
  await savePedagogicalAssignments({ ...input, subjectIds: [firstSubjectId], classIds: [input.classId], legacyClasses: input.legacyClasses ?? (input.legacyClass ? [input.legacyClass] : []), titularClassIds: input.titularClassIds?.length ? input.titularClassIds : [input.classId] });
  for (let index = 0; index < remainingSubjectIds.length; index += 3) {
    await savePedagogicalAssignments({ ...input, subjectIds: remainingSubjectIds.slice(index, index + 3), classIds: [input.classId], legacyClasses: [], titularClassId: null, titularClassIds: [] });
  }
  return 1 + remainingSubjectIds.length;
}

export async function setPedagogicalAssignmentActive(user: AppUser, assignment: PedagogicalAssignment, active: boolean) {
  const database = requireScope(user, assignment.schoolId, assignment.schoolYearId);
  const lockId = activeAssignmentLockId(assignment);
  const assignmentRef = doc(database, "pedagogicalAssignments", assignment.id);
  const lockRef = doc(database, "pedagogicalAssignmentLocks", lockId);
  const now = new Date().toISOString();
  await withAlreadyModifiedMessage(assignment.schoolId, () => runTransaction(database, async (transaction) => {
    const teacherRef = doc(database, "teachers", assignment.teacherId);
    const [current, lock, teacher] = await Promise.all([transaction.get(assignmentRef), transaction.get(lockRef), transaction.get(teacherRef)]);
    if (!current.exists() || current.data()?.schoolId !== assignment.schoolId || current.data()?.schoolYearId !== assignment.schoolYearId) throw new Error("Cette affectation n’existe plus.");
    assertAssignmentUnchanged(current, assignment, user.id);
    if (!teacher.exists() || teacher.data()?.schoolId !== assignment.schoolId || teacher.data()?.schoolYearId !== assignment.schoolYearId) throw new Error("Profil enseignant invalide.");
    if (active && lock.exists() && lock.data()?.assignmentId !== assignment.id) {
      const lockedAssignment = await transaction.get(doc(database, "pedagogicalAssignments", String(lock.data()?.assignmentId ?? "")));
      if (!lockedAssignment.exists() || lockedAssignment.data()?.active !== false) throw new Error("Ce cours est déjà affecté activement à cette classe.");
    }
    transaction.update(assignmentRef, { active, updatedAt: now, updatedBy: user.id });
    const storageAssignmentIds = updatedStorageAssignmentIds(teacher.data()?.storageAssignmentIds, active ? [assignment.id] : [], active ? [] : [assignment.id]);
    if (storageAssignmentIds) transaction.update(teacherRef, { storageAssignmentIds });
    if (active) transaction.set(lockRef, { id: lockId, schoolId: assignment.schoolId, schoolYearId: assignment.schoolYearId, subjectId: assignment.subjectId, classId: assignment.classId, ...(assignment.studentGroupKey ? { courseScope: assignment.courseScope, targetOptionIds: assignment.targetOptionIds, studentGroupKey: assignment.studentGroupKey } : {}), teacherId: assignment.teacherId, assignmentId: assignment.id, updatedAt: now, updatedBy: user.id });
  }));
}

export async function setPedagogicalAssignmentBlockSize(user:AppUser,assignment:PedagogicalAssignment,blockSize:1|2){const database=requireScope(user,assignment.schoolId,assignment.schoolYearId);if(blockSize===2&&assignment.weeklyPeriods%2!==0)throw new Error("Le volume hebdomadaire doit être pair pour un cours double.");await setDoc(doc(database,"pedagogicalAssignments",assignment.id),{blockSize,updatedAt:new Date().toISOString(),updatedBy:user.id},{merge:true});}
