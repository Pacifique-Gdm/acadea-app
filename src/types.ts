export type Role = "super_admin" | "coordination_admin" | "sub_coordination_admin" | "school_admin" | "cashier" | "discipline_director" | "study_director" | "secretary" | "teacher" | "parent" | "pedagogical_advisor" | "orientation_advisor";

export type SchoolClass =
  | "Maternelle 1"
  | "Maternelle 2"
  | "Maternelle 3"
  | "1ère Primaire"
  | "2ème Primaire"
  | "3ème Primaire"
  | "4ème Primaire"
  | "5ème Primaire"
  | "6ème Primaire"
  | "7ème CTEB"
  | "8ème CTEB"
  | "1ère Humanité"
  | "2ème Humanité"
  | "3ème Humanité"
  | "4ème Humanité";

export type FeeKind = "Minerval" | "Fourniture" | string;
export type StudentStatus = "ACTIVE" | "TRANSFERRED" | "DROPPED" | "DECEASED";
export type StudentExitReason = "Abandon" | "Mutation" | "Exclusion" | "Décès" | "Fin de scolarité" | "Erreur administrative" | "Autre";
export type SchoolSection = "Maternelle" | "Primaire" | "CTEB" | "Secondaire";
export type HumanityOption = "Littéraire" | "Sciences" | "Pédagogique" | "Commerciale" | string;

export interface AppUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  coordinationId?: string;
  subCoordinationId?: string;
  schoolId?: string;
  /** Périmètre métier facultatif pour compatibilité avec les comptes historiques. */
  section?: SchoolSection;
  /** Périmètre multi-sections. `section` reste lu pour les comptes historiques. */
  sectionIds?: SchoolSection[];
  /** Sections telles qu'écrites sur le compte (avant normalisation), lues comme la règle du calendrier. */
  recordedSectionIds?: string[];
  /** Lot 2 : fonction affichée d'un compte study_director (absente = Directeur des études). */
  studyFunction?: string;
  /** 19/12/2026 : matricule du personnel (PER-NNNNNN), écrit par le serveur à la création ou à la modification. */
  matricule?: string;
  activeSchoolYearId?: string;
  parentId?: string;
  studentIds?: string[];
  status?: "active" | "inactive";
  active?: boolean;
  phone?: string;
  address?: string;
  /** 10/12/2026 : les 3 cases du nom et le sexe (comptes créés ou modifiés depuis) ; `name` reste le nom affiché. */
  lastName?: string;
  middleName?: string | null;
  firstName?: string | null;
  gender?: string;
  /** 23/12/2026 (« Sexe obligatoire ») : sexe mis « Masculin » par défaut, à vérifier par l'école. */
  sexToVerify?: boolean;
  createdAt?: string;
  lastLoginAt?: string;
  removedAt?: string;
  removedBy?: string;
  archivedAt?: string;
  archivedBy?: string;
  reactivatedAt?: string;
  reactivatedBy?: string;
}

export interface School {
  id: string;
  schoolId?: string;
  name: string;
  motto?: string;
  address: string;
  phone: string;
  email: string;
  currency?: "USD" | "CDF";
  /** Ancien emplacement du logo (avant qu'il soit rangé dans `schoolLogos`). */
  logoUrl?: string;
  /** Repère du logo rangé dans `schoolLogos/{id}` ; vide s'il n'y a pas de logo. */
  logoVersion?: string;
  acronym?: string;
  timeZone?: string;
  educationLevels?: string[];
  schoolOptions?: string[];
  /** Libellés visibles indexés par la valeur historique stable de l'option. */
  schoolOptionDisplayNames?: Record<string, string>;
  schoolType?: "Maternelle" | "Primaire" | "CTEB" | "Secondaire" | "Primaire uniquement" | "CTEB uniquement" | "Secondaire uniquement" | "CTEB et Secondaire" | "Mixte";
  createdAt?: string;
  createdBy?: string;
  mainAdminId?: string;
  updatedAt?: string;
  updatedBy?: string;
  activeSchoolYearId: string;
  activeCoordinationId?: string | null;
  status: "active" | "suspended" | "inactive" | "deleting";
  deletion?: {
    status: "running" | "failed";
    startedAt: string;
    startedBy: string;
    failedAt?: string;
    failedStep?: string;
  };
  subscriptionPlan: "Starter" | "Standard" | "Premium";
  subscriptionStatus?: "active" | "suspended" | "expired";
  subscriptionAmount: number;
  aiAssistant?: {
    enabled: boolean;
    monthlyLimit?: number;
    monthlyUsage?: number;
    usageMonth?: string;
    updatedAt?: string | { seconds: number; nanoseconds: number };
    updatedBy?: string;
  };
}

