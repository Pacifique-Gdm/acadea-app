import { FieldValue, getFirestore, type DocumentData, type Firestore, type Transaction } from "firebase-admin/firestore";
import { logger } from "firebase-functions";
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import { SUMMARY_PATHS, lineWrites, operationLine, studentLine, type LineContribution, type SummaryWrite } from "./summaryMath.js";

export { SUMMARY_PATHS, lineWrites, type SummaryWrite };

/**
 * Lot A, étape 2 — résumés de l'école tenus à jour par le serveur (MODE OBSERVATION).
 * À chaque écriture d'un paiement, d'un élève, d'un frais, d'une dépense ou d'une autre entrée, le serveur
 * recalcule la seule ligne touchée (un élève : sa fiche + ses paiements + les frais de l'année) et ajoute la
 * différence au résumé de l'école (`schoolSummaries/{école__année}`) et à ses jours
 * (`schoolDaySummaries/{école__année__jour}`). Aucun écran ne lit encore ces fiches et aucune règle ne
 * permet de les lire : personne, ni le Super admin ni une école, ne peut les ouvrir depuis l'application.
 */
const REGION = "europe-west1";
const SAFE_ID = /^[A-Za-z0-9_-]{1,160}$/;

type Data = Record<string, unknown> | undefined;
export type StudentLineScope = { schoolId: string; schoolYearId: string; studentId: string };
type YearScope = { schoolId: string; schoolYearId: string };

const safe = (...ids: unknown[]): boolean => ids.every((id) => typeof id === "string" && SAFE_ID.test(id));
const changed = (before: Data, after: Data, fields: readonly string[]) =>
  JSON.stringify(fields.map((field) => before?.[field] ?? null)) !== JSON.stringify(fields.map((field) => after?.[field] ?? null));
function unique<T>(items: T[]) {
  return [...new Map(items.map((item) => [JSON.stringify(item), item])).values()];
}

const PAYMENT_FIELDS = ["schoolId", "studentId", "schoolYearId", "collectionSchoolYearId", "formerStudent", "feeTypeId", "amount", "currency", "paidAt", "refundedByClassChangeId", "feeName"] as const;
const STUDENT_FIELDS = ["schoolId", "schoolYearId", "className", "option", "status", "sexe", "parentId", "financialSupport"] as const;
const FEE_FIELDS = ["schoolId", "schoolYearId", "className", "classOptionKey", "amount", "name"] as const;
const EXPENSE_FIELDS = ["schoolId", "schoolYearId", "amount", "currency", "spentAt"] as const;
const INFLOW_FIELDS = ["schoolId", "schoolYearId", "amount", "currency", "entryDate"] as const;

/** Lignes d'élève touchées par un paiement : année du paiement et année d'encaissement, avant et après. */
export function paymentLineScopes(before: Data, after: Data): StudentLineScope[] {
  if (!changed(before, after, PAYMENT_FIELDS)) return [];
  return unique([before, after].flatMap((data) => {
    if (!data) return [];
    return [data.schoolYearId, data.collectionSchoolYearId].filter((year) => year !== undefined)
      .map((schoolYearId) => ({ schoolId: data.schoolId, schoolYearId, studentId: data.studentId }))
      .filter((scope): scope is StudentLineScope => safe(scope.schoolId, scope.schoolYearId, scope.studentId));
  }));
}

/** Lignes touchées par un élève : son école et son année, avant et après (changement de classe, sortie…). */
export function studentLineScopes(studentId: string, before: Data, after: Data): StudentLineScope[] {
  if (!changed(before, after, STUDENT_FIELDS)) return [];
  return unique([before, after].flatMap((data) => data && safe(data.schoolId, data.schoolYearId, studentId)
    ? [{ schoolId: data.schoolId as string, schoolYearId: data.schoolYearId as string, studentId }] : []));
}

/** Écoles, années et classes touchées par un frais ; `classNames` vide = toutes les classes. */
export function feeChangeScopes(before: Data, after: Data) {
  if (!changed(before, after, FEE_FIELDS)) return [];
  const byYear = new Map<string, YearScope & { allClasses: boolean; classNames: Set<string> }>();
  for (const data of [before, after]) {
    if (!data || !safe(data.schoolId, data.schoolYearId)) continue;
    const id = `${data.schoolId}__${data.schoolYearId}`;
    const current = byYear.get(id) ?? { schoolId: data.schoolId as string, schoolYearId: data.schoolYearId as string, allClasses: false, classNames: new Set<string>() };
    const fromOption = typeof data.classOptionKey === "string" ? data.classOptionKey.split("::option::")[0] : "";
    const className = typeof data.className === "string" && data.className ? data.className : fromOption;
    if (className) current.classNames.add(className); else current.allClasses = true;
    byYear.set(id, current);
  }
  return [...byYear.values()].map(({ allClasses, classNames, ...scope }) => ({ ...scope, classNames: allClasses ? [] : [...classNames] }));
}

