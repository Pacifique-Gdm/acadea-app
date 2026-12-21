import { supportBalance } from "./socialSupportMath.js";
import { createHash } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { AUDIT_EVENT_TYPES, buildServerAudit } from "./serverAudit.js";
import { protectCashMutation } from "./cashBalance.js";
import { fromMoneyMinor, sumMoneyMinor, toMoneyMinor } from "./money.js";
import { prepareFeeAllocationReceiptNeverBlocking as prepareFeeAllocationReceipt, settlePendingFeeAllocations } from "./feeAllocationPending.js";
import { prepareFeeAllocationExpense } from "./feeAllocationExpenses.js";
import { normalizeStudentSearch, studentAlphabeticalKey, studentIdentityKey } from "../../src/utils/studentSearch.js";
import { CLASS_CHANGE_CASHIER_ONLY_MESSAGE } from "../../src/utils/classChangeGuard.js";
import { changeStudentClass } from "./studentClassChange.js";
import { feeCarriesArrears } from "../../src/utils/feeArrearsCarry.js";

export const DEBT_CURRENCY_MISMATCH_MESSAGE = "Cette dette est dans une autre monnaie que celle de l'école : encaissement impossible. Contactez l'équipe Acadéa.";
const PAYMENT_CREATE_KEYS = ["action", "schoolYearId", "studentId", "formerStudentId", "feeTypeId", "debtSchoolYearId", "amount", "note", "clientRequestId", "expectedCurrency", "expectedFeeAmount", "supportDecisionId", "proposedAt", "recoveredAt"];
const ARREARS_READ_KEYS = ["action", "schoolYearId", "studentId"];
const FORMER_SEARCH_KEYS = ["action", "schoolYearId", "query"];
const FORMER_DEBTS_KEYS = ["action", "schoolYearId", "formerStudentId"];
const FORMER_LIST_KEYS = ["action", "schoolYearId"];
const EXPENSE_CREATE_KEYS = ["action", "schoolYearId", "amount", "category", "description", "beneficiary", "paymentMethod", "reference", "clientRequestId", "allocationRubricId", "allocationSubRubricId", "categoryDetail"];
const CASH_INFLOW_CREATE_KEYS = ["action", "schoolYearId", "amount", "category", "categoryDetail", "description", "source", "paymentMethod", "reference", "entryDate", "clientRequestId"];
const PAYMENT_UPDATE_KEYS = ["action", "transactionId", "amount", "reason", "confirmation", "expectedUpdatedAt", "clientRequestId"];
const EXPENSE_UPDATE_KEYS = ["action", "transactionId", "amount", "category", "description", "reason", "clientRequestId"];
const DELETE_KEYS = ["action", "transactionId", "reason", "clientRequestId"];
const EXPENSE_CATEGORIES = new Set(["Fournitures", "Transport", "Salaire", "Maintenance", "Autre", "Autres"]);
// Keep accepting the historical category from older deployed clients and records;
// only the new cashier form hides it from the creation choices.
const CASH_INFLOW_CATEGORIES = new Set(["Subvention", "Don", "Frais de fonctionnement", "Autres"]);

export class FinancialApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = "FinancialApiError";
    this.status = status;
    this.code = code;
  }
}

function text(value, maxLength = 250) {
  const normalized = typeof value === "string" ? value.trim() : "";
  return normalized.length <= maxLength ? normalized : "";
}

function positiveAmount(value) {
  let minor;
  try { minor = toMoneyMinor(value); } catch { minor = -1; }
  if (minor <= 0 || minor > 100_000_000_000) {
    throw new FinancialApiError(400, "invalid-argument", "Montant financier invalide.");
  }
  return fromMoneyMinor(minor);
}

function recordedMinor(value) {
  // Historical numeric strings were accepted by the original reader; preserve
  // only unambiguous dot-decimal values and reject malformed financial records.
  const amount = typeof value === "number" ? value : typeof value === "string" && /^\d+(?:\.\d{1,2})?$/.test(value) ? Number(value) : NaN;
  try { return toMoneyMinor(amount); }
  catch { throw new FinancialApiError(409, "failed-precondition", "Montant financier historique incohérent."); }
}

function assertAllowedKeys(body, allowedKeys) {
  const unexpected = Object.keys(body).filter((key) => !allowedKeys.includes(key));
  if (unexpected.length > 0) {
    throw new FinancialApiError(400, "invalid-argument", "La requête contient des champs non autorisés.");
  }
}

function requestKey(callerUid, schoolId, clientRequestId) {
  const requestId = text(clientRequestId, 100);
  if (!/^[A-Za-z0-9_-]{12,100}$/.test(requestId)) {
    throw new FinancialApiError(400, "invalid-argument", "Clé d'idempotence invalide.");
  }
  return createHash("sha256").update(`${callerUid}:${schoolId}:${requestId}`).digest("hex");
}

function receiptSequence(receiptNumber) {
  const match = typeof receiptNumber === "string" ? receiptNumber.match(/(\d+)$/) : null;
  return match ? Number(match[1]) : 0;
}

function receiptPrefix(year) {
  const yearName = text(year.name, 40);
  const firstYear = yearName.match(/\d{4}/)?.[0] ?? new Date().getUTCFullYear().toString();
  return `REC-${firstYear}`;
}

function idempotentResult(snapshot, fingerprint) {
  if (!snapshot.exists) return null;
  if (snapshot.data()?.fingerprint && snapshot.data().fingerprint !== fingerprint) {
    throw new FinancialApiError(409, "conflict", "Clé d'idempotence réutilisée avec un contenu différent.");
  }
  const result = snapshot.data()?.result;
  if (!result || typeof result !== "object") {
    throw new FinancialApiError(409, "conflict", "Cette requête financière a déjà été traitée.");
  }
  return { ...result, idempotent: true };
}

function assertRole(caller, roles) {
  const normalizedRole = caller.role === "admin" ? "school_admin" : caller.role;
  if (!roles.includes(normalizedRole) || typeof caller.schoolId !== "string" || !caller.schoolId) {
    throw new FinancialApiError(403, "permission-denied", "Vous n'êtes pas autorisé à effectuer cette opération financière.");
  }
  return { ...caller, role: normalizedRole };
}

async function assertContext(transaction, db, caller, requestedYearId, readOnly = false) {
  const schoolYearId = text(requestedYearId, 120);
  if (!schoolYearId) throw new FinancialApiError(400, "invalid-argument", "Année scolaire requise.");
  const [schoolSnapshot, yearSnapshot, userSnapshot] = await Promise.all([
    transaction.get(db.doc(`schools/${caller.schoolId}`)),
    transaction.get(db.doc(`schoolYears/${schoolYearId}`)),
    transaction.get(db.doc(`users/${caller.uid}`)),
  ]);
  if (!schoolSnapshot.exists || ["deleting", "inactive", "suspended"].includes(schoolSnapshot.data()?.status)) {
    throw new FinancialApiError(409, "failed-precondition", "L'établissement n'est pas actif.");
  }
  if (!yearSnapshot.exists || yearSnapshot.data()?.schoolId !== caller.schoolId) {
    throw new FinancialApiError(400, "invalid-argument", "Année scolaire invalide pour cet établissement.");
  }
  if (yearSnapshot.data()?.status === "archived" && !readOnly) {
    throw new FinancialApiError(409, "failed-precondition", "Cette année scolaire est archivée en lecture seule.");
  }
  const profile = userSnapshot.data() ?? {};
  const profileRole = profile.role === "admin" ? "school_admin" : profile.role;
  if (!userSnapshot.exists || profile.schoolId !== caller.schoolId || profile.status === "inactive" || profile.active === false || profileRole !== caller.role) {
    throw new FinancialApiError(403, "permission-denied", "Profil utilisateur financier invalide.");
  }
  const yearCurrency = yearSnapshot.data()?.currency;
  const currency = yearCurrency === "CDF" || yearCurrency === "USD"
    ? yearCurrency
    : schoolSnapshot.data()?.currency === "CDF" ? "CDF" : "USD";
  return { schoolYearId, year: yearSnapshot.data(), school: schoolSnapshot.data(), profile, currency, actorName: text(profile.name, 160) || text(caller.email, 160) || "Utilisateur Acadéa" };
}

export function feeAppliesToHistoricalStudent(fee, student) {
  // Import Excel (variante B, 20/12/2026) : un élève « à placer » (sans classe) ne doit aucun frais tant qu'il n'est pas placé.
  if (student?.toPlace === true && !String(student.className ?? "").trim()) return false;
  if (typeof fee.classOptionKey === "string" && fee.classOptionKey) {
    const option = typeof student.option === "string" ? student.option.trim() : "";
    const target = option && String(student.className).includes("Humanité")
      ? `${student.className}::option::${option}` : student.className;
    return fee.classOptionKey === target;
  }
  return !fee.className || fee.className === student.className;
}