export interface SchoolYear {
  id: string;
  schoolId: string;
  name: string;
  startsAt: string;
  endsAt: string;
  status: "active" | "archived" | "draft";
  /** Devise monétaire propre à l'année. Absente uniquement sur les données historiques. */
  currency?: "USD" | "CDF";
  studentsImportedFromArchivedYear?: boolean;
  studentsImportedFromYearId?: string;
  studentsImportedAt?: string;
  /** Passage d'année : écrit par le serveur (« IN_PROGRESS » si un passage terminé a dû être repris). */
  annualImportStatus?: "IN_PROGRESS" | "COMPLETED";
  /** Carte « Passage d'année » : écrit par le serveur à la première étape enregistrée. */
  yearPassageStartedAt?: string;
  /** Année ouverte par la Coordination : son nom et son auteur, écrits par le serveur. */
  openedByCoordinationName?: string;
  createdBy?: string;
  customFeeKindChoices?: FeeKind[];
}

export interface Student {
  /** Server-maintained financial projection; no confidential administrative data. */
  financialSupport?: Record<string, { id: string; schoolYearId: string; thirdPartyName: string; lines: Record<string, { reductionMinor: number; commitmentMinor: number }> }>;
  id: string;
  schoolId: string;
  schoolYearId: string;
  annee_scolaire_id?: string;
  matricule: string;
  nom: string;
  postnom: string;
  prenom: string;
  sexe: "M" | "F";
  /** 23/12/2026 (« Sexe obligatoire ») : import Excel sans sexe, « Masculin » par défaut, à vérifier par l'école. */
  sexToVerify?: boolean;
  birthDate: string;
  address: string;
  phone: string;
  className: SchoolClass;
  /** Structured class references. Optional for backward compatibility. */
  classId?: string;
  subClassId?: string;
  /** Passage d'année (1.74.0) : lettre de l'an dernier, seulement proposée dans « Élèves à placer ». */
  previousSubClassLabel?: string;
  /** Stable option identity used to scope secondary subclasses. */
  classOptionKey?: string;
  section?: SchoolSection;
  option?: HumanityOption;
  status?: StudentStatus;
  exitReason?: StudentExitReason;
  exitReasonDetails?: string;
  deletedAt?: string;
  photoUrl?: string;
  /** Photo dans Firebase Storage (lot 9), lue avec l'identité de l'utilisateur. */
  photoPath?: string;
  /** Adresse temporaire fournie par le serveur (liste enseignant) ; jamais enregistrée. */
  photoStorageUrl?: string;
  parentId?: string;
  /** Import Excel (variante B) : élève créé sans classe, à placer ; aucun frais tant qu'il n'est pas placé. */
  toPlace?: boolean;
  /** Classe écrite dans le fichier importé (« 1ère Sciences »), seulement montrée. */
  importedClassLabel?: string;
  biometric?: StudentBiometric;
  importedFromStudentId?: string;
  importedFromSchoolYearId?: string;
  terminalDecision?: {
    type: "completed" | "reenrolled";
    decidedBy: string;
    decidedAt: string;
    sourceSchoolYearId: string;
    targetSchoolYearId?: string;
    targetStudentId?: string;
  };
  /** Repère posé par le passage d'année (lot 20) quand l'élève quitte l'école :
   * permet la reprise sans doublon et garde les valeurs d'avant l'archivage. */
  annualExit?: {
    jobId: string;
    kind: "finalist" | "missing-class" | "missing-option" | "missing-cycle" | "exam-pending";
    groupKey?: string;
    sourceSchoolYearId: string;
    targetSchoolYearId: string;
    decidedBy: string;
    decidedAt: string;
    previous: Record<string, unknown>;
  };
  /** Préfixes normalisés utilisés exclusivement par la recherche paginée Firestore. */
  searchPrefixes?: string[];
  /** État d'archivage dénormalisé pour les filtres serveur. */
  searchArchived?: boolean;
  /** Clé canonique nom/postnom/prénom utilisée pour la pagination alphabétique globale. */
  sortName?: string;
}

