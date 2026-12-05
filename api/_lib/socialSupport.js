import { createHash } from "node:crypto";
import { FinancialApiError } from "./financialTransactions.js";
import { supportAmount, supportBalance, supportReductionCeiling, supportCeilingMessage } from "./socialSupportMath.js";
import { toMoneyMinor, fromMoneyMinor } from "./money.js";
import { confirmationMatches } from "./confirmationPhrase.js";

// Lot 26c : la notion de « tiers » est supprimée (décision du propriétaire du 16/11/2026).
const reasons = [
  "social",
  "scholarship",
  "direction",
  "personnel",
  "other",
];
// Lot 26c : seul l'Administrateur accorde, modifie ou retire ; les autres rôles consultent.
const writingRoles = ["admin", "school_admin"];
const managingRoles = ["admin", "school_admin", "cashier", "secretary"];
const normalizedRole = (role) => role === "admin" ? "school_admin" : role;
const fail = (message, status = 400) => {
  throw new FinancialApiError(
    status,
    status === 403 ? "permission-denied" : "failed-precondition",
    message,
  );
};
const id = (value) =>
  typeof value === "string" && /^[A-Za-z0-9_-]{1,120}$/.test(value)
    ? value
    : fail("Identifiant invalide.");

/** Ce que l'enfant paie selon la décision (sans montant), comme l'écran « Enfants » du personnel. */
export function supportNotificationLabel(decision) {
  if (decision.nature === "full") return "Prise en charge : rien à payer";
  const values = Object.values(decision.lines ?? {}).map((line) => line.value);
  if (decision.nature === "percent" && values.length > 0 && values.every((value) => value === 50)) return "Prise en charge : la moitié";
  if (decision.nature === "percent" && values.length > 0 && values.every((value) => value === 100)) return "Prise en charge : rien à payer";
  return "Prise en charge : réduction accordée";
}