/** École et année d'une dépense ou d'une autre entrée, avant et après. */
export function operationScopes(kind: "expense" | "cashInflow", before: Data, after: Data): YearScope[] {
  if (!changed(before, after, kind === "expense" ? EXPENSE_FIELDS : INFLOW_FIELDS)) return [];
  return unique([before, after].flatMap((data) => data && safe(data.schoolId, data.schoolYearId)
    ? [{ schoolId: data.schoolId as string, schoolYearId: data.schoolYearId as string }] : []));
}

function applyWrites(db: Firestore, tx: Transaction, writes: SummaryWrite[]) {
  for (const write of writes) {
    const ref = db.doc(write.path);
    if (write.kind === "delete") tx.delete(ref);
    else if (write.kind === "set") tx.set(ref, write.data);
    else tx.set(ref, { ...write.fields, c: Object.fromEntries(Object.entries(write.increments).map(([name, value]) => [name, FieldValue.increment(value)])) }, { merge: true });
  }
}

const withId = (snapshot: { id: string; data(): DocumentData | undefined }) => ({ id: snapshot.id, ...(snapshot.data() ?? {}) });

/**
 * Recalcule la ligne d'un élève dans une transaction : la fiche de l'élève, ses paiements et l'ancienne
 * ligne sont relus ensemble ; un paiement en double ou arrivé dans le désordre ne fausse donc rien.
 * `feeTypes` : frais déjà lus (changement d'un frais, plusieurs élèves) ; sinon relus ici.
 */
export async function recomputeStudentLine(db: Firestore, scope: StudentLineScope, feeTypes?: ({ id: string } & Record<string, unknown>)[]) {
  const linePath = `${SUMMARY_PATHS.studentLines}/${scope.schoolId}__${scope.schoolYearId}__${scope.studentId}`;
  await db.runTransaction(async (tx) => {
    const [line, student, payments, fees] = await Promise.all([
      tx.get(db.doc(linePath)),
      tx.get(db.doc(`students/${scope.studentId}`)),
      tx.get(db.collection("payments").where("schoolId", "==", scope.schoolId).where("studentId", "==", scope.studentId)),
      feeTypes ? Promise.resolve(null) : tx.get(db.collection("feeTypes").where("schoolId", "==", scope.schoolId).where("schoolYearId", "==", scope.schoolYearId)),
    ]);
    const next = studentLine({
      ...scope,
      student: student.exists ? withId(student) : undefined,
      feeTypes: feeTypes ?? fees!.docs.map(withId),
      payments: payments.docs.map(withId),
    });
    const old = line.exists ? (line.data() as LineContribution) : undefined;
    applyWrites(db, tx, lineWrites(linePath, { schoolId: scope.schoolId, schoolYearId: scope.schoolYearId }, { studentId: scope.studentId }, old, next, new Date().toISOString()));
  });
}

async function recomputeOperationLine(db: Firestore, kind: "expense" | "cashInflow", collection: string, id: string, scope: YearScope) {
  const linePath = `${SUMMARY_PATHS.operationLines}/${collection}__${id}__${scope.schoolId}__${scope.schoolYearId}`;
  await db.runTransaction(async (tx) => {
    const [line, operation] = await Promise.all([tx.get(db.doc(linePath)), tx.get(db.doc(`${collection}/${id}`))]);
    const next = operationLine(kind, operation.exists ? withId(operation) : undefined, scope.schoolId, scope.schoolYearId);
    const old = line.exists ? (line.data() as LineContribution) : undefined;
    applyWrites(db, tx, lineWrites(linePath, scope, { operation: collection, operationId: id }, old, next, new Date().toISOString()));
  });
}

/** Petits paquets en parallèle : un changement de frais touche au plus quelques classes. */
async function inBatches<T>(items: T[], size: number, run: (item: T) => Promise<void>) {
  for (let start = 0; start < items.length; start += size) await Promise.all(items.slice(start, start + size).map(run));
}

const OPTIONS = { region: REGION, retry: true } as const;

