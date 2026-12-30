import type { AttendanceConnection } from "../../api/_lib/attendanceConnection.js";
import type { EarlyDeparture } from "../../api/_lib/earlyDeparture.js";
import { getCurrentFirebaseIdToken } from "./auth";
import type { AppUser, AuditLog, ParentProfile, School, SchoolSection, SchoolYear, Student } from "../types";
import { resolveApiUrl } from "../config/apiUrl";
import { apiErrorMessage } from "../utils/rateLimitErrors";

// A lost HTTP response must not turn a confirmed creation into a second create.
// Kept only in memory; no password, token or request identifier is persisted locally.
const pendingCreationRequests = new Map<string, string>();
function requestIdFor(key: string) {
  let id = pendingCreationRequests.get(key);
  if (!id) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
    pendingCreationRequests.set(key, id);
  }
  return id;
}

async function recoverCreation(endpoint: string, token: string, identity: Record<string, unknown>) {
  for (const delay of [0, 200, 500]) {
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    try {
      const response = await fetch(resolveApiUrl(endpoint), { method: "POST", headers: {
        Authorization: `Bearer ${token}`, "Content-Type": "application/json",
      }, body: JSON.stringify({ action: "recover-creation", ...identity }) });
      if (response.status === 202) continue;
      if (response.ok) return await response.json() as Record<string, unknown>;
      return null;
    } catch { /* The original request may still be finishing. */ }
  }
  return null;
}

const uncertainCreationMessage = "Réponse réseau perdue. La création peut déjà être confirmée par le serveur. Vérifiez la liste avant de réessayer ; aucun nouvel identifiant ne sera généré pour cette tentative.";

type ProvisionSchoolAdminInput = {
  schoolName: string;
  adminName: string;
  adminNameParts?: { lastName: string; middleName: string; firstName: string };
  adminGender?: string;
  adminEmail: string;
  adminPassword: string;
  subscriptionPlan?: School["subscriptionPlan"];
  educationLevels?: string[];
  schoolType?: School["schoolType"];
  schoolOptions?: string[];
  currency?: "USD" | "CDF";
};

type ProvisionSchoolAdminResponse = {
  school: School;
  schoolYear: SchoolYear;
  adminUser: AppUser;
  auditLog: AuditLog;
};

export async function provisionSchoolAdmin(input: ProvisionSchoolAdminInput) {
  const token = await getCurrentFirebaseIdToken();
  const key = `school/${input.adminEmail.trim().toLowerCase()}`;
  const clientRequestId = requestIdFor(key);
  const identity = { clientRequestId, schoolName: input.schoolName, adminEmail: input.adminEmail };
  let response: Response;
  try { response = await fetch(resolveApiUrl("/api/provision-school-admin"), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ ...input, clientRequestId }),
  }); } catch {
    const recovered = await recoverCreation("/api/provision-school-admin", token, identity);
    if (recovered?.school && recovered?.schoolYear && recovered?.adminUser && recovered?.auditLog) {
      pendingCreationRequests.delete(key);
      return recovered as ProvisionSchoolAdminResponse;
    }
    throw new Error(uncertainCreationMessage);
  }

  const payload = (await response.json().catch(() => ({}))) as Partial<ProvisionSchoolAdminResponse> & { error?: string; code?: string; details?: string };
  if (!response.ok) {
    if (response.status === 409 || response.status === 429 || response.status >= 500) {
      const recovered = await recoverCreation("/api/provision-school-admin", token, identity);
      if (recovered?.school && recovered?.schoolYear && recovered?.adminUser && recovered?.auditLog) {
        pendingCreationRequests.delete(key);
        return recovered as ProvisionSchoolAdminResponse;
      }
    }
    if (response.status < 500 && response.status !== 429) pendingCreationRequests.delete(key);
    const message = apiErrorMessage(response.status, payload, "Provisionnement impossible.");
    const diagnostic = [payload.code, payload.details].filter(Boolean).join(" — ");
    throw new Error(diagnostic ? `${message} Détail serveur : ${diagnostic}` : message);
  }

  if (!payload.school || !payload.schoolYear || !payload.adminUser || !payload.auditLog) {
    const recovered = await recoverCreation("/api/provision-school-admin", token, identity);
    if (recovered?.school && recovered?.schoolYear && recovered?.adminUser && recovered?.auditLog) {
      pendingCreationRequests.delete(key);
      return recovered as ProvisionSchoolAdminResponse;
    }
    throw new Error(uncertainCreationMessage);
  }

  pendingCreationRequests.delete(key);
  return payload as ProvisionSchoolAdminResponse;
}

/** 10/12/2026 : nom en 3 cases + sexe ; autoEmail = adresse remplie automatiquement (le serveur ajoute 2, 3… si elle est prise). */
export type PersonNameInput = {
  nameParts?: { lastName: string; middleName: string; firstName: string };
  gender?: string;
  autoEmail?: boolean;
};

type ProvisionCashierInput = PersonNameInput & {
  schoolId: string;
  schoolYearId: string;
  name: string;
  email: string;
  password: string;
  phone: string;
};

type ProvisionSchoolUserInput = ProvisionCashierInput & {
  role: "school_admin" | "cashier" | "discipline_director" | "study_director" | "secretary" | "teacher" | "pedagogical_advisor" | "orientation_advisor";
  section?: SchoolSection;
  sectionIds?: SchoolSection[];
  studyFunction?: string;
};