export type FingerprintStatus = "not_enrolled" | "enrolled" | "disabled";
export type CardStatus = "not_assigned" | "assigned" | "disabled";

export interface StudentBiometric {
  fingerprintStatus: FingerprintStatus;
  fingerprintUpdatedAt: string | null;
  cardStatus: CardStatus;
  cardUid: string | null;
  cardUpdatedAt: string | null;
}

export interface ParentProfile {
  id: string;
  schoolId: string;
  schoolYearId: string;
  userId: string;
  fullName: string;
  /** 10/12/2026 : les 3 cases du nom et le sexe (fiches créées ou modifiées depuis). */
  lastName?: string;
  middleName?: string;
  firstName?: string;
  gender?: string;
  phone: string;
  email: string;
  address: string;
  studentIds: string[];
  status: "active" | "inactive";
}

export interface FeeType {
  id: string;
  schoolId: string;
  schoolYearId: string;
  name: FeeKind;
  amount: number;
  className?: SchoolClass;
  classOptionKey?: string;
  /** Absent = Oui : le reste non payé devient un arriéré au passage d'année. Changé par le serveur seul. */
  carryArrears?: boolean;
}

export interface Payment {
  supportDecisionId?: string;
  id: string;
  schoolId: string;
  schoolYearId: string;
  studentId: string;
  parentId?: string;
  feeTypeId: string;
  /** For an arrears payment, schoolYearId/studentId remain the origin debt. */
  collectionSchoolYearId?: string;
  currentStudentId?: string;
  /** Lot 21 : paiement d'une dette par un ancien élève (élève archivé). */
  formerStudent?: boolean;
  formerStudentId?: string;
  debtSchoolYearName?: string;
  feeName?: string;
  currency?: "USD" | "CDF";
  amount: number;
  paidAt: string;
  createdAt?: string;
  /** Saisie hors ligne : moment de la saisie sur le téléphone (paidAt = ce jour-là ; createdAt = envoi). */
  offlineProposal?: boolean;
  proposedAt?: string | null;
  receiptNumber?: string;
  cashierName: string;
  note?: string;
  updatedAt?: string;
  correctionReason?: string;
  createdBy?: string;
  updatedBy?: string;
    provenance?: "financial-api" | "personnel-payroll";
  clientRequestIdHash?: string;
  /** Lot E : paiement coupé lors d'un changement de classe (même reçu que le paiement d'origine). */
  splitFromPaymentId?: string;
  classChangeHistory?: { classChangeId: string; fromFeeTypeId: string; fromAmount: number; fromClassName: string; toClassName: string; at: string; by: string }[];
  /** Lot F : part remboursée au parent lors d'un changement de classe (reste sur l'ancien frais). */
  refundedAmount?: number;
  refundedByClassChangeId?: string;
}

/** 1.74.0, étape 3 : élève de 4ème Humanité en attente des résultats de l'Examen d'État.
 * Document examPendingStudents/{id} de la NOUVELLE année, écrit par le serveur seulement.
 * Ce n'est pas une fiche élève : aucun frais, aucun effectif, aucune liste de classe. */
export interface ExamPendingStudent {
  id: string;
  schoolId: string;
  schoolYearId: string;
  sourceStudentId: string;
  sourceSchoolYearId: string;
  matricule?: string;
  nom: string;
  postnom?: string;
  prenom: string;
  className: string;
  section?: string;
  option?: string;
  previousSubClassLabel?: string;
  status: "pending" | "passed" | "resumed";
  targetStudentId?: string;
}