async function historicalStudentRecords(transaction, db, caller, currentStudent, currentYear, reads) {
  const records = new Map();
  const collectAncestors = async () => {
    const known = new Set([currentStudent.id]);
    let ancestorId = text(currentStudent.importedFromStudentId, 120);
    for (let depth = 0; ancestorId && depth < 30; depth += 1) {
      if (known.has(ancestorId)) throw new FinancialApiError(409, "conflict", "La filiation annuelle de l'élève est ambiguë.");
      known.add(ancestorId);
      const snapshot = reads ? reads.students.get(ancestorId) : await transaction.get(db.doc(`students/${ancestorId}`));
      if (!snapshot?.exists || snapshot.data()?.schoolId !== caller.schoolId) {
        throw new FinancialApiError(409, "conflict", "La filiation annuelle de l'élève est invalide.");
      }
      records.set(ancestorId, { id: ancestorId, ...snapshot.data() });
      ancestorId = text(snapshot.data()?.importedFromStudentId, 120);
    }
    if (ancestorId) throw new FinancialApiError(409, "conflict", "La filiation annuelle de l'élève est trop longue.");
  };
  const matricule = text(currentStudent.matricule, 120);
  // These independent reads need not wait for each ancestry hop.
  const [, matches, yearsSnapshot] = await Promise.all([
    collectAncestors(),
    reads ? { docs: reads.matches.filter((document) => document.data().matricule === matricule) } : matricule ? transaction.get(db.collection("students").where("schoolId", "==", caller.schoolId).where("matricule", "==", matricule)) : { docs: [] },
    reads ? { docs: reads.years.filter((document) => document.data().schoolId === caller.schoolId) } : transaction.get(db.collection("schoolYears").where("schoolId", "==", caller.schoolId)),
  ]);
  if (matricule) {
    for (const document of matches.docs) {
      const student = document.data();
      const sameIdentity = ["nom", "postnom", "prenom", "birthDate"].every((field) => {
        const currentValue = text(currentStudent[field], 160).toLocaleLowerCase("fr");
        const historicalValue = text(student[field], 160).toLocaleLowerCase("fr");
        return !currentValue || !historicalValue || currentValue === historicalValue;
      });
      const sharedIdentity = ["nom", "postnom", "prenom", "birthDate"].some((field) => {
        const currentValue = text(currentStudent[field], 160).toLocaleLowerCase("fr");
        return currentValue && currentValue === text(student[field], 160).toLocaleLowerCase("fr");
      });
      if (student.schoolId === caller.schoolId && document.id !== currentStudent.id && sameIdentity && sharedIdentity) {
        records.set(document.id, { id: document.id, ...student });
      }
    }
  }
  const years = new Map(yearsSnapshot.docs.map((document) => [document.id, { id: document.id, ...document.data() }]));
  currentYear = await currentYear;
  const byYear = new Map();
  for (const student of records.values()) {
    const year = years.get(student.schoolYearId);
    if (!year || year.status !== "archived" || (currentYear.startsAt && year.startsAt && year.startsAt >= currentYear.startsAt)) continue;
    if (byYear.has(year.id)) throw new FinancialApiError(409, "conflict", "Plusieurs fiches historiques correspondent à cet élève pour la même année.");
    byYear.set(year.id, { student, year });
  }
  return [...byYear.values()];
}

// Frais et paiements de TOUTES les années passées de l'élève, lus ensemble : une requête par collection
// (par paquets de 30, limite de Firestore) au lieu de deux requêtes par année.
async function groupedHistoricalReads(transaction, db, records) {
  const queryMany = async (collection, field, values) => {
    const unique = [...new Set(values.filter(Boolean))];
    const snapshots = await Promise.all(Array.from({ length: Math.ceil(unique.length / 30) }, (_, i) => transaction.get(db.collection(collection).where(field, "in", unique.slice(i * 30, i * 30 + 30)))));
    return snapshots.flatMap((snapshot) => snapshot.docs);
  };
  const [fees, payments] = await Promise.all([
    queryMany("feeTypes", "schoolYearId", records.map(({ year }) => year.id)),
    queryMany("payments", "studentId", records.map(({ student }) => student.id)),
  ]);
  return { fees, payments };
}

async function historicalDebts(transaction, db, caller, currentStudent, currentYear, school, reads, knownRecords) {
  const records = knownRecords ?? await historicalStudentRecords(transaction, db, caller, currentStudent, currentYear, reads);
  const grouped = reads ?? (records.length ? await groupedHistoricalReads(transaction, db, records) : { fees: [], payments: [] });
  const groups = await Promise.all(records.map(async ({ student, year }) => {
    const debts = [];
    const [feeSnapshot, paymentSnapshot] = [
      { docs: grouped.fees.filter((document) => document.data().schoolYearId === year.id) },
      { docs: grouped.payments.filter((document) => document.data().studentId === student.id) },
    ];
    const payments = paymentSnapshot.docs.map((document) => document.data())
      .filter((payment) => payment.schoolId === caller.schoolId && payment.schoolYearId === year.id);
    for (const document of feeSnapshot.docs) {
      const fee = document.data();
      if (fee.schoolId !== caller.schoolId || !feeAppliesToHistoricalStudent(fee, student)) continue;
      // Interrupteur « Arriéré : non » (Pacifique, 10/12/2026) : le reste de ce frais n'est pas reporté.
      if (!feeCarriesArrears(fee)) continue;
      const expectedMinor = toMoneyMinor(supportBalance(student, { ...fee, id: document.id }).net);
      if (expectedMinor <= 0) continue;
      const paidMinor = payments.filter((payment) => payment.feeTypeId === document.id)
        .reduce((total, payment) => total + recordedMinor(payment.amount), 0);
      if (!Number.isSafeInteger(paidMinor)) throw new FinancialApiError(409, "failed-precondition", "Total historique trop élevé.");
      const expected = fromMoneyMinor(expectedMinor), paid = fromMoneyMinor(paidMinor);
      const currency = year.currency === "USD" || year.currency === "CDF" ? year.currency : school.currency === "CDF" ? "CDF" : "USD";
      debts.push({ schoolYearId: year.id, yearName: year.name, studentId: student.id, feeTypeId: document.id,
        feeName: text(fee.name, 160) || "Frais", expected, paid, remaining: fromMoneyMinor(Math.max(expectedMinor - paidMinor, 0)), currency });
    }
    return debts;
  }));
  return groups.flat().sort((a, b) => String(a.yearName).localeCompare(String(b.yearName), "fr") || a.feeName.localeCompare(b.feeName, "fr"));
}

// Request-local grouped reads only: no persisted projection and no second debt formula.
// Each source page is at most 50 students. Firestore `in` operands stay <= 30.
async function arrearsBatch(transaction, db, studentIds, schoolIds, requestedYearId, includeDetails = false) {
  if (!Array.isArray(studentIds) || !studentIds.length || studentIds.length > 50 || studentIds.some((id) => typeof id !== "string" || !id || id.length > 120 || id.includes("/")) || new Set(studentIds).size !== studentIds.length) {
    throw new FinancialApiError(400, "invalid-argument", "Une liste de 1 à 50 élèves distincts est requise.");
  }
  const documents = await transaction.getAll(...studentIds.map((id) => db.doc(`students/${id}`)));
  if (documents.some((document) => !document.exists || !schoolIds.includes(document.data().schoolId) || (requestedYearId && document.data().schoolYearId !== requestedYearId))) {
    throw new FinancialApiError(404, "not-found", "Élève introuvable dans le périmètre autorisé.");
  }
  const queryMany = async (collection, field, values) => {
    const unique = [...new Set(values.filter(Boolean))];
    const snapshots = await Promise.all(Array.from({ length: Math.ceil(unique.length / 30) }, (_, i) => transaction.get(db.collection(collection).where(field, "in", unique.slice(i * 30, i * 30 + 30)))));
    return snapshots.flatMap((snapshot) => snapshot.docs);
  };
  const usedSchools = [...new Set(documents.map((document) => document.data().schoolId))];
  const [schools, years, matches] = await Promise.all([
    transaction.getAll(...usedSchools.map((id) => db.doc(`schools/${id}`))),
    queryMany("schoolYears", "schoolId", usedSchools),
    queryMany("students", "matricule", documents.map((document) => text(document.data().matricule, 120))),
  ]);
  const reads = { students: new Map(documents.map((document) => [document.id, document])), years, matches, fees: [], payments: [] };
  // Fetch each ancestry level together; the canonical traversal below still rejects
  // missing/foreign ancestors, cycles, chains >30 and ambiguous records per year.
  let frontier = documents;
  for (let depth = 0; depth < 30; depth++) {
    const ids = [...new Set(frontier.map((document) => text(document.data()?.importedFromStudentId, 120)).filter((id) => id && !reads.students.has(id)))];
    if (!ids.length) break;
    frontier = await transaction.getAll(...ids.map((id) => db.doc(`students/${id}`)));
    frontier.forEach((document) => reads.students.set(document.id, document));
  }
  const contexts = await Promise.all(documents.map(async (document) => {
    const student = { ...document.data(), id: document.id };
    const schoolSnapshot = schools.find((item) => item.id === student.schoolId);
    const yearSnapshot = years.find((item) => item.id === student.schoolYearId);
    const school = schoolSnapshot?.data(), year = yearSnapshot?.data();
    if (!schoolSnapshot?.exists || school?.status !== "active" || !year || year.schoolId !== student.schoolId) throw new FinancialApiError(409, "failed-precondition", "Contexte scolaire indisponible.");
    const records = await historicalStudentRecords(transaction, db, { schoolId: student.schoolId }, student, year, reads);
    return { student, school, year, records };
  }));
  [reads.fees, reads.payments] = await Promise.all([
    queryMany("feeTypes", "schoolYearId", contexts.flatMap((context) => context.records.map(({ year }) => year.id))),
    queryMany("payments", "studentId", contexts.flatMap((context) => context.records.map(({ student }) => student.id))),
  ]);
  const totals = {};
  const details = {};
  for (const { student, school, year, records } of contexts) {
    const debts = await historicalDebts(transaction, db, { schoolId: student.schoolId }, student, year, school, reads, records);
    totals[student.id] = debts.reduce((sum, debt) => ({ ...sum, [debt.currency]: fromMoneyMinor(recordedMinor(sum[debt.currency]) + recordedMinor(debt.remaining)) }), { USD: 0, CDF: 0 });
    if (includeDetails) details[student.id] = debts;
  }
  return includeDetails ? { totals, details } : { totals };
}

