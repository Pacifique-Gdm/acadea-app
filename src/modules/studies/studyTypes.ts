import type { SchoolSection } from "../../types";

export interface StudyTeacher {
  id: string;
  userId?: string;
  schoolId: string;
  schoolYearId: string;
  firstName: string;
  lastName: string;
  fullName: string;
  status: "active" | "inactive";
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  email?: string;
  phone?: string;
  section?: SchoolSection;
  sectionIds?: SchoolSection[];
}

export interface StudySubject {
  id: string;
  schoolId: string;
  schoolYearId: string;
  name: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  section?: SchoolSection;
  classIds?: string[];
}

export type StudyVacation = "morning" | "afternoon";
export type StudyDayVacation = StudyVacation | "full" | "none";

export interface StudyClass {
  id: string;
  schoolId: string;
  schoolYearId: string;
  name: string;
  active?: boolean;
  parentClassId?: string;
  classOptionKey?: string;
  subClassLabel?: string;
  section?: SchoolSection;
  option?: string;
  vacation?: StudyVacation;
  saturdayVacation?: StudyVacation | null;
  saturdayEnabled?: boolean;
  /** Explicit daily organization; absent on historical classes. */
  dayVacations?: Partial<Record<StudyDay, StudyDayVacation>>;
  updatedAt?: string;
}

export interface PedagogicalAssignment {
  id: string;
  schoolId: string;
  schoolYearId: string;
  teacherId: string;
  subjectId: string;
  classId: string;
  weeklyPeriods: number;
  /** Organisation explicite de séances indivisibles. Absente = répartition normale. */
  sessionPattern?: AssignmentSessionPattern;
  blockSize?: 1 | 2;
  preferredRoomId?: string | null;
  titularClassId?: string | null;
  /** Portée pédagogique définie pour cette classe. Absente sur les affectations historiques. */
  courseScope?: "common" | "option";
  /** Identifiants canoniques des groupes d'option qui suivent le cours ensemble. */
  targetOptionIds?: string[];
  /** Clé déterministe utilisée par l'identité et le verrou de l'affectation. */
  studentGroupKey?: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy: string;
}

export interface AssignmentSessionPattern {
  mode: "blocks";
  blocks: number[];
}

export interface ClassTitular {
  id: string;
  schoolId: string;
  schoolYearId: string;
  classId: string;
  teacherId: string;
  assignmentId: string;
  active: boolean;
  updatedAt: string;
  updatedBy: string;
}

export type StudyDay = "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday";
export type AvailabilityStatus = "available" | "unavailable" | "rest";
export interface TeacherAvailability { id:string; schoolId:string; schoolYearId:string; teacherId:string; dayOfWeek:StudyDay; status:AvailabilityStatus; startTime?:string; endTime?:string; active:boolean; createdBy:string; createdAt:string; updatedAt:string; }
export type SchedulePeriodType = "course" | "break" | "recess";
/** Heure d'une période : « 07:30 », « 08:20 ». */
export interface PeriodHours { startTime: string; endTime: string }
export interface SchedulePeriod { id:string; schoolId:string; schoolYearId:string; label:string; startTime:string; endTime:string; order:number; type:SchedulePeriodType; active:boolean; createdBy:string; createdAt:string; updatedAt:string; vacation?:StudyVacation; dayScope?:"weekdays"|"saturday"; /** Explicit operational-class/day pairs; absent on legacy shared periods. */ targetPairs?:string[]; /** Nouvelle heure en attente du prochain horaire (voir periodHours.ts) ; écrite par le serveur. */ nextHours?:PeriodHours; /** Heure d'avant, gardée pour chaque horaire déjà publié ; écrite par le serveur. */ publishedHours?:Record<string,PeriodHours>; }

/** Heures réservées sans cours ; sans `section`, pour toute l'école. Écrites par le serveur seulement. */
export interface BlockedHours { id: string; label: string; section?: SchoolSection; vacation?: StudyVacation; days: StudyDay[]; ranges: Array<{ startTime: string; endTime: string }>; updatedAt?: string; updatedBy?: string; }
/** Copie figée avec l'horaire. `free` : « classe|jour|période ». Absente des anciens horaires. */
export interface TimetableHourPlan { blocks: BlockedHours[]; free: string[]; }