type ProvisionParentInput = PersonNameInput & {
  schoolId: string;
  schoolYearId: string;
  parentId?: string;
  name: string;
  email: string;
  password: string;
  phone: string;
  address: string;
  studentIds: string[];
  status: ParentProfile["status"];
};

function getProvisionEndpointUrl(endpoint: string) {
  const resolvedEndpoint = resolveApiUrl(endpoint);
  return typeof window === "undefined" ? resolvedEndpoint : new URL(resolvedEndpoint, window.location.origin).href;
}

async function provisionSchoolAccount<TResponse>(input: Record<string, unknown>, options?: { showEndpointOnNotFound?: boolean }) {
  const token = await getCurrentFirebaseIdToken();
  const endpoint = "/api/provision-school-account";
  const endpointUrl = getProvisionEndpointUrl(endpoint);
  const role = typeof input.role === "string" ? input.role : "";
  const key = role ? JSON.stringify([role, input.schoolId, input.schoolYearId, String(input.email ?? "").trim().toLowerCase()]) : "";
  const clientRequestId = key ? requestIdFor(key) : "";
  const identity = { clientRequestId, role, schoolId: input.schoolId, schoolYearId: input.schoolYearId, email: input.email };
  let response: Response;
  try { response = await fetch(resolveApiUrl(endpoint), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(clientRequestId ? { ...input, clientRequestId } : input),
  }); } catch {
    const recovered = clientRequestId ? await recoverCreation(endpoint, token, identity) : null;
    if (recovered) { pendingCreationRequests.delete(key); return recovered as TResponse; }
    throw new Error(clientRequestId ? uncertainCreationMessage : "Connexion indisponible. L'opération n'a pas été confirmée par le serveur.");
  }

  const payload = (await response.json().catch(() => ({}))) as TResponse & { error?: string; code?: string; details?: string };
  if (!response.ok) {
    if (clientRequestId && (response.status === 409 || response.status === 429 || response.status >= 500)) {
      const recovered = await recoverCreation(endpoint, token, identity);
      if (recovered) { pendingCreationRequests.delete(key); return recovered as TResponse; }
    }
    if (key && response.status < 500 && response.status !== 429) pendingCreationRequests.delete(key);
    if (response.status === 404 && options?.showEndpointOnNotFound) {
      throw new Error(`Endpoint API introuvable (HTTP 404) : ${endpointUrl}. Lancez l'application avec npx vercel dev pour activer les routes /api.`);
    }
    const message = apiErrorMessage(response.status, payload, "Provisionnement impossible.");
    const diagnostic = [payload.code, payload.details].filter(Boolean).join(" — ");
    throw new Error(diagnostic ? `${message} Détail serveur : ${diagnostic}` : message);
  }

  if (clientRequestId && !Object.keys(payload).length) {
    const recovered = await recoverCreation(endpoint, token, identity);
    if (recovered) { pendingCreationRequests.delete(key); return recovered as TResponse; }
    throw new Error(uncertainCreationMessage);
  }
  if (key) pendingCreationRequests.delete(key);
  return payload;
}

export async function provisionSchoolUser(input: ProvisionSchoolUserInput) {
  const payload = await provisionSchoolAccount<{ user?: AppUser }>({
    ...input,
  }, { showEndpointOnNotFound: true });

  if (!payload.user) {
    throw new Error("Reponse de provisionnement utilisateur incomplete.");
  }

  return payload.user;
}

export async function provisionCashier(input: ProvisionCashierInput) {
  return provisionSchoolUser({ role: "cashier", ...input });
}

/** `toPlace` : import Excel (variante B), élève créé sans classe, dans « Élèves à placer » (création seulement). */
export async function saveManualStudent(student: Student, intent: "create" | "update" = "create", options: { toPlace?: boolean } = {}) {
  const key = `student/${student.schoolId}/${student.id}`;
  const clientRequestId = intent === "create" ? requestIdFor(key) : undefined;
  let payload: { student?: Student } | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      payload = await provisionSchoolAccount<{ student?: Student }>({ action: "save-manual-student", student, intent, ...(options.toPlace && intent === "create" ? { toPlace: true } : {}), ...(clientRequestId ? { clientRequestId } : {}) });
      break;
    } catch (cause) {
      if (!clientRequestId || !(cause instanceof Error) || !cause.message.includes("Connexion indisponible")) throw cause;
      if (attempt) throw new Error(uncertainCreationMessage);
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  if (!payload?.student || payload.student.id !== student.id) throw new Error("Réponse d’enregistrement de l’élève incomplète.");
  if (clientRequestId) pendingCreationRequests.delete(key);
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('acadea:financial-projection-changed'));
  return payload.student;
}

export async function provisionParent(input: ProvisionParentInput) {
  const payload = await provisionSchoolAccount<{ parent?: ParentProfile; user?: AppUser }>({
    role: "parent",
    ...input,
  });

  if (!payload.parent || !payload.user) {
    throw new Error("Reponse de provisionnement parent incomplete.");
  }

  return { parent: payload.parent, user: payload.user };
}

/** 10/12/2026 : modifier une fiche parent existante (compte de connexion compris) passe par le serveur. */
export async function updateParentAccount(input: PersonNameInput & { schoolId: string; parentId: string; email: string; phone: string; address: string }) {
  const body: Record<string, unknown> = { ...input };
  delete body.autoEmail;
  const payload = await provisionSchoolAccount<{ parent?: ParentProfile; user?: AppUser }>({ action: "update-parent", ...body });
  if (!payload.parent || !payload.user) throw new Error("Réponse de modification du parent incomplète.");
  return { parent: payload.parent, user: payload.user };
}