// Lectures seules : transaction en lecture seule (vue cohérente, sans verrou ni validation finale).
const READ_ONLY = { readOnly: true };

export function listScopedStudentArrearsBatch({ db, studentIds, schoolIds, includeDetails = false }) {
  return db.runTransaction((transaction) => arrearsBatch(transaction, db, studentIds, schoolIds, undefined, includeDetails), READ_ONLY);
}

export function listStudentArrearsBatch({ db, caller: rawCaller, body }) {
  assertAllowedKeys(body, ["action", "schoolYearId", "studentIds", "includeDetails"]);
  if (body.includeDetails !== undefined && typeof body.includeDetails !== "boolean") throw new FinancialApiError(400, "invalid-argument", "Option de détail invalide.");
  const caller = assertRole(rawCaller, ["school_admin", "cashier"]);
  return db.runTransaction(async (transaction) => {
    const { schoolYearId } = await assertContext(transaction, db, caller, body.schoolYearId, true);
    return arrearsBatch(transaction, db, body.studentIds, [caller.schoolId], schoolYearId, body.includeDetails === true);
  }, READ_ONLY);
}

export async function listStudentArrears({ db, caller: rawCaller, body }) {
  assertAllowedKeys(body, ARREARS_READ_KEYS);
  const caller = assertRole(rawCaller, ["cashier", "school_admin", "parent"]);
  return db.runTransaction(async (transaction) => {
    const studentId = text(body.studentId, 120);
    // Lecture seule : la fiche de l'élève et ses fiches des années passées sont lues en même temps que le
    // contexte ; tout est vérifié ensuite, exactement comme avant, et rien n'est renvoyé si une vérification échoue.
    const contextPromise = assertContext(transaction, db, caller, body.schoolYearId);
    const studentPromise = studentId && !studentId.includes("/") ? transaction.get(db.doc(`students/${studentId}`)) : Promise.resolve({ exists: false });
    const recordsPromise = studentPromise.then((found) => found.exists && found.data()?.schoolId === caller.schoolId
      ? historicalStudentRecords(transaction, db, caller, { id: studentId, ...found.data() }, contextPromise.then((context) => context.year)) : []);
    recordsPromise.catch(() => undefined);
    const [{ schoolYearId, year, school, profile }, snapshot] = await Promise.all([contextPromise, studentPromise]);
    if (year.status !== "active" || school.activeSchoolYearId !== schoolYearId) {
      throw new FinancialApiError(409, "failed-precondition", "L'année scolaire active est requise.");
    }
    const student = snapshot.data?.() ?? {};
    if (!snapshot.exists || student.schoolId !== caller.schoolId || student.schoolYearId !== schoolYearId || student.status !== "ACTIVE") {
      throw new FinancialApiError(400, "invalid-argument", "Élève invalide pour cet établissement et cette année.");
    }
    if (caller.role === "parent" && (!text(caller.parentId, 120) || profile.parentId !== caller.parentId || student.parentId !== caller.parentId)) {
      throw new FinancialApiError(403, "permission-denied", "Cet élève n'est pas lié à ce parent.");
    }
    const debts = await historicalDebts(transaction, db, caller, { id: studentId, ...student }, year, school, undefined, await recordsPromise);
    return { debts: debts.filter((debt) => debt.remaining > 0), settled: debts.filter((debt) => debt.remaining === 0) };
  }, READ_ONLY);
}

// Read-only supervision: the caller's school scope is resolved server-side by
// requireActiveCoordinationActor, never supplied by the client.
export async function listScopedStudentArrears({ db, studentId, schoolIds }) {
  const id = text(studentId, 120);
  if (!id || id.includes("/")) throw new FinancialApiError(400, "invalid-argument", "Élève requis.");
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(db.doc(`students/${id}`));
    const student = snapshot.data?.();
    if (!snapshot.exists || !schoolIds.includes(student?.schoolId)) throw new FinancialApiError(404, "not-found", "Élève introuvable dans le périmètre autorisé.");
    const yearPromise = transaction.get(db.doc(`schoolYears/${student.schoolYearId}`));
    // Les fiches des années passées sont cherchées en même temps que l'école et l'année (vérifiées avant usage).
    const recordsPromise = historicalStudentRecords(transaction, db, { schoolId: student.schoolId }, { ...student, id }, yearPromise.then((found) => found.data?.() ?? {}));
    recordsPromise.catch(() => undefined);
    const [schoolSnapshot, yearSnapshot] = await Promise.all([transaction.get(db.doc(`schools/${student.schoolId}`)), yearPromise]);
    const school = schoolSnapshot.data?.(), year = yearSnapshot.data?.();
    if (!schoolSnapshot.exists || school.status !== "active" || !yearSnapshot.exists || year.schoolId !== student.schoolId) throw new FinancialApiError(409, "failed-precondition", "Contexte scolaire indisponible.");
    const debts = await historicalDebts(transaction, db, { schoolId: student.schoolId }, { ...student, id }, year, school, undefined, await recordsPromise);
    return { debts: debts.filter((debt) => debt.remaining > 0), settled: debts.filter((debt) => debt.remaining === 0) };
  }, READ_ONLY);
}

/** Lot 21 — « Paiement anciens élèves » : un élève archivé (parti de l'école)
 * peut solder ses dettes d'années passées. L'argent entre dans la caisse de
 * l'année active ; la dette de l'ancienne année diminue ; rien d'autre de
 * l'ancienne année n'est modifié. */
function isArchivedStudentRecord(student) {
  const status = typeof student?.status === "string" ? student.status.toUpperCase() : "ACTIVE";
  return status !== "ACTIVE" || Boolean(student?.deletedAt);
}

async function requireActiveCollectionYear(transaction, db, caller, requestedYearId) {
  const context = await assertContext(transaction, db, caller, requestedYearId);
  if (context.year.status !== "active" || context.school.activeSchoolYearId !== context.schoolYearId) {
    throw new FinancialApiError(409, "failed-precondition", "L'année scolaire active est requise.");
  }
  return context;
}

/** Fiche archivée de l'ancien élève + toutes ses fiches des années passées. */
async function formerStudentDebts(transaction, db, caller, formerStudentId, activeYearId, activeYear, school) {
  const id = text(formerStudentId, 120);
  if (!id || id.includes("/")) throw new FinancialApiError(400, "invalid-argument", "Ancien élève requis.");
  const snapshot = await transaction.get(db.doc(`students/${id}`));
  const student = snapshot.exists ? { ...snapshot.data(), id } : undefined;
  if (!student || student.schoolId !== caller.schoolId) throw new FinancialApiError(404, "not-found", "Ancien élève introuvable dans cet établissement.");
  if (!isArchivedStudentRecord(student)) throw new FinancialApiError(409, "failed-precondition", "Cet élève n'est pas archivé : utilisez « Enregistrer un paiement ».");
  if (student.schoolYearId === activeYearId) return { student, debts: await currentYearArchivedDebts(transaction, db, caller, student, activeYearId, activeYear, school) };
  const [yearSnapshot, returning] = await Promise.all([
    transaction.get(db.doc(`schoolYears/${student.schoolYearId}`)),
    transaction.get(db.collection("students").where("schoolId", "==", caller.schoolId).where("sortName", "==", studentAlphabeticalKey(student))),
  ]);
  const year = yearSnapshot.data();
  if (!yearSnapshot.exists || year?.schoolId !== caller.schoolId || year.status !== "archived") throw new FinancialApiError(409, "failed-precondition", "La fiche de l'ancien élève doit appartenir à une année archivée.");
  // Un ancien élève revenu cette année retrouve sa fiche (verrous d'identité) :
  // ses dettes passent alors par le paiement normal des arriérés.
  const identity = studentIdentityKey(student);
  if (returning.docs.some((document) => document.data().schoolYearId === activeYearId && !isArchivedStudentRecord(document.data())
    && (document.data().importedFromStudentId === id || studentIdentityKey(document.data()) === identity))) {
    throw new FinancialApiError(409, "failed-precondition", "Cet élève est inscrit cette année : ses dettes se règlent par « Enregistrer un paiement ».");
  }
  const others = await historicalStudentRecords(transaction, db, caller, student, activeYear);
  if (others.some((record) => record.year.id === student.schoolYearId)) throw new FinancialApiError(409, "conflict", "Plusieurs fiches historiques correspondent à cet élève pour la même année.");
  const records = [{ student, year: { ...year, id: student.schoolYearId } }, ...others];
  const debts = await historicalDebts(transaction, db, caller, student, activeYear, school, undefined, records);
  return { student, debts };
}

/** Élève archivé PENDANT l'année active (lot 22) : frais de l'année restant dus,
 * plus ses dettes d'années passées. Même règle d'application des frais que les arriérés. */