export type TimetableStatus = "DRAFT" | "VALID" | "PUBLISHED";

/** Repère porté par l'horaire publié : il sera remplacé à cette date (F1, 26/12/2026). Écrit par le serveur. */
export interface TimetableNextChange { changeId: string; scheduleIds: string[]; version: number; effectiveFrom: string; /** Minuit, heure de l'école. */ startsAt: string; }

export interface Timetable {
  id: string;
  schoolId: string;
  schoolYearId: string;
  version: number;
  status: TimetableStatus;
  activeDraft: boolean;
  activePublished?: boolean;
  /** Lot R5 : section de l'horaire ; absent = horaire de toute l'école. */
  sectionId?: SchoolSection;
  /** Lot 4 : document d'un horaire de groupe (CTEB + Secondaire), rangé avec sa section dans `sectionId`. */
  sectionGroup?: "CTEB+Secondaire";
  persistenceState?: "PENDING" | "COMPLETE";
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  validatedAt?: string;
  validatedBy?: string;
  publishedAt?: string;
  publishedBy?: string;
  validationDigest?: string;
  /** Données de l’écran au moment de « Valider » (31/12/2026) : l’écran sait s’il faut revérifier. Le serveur, lui, refait toujours le contrôle. */
  validationFingerprint?: string;
  workflowVersion?: number;
  hourPlan?: TimetableHourPlan;
  /** F1 : changement d'un horaire déjà publié, avec sa date de départ (AAAA-MM-JJ). Absents des autres horaires. */
  effectiveFrom?: string;
  changeId?: string;
  changeState?: "scheduled" | "applied" | "cancelled";
  /** Horaires publiés que cette version remplace. */
  replaces?: string[];
  /** Horaire préparé ou ancienne version dont celle-ci est la copie. */
  restoredFrom?: string[];
  /** Nouvelles heures de périodes, en vigueur seulement à la date de départ. */
  plannedHours?: Record<string, PeriodHours>;
  /** Nombre de messages envoyés, écrit par le serveur. */
  changeNotices?: { teachers: number; parents: number };
  nextChange?: TimetableNextChange;
  generationMetadata: {
    algorithm: "deterministic-backtracking";
    exploredBranches: number;
    durationMs: number;
    maxSameAssignmentPeriodsPerDay: number;
    sourceFingerprint?: string;
  };
}

export interface TimetableEntry {
  id: string;
  scheduleId: string;
  schoolId: string;
  schoolYearId: string;
  classId: string;
  teacherId: string;
  subjectId: string;
  assignmentId: string;
  courseScope?: "common" | "option";
  targetOptionIds?: string[];
  studentGroupKey?: string;
  dayOfWeek: StudyDay;
  periodId: string;
  roomId: string | null;
  blockId?: string;
  active?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StudyRoom { id:string; schoolId:string; schoolYearId:string; name:string; active:boolean; createdBy:string; createdAt:string; updatedAt:string; }

export type ScheduleValidationCode = "EMPTY_TIMETABLE" | "NON_SCHOOL_DAY" | "INVALID_ROOM" | "INVALID_TIME" | "TEACHER_OVERLAP" | "CLASS_OVERLAP" | "ROOM_OVERLAP" | "TEACHER_UNAVAILABLE" | "REST_DAY" | "NON_TEACHING_PERIOD" | "BLOCKED_HOUR" | "CLASS_VACATION" | "WEEKLY_VOLUME_MISMATCH" | "DAILY_ASSIGNMENT_LIMIT" | "DOUBLE_PERIOD_BROKEN" | "SESSION_PATTERN_BROKEN" | "INVALID_ASSIGNMENT" | "INVALID_SCOPE";
export interface ScheduleValidationIssue { code: ScheduleValidationCode; message: string; entityId?: string; day?: StudyDay; periodId?: string; metadata?: Record<string, unknown>; }
export interface ScheduleValidationReport { valid: boolean; errors: ScheduleValidationIssue[]; warnings: ScheduleValidationIssue[]; metrics: { entries: number; assignments: number; teachers: number; classes: number; rooms: number; }; }