type DeleteParentAccountInput = {
  schoolId: string;
  parentId: string;
  confirmation: string;
};

export type DeleteParentAccountResponse = {
  status: "complete" | "partial";
  parentId: string;
  authUid?: string;
  authStatus: "deleted" | "already-missing" | "failed" | "skipped" | "missing-uid";
  authError?: string;
  firestoreDeletedCount: number;
  firestoreUpdatedCount: number;
};

export async function deleteParentAccount(input: DeleteParentAccountInput) {
  const payload = await provisionSchoolAccount<DeleteParentAccountResponse & { error?: string }>({
    action: "delete-parent",
    ...input,
  }, { showEndpointOnNotFound: true });

  if (!payload.parentId || !payload.status) {
    throw new Error("Reponse de suppression parent incomplete.");
  }

  return payload;
}

export async function requestSchoolSubclassDeletion(input: { schoolId: string; schoolYearId: string; subclassId: string; confirmation: string }) {
  const payload = await provisionSchoolAccount<{ subclassId?: string; updatedStudents?: number; status?: "deactivated" | "already-inactive" }>({
    action: "delete-school-subclass",
    ...input,
  }, { showEndpointOnNotFound: true });
  if (payload.subclassId !== input.subclassId || typeof payload.updatedStudents !== "number" || !payload.status) {
    throw new Error("Réponse de suppression de sous-classe incomplète.");
  }
  return payload;
}

/** Retrait d'une option : seul le serveur peut le faire, et il refuse si des élèves actifs la suivent encore. */
export async function requestSchoolOptionDeletion(input: { schoolId: string; option: string; confirmation: string }) {
  const payload = await provisionSchoolAccount<{ option?: string; schoolOptions?: string[]; status?: "removed" | "already-removed" }>({
    action: "remove-school-option",
    ...input,
  }, { showEndpointOnNotFound: true });
  if (!Array.isArray(payload.schoolOptions) || !payload.status) throw new Error("Réponse de suppression d'option incomplète.");
  return { ...payload, schoolOptions: payload.schoolOptions };
}

export async function createSchoolSubclasses(input: { schoolId: string; schoolYearId: string; parentId: string; parentName: string; labels: string[]; classOptionKey?: string; confirmation: string }) {
  const payload = await provisionSchoolAccount<{ parentId?: string; subclassIds?: string[] }>({
    action: "create-school-subclasses",
    ...input,
  }, { showEndpointOnNotFound: true });
  if (payload.parentId !== input.parentId || !Array.isArray(payload.subclassIds) || payload.subclassIds.length !== input.labels.length) {
    throw new Error("Réponse de création de sous-classe incomplète.");
  }
  return payload;
}

/** Liste « Élèves à placer » : sous-classe (frais inchangés) ou option (effet sur les frais montré avant). */
export type StudentPlacementPreviewRow = { id: string; name: string; matricule: string; feesBeforeMinor: number; feesAfterMinor: number; refused?: "paid" };
export type StudentPlacementResult = { mode: "preview" | "apply"; currency: "CDF" | "USD"; target: string; students: StudentPlacementPreviewRow[]; placedCount?: number };
export async function placeStudents(input: { schoolId: string; schoolYearId: string; studentIds: string[]; mode: "preview" | "apply" } & ({ subclassId: string } | { option: string; parentClassId: string })) {
  const payload = await provisionSchoolAccount<StudentPlacementResult>({ action: "place-students", ...input }, { showEndpointOnNotFound: true });
  if (payload.mode !== input.mode || !Array.isArray(payload.students) || (input.mode === "apply" && payload.placedCount !== input.studentIds.length)) {
    throw new Error("Réponse de placement des élèves incomplète.");
  }
  return payload;
}

export type ArchivedStudentsImportStatus = {
  status: "empty" | "ready" | "partial" | "legacy-incomplete" | "complete";
  sourceCount: number; uniqueCount?: number; importedCount: number; existingCount: number;
  remaining: number; complete: boolean; sourceYearId: string; schoolYearId: string;
  phase?: string;
  promotedCount?: number;
  /** 1.74.0 : redoublants (même classe, même option, même sous-classe). */
  repeatedCount?: number;
  terminalExitCount?: number;
  /** 1.74.0, étape 3 : 4ème Humanité en attente de l'Examen d'État (jamais comptée parmi les départs). */
  examPendingCount?: number;
  examPending?: AnnualStudentSummary[];
  schoolCycleExitCount?: number;
  skippedCount?: number;
  archivedCount?: number;
  retainedCount?: number;
  openedClassCount?: number;
  importedCollections?: Record<string, number>;
  /** Déjà repris + encore à reprendre (avant la confirmation). */
  plannedCollections?: Record<string, number>;
  /** Lot 20 : groupes à décider, partants, finalistes et résumé. */
  groups?: AnnualDecisionGroup[];
  finalists?: AnnualStudentSummary[];
  departures?: Array<AnnualStudentSummary & { kind: AnnualDecisionGroup["kind"] | "finalist"; exitReason: string; exitReasonDetails: string }>;
  withoutOption?: AnnualStudentSummary[];
  repeated?: AnnualStudentSummary[];
  /** 1.74.0 : tous les élèves de l'année qui se termine, pour l'étape « Redoublants ». */
  roster?: AnnualRosterStudent[];
  /** 1.74.0 : résumé par classe de l'année qui se termine. */
  classSummary?: AnnualClassSummaryRow[];
  outcomes?: YearPassageOutcome[];
  openedClasses?: string[];
  decisionRequired?: boolean;
  decisions?: Record<string, AnnualDecision>;
  retainedStudentIds?: string[];
  repeaterStudentIds?: string[];
  decisionsLocked?: boolean;
  /** 1.74.0, étape 4 : trace du passage (qui l'a commencé, repris, confirmé). */
  startedBy?: YearPassageTraceEntry;
  completedBy?: YearPassageTraceEntry;
  history?: YearPassageTraceEntry[];
  /** 1.75.0 : repère de la dernière étape enregistrée ; renvoyé au serveur, qui refuse si elle a changé. */
  revision?: string;
  draft?: { step: number };
  saved?: boolean;
  step?: number;
};