export async function manageSocialSupport({ db, caller, body }) {
  if (!managingRoles.includes(caller.role) || !caller.schoolId)
    fail("Gestion des prises en charge non autorisée.", 403);
  const schoolId = id(caller.schoolId);
  if (body.action === "list-social-support-personnel") {
    const [users, profiles] = await Promise.all([
      db.collection("users").where("schoolId", "==", schoolId).get(),
      db.collection("personnelProfiles").where("schoolId", "==", schoolId).get(),
    ]);
    return { personnel: [
      ...users.docs.map((document) => ({ id: document.id, ...document.data() }))
        .filter((person) => ["school_admin", "cashier", "secretary", "teacher", "study_director", "discipline_director"].includes(person.role))
        // 01/12/2026 : la fonction de la Direction des études est renvoyée (lecture seule) pour l'afficher.
        .map((person) => ({ id: person.id, name: person.name ?? "", role: person.role, ...(person.role === "study_director" && typeof person.studyFunction === "string" ? { studyFunction: person.studyFunction } : {}) })),
      ...profiles.docs.map((document) => ({ id: document.id, ...document.data() }))
        .filter((person) => person.kind === "service")
        .map((person) => ({ id: person.id, name: person.name ?? "", kind: "service", jobTitle: person.jobTitle ?? "" })),
    ] };
  }
  if (body.action === "list-social-support") {
    const snapshot = await db
      .collection("socialSupportDecisions")
      .where("schoolId", "==", schoolId)
      .get();
    // Reconcile lifecycle against the official year on administrative consultation.
    // Expiry freezes decisions; historical reductions stay attached to their original year.
    const decisions = [];
    for (const document of snapshot.docs) {
      decisions.push(
        await db.runTransaction(async (tx) => {
          const current = await tx.get(
            db.doc(`socialSupportDecisions/${document.id}`),
          );
          const decision = current.data();
          if (!decision || decision.schoolId !== schoolId)
            fail("Décision inaccessible.", 403);
          if (decision.status !== "active") return decision;
          const ys = await tx.get(
            db.doc(`schoolYears/${decision.schoolYearId}`),
          );
          const year = ys.data();
          if (
            !year ||
            year.schoolId !== schoolId ||
            !year.endsAt ||
            !Number.isFinite(Date.parse(year.endsAt))
          )
            return decision;
          const expired =
            year.status === "archived" ||
            Date.parse(`${year.endsAt.slice(0, 10)}T23:59:59Z`) < Date.now();
          if (!expired && year.endsAt === decision.validUntil) return decision;
          const at = new Date().toISOString(),
            eventId = createHash("sha256")
              .update(`${document.id}:${decision.version}:lifecycle`)
              .digest("hex");
          const next = {
            ...decision,
            status: expired ? "expired" : "active",
            validUntil: year.endsAt,
            updatedAt: at,
            version: decision.version + 1,
          };
          const event = {
            id: eventId,
            action: expired ? "expire" : "validity-update",
            at,
            actorId: caller.uid,
            actorName: "Réconciliation de l’année scolaire",
            actorRole: "system",
            before: { ...decision, history: undefined },
            after: { ...next, history: undefined },
          };
          const safeEvent = JSON.parse(JSON.stringify(event));
          next.history = [...(decision.history ?? []), safeEvent];
          tx.set(db.doc(`socialSupportDecisions/${document.id}`), next);
          tx.set(db.doc(`socialSupportAudit/${eventId}`), {
            ...safeEvent,
            schoolId,
            schoolYearId: decision.schoolYearId,
            studentId: decision.studentId,
            decisionId: document.id,
          });
          return next;
        }),
      );
    }
    return { decisions };
  }
  if (!writingRoles.includes(caller.role))
    fail("Seul l'Administrateur peut accorder, modifier ou retirer une réduction ou une prise en charge.", 403);
  const requestId = id(body.clientRequestId);
  if (requestId.length < 12) fail("Clé de requête invalide.");
  const hash = createHash("sha256")
    .update(`${schoolId}:${caller.uid}:${requestId}`)
    .digest("hex");
  const fingerprint = createHash("sha256")
    .update(JSON.stringify(body))
    .digest("hex");
  if (body.action === "set-social-support-responsible")
    return setSupportResponsible({ db, caller, body, schoolId, hash, fingerprint });
  return db.runTransaction(async (tx) => {
    const requestRef = db.doc(`socialSupportRequests/${hash}`);
    const request = await tx.get(requestRef);
    if (request.exists) {
      if (request.data().fingerprint !== fingerprint)
        fail("Requête déjà utilisée avec un contenu différent.", 409);
      return request.data().result;
    }
    const decisionId = body.decisionId
      ? id(body.decisionId)
      : `support_${hash.slice(0, 24)}`;
    const ref = db.doc(`socialSupportDecisions/${decisionId}`);
    const oldSnapshot = await tx.get(ref),
      old = oldSnapshot.exists ? oldSnapshot.data() : null;
    if (old && old.schoolId !== schoolId) fail("Décision inaccessible.", 403);
    if (body.decisionId && !old) fail("Décision introuvable.");
    if (old && body.action === "save-social-support" && body.studentId != null && id(body.studentId) !== old.studentId)
      fail("Le bénéficiaire d'une décision sociale ne peut pas être modifié.", 409);
    if (old && body.action === "save-social-support" && !confirmationMatches(body.confirmation, "JE CONFIRME LA MODIFICATION"))
      fail("Saisissez exactement JE CONFIRME LA MODIFICATION pour modifier cette décision.");
    if (
      old &&
      (body.expectedVersion !== old.version || old.status !== "active")
    )
      fail("La décision a changé. Actualisez.", 409);
    const studentId = id(old?.studentId ?? body.studentId),
      yearId = id(old?.schoolYearId ?? body.schoolYearId);
    const studentRef = db.doc(`students/${studentId}`);
    const [ss, ys, schoolSnap, actorSnap] = await Promise.all([
      tx.get(studentRef),
      tx.get(db.doc(`schoolYears/${yearId}`)),
      tx.get(db.doc(`schools/${schoolId}`)),
      tx.get(db.doc(`users/${caller.uid}`)),
    ]);
    const student = ss.data(),
      year = ys.data(),
      school = schoolSnap.data(),
      actor = actorSnap.data();
    if (
      !actor ||
      actor.schoolId !== schoolId ||
      !writingRoles.includes(actor.role) ||
      normalizedRole(actor.role) !== normalizedRole(caller.role) ||
      actor.active === false ||
      actor.status === "inactive"
    )
      fail("Utilisateur inactif ou non autorisé.", 403);
    if (
      !school ||
      ["inactive", "suspended", "deleting"].includes(school.status)
    )
      fail("Établissement inactif.");
    if (
      !student ||
      student.schoolId !== schoolId ||
      student.schoolYearId !== yearId ||
      student.status !== "ACTIVE"
    )
      fail("Élève invalide.");
    if (
      !year ||
      year.schoolId !== schoolId ||
      year.status !== "active" ||
      school.activeSchoolYearId !== yearId
    )
      fail("Une année active est obligatoire.");
    if (
      !year.endsAt ||
      !Number.isFinite(Date.parse(year.endsAt)) ||
      Date.parse(`${year.endsAt.slice(0, 10)}T23:59:59Z`) < Date.now()
    )
      fail("Clôture officielle absente ou année clôturée.");
    const projection = { ...(student.financialSupport ?? {}) };
    delete projection[decisionId];
    const paymentsSnap = await tx.get(
      db.collection("payments").where("studentId", "==", studentId),
    );
    const payments = paymentsSnap.docs
      .map((d) => d.data())
      .filter((p) => p.schoolId === schoolId && p.schoolYearId === yearId);
    const cancelling = body.action === "cancel-social-support";
    if (cancelling && !old) fail("Décision introuvable.");
    if (!cancelling && body.action !== "save-social-support")
      fail("Action invalide.");
    let next;
    let personnelAccountId = null;
    const feeLocks = [];
    if (cancelling) {
      if (payments.some((p) => p.supportDecisionId === decisionId))
        fail(
          "Cette prise en charge a des encaissements. Une correction financière contrôlée est nécessaire.",
        );
      next = { ...old, status: "cancelled" };
    } else {
      if (!reasons.includes(body.reason)) fail("Sélectionner un motif.");
      if (!["fixed", "percent", "full"].includes(body.nature))
        fail("Nature invalide.");
      if (
        !Array.isArray(body.lines) ||
        !body.lines.length ||
        body.lines.length > 50
      )
        fail("Sélectionner de 1 à 50 frais.");
      if (
        new Set(body.lines.map((l) => l.feeTypeId)).size !== body.lines.length
      )
        fail("Frais en double.");
      const personnelId =
        body.reason === "personnel" ? id(body.personnelId) : null;
      if (personnelId) {
        const snaps = await Promise.all([
          tx.get(db.doc(`users/${personnelId}`)),
          tx.get(db.doc(`personnelProfiles/${personnelId}`)),
        ]);
        // Le membre du personnel a un compte dans cette école : il sera prévenu (notification personnelle).
        personnelAccountId =
          snaps[0].exists && snaps[0].data().schoolId === schoolId ? personnelId : null;
        if (
          !snaps.some(
            (s) =>
              s.exists &&
              s.data().schoolId === schoolId &&
              (s.data().kind === "service" ||
                [
                  "school_admin",
                  "cashier",
                  "secretary",
                  "teacher",
                  "study_director",
                  "discipline_director",
                ].includes(s.data().role) ||
                s.data().jobTitle),
          )
        )
          fail("Personnel invalide.");
      }
      const thirdPartyName =
        body.reason === "third-party" && typeof body.thirdPartyName === "string"
          ? body.thirdPartyName.trim()
          : "";
      if (
        body.reason === "third-party" &&
        (!thirdPartyName || thirdPartyName.length > 160)
      )
        fail("Nom du tiers obligatoire (160 caractères maximum).");
      if (
        typeof body.observation !== "string" ||
        body.observation.length > 2000
      )
        fail("Observation invalide.");
      // 30/11/2026 : « Autre motif » exige le motif écrit ; le responsable est seulement un nom (aucun montant).
      const otherReasonText = body.reason === "other" ? textField(body.otherReasonText) : "";
      if (body.reason === "other" && !otherReasonText)
        fail("Précisez le motif (160 caractères maximum).");
      const responsibleName = body.responsibleName === undefined
        ? (typeof old?.responsibleName === "string" ? old.responsibleName : "")
        : textField(body.responsibleName);
      if (body.responsibleName !== undefined && typeof body.responsibleName === "string" && body.responsibleName.trim() && !responsibleName)
        fail("Responsable invalide (160 caractères maximum).");
      const lines = {};
      for (const line of body.lines) {
        const feeId = id(line.feeTypeId),
          fs = await tx.get(db.doc(`feeTypes/${feeId}`)),
          fee = fs.data();
        const target =
          student.option && student.className.includes("Humanité")
            ? `${student.className}::option::${student.option.trim()}`
            : student.className;
        if (
          !fee ||
          fee.schoolId !== schoolId ||
          fee.schoolYearId !== yearId ||
          (fee.classOptionKey
            ? fee.classOptionKey !== target
            : fee.className && fee.className !== student.className)
        )
          fail("Frais non applicable à cet élève.");
        feeLocks.push(db.doc(`socialSupportFeeLocks/${feeId}`));
        const balance = supportBalance(
          { ...student, id: studentId, financialSupport: projection },
          { ...fee, id: feeId },
          payments,
        );
        // The percentage/full basis remains the eligible fee amount; the ceiling
        // additionally respects payments and any third-party share.
        const ceiling = supportReductionCeiling(balance);
        const basis = toMoneyMinor(body.reason === "third-party" ? balance.studentRemaining : Math.max(0, balance.net - balance.commitment));
        const currency = year.currency === "CDF" || year.currency === "USD" ? year.currency : school.currency === "CDF" ? "CDF" : "USD";
        const message = supportCeilingMessage(ceiling, currency);
        if (body.nature === "fixed" && typeof line.value === "number" && Number.isFinite(line.value) && line.value > fromMoneyMinor(ceiling)) fail(message, 409);
        let amount;
        try {
          amount = supportAmount(body.nature, line.value, basis);
        } catch (e) {
          if (body.nature === "fixed" && typeof line.value === "number" && line.value > fromMoneyMinor(ceiling)) fail(message, 409);
          fail(e.message);
        }
        if (amount > ceiling) fail(message, 409);
        lines[feeId] = {
          feeName: fee.name,
          officialMinor: toMoneyMinor(fee.amount),
          value: body.nature === "full" ? 100 : line.value,
          reductionMinor: body.reason === "third-party" ? 0 : amount,
          commitmentMinor: body.reason === "third-party" ? amount : 0,
        };
      }
      if (old && payments.some((p) => p.supportDecisionId === decisionId))
        fail(
          "Une décision avec encaissement tiers ne peut pas être réaffectée.",
        );
      next = {
        id: decisionId,
        schoolId,
        schoolYearId: yearId,
        studentId,
        studentName: [student.nom, student.postnom, student.prenom]
          .filter(Boolean)
          .join(" "),
        matricule: student.matricule ?? "",
        className: student.className,
        currency: year.currency ?? school.currency ?? "USD",
        reason: body.reason,
        nature: body.nature,
        personnelId,
        thirdPartyName,
        ...(otherReasonText ? { otherReasonText } : {}),
        ...(responsibleName ? { responsibleName } : {}),
        observation: body.observation.trim(),
        lines,
        status: "active",
        createdAt: old?.createdAt ?? new Date().toISOString(),
        createdBy: old?.createdBy ?? caller.uid,
      };
      projection[decisionId] = {
        id: decisionId,
        schoolYearId: yearId,
        lines,
      };
    }
    const now = new Date().toISOString();
    const event = {
      id: hash,
      action: cancelling ? "cancel" : old ? "update" : "create",
      at: now,
      actorId: caller.uid,
      actorName: actor.name ?? "",
      actorRole: actor.role,
      before: old ? { ...old, history: undefined } : null,
      after: { ...next, history: undefined },
    };
    // Explicit JSON boundary removes undefined from snapshots, never credentials.
    next = {
      ...next,
      version: (old?.version ?? 0) + 1,
      updatedAt: now,
      validUntil: year.endsAt,
      history: [...(old?.history ?? []), JSON.parse(JSON.stringify(event))],
    };
    if (next.history.length > 150)
      fail(
        "Limite de révisions atteinte. Une nouvelle décision est nécessaire.",
      );
    feeLocks.forEach((lock) =>
      tx.set(lock, { schoolId, schoolYearId: yearId, updatedAt: now }),
    );
    tx.set(ref, next);
    tx.update(studentRef, { financialSupport: projection });
    tx.set(db.doc(`socialSupportAudit/${hash}`), {
      ...JSON.parse(JSON.stringify(event)),
      schoolId,
      schoolYearId: yearId,
      studentId,
      decisionId,
    });
    if (!cancelling && next.reason === "personnel" && personnelAccountId) {
      // Même forme que la notification de paiement au personnel (lot 4) : seul ce membre du personnel la voit.
      const notificationId = `notif_support_${hash.slice(0, 24)}`;
      tx.set(db.doc(`notifications/${notificationId}`), {
        id: notificationId,
        schoolId,
        schoolYearId: yearId,
        recipientUserId: personnelAccountId,
        studentId,
        type: "payment",
        module: "payments",
        event: "support_recorded",
        destination: "/dashboard",
        title: "Prise en charge enregistrée",
        body: `Élève : ${next.studentName || "Élève"}\nClasse : ${next.className || "—"}\n${supportNotificationLabel(next)}`,
        createdAt: now,
        read: false,
      });
    }
    const result = { decision: next };
    tx.set(requestRef, { fingerprint, result, schoolId });
    return result;
  });
}