async function currentYearArchivedDebts(transaction, db, caller, student, activeYearId, activeYear, school) {
  const [feeSnapshot, paymentSnapshot] = await Promise.all([
    transaction.get(db.collection("feeTypes").where("schoolYearId", "==", activeYearId)),
    transaction.get(db.collection("payments").where("studentId", "==", student.id)),
  ]);
  const payments = paymentSnapshot.docs.map((document) => document.data()).filter((payment) => payment.schoolId === caller.schoolId && payment.schoolYearId === activeYearId);
  const currency = activeYear.currency === "USD" || activeYear.currency === "CDF" ? activeYear.currency : school.currency === "CDF" ? "CDF" : "USD";
  const current = [];
  for (const document of feeSnapshot.docs) {
    const fee = document.data();
    if (fee.schoolId !== caller.schoolId || !feeAppliesToHistoricalStudent(fee, student)) continue;
    const expectedMinor = toMoneyMinor(supportBalance(student, { ...fee, id: document.id }).net);
    if (expectedMinor <= 0) continue;
    const paidMinor = payments.filter((payment) => payment.feeTypeId === document.id).reduce((total, payment) => total + recordedMinor(payment.amount), 0);
    current.push({ schoolYearId: activeYearId, yearName: activeYear.name, studentId: student.id, feeTypeId: document.id, feeName: text(fee.name, 160) || "Frais",
      expected: fromMoneyMinor(expectedMinor), paid: fromMoneyMinor(paidMinor), remaining: fromMoneyMinor(Math.max(expectedMinor - paidMinor, 0)), currency });
  }
  const past = await historicalDebts(transaction, db, caller, student, activeYear, school);
  return [...current, ...past];
}

const formerSummary = (student, debts) => ({
  id: student.id, matricule: text(student.matricule, 120), className: text(student.className, 120),
  name: [student.nom, student.postnom, student.prenom].map((value) => text(value, 120)).filter(Boolean).join(" "),
  exitReason: text(student.exitReasonDetails, 300) || text(student.exitReason, 120),
  debts: debts.filter((debt) => debt.remaining > 0),
  totals: debts.reduce((sum, debt) => ({ ...sum, [debt.currency]: fromMoneyMinor(recordedMinor(sum[debt.currency]) + recordedMinor(debt.remaining)) }), { USD: 0, CDF: 0 }),
});

/** Recherche (nom, postnom, prénom ou matricule) des seuls élèves archivés ayant une dette. */
export async function searchFormerStudents({ db, caller: rawCaller, body }) {
  assertAllowedKeys(body, FORMER_SEARCH_KEYS);
  const caller = assertRole(rawCaller, ["cashier", "school_admin"]);
  const query = normalizeStudentSearch(body.query);
  if (query.length < 2) throw new FinancialApiError(400, "invalid-argument", "Saisissez au moins 2 caractères.");
  return db.runTransaction(async (transaction) => {
    const { schoolYearId, year, school } = await requireActiveCollectionYear(transaction, db, caller, body.schoolYearId);
    const matches = await transaction.get(db.collection("students").where("schoolId", "==", caller.schoolId).where("searchPrefixes", "array-contains", query).limit(60));
    const candidates = matches.docs.map((document) => ({ ...document.data(), id: document.id }))
      .filter((student) => isArchivedStudentRecord(student) && student.schoolYearId !== schoolYearId).slice(0, 12);
    const results = [];
    for (const candidate of candidates) {
      try {
        const { student, debts } = await formerStudentDebts(transaction, db, caller, candidate.id, schoolYearId, year, school);
        const summary = formerSummary(student, debts);
        if (summary.debts.length) results.push(summary);
      } catch (error) {
        // Élève revenu, fiche incohérente ou année non archivée : jamais proposé ici.
        if (!(error instanceof FinancialApiError)) throw error;
      }
    }
    return { students: results };
  });
}

/** Lot 22 : liste, en une seule lecture groupée à l'ouverture du formulaire, des
 * élèves archivés (pendant l'année ou avant) qui ont encore une dette. La
 * recherche se fait ensuite sur l'appareil pendant la saisie, comme pour
 * « Enregistrer un paiement » : l'onglet Contrôle n'est jamais rechargé. */
export async function listFormerStudents({ db, caller: rawCaller, body }) {
  assertAllowedKeys(body, FORMER_LIST_KEYS);
  const caller = assertRole(rawCaller, ["cashier", "school_admin"]);
  return db.runTransaction(async (transaction) => {
    const { schoolYearId, year, school } = await requireActiveCollectionYear(transaction, db, caller, body.schoolYearId);
    const [flagged, byStatus] = await Promise.all([
      transaction.get(db.collection("students").where("schoolId", "==", caller.schoolId).where("searchArchived", "==", true)),
      transaction.get(db.collection("students").where("schoolId", "==", caller.schoolId).where("status", "in", ["TRANSFERRED", "DROPPED", "DECEASED"])),
    ]);
    const candidates = new Map([...flagged.docs, ...byStatus.docs].map((document) => [document.id, { ...document.data(), id: document.id }]));
    const results = [];
    for (const candidate of candidates.values()) {
      if (!isArchivedStudentRecord(candidate)) continue;
      try {
        const { student, debts } = await formerStudentDebts(transaction, db, caller, candidate.id, schoolYearId, year, school);
        const summary = formerSummary(student, debts);
        if (summary.debts.length) results.push({ ...summary, schoolYearId: student.schoolYearId, archivedThisYear: student.schoolYearId === schoolYearId });
      } catch (error) {
        // Élève revenu, fiche incohérente ou année non archivée : jamais proposé ici.
        if (!(error instanceof FinancialApiError)) throw error;
      }
    }
    results.sort((a, b) => a.name.localeCompare(b.name, "fr"));
    return { students: results };
  });
}

/** Dette frais par frais et année par année d'un ancien élève. */
export async function listFormerStudentDebts({ db, caller: rawCaller, body }) {
  assertAllowedKeys(body, FORMER_DEBTS_KEYS);
  const caller = assertRole(rawCaller, ["cashier", "school_admin"]);
  return db.runTransaction(async (transaction) => {
    const { schoolYearId, year, school } = await requireActiveCollectionYear(transaction, db, caller, body.schoolYearId);
    const { student, debts } = await formerStudentDebts(transaction, db, caller, body.formerStudentId, schoolYearId, year, school);
    return formerSummary(student, debts);
  });
}

const OFFLINE_DRAFT_LIFETIME_DAYS = 30;
const OFFLINE_CLOCK_TOLERANCE_MS = 5 * 60 * 1000;

/** Lot « date de saisie hors ligne » (14/12/2026, oui de Pacifique) : SEUL contrôle de la date d'un paiement saisi
 * hors ligne. La date officielle (paidAt) est le jour de la saisie, jamais remplacée en silence par le jour d'envoi.
 * Refus clair si la saisie est dans le futur, a plus de 30 jours (durée de vie du brouillon) ou tombe hors des dates de
 * l'année scolaire (l'année archivée est déjà refusée par assertContext). Une future clôture de caisse par jour
 * devra être contrôlée ICI (refus du jour clôturé). */
export function offlinePaymentDate({ proposedAt, now, year }) {
  const refuse = (reason) => new FinancialApiError(409, "offline-date-refused",
    `Ce paiement n'a pas été enregistré : ${reason}. Montrez-le à l'Administrateur.`);
  const captured = typeof proposedAt === "string" && /^\d{4}-\d{2}-\d{2}T/.test(proposedAt) ? Date.parse(proposedAt) : NaN;
  if (!Number.isFinite(captured)) throw refuse("date de saisie illisible");
  const sent = Date.parse(now);
  if (captured > sent + OFFLINE_CLOCK_TOLERANCE_MS) throw refuse("la date de saisie est dans le futur (vérifiez la date du téléphone)");
  if (sent - captured > OFFLINE_DRAFT_LIFETIME_DAYS * 86_400_000) throw refuse(`la saisie date de plus de ${OFFLINE_DRAFT_LIFETIME_DAYS} jours`);
  const paidAt = new Date(captured).toISOString().slice(0, 10);
  const day = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "";
  if ((day(year?.startsAt) && paidAt < year.startsAt) || (day(year?.endsAt) && paidAt > year.endsAt)) {
    throw refuse("le jour de la saisie est en dehors de l'année scolaire");
  }
  return { paidAt, proposedAt: new Date(captured).toISOString() };
}