/** Au-delà de 24 h, un événement n'est plus recalculé : avec la relance automatique, une erreur permanente serait relancée
 * jusqu'à 7 jours (coût). On le note en erreur et on sort SANS erreur, donc sans nouvelle relance. Heure illisible : traité. */
export const MAX_EVENT_AGE_MS = 24 * 60 * 60 * 1000;
export function staleEvent(functionName: string, event: { time?: string; document?: string }, now = Date.now()): boolean {
  const time = Date.parse(String(event.time ?? ""));
  if (!Number.isFinite(time) || now - time <= MAX_EVENT_AGE_MS) return false;
  logger.error("Résumé : événement de plus de 24 h abandonné, sans nouvelle relance.", {
    fonction: functionName, chemin: event.document ?? "", ageHeures: Math.round((now - time) / 360_000) / 10,
  });
  return true;
}

export const onSummaryPaymentWritten = onDocumentWritten({ ...OPTIONS, document: "payments/{id}", maxInstances: 10 }, async (event) => {
  if (staleEvent("onSummaryPaymentWritten", event)) return;
  const db = getFirestore();
  for (const scope of paymentLineScopes(event.data?.before.data(), event.data?.after.data())) await recomputeStudentLine(db, scope);
});

export const onSummaryStudentWritten = onDocumentWritten({ ...OPTIONS, document: "students/{id}", maxInstances: 10 }, async (event) => {
  if (staleEvent("onSummaryStudentWritten", event)) return;
  const db = getFirestore();
  for (const scope of studentLineScopes(String(event.params.id), event.data?.before.data(), event.data?.after.data())) await recomputeStudentLine(db, scope);
});

export const onSummaryFeeTypeWritten = onDocumentWritten({ ...OPTIONS, document: "feeTypes/{id}", maxInstances: 3, timeoutSeconds: 540, memory: "512MiB" }, async (event) => {
  if (staleEvent("onSummaryFeeTypeWritten", event)) return;
  const db = getFirestore();
  const feeId = String(event.params.id);
  for (const scope of feeChangeScopes(event.data?.before.data(), event.data?.after.data())) {
    const fees = (await db.collection("feeTypes").where("schoolId", "==", scope.schoolId).where("schoolYearId", "==", scope.schoolYearId).get()).docs.map(withId);
    const students = scope.classNames.length
      ? (await Promise.all(scope.classNames.map((className) => db.collection("students").where("schoolId", "==", scope.schoolId)
        .where("schoolYearId", "==", scope.schoolYearId).where("className", "==", className).select().get()))).flatMap((snapshot) => snapshot.docs)
      : (await db.collection("students").where("schoolId", "==", scope.schoolId).where("schoolYearId", "==", scope.schoolYearId).select().get()).docs;
    // Élèves qui ont payé ce frais (autre classe aujourd'hui, ancien élève) : leur trop-perçu ou le nom du frais change aussi.
    const paid = await db.collection("payments").where("schoolId", "==", scope.schoolId).where("feeTypeId", "==", feeId).select("studentId").get();
    const studentIds = unique([...students.map((student) => student.id), ...paid.docs.map((payment) => String(payment.get("studentId") ?? ""))]).filter((id) => SAFE_ID.test(id));
    await inBatches(studentIds, 10, (studentId) => recomputeStudentLine(db, { ...scope, studentId }, fees));
    logger.info("Résumé : frais modifié, élèves recalculés.", { schoolId: scope.schoolId, schoolYearId: scope.schoolYearId, students: studentIds.length });
  }
});

export const onSummaryExpenseWritten = onDocumentWritten({ ...OPTIONS, document: "expenses/{id}", maxInstances: 5 }, async (event) => {
  if (staleEvent("onSummaryExpenseWritten", event)) return;
  const db = getFirestore();
  for (const scope of operationScopes("expense", event.data?.before.data(), event.data?.after.data())) {
    await recomputeOperationLine(db, "expense", "expenses", String(event.params.id), scope);
  }
});

export const onSummaryCashInflowWritten = onDocumentWritten({ ...OPTIONS, document: "cashInflows/{id}", maxInstances: 5 }, async (event) => {
  if (staleEvent("onSummaryCashInflowWritten", event)) return;
  const db = getFirestore();
  for (const scope of operationScopes("cashInflow", event.data?.before.data(), event.data?.after.data())) {
    await recomputeOperationLine(db, "cashInflow", "cashInflows", String(event.params.id), scope);
  }
});