export type YearPassageOutcome = AnnualStudentSummary & { from: string; outcome: "promoted" | "repeated" | "left" | "pending" | "kept"; to?: string; reason?: string };
/** 1.74.0, étape 6 : un passage d'année tel qu'il a été fait (lecture seule). */
export type YearPassageRecord = {
  sourceYearId: string; schoolYearId: string; status: string;
  startedBy?: YearPassageTraceEntry; completedBy?: YearPassageTraceEntry; history: YearPassageTraceEntry[];
  classSummary: AnnualClassSummaryRow[]; outcomes: YearPassageOutcome[];
  counts: { promotedCount: number; repeatedCount: number; archivedCount: number; retainedCount: number; examPendingCount?: number; openedClassCount: number };
};

export async function requestYearPassages(input: { schoolId: string }) {
  return provisionSchoolAccount<{ passages: YearPassageRecord[] }>({ action: "consult-year-passages", ...input });
}

/** 1.74.0, étape 3 : « Réussi : fin de scolarité » ou « Reprend l'année » pour un élève en attente de l'Examen d'État. */
export type ExamPendingDecision = "passed" | "resume";
export async function resolveExamPending(input: { schoolId: string; pendingId: string; decision: ExamPendingDecision }) {
  return provisionSchoolAccount<{ status: "passed" | "resumed"; pendingId: string; sourceStudentId: string; targetStudentId?: string; schoolYearId: string }>({ action: "resolve-exam-pending", ...input });
}

export type YearPassageTraceEntry = { uid: string; name: string; role: string; action: "saved" | "confirmed"; step?: number; at: string };

export type AnnualClassSummaryRow = { label: string; className: string; promoted: number; repeated: number; left: number; pending: number; kept: number; targets: string[]; opened: boolean; withoutOption: boolean };
export type AnnualRosterStudent = AnnualStudentSummary & { option?: string; subClassLabel?: string; nextClassName: string | null; terminal: boolean;
  /** Finaliste déjà décidé avant le passage : fin de scolarité confirmée, ou déjà réinscrit. */
  terminalDecision?: "completed" | "reenrolled" };

export type AnnualDecision = "open" | "leave";
export type AnnualStudentSummary = { id: string; matricule: string; name: string; className: string };
export type AnnualDecisionGroup = {
  key: string;
  kind: "missing-class" | "missing-option" | "missing-cycle";
  sourceClassName: string;
  option?: string;
  targetClassName: string;
  section: string;
  defaultDecision?: AnnualDecision;
  decision?: AnnualDecision;
  decisionRequired: boolean;
  canOpen: boolean;
  openBlockedReason?: string;
  students: AnnualStudentSummary[];
};

export async function requestArchivedStudentsImport(input: {
  schoolId: string; schoolYearId: string; sourceYearId: string;
  mode: "inspect" | "import" | "save"; confirmation?: string; step?: number;
  decisions?: Record<string, AnnualDecision>;
  retainedStudentIds?: string[];
  repeaterStudentIds?: string[];
  revision?: string;
}) {
  return provisionSchoolAccount<ArchivedStudentsImportStatus>({ action: "import-archived-students", ...input });
}

export type TerminalStudentReenrollmentStatus = {
  status: "ready" | "reenrolled" | "already-reenrolled" | "completed" | "already-completed";
  created: boolean;
  sourceStudentId: string;
  targetStudentId?: string;
  schoolYearId: string;
};

export async function requestTerminalStudentReenrollment(input: {
  schoolId: string;
  sourceStudentId: string;
  mode: "inspect" | "reenroll";
  confirmation?: string;
  examResultConfirmed?: boolean;
}) {
  return provisionSchoolAccount<TerminalStudentReenrollmentStatus>({ action: "reenroll-terminal-student", ...input });
}

export async function requestTerminalStudentCompletion(input: {
  schoolId: string;
  sourceStudentId: string;
  confirmation: string;
  examResultConfirmed: boolean;
}) {
  return provisionSchoolAccount<TerminalStudentReenrollmentStatus>({ action: "complete-terminal-student", ...input });
}

export type UnlinkParentFromStudentInput = {
  schoolId: string;
  schoolYearId: string;
  studentId: string;
  parentId: string;
  confirmation: string;
};

export type LinkParentToStudentInput = {
  schoolId: string;
  schoolYearId: string;
  studentId: string;
  parentId: string;
  confirmation: string;
};

export type LinkParentToStudentResponse = {
  studentId: string;
  parentId: string;
  parentStudentIds: string[];
  parentUserStudentIds?: string[];
  previousParentId?: string;
  previousParentStudentIds?: string[];
  auditLogId: string;
};