async function createPayment(transaction, db, caller, body, hash, now) {
  assertAllowedKeys(body, PAYMENT_CREATE_KEYS);
  const amount = positiveAmount(body.amount);
  const { schoolYearId: collectionSchoolYearId, year, school, currency, actorName } = await assertContext(transaction, db, caller, body.schoolYearId);
  const offlineCapture = body.proposedAt !== undefined ? offlinePaymentDate({ proposedAt: body.proposedAt, now, year }) : null;
  // Paiement en ligne resté sans réponse, jamais enregistré, renvoyé un autre jour : daté du jour où l'argent a été reçu.
  // Déjà enregistré : on n'arrive jamais ici (contrôle du numéro interne avant), sa date ne change donc jamais.
  const recovered = !offlineCapture && body.recoveredAt !== undefined ? offlinePaymentDate({ proposedAt: body.recoveredAt, now, year }) : null;
  const formerStudentId = text(body.formerStudentId, 120);
  const currentStudentId = formerStudentId || text(body.studentId, 120);
  const feeTypeId = text(body.feeTypeId, 120);
  const debtSchoolYearId = text(body.debtSchoolYearId, 120);
  const note = text(body.note, 1000);
  if (!currentStudentId || !feeTypeId) throw new FinancialApiError(400, "invalid-argument", "Élève et type de frais requis.");
  if (formerStudentId && (body.studentId !== undefined || body.supportDecisionId !== undefined)) {
    throw new FinancialApiError(400, "invalid-argument", "Paiement d'ancien élève invalide.");
  }
  const currentStudentRef = db.doc(`students/${currentStudentId}`);
  const feeRef = db.doc(`feeTypes/${feeTypeId}`);
  const [currentStudentSnapshot, feeSnapshot] = await Promise.all([transaction.get(currentStudentRef), transaction.get(feeRef)]);
  const currentStudent = currentStudentSnapshot.data() ?? {};
  const fee = feeSnapshot.data() ?? {};
  let formerDebts;
  if (formerStudentId) {
    if (!currentStudentSnapshot.exists || currentStudent.schoolId !== caller.schoolId) throw new FinancialApiError(404, "not-found", "Ancien élève introuvable dans cet établissement.");
    if (year.status !== "active" || school.activeSchoolYearId !== collectionSchoolYearId) throw new FinancialApiError(409, "failed-precondition", "L'année scolaire active est requise.");
    // Contrôle complet (archivé, même école, non revenu) et dettes réelles, avant toute écriture.
    formerDebts = (await formerStudentDebts(transaction, db, caller, formerStudentId, collectionSchoolYearId, year, school)).debts;
    if (!debtSchoolYearId && !formerDebts.some((item) => item.schoolYearId === collectionSchoolYearId && item.feeTypeId === feeTypeId && item.remaining > 0)) {
      throw new FinancialApiError(400, "invalid-argument", "Aucune dette de l'année en cours pour ce frais.");
    }
  } else if (!currentStudentSnapshot.exists || currentStudent.schoolId !== caller.schoolId || currentStudent.schoolYearId !== collectionSchoolYearId || currentStudent.status !== "ACTIVE") {
    throw new FinancialApiError(400, "invalid-argument", "Élève invalide pour cet établissement et cette année.");
  }
  if (!feeSnapshot.exists || fee.schoolId !== caller.schoolId || !(Number(fee.amount) > 0)) {
    throw new FinancialApiError(400, "invalid-argument", "Type de frais invalide pour cet établissement et cette année.");
  }
  if (body.expectedFeeAmount !== undefined && (typeof body.expectedFeeAmount !== "number"
    || !Number.isFinite(body.expectedFeeAmount) || toMoneyMinor(body.expectedFeeAmount) !== toMoneyMinor(Number(fee.amount)))) {
    throw new FinancialApiError(409, "offline-conflict", "Le montant du frais a changé depuis la proposition locale.");
  }
  let schoolYearId = collectionSchoolYearId;
  let studentId = currentStudentId;
  let debt;
  if (debtSchoolYearId) {
    if (debtSchoolYearId === collectionSchoolYearId || year.status !== "active" || school.activeSchoolYearId !== collectionSchoolYearId) {
      throw new FinancialApiError(409, "failed-precondition", "Une créance historique exige l'année scolaire active.");
    }
    const debts = formerStudentId
      ? formerDebts.filter((item) => item.schoolYearId !== collectionSchoolYearId)
      : await historicalDebts(transaction, db, caller, { id: currentStudentId, ...currentStudent }, year, school);
    debt = debts.find((item) => item.schoolYearId === debtSchoolYearId && item.feeTypeId === feeTypeId);
    if (!debt) throw new FinancialApiError(400, "invalid-argument", "Créance historique invalide pour cet élève.");
    schoolYearId = debt.schoolYearId;
    studentId = debt.studentId;
  } else if (fee.schoolYearId !== collectionSchoolYearId) {
    throw new FinancialApiError(400, "invalid-argument", "Type de frais invalide pour cet établissement et cette année.");
  }
  // Une école = une seule monnaie (décision de Pacifique, 5/12/2026) : une ancienne dette dans une autre monnaie
  // que l'année d'encaissement n'est jamais encaissée (sinon l'école aurait des $ et des FC mélangés).
  if (debt && debt.currency !== currency) {
    throw new FinancialApiError(409, "debt-currency-mismatch", DEBT_CURRENCY_MISMATCH_MESSAGE);
  }
  if (body.expectedCurrency !== undefined && body.expectedCurrency !== (debt?.currency ?? currency)) {
    throw new FinancialApiError(409, "offline-conflict", "La devise a changé depuis la proposition locale.");
  }
  const counterId = `${caller.schoolId}_${collectionSchoolYearId}_receipt`;
  const counterRef = db.doc(`financialCounters/${counterId}`);
  const counterSnapshot = await transaction.get(counterRef);
  let paymentsQuery = db.collection("payments")
    .where("schoolId", "==", caller.schoolId)
    .where("schoolYearId", "==", schoolYearId);
  if (counterSnapshot.exists) paymentsQuery = paymentsQuery.where("studentId", "==", studentId).where("feeTypeId", "==", feeTypeId);
  const paymentsSnapshot = await transaction.get(paymentsQuery);
  const matchingPayments = paymentsSnapshot.docs.map((document) => document.data());
  const alreadyPaidMinor = sumMoneyMinor(matchingPayments
    .filter((payment) => payment.studentId === studentId && payment.feeTypeId === feeTypeId)
    .map((payment) => fromMoneyMinor(recordedMinor(payment.amount))));
  const financialStudent = debt ? { id: studentId, ...(await transaction.get(db.doc(`students/${studentId}`))).data() } : { ...currentStudent, id: studentId };
  const balance = supportBalance(financialStudent, { ...fee, id: feeTypeId }, matchingPayments);
  // Lot 4 : membre du personnel désigné par la décision de prise en charge active (motif « Personnel de l'école ») ;
  // lu ici, avant toute écriture de la transaction, pour lui envoyer la même notification qu'au parent.
  const staffRecipientIds = formerStudentId ? [] : [...new Set((await transaction.get(db.collection("socialSupportDecisions").where("studentId", "==", currentStudentId))).docs
    .map((document) => document.data())
    .filter((decision) => decision.schoolId === caller.schoolId && decision.schoolYearId === collectionSchoolYearId && decision.status === "active" && decision.reason === "personnel" && typeof decision.personnelId === "string" && decision.personnelId)
    .map((decision) => decision.personnelId))].slice(0, 5);
  // Lot 26c : plus de paiement « par un tiers » ; tout paiement passe par la caisse normale,
  // jusqu'au reste dû (montant net − déjà payé). Les anciens paiements restent comptés comme avant.
  if (body.supportDecisionId !== undefined) throw new FinancialApiError(400, "invalid-argument", "Le paiement par un tiers n'existe plus : enregistrez un paiement ordinaire.");
  const remainingMinor = Math.max(toMoneyMinor(balance.net) - alreadyPaidMinor, 0);
  if (remainingMinor === 0) {
    throw new FinancialApiError(409, "conflict", "Ce type de frais est déjà soldé.");
  }
  if (toMoneyMinor(amount) > remainingMinor) {
    throw new FinancialApiError(409, "conflict", "Le montant saisi dépasse le solde restant pour ce type de frais.");
  }
  let historicalMaximum = counterSnapshot.exists || debt ? 0 : matchingPayments.reduce((maximum, payment) => Math.max(maximum, receiptSequence(payment.receiptNumber)), 0);
  if (debt && !counterSnapshot.exists) {
    const [annualSnapshot, collectedSnapshot] = await Promise.all([
      transaction.get(db.collection("payments").where("schoolId", "==", caller.schoolId).where("schoolYearId", "==", collectionSchoolYearId)),
      transaction.get(db.collection("payments").where("schoolId", "==", caller.schoolId).where("collectionSchoolYearId", "==", collectionSchoolYearId)),
    ]);
    historicalMaximum = [...annualSnapshot.docs, ...collectedSnapshot.docs].map((document) => document.data())
      .filter((payment) => payment.schoolId === caller.schoolId)
      .reduce((maximum, payment) => Math.max(maximum, receiptSequence(payment.receiptNumber)), historicalMaximum);
  }
  const storedSequence = counterSnapshot.exists ? Number(counterSnapshot.data()?.lastReceiptNumber || 0) : 0;
  // Un seul compteur par école et par préfixe (REC-2026…), toutes années confondues : un numéro de reçu n'est
  // jamais redonné, même si une année change de nom ou si deux paiements sont enregistrés au même moment.
  const prefix = receiptPrefix(year);
  const prefixCounterRef = db.doc(`financialCounters/${caller.schoolId}_prefix_${prefix}`);
  const prefixCounterSnapshot = await transaction.get(prefixCounterRef);
  // Première utilisation du préfixe : plus grand numéro de toute l'école, lu par une requête ciblée (index école + numéro).
  const schoolHighest = prefixCounterSnapshot.exists ? 0 : (await transaction.get(db.collection("payments").where("schoolId", "==", caller.schoolId)
    .where("receiptNumber", ">=", `${prefix}-`).where("receiptNumber", "<", `${prefix}-\uf8ff`))).docs
    .map((document) => document.data()).filter((payment) => payment.schoolId === caller.schoolId && String(payment.receiptNumber ?? "").startsWith(`${prefix}-`))
    .reduce((maximum, payment) => Math.max(maximum, receiptSequence(payment.receiptNumber)), 0);
  const prefixLast = prefixCounterSnapshot.exists ? Number(prefixCounterSnapshot.data()?.lastReceiptNumber || 0) : 0;
  const sequence = Math.max(historicalMaximum, storedSequence, schoolHighest, prefixLast) + 1;
  const receiptNumber = `${prefix}-${String(sequence).padStart(4, "0")}`;
  const paymentId = `pay_${hash.slice(0, 24)}`;
  const payment = {
    id: paymentId,
    schoolId: caller.schoolId,
    schoolYearId,
    studentId,
    ...(typeof currentStudent.parentId === "string" && currentStudent.parentId ? { parentId: currentStudent.parentId } : {}),
    feeTypeId,
    ...(debt ? { collectionSchoolYearId, ...(formerStudentId ? { formerStudent: true, formerStudentId } : { currentStudentId }), debtSchoolYearName: debt.yearName, feeName: debt.feeName, currency: debt.currency } : {}),
    ...(!debt && formerStudentId ? { formerStudent: true, formerStudentId, feeName: text(fee.name, 160) || "Frais" } : {}),
    amount,
    currency: debt?.currency ?? currency,
    ...(note ? { note } : {}),
    // Saisie hors ligne : date officielle = jour de la saisie ; l'heure d'envoi reste dans createdAt.
    paidAt: offlineCapture?.paidAt ?? recovered?.paidAt ?? now.slice(0, 10),
    createdAt: now,
    updatedAt: now,
    createdBy: caller.uid,
    updatedBy: caller.uid,
    receiptNumber,
    cashierName: actorName,
    provenance: "financial-api",
    clientRequestIdHash: hash,
    ...(body.expectedFeeAmount !== undefined || body.proposedAt !== undefined ? { offlineProposal: true, proposedAt: offlineCapture?.proposedAt ?? null } : {}),
    ...(recovered ? { recoveredAt: recovered.proposedAt } : {}),
  };
  const writeAllocation = await prepareFeeAllocationReceipt({ db, transaction, caller, payment, requestId: hash, now });
  const cash = await protectCashMutation({ db, transaction, schoolId: caller.schoolId, schoolYearId: collectionSchoolYearId,
    currency: payment.currency, yearCurrency: currency, deltaCents: toMoneyMinor(amount), now });
  writeAllocation(cash);
  transaction.set(db.doc(`payments/${paymentId}`), payment);
  transaction.set(counterRef, { schoolId: caller.schoolId, schoolYearId: collectionSchoolYearId, kind: "receipt", lastReceiptNumber: sequence, updatedAt: now }, { merge: true });
  transaction.set(prefixCounterRef, { schoolId: caller.schoolId, prefix, kind: "receipt-prefix", lastReceiptNumber: sequence, updatedAt: now }, { merge: true });
  const auditId = `audit_fin_${hash.slice(0, 24)}`;
  transaction.set(db.doc(`auditLogs/${auditId}`), buildServerAudit({ id: auditId, eventType: AUDIT_EVENT_TYPES.FINANCE_PAYMENT_CREATED, actor: { ...caller, name: actorName }, schoolId: caller.schoolId, schoolYearId: collectionSchoolYearId, resourceType: "payment", resourceId: paymentId, metadata: { receiptNumber, amount, ...(debt ? { debtSchoolYearId, feeTypeId } : {}), ...(formerStudentId ? { formerStudent: true, formerStudentId } : {}) } }));
  if ((typeof currentStudent.parentId === "string" && currentStudent.parentId) || staffRecipientIds.length) {
    const notificationId = `notif_fin_${hash.slice(0, 24)}`;
    const studentName = [currentStudent.nom, currentStudent.postnom, currentStudent.prenom].map((value) => text(value, 120)).filter(Boolean).join(" ") || "Élève";
    const symbol = (debt?.currency ?? currency) === "CDF" ? "FC" : "$";
    const formatAmount = (value) => symbol === "$" ? `$${value.toFixed(2)}` : `${value.toFixed(2)} FC`;
    const remaining = fromMoneyMinor(Math.max(toMoneyMinor(balance.remaining) - toMoneyMinor(amount), 0));
    const notificationBody = `Élève : ${studentName}\nType de frais : ${text(fee.name, 160) || "Frais"}${debt ? ` — ${formerStudentId ? "Ancien élève, dette" : "Arriéré"} ${debt.yearName}` : ""}\nMontant payé : ${formatAmount(amount)}\nReste à payer : ${formatAmount(remaining)}`;
    if (typeof currentStudent.parentId === "string" && currentStudent.parentId) transaction.set(db.doc(`notifications/${notificationId}`), {
      id: notificationId, schoolId: caller.schoolId, schoolYearId: collectionSchoolYearId, parentId: currentStudent.parentId, studentId: currentStudentId,
      recipientRole: "parent", type: "payment", module: "payments", event: "payment_recorded", destination: "/dashboard",
      title: "Paiement enregistré", body: notificationBody,
      createdAt: now, read: false,
    });
    // Lot 4 : même texte, notification personnelle (visible seulement par ce membre du personnel).
    staffRecipientIds.forEach((recipientUserId, index) => {
      const staffNotificationId = `notif_fin_staff_${index}_${hash.slice(0, 24)}`;
      transaction.set(db.doc(`notifications/${staffNotificationId}`), {
        id: staffNotificationId, schoolId: caller.schoolId, schoolYearId: collectionSchoolYearId, recipientUserId, studentId: currentStudentId,
        type: "payment", module: "payments", event: "payment_recorded", destination: "/dashboard",
        title: "Paiement enregistré", body: notificationBody,
        createdAt: now, read: false,
      });
    });
  }
  return { payment };
}

