import { manageSocialSupport } from "./_lib/socialSupport.js";
import { listStaffChildren } from "./_lib/staffChildren.js";
import { manageFeeAllocationRubrics, rubricActions } from "./_lib/feeAllocationRubrics.js";
import { manageFeeAllocationModel, modelActions } from "./_lib/feeAllocationModel.js";
import { initAdmin } from "./_lib/firebaseAdmin.js";
import { requireActiveApiUser, verifyActorIdToken } from "./_lib/activeUser.js";
import { authorizeFinancialCaller, executeFinancialOperation, FinancialApiError, listFormerStudentDebts, listFormerStudents, listStudentArrears, listStudentArrearsBatch, searchFormerStudents } from "./_lib/financialTransactions.js";
import { createPersonnelPayment, listPayroll, updatePersonnelPayment } from "./_lib/personnelPayroll.js";
import { listPersonnelPayrollHistory } from "./_lib/personnelPayrollHistory.js";
import { requireActiveCoordinationActor } from "./_lib/coordination.js";
import { API_RATE_LIMITS, enforceApiRateLimit, sendRateLimitError } from "./_lib/rateLimit.js";
import { CashBalanceError } from "./_lib/cashBalance.js";
import { listResolvedExpenseCurrencies } from "./_lib/expenseCurrencyResolution.js";
import { addFeeKind, deleteFeeType, FeeTypeError, listFeeArrearsHistory, saveFeeTypes, setFeeArrearsCarry } from "./_lib/feeTypeMutations.js";
import { FeeAllocationError } from "./_lib/feeAllocationMath.js";
import { manageFeeAllocationPhase1 } from "./_lib/feeAllocationPhase1.js";
import { manageFeeAllocationPhase2 } from "./_lib/feeAllocationPhase2.js";
import { manageSocialPart, socialPartActions } from "./_lib/feeAllocationSocialPart.js";
import { manageFeeAllocationSharing, sharingActions } from "./_lib/feeAllocationSharing.js";
import { allocationLifecycleActions, manageFeeAllocationLifecycle, getAllocationSpendOptions } from "./_lib/feeAllocationLifecycle.js";
import { readAllocationActivation } from "./_lib/feeAllocationActivationView.js";
import { reconciliationActions, manageAllocationReconciliation } from "./_lib/feeAllocationReconciliation.js";
import { readScopedJustifications, justificationPhotoSigner } from "./_lib/feeAllocationJustifications.js";
import { allowClientFailure, validateClientFailure } from "./_lib/clientFailureTelemetry.js";
import { verifyMaintenanceCaller } from "./_lib/maintenanceAuth.js";
import { minimumVersionRefusal } from "./_lib/minimumVersion.js";
import { runFirstCourseReminders } from "./_lib/firstCourseReminder.js";
import { runPresenceRounds } from "./_lib/presenceRound.js";
import { runMeetingReminders } from "./_lib/meetingReminders.js";
import { runAllocationMaintenance, runAllocationNightlyCheck } from "./_lib/feeAllocationMaintenance.js";

function parseJsonBody(raw) {
  try { const parsed = JSON.parse(raw || "{}"); if (parsed && typeof parsed === "object") return parsed; }
  catch { /* réponse uniforme ci-dessous */ }
  throw new FinancialApiError(400, "invalid-argument", "Corps JSON invalide.");
}

async function readBody(req) {
  if (req.body === null) throw new FinancialApiError(400, "invalid-argument", "Corps JSON invalide.");
  if (req.body && typeof req.body === "object") {
    if (Buffer.byteLength(JSON.stringify(req.body), "utf8") > 64 * 1024) throw new FinancialApiError(400, "invalid-argument", "Requête financière trop volumineuse.");
    return req.body;
  }
  if (typeof req.body === "string") {
    if (Buffer.byteLength(req.body, "utf8") > 64 * 1024) throw new FinancialApiError(400, "invalid-argument", "Requête financière trop volumineuse.");
    return parseJsonBody(req.body);
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 64 * 1024) throw new FinancialApiError(400, "invalid-argument", "Requête financière trop volumineuse.");
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  return parseJsonBody(raw);
}

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(body));
}