export async function linkParentToStudent(input: LinkParentToStudentInput) {
  const payload = await provisionSchoolAccount<LinkParentToStudentResponse & { error?: string }>({
    action: "link-parent-to-student",
    ...input,
  }, { showEndpointOnNotFound: true });

  if (payload.studentId !== input.studentId
    || payload.parentId !== input.parentId
    || !Array.isArray(payload.parentStudentIds)
    || !payload.auditLogId) {
    throw new Error("Réponse de liaison parent incomplète.");
  }

  return payload;
}

export type UnlinkParentFromStudentResponse = {
  studentId: string;
  parentId: string;
  parentStudentIds: string[];
  auditLogId: string;
};

export async function unlinkParentFromStudent(input: UnlinkParentFromStudentInput) {
  const payload = await provisionSchoolAccount<UnlinkParentFromStudentResponse & { error?: string }>({
    action: "unlink-parent-from-student",
    ...input,
  }, { showEndpointOnNotFound: true });

  if (payload.studentId !== input.studentId
    || payload.parentId !== input.parentId
    || !Array.isArray(payload.parentStudentIds)
    || !payload.auditLogId) {
    throw new Error("Réponse de déliaison parent incomplète.");
  }

  return payload;
}

type RemoveSchoolAdminInput = {
  schoolId: string;
  adminId: string;
  confirmation: string;
};

export type RemoveSchoolAdminResponse = {
  adminId: string;
  status: "inactive";
  authStatus: "disabled";
  removedAt: string;
};

export async function removeSchoolAdmin(input: RemoveSchoolAdminInput) {
  const payload = await provisionSchoolAccount<RemoveSchoolAdminResponse & { error?: string }>({
    action: "remove-school-admin",
    ...input,
  }, { showEndpointOnNotFound: true });

  if (!payload.adminId || payload.status !== "inactive" || payload.authStatus !== "disabled" || !payload.removedAt) {
    throw new Error("Reponse de retrait administrateur incomplete.");
  }

  return payload;
}

export type SchoolAdminStatusResponse = { adminId: string; status: "active" | "inactive"; authStatus: "enabled" | "disabled"; changedAt: string };

/** Désactive (compte coupé, sessions révoquées) ou réactive un administrateur d'école, côté serveur. */
export async function setSchoolAdminStatus(input: { schoolId: string; adminId: string; status: "active" | "inactive" }) {
  const payload = await provisionSchoolAccount<SchoolAdminStatusResponse>({ action: "set-school-admin-status", ...input });
  if (payload.adminId !== input.adminId || payload.status !== input.status || !payload.changedAt) throw new Error("Réponse de changement de statut incomplète.");
  return payload;
}

type ManageSchoolAction = "update" | "change-acronym" | "change-currency" | "rename-option" | "suspend" | "reactivate" | "delete";
// Lot 2 présence (19/12/2026) : clé et réglage d'un terminal, Super admin seulement (voir manageTerminal).
type TerminalAction = "terminal-key-issue" | "terminal-key-revoke" | "terminal-verification-rule" | "terminal-delete";

type ManageSchoolInput = {
  action: ManageSchoolAction;
  schoolId: string;
  patch?: Partial<School>;
  confirmation?: string;
  schoolYearId?: string;
  currency?: "USD" | "CDF";
  acronym?: string;
  option?: string;
  newName?: string;
};

type ManageSchoolResponse = {
  school?: School;
  schoolYear?: SchoolYear;
  schoolId?: string;
  deletedCount?: number;
};

export async function manageSchool(input: ManageSchoolInput) {
  const token = await getCurrentFirebaseIdToken();
  const response = await fetch(resolveApiUrl("/api/manage-school"), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(input),
  });

  const payload = (await response.json().catch(() => ({}))) as ManageSchoolResponse & { error?: string; code?: string; details?: string };
  if (!response.ok) {
    const message = apiErrorMessage(response.status, payload, "Operation ecole impossible.");
    const diagnostic = [payload.code, payload.details].filter(Boolean).join(" — ");
    throw new Error(diagnostic ? `${message} Detail serveur : ${diagnostic}` : message);
  }

  return payload;
}

/**
 * 19/12/2026 (maquettes « Empreinte et carte » validées par Pacifique) : partie « Empreinte et carte » des formulaires.
 * Le serveur donne le numéro pour le terminal (matricule sans tirets) et ce que les passages ont montré :
 * date du premier passage avec empreinte, avec carte, et le dernier passage. Jamais d'empreinte ni de numéro de carte.
 */
export type BiometricLastPassage = { localDate: string | null; localTime: string | null; outcome: string | null };
export type PersonBiometricStatus = {
  personType: "student" | "teacher" | "staff"; personId: string; matricule: string | null; terminalNumber: string | null;
  fingerprintAt: string | null; cardAt: string | null; last: BiometricLastPassage | null;
};
export async function requestPersonBiometricStatus(input: { schoolId: string; personType: "student" | "personnel"; personId: string }) {
  return provisionSchoolAccount<PersonBiometricStatus>({ action: "person-biometric-status", ...input });
}

/**
 * Lot 2 présence (maquettes P1 à P3 validées par Pacifique) : écrans « Empreintes et Cartes » et « Fiche de présence ».
 * Tout passe par le serveur (règle de la base inchangée : ces espaces restent fermés aux écrans).
 * Élèves : Directeur de discipline (ses sections) ; personnel : Administrateur et Secrétaire.
 */
