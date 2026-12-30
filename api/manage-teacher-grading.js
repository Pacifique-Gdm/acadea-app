import{initAdmin}from"./_lib/firebaseAdmin.js";import{verifyActorIdToken,requireActiveApiUser}from"./_lib/activeUser.js";import{executeTeacherGrading,GradingApiError}from"./_lib/teacherGrading.js";import{bucketPhotoSigner}from"./_lib/studentPhotoAccess.js";import{executeGradePublication}from"./_lib/gradePublication.js";import{executeSchoolYearArchive}from"./_lib/schoolYearArchive.js";
const send=(res,status,body)=>{res.status(status).json(body)};
import { TIMETABLE_CHANGE_ACTIONS, executeTimetableChange } from "./_lib/timetableChange.js";
import { executeTimetableWorkflow } from "./_lib/timetableWorkflow.js";
import { HOUR_BLOCK_ACTIONS, executeTimetableBlocks } from "./_lib/timetableBlocks.js";
import { executeStudyPeriodMutation } from "./_lib/studyPeriodMutations.js";
import { listPedagogicalActivity, PedagogicalHistoryError } from "./_lib/pedagogicalActivity.js";
import { OfflineAttendanceError, syncOfflineAttendance } from "./_lib/offlineAttendance.js";
import { API_RATE_LIMITS, enforceApiRateLimit, sendRateLimitError } from "./_lib/rateLimit.js";
import { loadPrefectDashboard } from "./_lib/prefectDashboard.js";
import { listPrefectDiscipline } from "./_lib/prefectDiscipline.js";
import { listPrefectStaff } from "./_lib/prefectStaff.js";
import { loadPrefectPayments } from "./_lib/prefectPayments.js";
import { listStaffLabels } from "./_lib/staffLabels.js";
import { readAttendanceLimits } from "./_lib/attendanceLimits.js";
import { executeAttendanceSettings } from "./_lib/attendanceSettingsScope.js";
import { deleteClassVisit, listAdvisorStudents, listClassVisits, listTeacherVisits, loadAdvisorGrades, loadAdvisorOverview, markTeacherVisitRead, saveClassVisit, saveTeacherVisitReply } from "./_lib/advisors.js";
import { deleteOrientationNote, listOrientationNotes, loadAdvisorResults, saveOrientationNote } from "./_lib/orientationAdvisor.js";
import { STAFF_MEETING_ACTIONS, StaffMeetingError } from "./_lib/staffMeetings.js";
import teacherAvailabilityHandler, { TEACHER_AVAILABILITY_ROUTE } from "./_lib/teacherAvailabilityHandler.js";
// 14/12/2026 : une panne sur l'Accueil ou la discipline du Préfet n'a rien à voir avec les cotes : message clair.
const internalErrorMessage = (action) => /^prefect-|staff-meeting/.test(String(action ?? ""))
  ? "Le serveur d'Acadéa n'a pas pu préparer ces informations. Réessayez dans un instant." : "Opération de cotation impossible.";