export default async function handler(req, res) {
  if (req.method !== "POST") return sendJson(res, 405, { error: "Méthode non autorisée.", code: "invalid-argument" });
  let feeAction;
  let feeStage;
  try {
    const authorization = req.headers.authorization ?? "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!token) throw new FinancialApiError(401, "unauthenticated", "Authentification requise.");
    // Lot 27a-bis : maintenance de la répartition, lancée uniquement par les tâches programmées Firebase.
    if (req.headers["x-acadea-maintenance"] === "1") {
      await verifyMaintenanceCaller(token);
      const { db: maintenanceDb } = initAdmin();
      const maintenanceBody = await readBody(req);
      if (maintenanceBody.action === "fee-allocation-maintenance") return sendJson(res, 200, await runAllocationMaintenance({ db: maintenanceDb }));
      if (maintenanceBody.action === "fee-allocation-nightly-check") return sendJson(res, 200, await runAllocationNightlyCheck({ db: maintenanceDb }));
      // 25/12/2026 : rappel du premier cours des enseignants, par le même programme (aucun montant lu ni écrit).
      if (maintenanceBody.action === "first-course-reminders") return sendJson(res, 200, await runFirstCourseReminders({ db: maintenanceDb, extra: typeof maintenanceBody.extra === "boolean" ? maintenanceBody.extra : undefined }));
      // 26/12/2026 : pannes du terminal, liste après la récréation, verdict des présences (aucun montant lu ni écrit).
      if (maintenanceBody.action === "presence-rounds") return sendJson(res, 200, await runPresenceRounds({ db: maintenanceDb }));
      // F2 : rappels des réunions et messages gardés la nuit (aucun montant lu ni écrit).
      if (maintenanceBody.action === "staff-meeting-reminders") return sendJson(res, 200, await runMeetingReminders({ db: maintenanceDb }));
      throw new FinancialApiError(400, "invalid-argument", "Action de maintenance inconnue.");
    }
    const { auth, db } = initAdmin();
    const caller = await verifyActorIdToken(auth, token);
    const body = await readBody(req);
    const requestedAction = typeof body.action === "string" ? body.action : "";
    // Copie trop ancienne : plus aucune écriture d'argent (interrupteur éteint par défaut, voir minimumVersionPolicy.js).
    const refusal = minimumVersionRefusal(requestedAction, req.headers["x-acadea-version"]);
    if (refusal) throw new FinancialApiError(refusal.status, refusal.code, refusal.message);
    if (requestedAction === "report-client-failure") {
      const event = validateClientFailure(body.event);
      if (!event || Object.keys(body).some((key) => key !== "action" && key !== "event")) {
        throw new FinancialApiError(400, "invalid-argument", "Diagnostic invalide.");
      }
      if (!allowClientFailure(caller.uid, event)) {
        res.statusCode = 429;
        return res.end();
      }
      // No Firestore reads/writes or tenant data. The closed schema excludes
      // names, amounts, files, URLs, tokens and raw error messages.
      console.warn("[Acadéa client-failure]", { at: new Date().toISOString(), ...event });
      res.statusCode = 204;
      return res.end();
    }
    if (requestedAction.startsWith("fee-allocation.")) {
      const actor = ["coordination_admin", "sub_coordination_admin"].includes(caller.role)
        ? await requireActiveCoordinationActor(auth, db, token)
        : await requireActiveApiUser(db, caller);
      // Un compte sans école ni coordination (le Super administrateur, par exemple) n'a aucun accès à la répartition :
      // refus clair (403) au lieu d'une erreur interne du limiteur de demandes.
      if (!actor?.schoolId && !actor?.coordinationId) throw new FeeAllocationError(403, "permission-denied", "Accès à la répartition interdit.");
      const allocationAction = requestedAction.slice("fee-allocation.".length);
      const mutation = ["save-draft", "save-drafts", "prepare-version", "create-rubric", "rename-rubric", "set-rubric-hidden", "delete-rubric", "save-sub-rubrics", "publish-social-part", "publish-social-parts", "set-rubric-share", "revoke-share", "apply-model", "keep-model-version"].includes(allocationAction) || allocationLifecycleActions.has(allocationAction) || reconciliationActions.has(allocationAction);
      await enforceApiRateLimit({ db, actorId: actor.uid, schoolId: String(actor.schoolId ?? actor.coordinationId ?? ""),
        action: requestedAction, idempotencyKey: mutation ? body.requestId : undefined,
        // Bounded ledger pages share a 60/min budget with financial creation;
        // retain a finite budget while allowing a 3,001-row export to finish.
        ...(mutation || ['get-workspace', 'get-forecast-revision', 'get-shared-workspace', 'get-shared-revision'].includes(allocationAction) ? API_RATE_LIMITS.FINANCE_CREATE : API_RATE_LIMITS.FINANCE_MUTATE) });
      // Lot « 3 étapes » : justifications (motif, photo) consultées par l'Administrateur de l'école et la coordination qui la supervise.
      if (allocationAction === "get-justifications") {
        return sendJson(res, 200, await readScopedJustifications({ db, caller: actor, body: { ...body, action: allocationAction }, signPhoto: justificationPhotoSigner(initAdmin().bucket) }));
      }
      // Lot 8 : « Utiliser le modèle » de la coordination (Administrateur de l'école).
      const manage = modelActions.has(allocationAction) ? manageFeeAllocationModel
        : rubricActions.has(allocationAction) ? manageFeeAllocationRubrics
        : socialPartActions.has(allocationAction) ? manageSocialPart
        : sharingActions.has(allocationAction) ? manageFeeAllocationSharing
        : reconciliationActions.has(allocationAction) ? manageAllocationReconciliation
        : allocationLifecycleActions.has(allocationAction) ? manageFeeAllocationLifecycle
        : ["get-activation", "get-history-proofs"].includes(allocationAction) ? readAllocationActivation
        : allocationAction === "spend-options" ? getAllocationSpendOptions
        : ["get-workspace", "get-forecast-revision", "save-drafts"].includes(allocationAction) ? manageFeeAllocationPhase2 : manageFeeAllocationPhase1;
      // Lot « 3 étapes » : la photo facultative d'une justification doit exister dans le stockage avant d'être retenue.
      const fileExists = manage === manageAllocationReconciliation ? async (path) => (await initAdmin().bucket.file(path).exists())[0] : undefined;
      return sendJson(res, 200, await manage({ db, caller: actor, body: { ...body, action: allocationAction }, ...(fileExists ? { fileExists } : {}) }));
    }
    // Lot 3 : enfants à la charge du membre du personnel connecté (lecture seule, filtrée par le serveur).
    if (requestedAction === "list-staff-children") {
      await requireActiveApiUser(db, caller);
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: String(caller.schoolId ?? ""), action: requestedAction, ...API_RATE_LIMITS.FINANCE_MUTATE });
      return sendJson(res, 200, await listStaffChildren({ db, caller }));
    }
    if (["list-social-support", "list-social-support-personnel", "save-social-support", "cancel-social-support", "set-social-support-responsible"].includes(requestedAction)) {
      await requireActiveApiUser(db, caller);
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: String(caller.schoolId ?? ""), action: requestedAction, ...API_RATE_LIMITS.FINANCE_MUTATE });
      return sendJson(res, 200, await manageSocialSupport({ db, caller, body }));
    }
    if (["save-fee-types", "add-fee-kind", "delete-fee-type", "set-fee-arrears", "list-fee-arrears-history"].includes(requestedAction)) {
      feeAction = requestedAction;
      feeStage = "authorization";
      if (!caller.schoolId || !["admin", "school_admin"].includes(caller.role)) throw new FeeTypeError(403, "permission-denied", "Gestion des frais non autorisée.");
      feeStage = "active-profile";
      await requireActiveApiUser(db, caller);
      feeStage = "rate-limit";
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: caller.schoolId,
        action: `finance.${requestedAction}`, idempotencyKey: body.requestId, ...API_RATE_LIMITS.FINANCE_CREATE });
      feeStage = "transaction";
      const result = await (requestedAction === "add-fee-kind" ? addFeeKind : requestedAction === "delete-fee-type" ? deleteFeeType
        : requestedAction === "set-fee-arrears" ? setFeeArrearsCarry : requestedAction === "list-fee-arrears-history" ? listFeeArrearsHistory : saveFeeTypes)({ db, caller, body });
      console.info("[Acadéa fee-types] Confirmation serveur.", { action: feeAction, status: 200, idempotent: result.idempotent });
      return sendJson(res, 200, result);
    }
    if (requestedAction === "list-resolved-expense-currencies") {
      const actor = ["coordination_admin", "sub_coordination_admin"].includes(caller.role)
        ? await requireActiveCoordinationActor(auth, db, token)
        : await requireActiveApiUser(db, caller);
      await enforceApiRateLimit({ db, actorId: caller.uid,
        schoolId: String(actor.schoolId ?? actor.coordinationId ?? ""),
        action: "finance.list-resolved-expense-currencies", ...API_RATE_LIMITS.FINANCE_MUTATE });
      return sendJson(res, 200, await listResolvedExpenseCurrencies({ db, caller: actor, body }));
    }
    if (requestedAction === "list-payroll-history") {
      const actor = ["coordination_admin", "sub_coordination_admin"].includes(caller.role)
        ? await requireActiveCoordinationActor(auth, db, token)
        : await requireActiveApiUser(db, caller);
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: String(actor.schoolId ?? actor.coordinationId ?? ""), action: "finance.list-payroll-history", ...API_RATE_LIMITS.FINANCE_MUTATE });
      return sendJson(res, 200, await listPersonnelPayrollHistory({ db, actor, body }));
    }
    if (["create-personnel-payment", "update-personnel-payment", "list-payroll-personnel", "list-payroll-advances", "list-personnel-payments", "list-own-payroll", "list-payroll-cash-balance", "list-cash-balance"].includes(requestedAction)) {
      await requireActiveApiUser(db, caller);
      await enforceApiRateLimit({ db, actorId: caller.uid, schoolId: String(caller.schoolId ?? caller.coordinationId ?? ""), action: `finance.${requestedAction}`, idempotencyKey: typeof body.clientRequestId === "string" ? body.clientRequestId : undefined,
        ...(["create-personnel-payment", "list-payroll-cash-balance", "list-cash-balance"].includes(requestedAction) ? API_RATE_LIMITS.FINANCE_CREATE : API_RATE_LIMITS.FINANCE_MUTATE) });
      return sendJson(res, 200, requestedAction === "create-personnel-payment" ? await createPersonnelPayment({ db, caller, body })
        : requestedAction === "update-personnel-payment" ? await updatePersonnelPayment({ db, caller, body }) : await listPayroll({ db, caller, body }));
    }
    const action = ["create-payment", "create-expense", "create-cash-inflow", "update-payment", "update-expense", "delete-payment", "delete-expense", "change-student-class", "list-arrears", "list-arrears-batch", "search-former-students", "list-former-debts", "list-former-students"].includes(requestedAction) ? requestedAction : "invalid";
    const authorizedCaller = authorizeFinancialCaller(caller, action);
    await requireActiveApiUser(db, authorizedCaller);
    const rate = action === "create-payment" || action === "create-expense" || action === "create-cash-inflow" ? API_RATE_LIMITS.FINANCE_CREATE : API_RATE_LIMITS.FINANCE_MUTATE;
    await enforceApiRateLimit({ db, actorId: authorizedCaller.uid, schoolId: authorizedCaller.schoolId, action: `finance.${action}`, idempotencyKey: typeof body.clientRequestId === "string" ? body.clientRequestId : undefined, ...rate });
    const result = action === "search-former-students" ? await searchFormerStudents({ db, caller: authorizedCaller, body })
      : action === "list-former-debts" ? await listFormerStudentDebts({ db, caller: authorizedCaller, body })
      : action === "list-former-students" ? await listFormerStudents({ db, caller: authorizedCaller, body })
      : action === "list-arrears-batch" ? await listStudentArrearsBatch({ db, caller: authorizedCaller, body }) : action === "list-arrears"
      ? await listStudentArrears({ db, caller: authorizedCaller, body })
      : await executeFinancialOperation({ db, caller: authorizedCaller, body });
    return sendJson(res, 200, result);
  } catch (error) {
    // Deliberately exclude body, tokens, names, tenant IDs and financial values.
    if (feeAction) console.warn("[Acadéa fee-types] Requête refusée ou non confirmée.", { action: feeAction, stage: feeStage,
      status: error?.status ?? error?.statusCode ?? 500, code: typeof error?.code === "string" || typeof error?.code === "number" ? error.code : "internal" });
    if (sendRateLimitError(res, error)) return;
    if (error instanceof CashBalanceError) return sendJson(res, error.status, { error: error.message, code: error.code, ...error.details });
    if (error instanceof FinancialApiError || error instanceof FeeTypeError || error instanceof FeeAllocationError) return sendJson(res, error.status, { error: error.message, code: error.code });
    if (error?.code === 10 || error?.code === "aborted") return sendJson(res, 409, { error: "La caisse a changé pendant l'opération. Actualisez le solde et confirmez à nouveau.", code: "cash-balance-conflict" });
    if (error?.statusCode === 400 && !error?.code) return sendJson(res, 400, { error: "Corps JSON invalide.", code: "invalid-argument" });
    if (error?.statusCode === 401) return sendJson(res, 401, { error: error.message, code: error.code });
    if (error?.statusCode === 403 && error?.code === "permission-denied") return sendJson(res, 403, { error: error.message, code: error.code });
    console.error("[Acadéa finance] Opération financière échouée.", { code: typeof error?.code === "string" ? error.code : "internal" });
    return sendJson(res, 500, { error: "Opération financière impossible.", code: "internal" });
  }
}