export type BiometricOutcome = "present" | "late" | "to_check" | "unknown_person" | "incomplete" | "not_school_day" | "after_classes" | "after_day";
export type BiometricVerification = "fingerprint" | "card" | "card_and_fingerprint" | "combination";
export type BiometricPassageRow = {
  id: string; personNumber: string; personType: "student" | "teacher" | "staff" | null; personId: string | null;
  localDate: string; localTime: string; occurredAt: string; verification: BiometricVerification | null; outcome: BiometricOutcome;
  flags: string[]; lateAfter: string | null; terminalId: string; terminalTime: string | null; clockDriftSeconds: number | null; correctedLocalTime: string | null;
  resolution: { action: "accepted" | "ignored"; byName: string | null; at: string | null; acceptedLocalTime?: string | null; acceptedOutcome?: string | null } | null;
  countedLater?: { byName: string | null; at: string | null } | null;
  /** Terminal supprimé par le Super admin : numéro de série gardé dans le passage ; null si le terminal existe. */
  deletedTerminalSerial?: string | null;
};
export type BiometricDeskPerson = {
  personType: "student" | "teacher" | "staff"; personId: string; name: string; gender?: "F" | "M" | null;
  className?: string; option?: string | null; role?: string | null; jobTitle?: string | null;
  terminalNumber: string | null; fingerprintAt: string | null; cardAt: string | null; last: BiometricLastPassage | null;
};
export type BiometricOverview = {
  /** 24/12/2026 : école connectée à un terminal, et depuis quel jour les absences comptent. */
  connection?: AttendanceConnection;
  scope: "students" | "teachers";
  numbers: { number: string; personType: string; personId: string }[];
  people: BiometricDeskPerson[];
  passages: BiometricPassageRow[];
  pending?: BiometricPassageRow[];
  timeZone?: string;
  /** 25/12/2026 : état de chaque membre du personnel selon les règles définitives (demandé avec withStates). */
  presence?: { states: StaffPresenceState[]; terminal: { lastSyncAt: string | null; completeUntil: string | null; problem: string | null; alerts?: TerminalAlert[] } | null;
    /** Départs anticipés du jour, par personne (26/12/2026) : ajoutés par la fiche, lus avec requestDepartures. */
    departures?: Record<string, EarlyDeparture[]> };
  terminals: { id: string; name: string; location: string; status: string; lastSyncAt: string | null; timeZoneMismatch: boolean; clockNeedsCheck: boolean; replaced: boolean; verificationRule: string }[];
};
/** Terminal qui ne répond pas, pour l'Administrateur (règle 6, 25/12/2026). */
export type TerminalAlert = { kind: "password-refused" | "clock-wrong" | "unreachable" | "silent"; name: string; lastSyncAt: string | null };
export type StaffPresenceState = {
  personId: string; state: "manual_present" | "manual_absent" | "present" | "late" | "info_only" | "no_class" | "paused" | "on_leave" | "unavailable" | "not_arrived" | "waiting" | "to_verify" | "unknown_hours" | "not_counted" | "absent";
  time: string | null; passageId: string | null; lateAfter: string | null; hours: { start: string; end: string } | null;
  leave?: { from: string; to: string | null }; reason?: string; recordedByName?: string | null; recordedAt?: string;
  /** P5 (26/12/2026) : heure de son seul passage, arrivé après la fin de sa journée : pour information, jamais compté. */
  passedAfter?: string;
};
export function requestBiometricOverview(input: { schoolId: string; date: string; withPending?: boolean; withStates?: boolean }) {
  return provisionSchoolAccount<BiometricOverview>({ action: "biometric-overview", ...input });
}
/** « justified » (29/12/2026) : absence justifiée validée, élèves seulement. */
export type StudentDayState = StaffPresenceState["state"] | "justified";
/** Présence des élèves (25/12/2026) : état de chaque jour sans présence enregistrée ; les élèves de même situation sont réunis. */
export type StudentPresenceWeek = { connection: AttendanceConnection; timeZone: string; today: string; lastSyncAt: string | null; groups: { students: string[]; days: Record<string, StudentDayState> }[] };
export function requestStudentPresence(input: { schoolId: string; schoolYearId: string; dates: string[] }) {
  return provisionSchoolAccount<StudentPresenceWeek>({ action: "student-presence", ...input });
}
/** Présences notées à la main : après l'heure du verdict, le serveur prévient tout de suite les parents qui attendaient. */
export function requestStudentAbsenceNotices(input: { schoolId: string; schoolYearId: string; date: string; studentIds: string[] }) {
  return provisionSchoolAccount<{ sent: number }>({ action: "student-absence-notices", ...input });
}
/** « Horaires du personnel » (25/12/2026) : réglés par l'Administrateur ; jours absents = jours de l'école. */
export type StaffScheduleRule = { mode: "full_day" | "own_hours" | "manual_only"; start?: string; end?: string; days?: string[] };
export type StaffScheduleFunction = { key: string; name: string; rule: StaffScheduleRule; people: { personId: string; name: string; exception: StaffScheduleRule | null }[] };
export type StaffScheduleView = { today: string; fullDay: { date: string; hours: { start: string; end: string } | null } | null; schoolDays: string[]; functions: StaffScheduleFunction[]; updatedAt: string | null; updatedByName: string | null };
export function requestStaffSchedule(schoolId: string) {
  return provisionSchoolAccount<StaffScheduleView>({ action: "staff-schedule", schoolId });
}
export function saveStaffScheduleRequest(input: { schoolId: string; functionName?: string; personId?: string; rule: StaffScheduleRule | null }) {
  return provisionSchoolAccount<{ saved: true; from: string }>({ action: "save-staff-schedule", ...input });
}