export interface SchoolClassRecord {
  id: string;
  schoolId: string;
  schoolYearId: string;
  name: string;
  section?: SchoolSection;
  option?: string;
  vacation?: "morning" | "afternoon";
  saturdayVacation?: "morning" | "afternoon" | null;
  saturdayEnabled?: boolean;
  /** Optional per-day study schedule; legacy classes use vacation/saturdayVacation. */
  dayVacations?: Partial<Record<"monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday", "morning" | "afternoon" | "full" | "none">>;
  active?: boolean;
  parentClassId?: string;
  /** Operational parent option for a secondary subclass. */
  classOptionKey?: string;
  subClassLabel?: string;
}

export interface CoordinationYearGovernance {
  operationId: string;
  status: "closed" | "reactivated" | "superseded";
  years: Array<{ schoolId: string; schoolYearId: string }>;
  closedAt: string;
  closedBy: string;
  reactivatedAt?: string;
  reactivatedBy?: string;
  supersededAt?: string;
  supersededBy?: string;
}

export interface Coordination {
  id: string;
  name: string;
  code?: string;
  status: "active" | "inactive" | "archived";
  logoUrl?: string;
  phone?: string;
  email?: string;
  address?: string;
  principalCoordinatorUserId?: string;
  referenceSchoolYear?: string;
  yearGovernance?: CoordinationYearGovernance;
  createdAt?: string;
  createdBy?: string;
  updatedAt?: string;
  updatedBy?: string;
  archivedAt?: string;
  archivedBy?: string;
}

export interface CoordinationSchool {
  id: string;
  coordinationId: string;
  schoolId: string;
  active: boolean;
  addedAt: string;
  addedBy: string;
  removedAt?: string;
  removedBy?: string;
}

export interface SubCoordination {
  id: string;
  coordinationId: string;
  coordinatorUserId: string;
  circumscription: string;
  status: "active" | "archived";
  active: boolean;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  archivedAt?: string | null;
  archivedBy?: string | null;
  reactivatedAt?: string | null;
  reactivatedBy?: string | null;
}

export interface SubCoordinationSchool {
  id: string;
  coordinationId: string;
  subCoordinationId: string;
  schoolId: string;
  active: boolean;
  addedAt: string;
  addedBy: string;
  removedAt?: string | null;
  removedBy?: string | null;
}