async function createExpense(transaction, db, caller, body, hash, now) {
  assertAllowedKeys(body, EXPENSE_CREATE_KEYS);
  const amount = positiveAmount(body.amount);
  const { schoolYearId, actorName, currency } = await assertContext(transaction, db, caller, body.schoolYearId);
  const category = text(body.category, 100);
  const description = text(body.description, 1000);
  const beneficiary = text(body.beneficiary, 200);
  const paymentMethod = text(body.paymentMethod, 100);
  const reference = text(body.reference, 160);
  if (!EXPENSE_CATEGORIES.has(category) || !description || !beneficiary || !paymentMethod) {
    throw new FinancialApiError(400, "invalid-argument", "Catégorie, description, bénéficiaire et mode de paiement sont requis.");
  }
  // Nature « Autre » : une précision obligatoire (au moins 3 caractères), refusée pour les autres natures.
  const otherCategory = category === "Autre" || category === "Autres";
  const categoryDetail = text(body.categoryDetail, 200);
  if (otherCategory && categoryDetail.length < 3) {
    throw new FinancialApiError(400, "invalid-argument", "Précisez la nature de la dépense (au moins 3 caractères).");
  }
  if (!otherCategory && body.categoryDetail !== undefined) {
    throw new FinancialApiError(400, "invalid-argument", "Une précision n'est acceptée que pour la nature Autre.");
  }
  const expenseId = `expense_${hash.slice(0, 24)}`;
  const expense = {
    id: expenseId, schoolId: caller.schoolId, schoolYearId, currency, amount, category, ...(otherCategory ? { categoryDetail } : {}), description, beneficiary, paymentMethod,
    ...(body.allocationRubricId !== undefined ? { allocationRubricId: body.allocationRubricId } : {}),
    ...(body.allocationSubRubricId !== undefined ? { allocationSubRubricId: body.allocationSubRubricId } : {}),
    ...(reference ? { reference } : {}), spentAt: now.slice(0, 10), createdAt: now, updatedAt: now,
    createdBy: caller.uid, updatedBy: caller.uid, cashierName: actorName, provenance: "financial-api", clientRequestIdHash: hash,
  };
  const writeAllocation = await prepareFeeAllocationExpense({ db, transaction, caller, expense, requestId: hash, now });
  await protectCashMutation({ db, transaction, schoolId: caller.schoolId, schoolYearId, currency, yearCurrency: currency,
    deltaCents: -toMoneyMinor(amount), now });
  writeAllocation();
  transaction.set(db.doc(`expenses/${expenseId}`), expense);
  const auditId = `audit_fin_${hash.slice(0, 24)}`;
  transaction.set(db.doc(`auditLogs/${auditId}`), buildServerAudit({ id: auditId, eventType: AUDIT_EVENT_TYPES.FINANCE_EXPENSE_CREATED, actor: { ...caller, name: actorName }, schoolId: caller.schoolId, schoolYearId, resourceType: "expense", resourceId: expenseId, metadata: { category, amount } }));
  return { expense };
}