/** Présence manuelle du personnel : dernier mot, jamais changée une fois saisie, sans heure ni retard. */
export function recordStaffManualAttendanceRequest(input: { schoolId: string; date: string; status: "present" | "absent"; reason: string; personIds: string[] }) {
  return provisionSchoolAccount<{ created: number; existing: number }>({ action: "record-staff-manual-attendance", ...input });
}
/** Départs anticipés (26/12/2026) par jour puis par personne : élèves pour le Directeur de discipline, personnel pour l'Administrateur et le Secrétaire. */
export type DeparturesByDay = Record<string, Record<string, EarlyDeparture[]>>;
export function requestDepartures(input: { schoolId: string; schoolYearId?: string; dates: string[] }) {
  return provisionSchoolAccount<{ departures: DeparturesByDay }>({ action: "early-departures", ...input });
}
/** Motif d'un départ, lu par le parent pour son message (P9) : jamais gardé sur l'appareil. reason null : départ annulé ou changé. */
export type DepartureReasons = { reasons: { firstName: string; reason: string | null }[] };
export function requestDepartureReasons(input: { schoolId: string; notificationId: string }) {
  return provisionSchoolAccount<DepartureReasons>({ action: "departure-reasons", ...input });
}
/** Départ noté à la main, avec l'heure et le motif : la présence ne change pas, un départ déjà noté est gardé. */
export type ManualDepartureInput = { date: string; personIds: string[]; time: string; reason: string; other?: string };
export type ManualDepartureResult = { created: number; existing: number };
export function recordManualDepartureRequest(input: ManualDepartureInput & { schoolId: string }) {
  return provisionSchoolAccount<ManualDepartureResult>({ action: "record-manual-departure", ...input });
}
/** Retire un départ noté à la main par erreur (réponse P8) ; jamais un départ vu par le terminal. */
export function cancelManualDepartureRequest(input: { schoolId: string; date: string; personId: string }) {
  return provisionSchoolAccount<{ cancelled: true }>({ action: "cancel-manual-departure", ...input });
}
// « Vacances et congés » (25/12/2026) : tout passe par le serveur, qui n'envoie à chaque rôle que ce qu'il a le droit de voir.
export type LeaveStatus = { state: "upcoming" | "current" | "ended"; inDays?: number; day?: number; total: number | null; percent?: number | null };
export type LeaveAuthor = { uid: string; name: string; function: string };
/** Donné seulement à l'Administrateur et au Secrétaire. */
type LeaveTrace = { canDelete?: boolean; version?: number; createdBy?: LeaveAuthor; createdAt?: string; updatedBy?: LeaveAuthor | null; updatedAt?: string | null };
export type PauseRange = { section: string | null; from: string; to: string };
export type SchoolPauseCard = LeaveTrace & { id: string; name: string; ranges: (PauseRange & { resume: string })[]; status: LeaveStatus & { rows: (PauseRange & { status: LeaveStatus })[] } };
export type StaffLeaveCard = LeaveTrace & { id: string; personId: string; personName: string; personFunction: string; from: string; to: string | null; status: LeaveStatus; type?: string; reason?: string;
  /** Indisponibilité validée d'un enseignant : une seule date, en lecture seule. */
  kind?: "unavailability"; startTime?: string; endTime?: string; validatedBy?: { name: string; function: string }; validatedAt?: string | null };
/** Parent : ni congés, ni sections, ni droit de modifier. */
export type SchoolLeaveView = { today: string; sections?: string[]; canEdit?: boolean; pauses: SchoolPauseCard[]; leaves?: StaffLeaveCard[]; people?: { personId: string; name: string; function: string }[]; uncovered?: UncoveredCourse[] };
/** Cours du jour dont l'enseignant est en congé ou indisponible (Directeur des études, Administrateur, Secrétaire). */
export type UncoveredCourse = { id: string; className: string; subject: string; start: string; end: string; teacherName: string; reason: string };
export function requestSchoolLeave(schoolId: string, options: { withClasses?: boolean } = {}) {
  return provisionSchoolAccount<SchoolLeaveView>({ action: "school-leave", schoolId, ...options });
}
export function saveSchoolPauseRequest(input: { schoolId: string; id?: string; version?: number; name: string; ranges: PauseRange[] }) {
  return provisionSchoolAccount<{ id: string }>({ action: "save-school-pause", ...input });
}
export function saveStaffLeaveRequest(input: { schoolId: string; id?: string; version?: number; personId: string; type: string; reason: string; from: string; to: string | null }) {
  return provisionSchoolAccount<{ id: string }>({ action: "save-staff-leave", ...input });
}
export function deleteSchoolLeaveRequest(input: { schoolId: string; kind: "schoolPauses" | "staffLeaves"; id: string; version?: number }) {
  return provisionSchoolAccount<{ id: string }>({ action: "delete-school-leave", ...input });
}
// « Absence justifiée » (29/12/2026) : le serveur n'envoie à chaque rôle que ce qu'il a le droit de voir ; jamais de motif à un enseignant.
export type StudentAbsenceStatus = "pending" | "validated" | "refused" | "cancelled" | "revoked";
type AbsenceAuthor = { name: string; function: string } | null;
export type StudentAbsence = { id: string; studentId: string; studentName: string; className: string; sex: "M" | "F" | null; from: string; to: string; days: number; status: StudentAbsenceStatus; reason: string; detail: string | null; inPerson: boolean;
  requestedBy: AbsenceAuthor; requestedAt: string; decidedBy: AbsenceAuthor; decidedAt: string | null; refusal: string | null; cancelledBy: AbsenceAuthor; cancelledAt: string | null; mine: boolean;
  /** Jours déjà annoncés « absent » au parent (demande en attente) ; jours où l'élève a pointé (absence validée). */
  toldAbsent?: string[]; presentDays?: string[] };