export default async function handler(req, res) {
  // Regroupement lot 1 : l’ancienne adresse /api/manage-teacher-availability-request arrive ici (vercel.json).
  // Le repère « route » est retiré avant l’appel : l’ancien code reçoit exactement les mêmes paramètres qu’avant.
  if (req.query?.route === TEACHER_AVAILABILITY_ROUTE) {
    const { route: _route, ...query } = req.query;
    Object.defineProperty(req, "query", { value: query, configurable: true, enumerable: true, writable: true });
    return teacherAvailabilityHandler(req, res);
  }
  if (req.method !== "POST") return send(res, 405, { code: "invalid-argument", error: "Méthode non autorisée." });
  try {
    const header = req.headers.authorization ?? "", token = header.startsWith("Bearer ") ? header.slice(7) : "";
    if (!token) throw new GradingApiError(401, "unauthenticated", "Authentification requise.");
    const admin = initAdmin(), { auth, db } = admin, caller = await verifyActorIdToken(auth, token), body = req.body ?? {};
    const action = String(body.action ?? "");
    if (action === "sync-offline-attendance") {
      if (Buffer.byteLength(JSON.stringify(body), "utf8") > 16 * 1024) throw new OfflineAttendanceError(400, "invalid-argument", "Requête trop volumineuse.");
      await requireActiveApiUser(db, caller);
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: String(caller.schoolId ?? ""),
        action: "offline.attendance", idempotencyKey: body.operationId, ...API_RATE_LIMITS.FINANCE_CREATE });
      return send(res, 200, await syncOfflineAttendance({ db, caller, body }));
    }
    // Lot P1 : tableau de pilotage du Préfet d'études (nombres et pourcentages seulement).
    if (action === "prefect-dashboard") {
      await requireActiveApiUser(db, caller);
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: String(caller.schoolId ?? ""), action: "studies.prefect-dashboard", ...API_RATE_LIMITS.FINANCE_MUTATE });
      return send(res, 200, await loadPrefectDashboard({ db, caller, body }));
    }
    // Lot P2 : discipline des sections du Préfet d'études, en lecture seule.
    if (action === "prefect-discipline") {
      await requireActiveApiUser(db, caller);
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: String(caller.schoolId ?? ""), action: "studies.prefect-discipline", ...API_RATE_LIMITS.FINANCE_MUTATE });
      return send(res, 200, await listPrefectDiscipline({ db, caller, body }));
    }
    // Lot P3 : enseignants des sections du Préfet d'études (cours, charge, absences approuvées).
    if (action === "prefect-staff") {
      await requireActiveApiUser(db, caller);
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: String(caller.schoolId ?? ""), action: "studies.prefect-staff", ...API_RATE_LIMITS.FINANCE_MUTATE });
      return send(res, 200, await listPrefectStaff({ db, caller, body }));
    }
    // Lot P4 : situation des paiements des sections du Préfet d'études (pourcentages par classe, aucun montant).
    if (action === "prefect-payments") {
      await requireActiveApiUser(db, caller);
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: String(caller.schoolId ?? ""), action: "studies.prefect-payments", ...API_RATE_LIMITS.FINANCE_MUTATE });
      return send(res, 200, await loadPrefectPayments({ db, caller, body }));
    }
    // Lot R1 : nom et fonction des auteurs des réglages (« Modifié par … »).
    if (action === "staff-labels") {
      await requireActiveApiUser(db, caller);
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: String(caller.schoolId ?? ""), action: "studies.staff-labels", ...API_RATE_LIMITS.MESSAGE_RECIPIENTS });
      return send(res, 200, await listStaffLabels({ db, caller, body }));
    }
    // Lot R3 : périmètre et enregistrement des réglages de présence d'un Directeur de discipline avec sections.
    if (action === "attendance-settings-scope" || action === "attendance-settings-save") {
      if (Buffer.byteLength(JSON.stringify(body), "utf8") > 256 * 1024) throw new GradingApiError(400, "invalid-argument", "Requête trop volumineuse.");
      await requireActiveApiUser(db, caller);
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: String(caller.schoolId ?? ""), action: action === "attendance-settings-save" ? "discipline.attendance-settings-save" : "discipline.attendance-settings-scope", ...(action === "attendance-settings-save" ? API_RATE_LIMITS.FINANCE_MUTATE : API_RATE_LIMITS.MESSAGE_RECIPIENTS) });
      return send(res, 200, await executeAttendanceSettings({ db, caller, body }));
    }
    // H3 (25/12/2026) : heures de cours, limites de retard et contradictions, pour le Directeur de discipline et le Directeur des études.
    if (action === "attendance-limits") {
      await requireActiveApiUser(db, caller);
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: String(caller.schoolId ?? ""), action: "discipline.attendance-limits", ...API_RATE_LIMITS.MESSAGE_RECIPIENTS });
      return send(res, 200, await readAttendanceLimits({ db, caller, body }));
    }
    // F2 (28/12/2026) : réunions à une date et une heure. École, rôle et sections vérifiés dans staffMeetings.js.
    if (Object.hasOwn(STAFF_MEETING_ACTIONS, action)) {
      if (Buffer.byteLength(JSON.stringify(body), "utf8") > 64 * 1024) throw new GradingApiError(400, "invalid-argument", "Requête trop volumineuse.");
      await requireActiveApiUser(db, caller);
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: String(caller.schoolId ?? ""), action: `studies.${action}`, ...(["staff-meetings", "staff-meeting-courses"].includes(action) ? API_RATE_LIMITS.MESSAGE_RECIPIENTS : API_RATE_LIMITS.FINANCE_MUTATE) });
      return send(res, 200, await STAFF_MEETING_ACTIONS[action]({ db, caller, body }));
    }
    // Lots 10 et 11 : conseillers (lecture des enseignants, élèves sans argent, cotes ; fiches de visite).
    const advisorActions = { "advisor-overview": loadAdvisorOverview, "advisor-students": listAdvisorStudents, "advisor-grades": loadAdvisorGrades, "class-visits-list": listClassVisits, "class-visit-save": saveClassVisit,
      "advisor-results": loadAdvisorResults, "orientation-notes-list": listOrientationNotes, "orientation-note-save": saveOrientationNote,
      // 15/12/2026 : suppression (auteur et administrateur), fiches reçues par l'enseignant, sa lecture et sa réponse.
      "class-visit-delete": deleteClassVisit, "orientation-note-delete": deleteOrientationNote,
      "teacher-visits-list": listTeacherVisits, "teacher-visit-read": markTeacherVisitRead, "teacher-visit-reply": saveTeacherVisitReply };
    if (Object.hasOwn(advisorActions, action)) {
      if (Buffer.byteLength(JSON.stringify(body), "utf8") > 32 * 1024) throw new GradingApiError(400, "invalid-argument", "Requête trop volumineuse.");
      await requireActiveApiUser(db, caller);
      const saving = ["class-visit-save", "orientation-note-save", "class-visit-delete", "orientation-note-delete", "teacher-visit-reply"].includes(action);
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: String(caller.schoolId ?? ""), action: `advisors.${action}`, ...(saving ? API_RATE_LIMITS.FINANCE_MUTATE : API_RATE_LIMITS.MESSAGE_RECIPIENTS) });
      return send(res, 200, await advisorActions[action]({ db, caller, body }));
    }
    const execute = action === "list-pedagogical-history" ? listPedagogicalActivity : HOUR_BLOCK_ACTIONS.has(action) ? executeTimetableBlocks : action.startsWith("study-period-") || action === "study-class-vacations" ? executeStudyPeriodMutation : TIMETABLE_CHANGE_ACTIONS.has(action) ? executeTimetableChange: action.startsWith("timetable-") ? executeTimetableWorkflow
      : action.startsWith("archive-") ? executeSchoolYearArchive
        : action.startsWith("grades-") ? executeGradePublication : executeTeacherGrading;
    // Liste enseignant : adresses de photo temporaires, signées seulement à la demande.
    const signPhoto = execute === executeTeacherGrading ? (path) => bucketPhotoSigner(admin.bucket)(path) : undefined;
    return send(res, 200, await execute({ db, caller, body, signPhoto }));
  } catch (error) {
    if (sendRateLimitError(res, error)) return;
    if (error instanceof OfflineAttendanceError) return send(res, error.status, { code: error.code, error: error.message });
    if (error instanceof StaffMeetingError) return send(res, error.status, { code: error.code, error: error.message });
    if (error?.code === 10 || error?.code === "aborted") return send(res, 409, { code: "offline-conflict", error: "La présence a changé. Réessayez après actualisation." });
    if (error instanceof GradingApiError || error instanceof PedagogicalHistoryError) return send(res, error.status, { code: error.code, error: error.message, ...(error.report ? { report: error.report } : {}), ...(typeof error.modifiedBy === "string" ? { modifiedBy: error.modifiedBy } : {}) });
    if (error?.statusCode === 400 && !error?.code) return send(res, 400, { code: "invalid-argument", error: "Corps JSON invalide." });
    if (error?.statusCode === 401 || error?.statusCode === 403) return send(res, error.statusCode, { code: error.code, error: error.message });
    console.error("[Acadéa cotation] Échec.", { code: typeof error?.code === "string" ? error.code : "internal" });
    return send(res, 500, { code: "internal", error: internalErrorMessage(req.body?.action) });
  }
}