/** Texte court (motif précis, responsable) : rogné, 1 à 160 caractères, sinon "". */
function textField(value) {
  if (typeof value !== "string") return "";
  const text = value.trim();
  return text.length > 0 && text.length <= 160 ? text : "";
}

/**
 * 30/11/2026 : « Indiquer le responsable » d'une décision déjà enregistrée.
 * Écrit SEULEMENT le nom du responsable (et la trace dans l'historique) :
 * aucune ligne, aucun montant, aucune projection de l'élève n'est relue ni réécrite.
 */
async function setSupportResponsible({ db, caller, body, schoolId, hash, fingerprint }) {
  const decisionId = id(body.decisionId);
  const responsibleName = textField(body.responsibleName);
  if (!responsibleName) fail("Indiquez le responsable (160 caractères maximum).");
  return db.runTransaction(async (tx) => {
    const requestRef = db.doc(`socialSupportRequests/${hash}`);
    const request = await tx.get(requestRef);
    if (request.exists) {
      if (request.data().fingerprint !== fingerprint)
        fail("Requête déjà utilisée avec un contenu différent.", 409);
      return request.data().result;
    }
    const ref = db.doc(`socialSupportDecisions/${decisionId}`);
    const [snapshot, actorSnap] = await Promise.all([
      tx.get(ref),
      tx.get(db.doc(`users/${caller.uid}`)),
    ]);
    const old = snapshot.exists ? snapshot.data() : null;
    const actor = actorSnap.data();
    if (!old) fail("Décision introuvable.");
    if (old.schoolId !== schoolId) fail("Décision inaccessible.", 403);
    if (
      !actor ||
      actor.schoolId !== schoolId ||
      !writingRoles.includes(actor.role) ||
      normalizedRole(actor.role) !== normalizedRole(caller.role) ||
      actor.active === false ||
      actor.status === "inactive"
    )
      fail("Utilisateur inactif ou non autorisé.", 403);
    if (body.expectedVersion !== old.version) fail("La décision a changé. Actualisez.", 409);
    const now = new Date().toISOString();
    const after = { ...old, responsibleName, history: undefined };
    const event = {
      id: hash,
      action: "responsible",
      at: now,
      actorId: caller.uid,
      actorName: actor.name ?? "",
      actorRole: actor.role,
      before: { ...old, history: undefined },
      after,
    };
    const safeEvent = JSON.parse(JSON.stringify(event));
    const history = [...(old.history ?? []), safeEvent];
    if (history.length > 150)
      fail("Limite de révisions atteinte. Une nouvelle décision est nécessaire.");
    const next = { ...old, responsibleName, version: old.version + 1, updatedAt: now, history };
    tx.set(ref, next);
    tx.set(db.doc(`socialSupportAudit/${hash}`), {
      ...safeEvent,
      schoolId,
      schoolYearId: old.schoolYearId,
      studentId: old.studentId,
      decisionId,
    });
    const result = { decision: next };
    tx.set(requestRef, { fingerprint, result, schoolId });
    return result;
  });
}