export type StudentAbsenceView = { today: string; items?: StudentAbsence[]; children?: { id: string; name: string; className: string }[]; canDecide?: boolean; wholeSchool?: boolean; sections?: string[];
  /** Avec countOnly : seulement le nombre de demandes en attente. */
  pending?: number;
  /** Enseignant : élèves de ses classes en absence justifiée aujourd'hui, et le dernier jour. */
  justified?: { studentId: string; to: string }[] };
export function requestStudentAbsences(schoolId: string, options: { countOnly?: boolean; period?: "month" | "year" } = {}) {
  return provisionSchoolAccount<StudentAbsenceView>({ action: "student-absences", schoolId, ...options });
}
type AbsenceContent = { from: string; to: string; reason: string; detail: string; requestId: string };
export function saveStudentAbsenceRequest(input: { schoolId: string } & (({ operation: "request"; studentIds: string[] } & AbsenceContent) | ({ operation: "record"; studentId: string } & AbsenceContent) | { operation: "cancel" | "validate" | "refuse" | "revoke"; id: string; refusal?: string })) {
  return provisionSchoolAccount<{ created?: number; saved?: boolean; already?: boolean; status?: StudentAbsenceStatus; by?: AbsenceAuthor }>({ action: "save-student-absence", ...input });
}
export function requestBiometricConnection(schoolId: string) {
  return provisionSchoolAccount<AttendanceConnection>({ action: "biometric-connection", schoolId });
}
// Super admin seulement (oui de Pacifique, 22/12/2026) : lecture seule, matricule seul, jamais de nom ni d'argent.
export type PlatformPassageResult = "received" | "unknown_number" | "to_check";
export type PlatformPassageRow = { schoolId: string; schoolName: string; number: string; localDate: string; localTime: string; occurredAt: string; verification: "card" | "fingerprint" | "card_and_fingerprint" | null; result: PlatformPassageResult };
/** readAt : heure de la lecture ; outOfServicePassages : passages d'un terminal désactivé, remplacé ou supprimé (absents de « Terminaux et appareils »). */
export type PlatformPassages = { date: string; schoolId: string | null; limit: number; truncated: boolean; readAt?: string; outOfServicePassages?: number; passages: PlatformPassageRow[] };
export function requestPlatformPassages(input: { date: string; schoolId?: string }) {
  return provisionSchoolAccount<PlatformPassages>({ action: "platform-biometric-passages", ...input });
}
export type PlatformTerminalReason = "key_refused" | "nothing_7_days" | "not_read_1_day" | "never_received" | "unreachable" | "password_refused" | "clock" | "time_zone" | "no_key";
export type PlatformTerminalRow = {
  schoolId: string; schoolName: string; terminalId: string; terminalName: string; deviceId: string | null; deviceName: string;
  lastReceivedAt: string | null; passagesToday: number; passagesTodayByResult?: { received: number; unknownNumber: number; toCheck: number }; clockOffsetSeconds: number | null; timeZone: string; lastKeyRefusedAt: string | null;
  syncVersion: string | null; status: "green" | "red"; reasons: PlatformTerminalReason[];
};
export function requestPlatformTerminals() {
  return provisionSchoolAccount<{ checkedAt: string; rows: PlatformTerminalRow[] }>({ action: "platform-biometric-terminals" });
}
export function assignBiometricNumberRequest(input: { schoolId: string; personType: "student" | "teacher" | "staff"; personId: string; number: string }) {
  return provisionSchoolAccount<{ personType: string; personId: string; number: string | null }>({ action: "assign-biometric-number", ...input });
}
export function acceptBiometricPassageRequest(input: { schoolId: string; passageId: string }) {
  return provisionSchoolAccount<{ passageId: string; outcome: string; attendanceWritten: boolean }>({ action: "accept-biometric-passage", ...input });
}
export function ignoreBiometricPassagesRequest(input: { schoolId: string; passageIds: string[] }) {
  return provisionSchoolAccount<{ ignored: number }>({ action: "ignore-biometric-passages", ...input });
}
export function countPastBiometricPassagesRequest(input: { schoolId: string; number: string }) {
  return provisionSchoolAccount<{ counted: number; attendanceWritten: number; manualKept: number; skipped: number }>({ action: "count-past-biometric-passages", ...input });
}

/** Clé d'un terminal (montrée une seule fois), annulation, réglage « Carte ou empreinte » / « Carte et empreinte », suppression complète. */
export type TerminalActionResponse = { terminalId: string; deviceId?: string; deviceName?: string; key?: string; issuedAt?: string; keyStatus?: string; revokedAt?: string; verificationRule?: string; serialNumber?: string; deletedAt?: string };
export async function manageTerminal(input: { action: TerminalAction; terminalId: string; verificationRule?: "card_or_fingerprint" | "card_and_fingerprint"; confirmation?: string; deviceName?: string; deviceId?: string }) {
  const token = await getCurrentFirebaseIdToken();
  const response = await fetch(resolveApiUrl("/api/manage-school"), {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const payload = (await response.json().catch(() => ({}))) as TerminalActionResponse & { error?: string };
  if (!response.ok) throw new Error(apiErrorMessage(response.status, payload, "Action sur le terminal impossible."));
  return payload;
}