async function createCashInflow(transaction, db, caller, body, hash, now) {
  assertAllowedKeys(body, CASH_INFLOW_CREATE_KEYS);
  const amount = positiveAmount(body.amount);
  const { schoolYearId, year, school, actorName, currency } = await assertContext(transaction, db, caller, body.schoolYearId);
  if (year.status !== "active" || school.activeSchoolYearId !== schoolYearId) {
    throw new FinancialApiError(409, "failed-precondition", "Seule l'année scolaire active peut recevoir une entrée de caisse.");
  }
  const category = text(body.category, 100);
  const categoryDetail = text(body.categoryDetail, 200);
  const description = text(body.description, 1000);
  const source = text(body.source, 200);
  const paymentMethod = text(body.paymentMethod, 100);
  const reference = text(body.reference, 160);
  const entryDate = text(body.entryDate, 10);
  const dateValid = /^\d{4}-\d{2}-\d{2}$/.test(entryDate) && !Number.isNaN(Date.parse(`${entryDate}T00:00:00.000Z`))
    && new Date(`${entryDate}T00:00:00.000Z`).toISOString().slice(0, 10) === entryDate;
  if (!CASH_INFLOW_CATEGORIES.has(category) || description.length < 10 || !source || !paymentMethod || !dateValid) {
    throw new FinancialApiError(400, "invalid-argument", "Nature, provenance, mode, date et description détaillée sont requis.");
  }
  if (category === "Autres" && categoryDetail.length < 3) {
    throw new FinancialApiError(400, "invalid-argument", "Précisez la nature de l'entrée (au moins 3 caractères).");
  }
  if (category !== "Autres" && body.categoryDetail !== undefined) {
    throw new FinancialApiError(400, "invalid-argument", "Une précision n'est acceptée que pour la nature Autres.");
  }
  if (entryDate > now.slice(0, 10) || year.startsAt && entryDate < String(year.startsAt).slice(0, 10)
    || year.endsAt && entryDate > String(year.endsAt).slice(0, 10)) {
    throw new FinancialApiError(400, "invalid-argument", "Date de recette hors de l'année scolaire active ou dans le futur.");
  }
  const inflowId = `cash_inflow_${hash.slice(0, 24)}`;
  const inflow = {
    id: inflowId, schoolId: caller.schoolId, schoolYearId, category, ...(category === "Autres" ? { categoryDetail } : {}), amount, currency, entryDate,
    source, paymentMethod, description, ...(reference ? { reference } : {}),
    createdAt: now, validatedAt: now, createdBy: caller.uid, cashierName: actorName,
    provenance: "financial-api", clientRequestIdHash: hash,
  };
  await protectCashMutation({ db, transaction, schoolId: caller.schoolId, schoolYearId, currency, yearCurrency: currency,
    deltaCents: toMoneyMinor(amount), now });
  transaction.create(db.doc(`cashInflows/${inflowId}`), inflow);
  const auditId = `audit_fin_${hash.slice(0, 24)}`;
  transaction.create(db.doc(`auditLogs/${auditId}`), buildServerAudit({ id: auditId,
    eventType: AUDIT_EVENT_TYPES.FINANCE_CASH_INFLOW_CREATED, actor: { ...caller, name: actorName },
    schoolId: caller.schoolId, schoolYearId, resourceType: "cashInflow", resourceId: inflowId,
    metadata: { category, amount, currency, entryDate } }));
  return { cashInflow: inflow };
}

/** Résumé lisible d'une écriture supprimée, gardé dans le journal d'audit. */
function deletedTransactionMetadata(current, isPayment) {
  const pick = (value) => (typeof value === "string" || typeof value === "number" ? value : "");
  return isPayment
    ? { amount: pick(current.amount), currency: pick(current.currency), receiptNumber: pick(current.receiptNumber), studentId: pick(current.studentId), feeTypeId: pick(current.feeTypeId) }
    : { amount: pick(current.amount), currency: pick(current.currency), category: pick(current.category) };
}

async function mutateExisting(transaction, db, caller, body, hash, now, kind, operation) {
  const isPayment = kind === "payment";
  assertAllowedKeys(body, operation === "delete" ? DELETE_KEYS : isPayment ? PAYMENT_UPDATE_KEYS : EXPENSE_UPDATE_KEYS);
  const transactionId = text(body.transactionId, 160);
  const reason = text(body.reason, 500);
  if (!transactionId || !reason) throw new FinancialApiError(400, "invalid-argument", "Transaction et motif sont requis.");
  if (isPayment && operation === "update" && body.confirmation !== "MODIFIER CE PAIEMENT") {
    throw new FinancialApiError(400, "invalid-argument", "Saisissez exactement MODIFIER CE PAIEMENT.");
  }
  const collectionName = isPayment ? "payments" : "expenses";
  const documentRef = db.doc(`${collectionName}/${transactionId}`);
  const snapshot = await transaction.get(documentRef);
  if (!snapshot.exists) throw new FinancialApiError(404, "not-found", "Transaction financière introuvable.");
  const current = snapshot.data();
  if (isPayment && operation === "update" && (!text(body.expectedUpdatedAt, 80) || body.expectedUpdatedAt !== (current.updatedAt ?? current.createdAt))) {
    throw new FinancialApiError(409, "conflict", "Ce paiement a changé depuis son ouverture. Actualisez l'historique avant de recommencer.");
  }
  if (current.schoolId !== caller.schoolId) throw new FinancialApiError(403, "permission-denied", "Transaction financière hors établissement.");
  if (!isPayment && current.personnelPaymentId) throw new FinancialApiError(409, "conflict", "Cette dépense est liée à une paie et ne peut pas être corrigée ou supprimée séparément.");
  const { schoolYearId, actorName, currency: yearCurrency } = await assertContext(transaction, db, caller, current.schoolYearId);
  if (current.currency !== "CDF" && current.currency !== "USD") {
    throw new FinancialApiError(409, "currency-reconciliation-required", "Monnaie inconnue : correction impossible. Contactez l'équipe Acadéa.");
  }
  const currency = current.currency;
  const cashSchoolYearId = current.collectionSchoolYearId ?? schoolYearId;
  const cashImpact = async (deltaCents) => protectCashMutation({ db, transaction, schoolId: caller.schoolId,
    schoolYearId: cashSchoolYearId, currency, yearCurrency, deltaCents, now });
  let result;
  let correction;
  if (isPayment && current.supportDecisionId) throw new FinancialApiError(409, "failed-precondition", "La correction d’un paiement tiers nécessite une réconciliation contrôlée.");
  if (operation === "delete") {
    // Lot 24 : le parent concerné est prévenu de l'annulation (lecture faite avant toute écriture).
    let cancelRecipientUserId = "";
    const cancelParentId = isPayment ? text(current.parentId, 120) : "";
    if (cancelParentId) {
      const linked = await transaction.get(db.collection("users").where("parentId", "==", cancelParentId));
      const eligible = linked.docs.filter((document) => document.data()?.schoolId === caller.schoolId && document.data()?.role === "parent" && document.data()?.status !== "inactive" && document.data()?.active !== false
        && (!Array.isArray(document.data()?.studentIds) || document.data().studentIds.includes(current.studentId)));
      if (eligible.length === 1) cancelRecipientUserId = eligible[0].id;
    }
    const writeAllocation = isPayment ? await prepareFeeAllocationReceipt({ db, transaction, caller,
      payment: null, previous: { ...current, id: transactionId }, requestId: hash, now })
      : await prepareFeeAllocationExpense({ db, transaction, caller, expense: null, previous: { ...current, id: transactionId }, requestId: hash, now });
    await cashImpact((isPayment ? -1 : 1) * recordedMinor(current.amount));
    writeAllocation();
    transaction.delete(documentRef);
    if (cancelRecipientUserId) {
      const cancelNotificationId = `notif_fin_cancel_${hash.slice(0, 24)}`;
      transaction.create(db.doc(`notifications/${cancelNotificationId}`), {
        id: cancelNotificationId, schoolId: caller.schoolId, schoolYearId, recipientUserId: cancelRecipientUserId, studentId: current.studentId ?? null,
        recipientRole: "parent", type: "financial_correction", module: "payments", event: "payment_cancelled", destination: "/dashboard",
        title: "Annulation d'un paiement", body: `Un paiement${current.receiptNumber ? ` (reçu ${current.receiptNumber})` : ""} a été annulé le ${now.slice(0, 10)} par ${actorName}.
Raison : ${reason}`,
        createdAt: now, read: false,
      });
    }
    result = { deletedId: transactionId, kind };
    // Trace probante de toute suppression : montant, devise, reçu, élève et frais conservés.
    correction = isPayment
      ? { oldValues: current, newValues: null, oldAmount: current.amount, newAmount: null, currency: current.currency,
        receiptNumber: current.receiptNumber ?? null, studentId: current.studentId ?? null, feeTypeId: current.feeTypeId ?? null }
      : { oldValues: current, newValues: null, oldAmount: current.amount, newAmount: null, currency };
  } else if (isPayment) {
    const amount = positiveAmount(body.amount);
    const [studentSnapshot, feeSnapshot] = await Promise.all([
      transaction.get(db.doc(`students/${current.studentId}`)),
      transaction.get(db.doc(`feeTypes/${current.feeTypeId}`)),
    ]);
    if (!studentSnapshot.exists || studentSnapshot.data()?.schoolId !== caller.schoolId || studentSnapshot.data()?.schoolYearId !== schoolYearId
      || !feeSnapshot.exists || feeSnapshot.data()?.schoolId !== caller.schoolId || feeSnapshot.data()?.schoolYearId !== schoolYearId) {
      throw new FinancialApiError(409, "conflict", "Les références du paiement ne sont plus valides.");
    }
    const annualSnapshot = await transaction.get(db.collection("payments").where("schoolId", "==", caller.schoolId).where("schoolYearId", "==", schoolYearId).where("studentId", "==", current.studentId).where("feeTypeId", "==", current.feeTypeId));
    const paidWithoutCurrentMinor = annualSnapshot.docs.map((document) => document.data())
      .filter((payment) => payment.id !== transactionId && payment.studentId === current.studentId && payment.feeTypeId === current.feeTypeId)
      .reduce((sum, payment) => sum + recordedMinor(payment.amount), 0);
    if (!Number.isSafeInteger(paidWithoutCurrentMinor) || paidWithoutCurrentMinor + toMoneyMinor(amount) > toMoneyMinor(supportBalance({ ...studentSnapshot.data(), id: current.studentId }, { ...feeSnapshot.data(), id: current.feeTypeId }).net)) throw new FinancialApiError(409, "conflict", "Ce paiement dépasse le montant prévu pour ce frais.");
    const correctedBalance = supportBalance({ ...studentSnapshot.data(), id: current.studentId }, { ...feeSnapshot.data(), id: current.feeTypeId }, annualSnapshot.docs.map(d => d.data()).filter(p => p.id !== transactionId));
    if (toMoneyMinor(amount) > toMoneyMinor(correctedBalance.studentRemaining)) throw new FinancialApiError(409, "conflict", "La correction empiète sur un engagement tiers ou dépasse le net exigible.");
    const payment = { ...current, id: transactionId, amount, updatedAt: now, updatedBy: caller.uid, correctionReason: reason };
    result = { payment };
    const student = studentSnapshot.data();
    const parentId = text(student.parentId, 120);
    const notificationId = `notif_fin_edit_${hash.slice(0, 24)}`;
    const currency = current.currency;
    let recipientUserId = "";
    if (parentId && current.parentId === parentId) {
      const linked = await transaction.get(db.collection("users").where("parentId", "==", parentId));
      const eligible = linked.docs.filter((document) => document.data()?.schoolId === caller.schoolId && document.data()?.role === "parent" && document.data()?.status !== "inactive" && document.data()?.active !== false
        && (!Array.isArray(document.data()?.studentIds) || document.data().studentIds.includes(current.studentId)));
      if (eligible.length === 1) recipientUserId = eligible[0].id;
    }
    const writeAllocation = await prepareFeeAllocationReceipt({ db, transaction, caller, payment,
      previous: { ...current, id: transactionId }, requestId: hash, now });
    await cashImpact(toMoneyMinor(amount) - recordedMinor(current.amount));
    writeAllocation();
    transaction.update(documentRef, { amount, updatedAt: now, updatedBy: caller.uid, correctionReason: reason });
    if (recipientUserId) {
      transaction.create(db.doc(`notifications/${notificationId}`), {
        id: notificationId, schoolId: caller.schoolId, schoolYearId, recipientUserId, studentId: current.studentId,
        recipientRole: "parent", type: "financial_correction", module: "payments", event: "payment_corrected", destination: "/dashboard",
        title: "Modification de votre paiement", body: `Paiement modifié par : ${actorName}\nDate : ${now.slice(0, 10)}\nHeure : ${now.slice(11, 19)} UTC\nAncien montant : ${current.amount} ${currency}\nNouveau montant : ${amount} ${currency}\nRaison : ${reason}`,
        createdAt: now, read: false,
      });
    }
    correction = { oldValues: current, newValues: payment, oldAmount: current.amount, newAmount: amount, currency: current.currency ?? currency,
      notificationEventId: recipientUserId ? notificationId : null };
  } else {
    const amount = positiveAmount(body.amount);
    const category = text(body.category, 100);
    const description = text(body.description, 1000);
    if (!category || !description) throw new FinancialApiError(400, "invalid-argument", "Catégorie et description sont requises.");
    const expense = { ...current, id: transactionId, amount, category, description, updatedAt: now, updatedBy: caller.uid, correctionReason: reason };
    const writeAllocation = await prepareFeeAllocationExpense({ db, transaction, caller, expense, previous: { ...current, id: transactionId }, requestId: hash, now });
    await cashImpact(recordedMinor(current.amount) - toMoneyMinor(amount));
    writeAllocation();
    transaction.update(documentRef, { amount, category, description, updatedAt: now, updatedBy: caller.uid, correctionReason: reason });
    result = { expense };
    correction = { oldValues: current, newValues: expense, oldAmount: current.amount, newAmount: amount, currency };
  }
  const auditId = `audit_fin_${hash.slice(0, 24)}`;
  const eventType = isPayment
    ? operation === "delete" ? AUDIT_EVENT_TYPES.FINANCE_PAYMENT_DELETED : AUDIT_EVENT_TYPES.FINANCE_PAYMENT_UPDATED
    : operation === "delete" ? AUDIT_EVENT_TYPES.FINANCE_EXPENSE_DELETED : AUDIT_EVENT_TYPES.FINANCE_EXPENSE_UPDATED;
  transaction.set(db.doc(`auditLogs/${auditId}`), buildServerAudit({ id: auditId, eventType, actor: { ...caller, name: actorName }, schoolId: caller.schoolId, schoolYearId, resourceType: kind, resourceId: transactionId, metadata: { reason, operation, ...(operation === "delete" ? deletedTransactionMetadata(current, isPayment) : {}) } }));
  if (correction) transaction.create(db.doc(`financialCorrectionAudits/${auditId}`), {
    id: auditId, operationId: transactionId, kind, schoolId: caller.schoolId, schoolYearId,
    actorId: caller.uid, actorName, createdAt: now, serverTimestamp: FieldValue.serverTimestamp(), reason, ...correction,
  });
  return result;
}