export interface PersonnelProfile {
  id: string;
  schoolId: string;
  personnelId: string;
  matricule: string;
  photoUrl?: string;
  photoPath?: string;
  lastName?: string;
  middleName?: string;
  firstName?: string;
  jobTitle?: string;
  gender?: "F" | "M" | "Autre";
  /** 23/12/2026 (« Sexe obligatoire ») : sexe mis « Masculin » par défaut, à vérifier par l'école. */
  sexToVerify?: boolean;
  birthDate?: string;
  birthPlace?: string;
  address?: string;
  engagementDate?: string;
  contractType?: string;
  educationLevel?: string;
  diploma?: string;
  specialty?: string;
  trainingInstitution?: string;
  graduationYear?: number;
  emergencyContactName?: string;
  emergencyContactRelationship?: string;
  emergencyContactPhone?: string;
  observations?: string;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

/** Fiche administrative autonome : aucun document users ni identité Firebase Auth. */
export interface ServicePersonnel extends PersonnelProfile {
  kind: "service";
  name: string;
  phone: string;
  jobTitle: string;
  status: "active" | "inactive";
  active: boolean;
  section?: SchoolSection | null;
  sectionIds?: SchoolSection[];
}

export interface PersonnelPayment {
  id: string;
  schoolId: string;
  schoolYearId: string;
  beneficiaryId: string;
  beneficiaryName: string;
  beneficiaryJobTitle: string;
  beneficiaryHasAccount: boolean;
  kind: "salary" | "bonus" | "advance";
  periodMonth?: number;
  periodYear?: number;
  paidAt: string;
  currency: "CDF" | "USD";
  reference: string;
  amount: number;
  recoveredAmount: number;
  recoveries: Array<{ advanceId: string; reference: string; paidAt: string; amount: number }>;
  recoveryHistory?: Array<{ paymentId: string; reference: string; paidAt: string; amount: number }>;
  deduction: number;
  deductionReason: string;
  cnss: number;
  tax: number;
  netPaid: number;
  description: string;
  expenseId: string;
  createdAt: string;
  createdBy: string;
}

export interface Expense {
  id: string;
  schoolId: string;
  schoolYearId: string;
  amount: number;
    currency?: "USD" | "CDF";
  category: string;
  /** Précision obligatoire pour la nature « Autre ». */
  categoryDetail?: string;
  description: string;
  beneficiary?: string;
  paymentMethod?: string;
  reference?: string;
  spentAt: string;
  createdAt: string;
  cashierName: string;
  updatedAt?: string;
  correctionReason?: string;
  createdBy?: string;
  updatedBy?: string;
  provenance?: "financial-api";
  clientRequestIdHash?: string;
    personnelPaymentId?: string;
}

export interface CashInflow {
  id: string;
  schoolId: string;
  schoolYearId: string;
  category: "Subvention" | "Don" | "Frais de fonctionnement" | "Autres";
  /** Précision obligatoire pour les nouvelles entrées « Autres » ; absente des archives. */
  categoryDetail?: string;
  amount: number;
  currency: "USD" | "CDF";
  entryDate: string;
  source: string;
  paymentMethod: string;
  description: string;
  reference?: string;
  createdAt: string;
  validatedAt: string;
  createdBy: string;
  cashierName: string;
  provenance: "financial-api";
  clientRequestIdHash: string;
}

export interface Message {
  id: string;
  schoolId: string;
  schoolYearId: string;
  senderId: string;
  senderName?: string;
  senderRole?: "parent" | "school_admin" | "cashier" | "discipline_director" | "study_director" | "secretary" | "teacher" | "coordination_admin" | "sub_coordination_admin" | "super_admin";
  /** Lot 23 : message du Super administrateur ou réponse à celui-ci. */
  platformMessage?: boolean;
  /** Lot 25 : « À : … » affiché chez l'expéditeur (nom et rôle, ou « 412 parents »). */
  recipientLabel?: string;
  /** Lot 25 : copie unique d'un envoi groupé dans la messagerie de l'expéditeur. */
  senderCopy?: boolean;
  groupId?: string;
  replyToMessageId?: string;
  /** 17/12/2026 : message transféré (écrit par le serveur seulement) : message et auteur d'origine. */
  forwardedFromMessageId?: string;
  forwardedOriginalSenderName?: string;
  forwardedOriginalSenderRole?: string;
  forwardedOriginalCreatedAt?: string;
  /** Transfert en chaîne : qui a transféré, dans l'ordre (écrit par le serveur seulement). */
  forwardChain?: { userId: string; name: string; role: string; forwardedAt: string }[];
  participantIds?: string[];
  recipientIds?: string[];
  recipientParentId: string | "all" | "school";
  schoolRecipient?: "admin" | "cashier" | "discipline" | "both";
  threadParentId?: string;
  threadId?: string;
  conversationId?: string;
  disciplineSanctionId?: string;
  subject: string;
  body: string;
  attachments?: MessageAttachment[];
  createdAt: string;
}

export interface MessageAttachment {
  name: string;
  type: string;
  size: number;
  path: string;
  url?: string; // Liens historiques uniquement ; les nouvelles lectures passent par l'API authentifiée.
}

export interface Conversation {
  id: string;
  schoolId: string;
  schoolYearId: string;
  threadId: string;
  participantIds?: string[];
  threadParentId: string;
  parentId: string;
  parentName?: string;
  schoolRecipient?: "admin" | "cashier" | "discipline" | "both";
  lastMessage: string;
  lastMessageAt: string;
  lastSenderId: string;
  lastSenderRole: "parent" | "school_admin" | "cashier" | "discipline_director" | "study_director" | "secretary" | "teacher";
  messageCount: number;
  unreadParentCount: number;
  unreadAdminCount: number;
  unreadCashierCount: number;
  unreadDisciplineCount?: number;
  createdAt: string;
  updatedAt: string;
  status: "active";
}

export interface AppNotification {
  id: string;
  schoolId: string;
  schoolYearId: string;
  recipientRole?: "parent" | "school";
  recipientUserId?: string;
  parentId?: string;
  studentId?: string;
  studentName?: string;
  messageId?: string;
  disciplineSanctionId?: string;
  attendanceId?: string;
  announcementId?: string;
  requestId?: string;
  publicationId?: string;
  /** Fiche de visite reçue par l'enseignant (type « class_visit »). */
  visitId?: string;
  slot?: "period_1" | "period_2" | "semester_1_exam" | "period_3" | "period_4" | "semester_2_exam";
  audienceRoles?: Array<"parent" | "school_admin" | "cashier" | "discipline_director" | "study_director" | "secretary">;
  audienceParentIds?: string[];
  audienceSchoolWide?: boolean;
  schoolRecipient?: "admin" | "cashier" | "discipline" | "both";
  type: "payment" | "financial_correction" | "message" | "valve" | "attendance" | "availability" | "observation" | "grade_publication" | "first_course" | "timetable_change" | "class_visit" | "student_absence" | "staff_meeting";
  module?: "payments" | "attendance" | "discipline" | "announcements" | "grades";
  event?: "payment_recorded" | "support_recorded" | "payment_corrected" | "personnel_payment_corrected" | "student_absent" | "student_late" | "attendance_verdict" | "terminal_down" | "terminal_back" | "arrival_time_missing" | "roll_call_list" | "roll_call_reminder" | "student_early_departure" | "staff_early_departure" | "discipline_incident_created" | "announcement_published" | "grades_published" | "timetable_changed" | "timetable_change_cancelled" | "student_absence_validated" | "student_absence_refused" | "student_absence_recorded" | "student_absence_revoked";
  /** Départs anticipés de ce message qui ont un motif : le motif lui-même est lu par le serveur, jamais écrit ici. */
  departuresWithReason?: { studentId: string; time: string }[];
  /** Élèves pas encore enregistrés au terminal, dans la liste d'après la récréation. */
  unregistered?: number;
  /** F1 : cours qui changent, écrits par le serveur (jamais le nom d'un enseignant pour un parent). */
  timetableChange?: { blocks: { intro: string; items: { label: string; before: string; after: string }[] }[]; closing?: string; signature?: string };
  effectiveFrom?: string;
  destination?: "/dashboard";
  title: string;
  body: string;
  createdAt: string;
  read: boolean;
}

export interface AuditLog {
  id: string;
  eventType?: string;
  coordinationId?: string;
  subCoordinationId?: string;
  schoolId?: string;
  schoolYearId?: string;
  actorId: string;
  subjectUserId?: string;
  actorRole?: AppUser["role"];
  actorName: string;
  resourceType?: string;
  resourceId?: string;
  source?: "server";
  metadata?: Record<string, string | number | boolean>;
  action: string;
  details?: string;
  createdAt: string;
}

export interface DisciplineSanction {
  id: string;
  schoolId: string;
  schoolYearId: string;
  studentId: string;
  studentName: string;
  classId?: string;
  className: string;
  reason: string;
  description: string;
  sanctionType: string;
  duration: number;
  startDate: string;
  expectedEndDate: string;
  actualEndDate?: string;
  observation?: string;
  status: "active" | "completed";
  recurrenceNumber: number;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  completedBy?: string;
  completedByName?: string;
  completedAt?: string;
}

export type ValvePublicationKind = "communique" | "palmares" | "points" | "image" | "liste" | "pdf" | "document" | "autre";
export type ValveVisibility = "all_parents" | SchoolSection | "class";

export interface ValvePublicationAttachment {
  name: string;
  type: string;
  url: string;
  path: string;
  size: number;
}

export interface ValvePublication {
  id: string;
  schoolId: string;
  schoolYearId: string;
  title: string;
  kind: ValvePublicationKind;
  visibility: ValveVisibility;
  targetClassKey?: string;
  /** Public lisible par les règles de sécurité : « Tous les parents ». */
  audienceAll?: boolean;
  /** Public lisible par les règles : parents concernés par une section ou une classe. */
  audienceParentIds?: string[];
  body: string;
  attachmentName?: string;
  attachmentType?: string;
  attachmentDataUrl?: string;
  attachmentUrl?: string;
  attachmentPath?: string;
  attachmentSize?: number;
  attachments?: ValvePublicationAttachment[];
  authorId: string;
  authorName: string;
  createdAt: string;
  updatedAt?: string;
}

export type AttendanceSource = "biometric" | "manual";
export type AttendanceStatus = "present" | "absent" | "late" | "excused";
export type AttendanceSchoolDay = "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday";

export interface AttendanceDaySchedule {
  normalArrival?: string;
  lateAfter?: string;
}

export interface AttendanceRecord {
  id: string;
  schoolId: string;
  schoolYearId: string;
  studentId: string;
  attendanceDate: string;
  status: AttendanceStatus;
  recordedAt: string;
  recordedBy: string;
  source: AttendanceSource;
  manualReason?: string;
}

export interface AttendanceSettings {
  id: string;
  schoolId: string;
  schoolYearId: string;
  schoolDays?: AttendanceSchoolDay[];
  /** Jours de cours propres à une section. Absent pour une section : les jours de l'école s'appliquent. */
  sectionSchoolDays?: Partial<Record<SchoolSection, AttendanceSchoolDay[]>>;
  defaultSchedule?: Partial<Record<AttendanceSchoolDay, AttendanceDaySchedule>>;
  sectionSchedule?: Partial<Record<SchoolSection, Partial<Record<AttendanceSchoolDay, AttendanceDaySchedule>>>>;
  classSchedule?: Record<string, Partial<Record<AttendanceSchoolDay, AttendanceDaySchedule>>>;
  /** H2 (25/12/2026) : limites de l'avant-midi et de l'après-midi, après la classe et la section, avant l'école. */
  vacationSchedule?: Partial<Record<"morning" | "afternoon", Partial<Record<AttendanceSchoolDay, AttendanceDaySchedule>>>>;
  defaultLateAfter?: string;
  sectionLateAfter?: Partial<Record<SchoolSection, string>>;
  classLateAfter?: Record<string, string>;
  updatedAt?: string;
  updatedBy?: string;
}

export type BiometricTerminalStatus = "unconfigured" | "connected" | "offline" | "disabled";

export interface BiometricTerminal {
  id: string;
  terminalId: string;
  schoolId: string;
  serialNumber: string;
  deviceId?: string;
  brand: string;
  model: string;
  name: string;
  location: string;
  status: BiometricTerminalStatus;
  notes?: string;
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
  updatedBy?: string;
  lastSyncAt?: string;
  replacedByTerminalId?: string;
  /** Statut qu'avait le terminal avant « Désactiver », remis par « Réactiver » (21/12/2026). */
  statusBeforeDisabled?: BiometricTerminalStatus;
  /** Acadéa Sync (écrits par le serveur seul) : état de la clé, horloge, réglage de vérification. */
  keyStatus?: "active" | "revoked";
  keyIssuedAt?: string | null;
  keyRevokedAt?: string | null;
  lastClockOffsetSeconds?: number;
  timeZoneMismatch?: boolean;
  clockNeedsCheck?: boolean;
  verificationRule?: "card_or_fingerprint" | "card_and_fingerprint";
  /**
   * Une clé par appareil (22/12/2026, écrit par le serveur seul) : « pc » = la clé d'avant (seulement son
   * dernier envoi ici) ; les autres = appareils ajoutés par le Super admin. Jamais de clé ni d'empreinte de clé.
   */
  keyDevices?: Record<string, BiometricKeyDevice>;
  lastSyncDeviceId?: string;
}

export interface BiometricKeyDevice {
  name?: string;
  status?: "active" | "revoked";
  issuedAt?: string | null;
  revokedAt?: string | null;
  lastSyncAt?: string | null;
}

export interface AppData {
  users: AppUser[];
  schools: School[];
  schoolYears: SchoolYear[];
  students: Student[];
  parents: ParentProfile[];
  feeTypes: FeeType[];
  payments: Payment[];
  expenses: Expense[];
  cashInflows?: CashInflow[];
  messages: Message[];
  notifications: AppNotification[];
  auditLogs: AuditLog[];
  valves: ValvePublication[];
  disciplineSanctions: DisciplineSanction[];
  attendance: AttendanceRecord[];
  attendanceSettings: AttendanceSettings[];
  biometricTerminals: BiometricTerminal[];
}

export { CLASSES } from "./utils/studentYearTransition.js";