/** Lot 27a : la répartition en attente est reprise par le serveur juste avant une dépense
 * (disponible juste) et juste après un paiement (avec nouvelles tentatives). Jamais bloquant. */
export async function executeFinancialOperation(input) {
  const action = text(input?.body?.action, 60);
  const isExpense = ["create-expense", "update-expense", "delete-expense"].includes(action);
  const isPayment = ["create-payment", "update-payment", "delete-payment", "change-student-class"].includes(action);
  const schoolId = input?.caller?.schoolId;
  if (isExpense) await settlePendingFeeAllocations({ db: input.db, caller: input.caller, schoolId, now: input.now, attempts: 1 });
  const result = await executeFinancialOperationCore(input);
  if (isPayment) await settlePendingFeeAllocations({ db: input.db, caller: input.caller, schoolId, now: input.now });
  return result;
}

async function executeFinancialOperationCore({ db, caller: rawCaller, body, now = new Date().toISOString() }) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new FinancialApiError(400, "invalid-argument", "Requête financière invalide.");
  const action = text(body.action, 60);
  const caller = authorizeFinancialCaller(rawCaller, action);
  const hash = requestKey(caller.uid, caller.schoolId, body.clientRequestId);
  // « recoveredAt » dit seulement que l'on renvoie le même paiement un autre jour : il ne change pas l'empreinte,
  // sinon un paiement déjà enregistré ne serait plus reconnu (garde-fou du double paiement, 14/12/2026).
  const { recoveredAt, ...sameRequest } = body;
  const fingerprint = createHash("sha256").update(JSON.stringify(action === "create-payment" && recoveredAt !== undefined ? sameRequest : body)).digest("hex");
  const idempotencyRef = db.doc(`financialIdempotency/${hash}`);
  return db.runTransaction(async (transaction) => {
    const prior = idempotentResult(await transaction.get(idempotencyRef), fingerprint);
    if (prior) return prior;
    let result;
    if (action === "create-payment") result = await createPayment(transaction, db, caller, body, hash, now);
    else if (action === "create-expense") result = await createExpense(transaction, db, caller, body, hash, now);
    else if (action === "create-cash-inflow") result = await createCashInflow(transaction, db, caller, body, hash, now);
    else if (action === "update-payment") result = await mutateExisting(transaction, db, caller, body, hash, now, "payment", "update");
    else if (action === "update-expense") result = await mutateExisting(transaction, db, caller, body, hash, now, "expense", "update");
    else if (action === "delete-payment") result = await mutateExisting(transaction, db, caller, body, hash, now, "payment", "delete");
    else if (action === "delete-expense") result = await mutateExisting(transaction, db, caller, body, hash, now, "expense", "delete");
    else if (action === "change-student-class") result = await changeStudentClass(transaction, db, caller, body, hash, now,
      { FinancialApiError, assertAllowedKeys, assertContext, recordedMinor, text, feeAppliesToHistoricalStudent });
    else throw new FinancialApiError(400, "invalid-argument", "Action financière invalide.");
    transaction.create(idempotencyRef, { schoolId: caller.schoolId, schoolYearId: body.schoolYearId ?? result.payment?.schoolYearId ?? result.expense?.schoolYearId ?? result.cashInflow?.schoolYearId ?? null, userId: caller.uid, action, fingerprint, result, createdAt: now });
    return { ...result, idempotent: false };
  });
}

export function authorizeFinancialCaller(rawCaller, action) {
  // Lot E : seul le caissier change la classe d'un élève qui a payé (décision de l'établissement).
  if (action === "change-student-class") {
    if ((rawCaller?.role === "admin" ? "school_admin" : rawCaller?.role) !== "cashier") throw new FinancialApiError(403, "permission-denied", CLASS_CHANGE_CASHIER_ONLY_MESSAGE);
    return assertRole(rawCaller, ["cashier"]);
  }
  const createAction = action === "create-payment" || action === "create-expense" || action === "create-cash-inflow";
  return assertRole(rawCaller, action === "list-arrears" ? ["cashier", "school_admin", "parent"] : ["list-arrears-batch", "search-former-students", "list-former-debts", "list-former-students"].includes(action) ? ["cashier", "school_admin"] : createAction ? ["cashier"] : ["school_admin"]);
}
