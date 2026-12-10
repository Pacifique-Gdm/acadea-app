import { getFirestore, type DocumentData, type Firestore } from "firebase-admin/firestore";
import { logger } from "firebase-functions";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { recomputeOperationLine, recomputeStudentLine } from "./schoolSummaries.js";
import { gapDetails, type GapDetail } from "./summaryGapDetail.js";
import { SUMMARY_CALC_VERSION, SUMMARY_PATHS, lineDelta, operationLine, studentLine, type Counters, type LineContribution } from "./summaryMath.js";

/**
 * Lot A — consigne 6 de Pacifique (5/12/2026) : chaque jour, chaque cahier (résumé d'école) est recompté à partir des
 * vraies fiches et comparé ; le moindre écart est compté, et corrigé seulement si la correction est activée.
 * - Sans le réglage `summaryControl/dailyCheck` { corriger: true } : LECTURE SEULE, rien n'est écrit (rapport dans les journaux).
 * - Avec : n'écrit QUE dans les 4 collections de résumés, par les mêmes transactions que les 5 fonctions.
 * - Chaque écart est noté (école, chiffre, montant) dans les journaux Google SEULEMENT (accord de Pacifique, 7/12/2026) :
 *   rien en notification, rien dans la base, car le Super admin ne voit jamais les données financières des écoles.
 * Le réglage n'est lisible par aucun écran (aucune règle) : seul le serveur le lit ; il s'active avec le oui de Pacifique.
 */
type Row = { id: string } & Record<string, unknown>;
export type SchoolCheck = { ecole: string; annee: string; lignes: number; ecartsLignes: number; ecartsCompteurs: number; aVerifier: number; corrige: boolean };

const withId = (snapshot: { id: string; data(): DocumentData | undefined }): Row => ({ id: snapshot.id, ...(snapshot.data() ?? {}) });
const same = (a: Pick<LineContribution, "c" | "d"> | undefined, b: Pick<LineContribution, "c" | "d">) => {
  const delta = lineDelta(a, b);
  return !Object.keys(delta.c).length && !Object.keys(delta.d).length;
};
async function inBatches<T>(items: T[], size: number, run: (item: T) => Promise<void>) {
  for (let start = 0; start < items.length; start += size) await Promise.all(items.slice(start, start + size).map(run));
}
function addAll(target: Counters, source: Counters | undefined) {
  for (const [name, value] of Object.entries(source ?? {})) if (value) target[name] = (target[name] ?? 0) + value;
}
const clean = (counters: Counters) => Object.fromEntries(Object.entries(counters).filter(([, value]) => value));
const sameCounters = (a: Counters | undefined, b: Counters) => JSON.stringify(Object.entries(clean(a ?? {})).sort()) === JSON.stringify(Object.entries(clean(b)).sort());

/** Sommes exactes des lignes (année et jours) ↔ compteurs rangés de l'école et de ses jours. */
function expectedCounters(lines: Row[]) {
  const year: Counters = {};
  const days: Record<string, Counters> = {};
  const names: Record<string, string> = {};
  for (const line of lines) {
    addAll(year, line.c as Counters);
    for (const [day, counters] of Object.entries((line.d ?? {}) as Record<string, Counters>)) addAll(days[day] ??= {}, counters);
    Object.assign(names, line.names ?? {});
  }
  return { year, days, names };
}

/** Aucun écart n'est coupé : une longue liste est écrite en plusieurs lignes de journal (taille limitée par Google). */
const DETAILS_PER_LOG = 50;
function logDetails(scope: { ecole: string; nom: string; annee: string }, origine: "fiches" | "totaux", fix: boolean, details: GapDetail[]) {
  for (let start = 0; start < details.length; start += DETAILS_PER_LOG) {
    logger.warn("Contrôle des résumés : détail des écarts.", {
      ...scope, origine, action: fix ? "correction" : "noté seulement", total: details.length, details: details.slice(start, start + DETAILS_PER_LOG),
    });
  }
}

/** Contrôle (et correction si `fix`) d'une école pour une année. */
export async function checkSchoolYear(db: Firestore, schoolId: string, schoolYearId: string, fix: boolean, school: { nom?: string; monnaie?: string } = {}): Promise<SchoolCheck> {
  const scope = { ecole: schoolId, nom: school.nom ?? "", annee: schoolYearId };
  // Monnaie de l'année, sinon de l'école : même règle que les écrans (resolveSchoolYearCurrency).
  const yearCurrency = (await db.doc(`schoolYears/${schoolYearId}`).get()).get("currency");
  const currency = yearCurrency === "CDF" || yearCurrency === "USD" ? yearCurrency : school.monnaie === "CDF" ? "CDF" : "USD";
  const all = async (collection: string, filters: [string, unknown][]) => {
    let query: FirebaseFirestore.Query = db.collection(collection);
    for (const [field, value] of filters) query = query.where(field, "==", value);
    return (await query.get()).docs.map(withId);
  };
  const [students, feeTypes, own, collected, expenses, cashInflows, studentLines, operationLines] = await Promise.all([
    all("students", [["schoolId", schoolId], ["schoolYearId", schoolYearId]]), all("feeTypes", [["schoolId", schoolId], ["schoolYearId", schoolYearId]]),
    all("payments", [["schoolId", schoolId], ["schoolYearId", schoolYearId]]), all("payments", [["schoolId", schoolId], ["collectionSchoolYearId", schoolYearId]]),
    all("expenses", [["schoolId", schoolId], ["schoolYearId", schoolYearId]]), all("cashInflows", [["schoolId", schoolId], ["schoolYearId", schoolYearId]]),
    all(SUMMARY_PATHS.studentLines, [["schoolId", schoolId], ["schoolYearId", schoolYearId]]), all(SUMMARY_PATHS.operationLines, [["schoolId", schoolId], ["schoolYearId", schoolYearId]]),
  ]);
  const payments = [...new Map([...own, ...collected].map((payment) => [payment.id, payment])).values()];
  const storedStudent = new Map(studentLines.map((line) => [String(line.studentId), line]));
  const storedOperation = new Map(operationLines.map((line) => [`${line.operation}/${line.operationId}`, line]));
  const studentById = new Map(students.map((student) => [student.id, student]));

  // 1. Chaque ligne recalculée à partir des vraies fiches et comparée à la ligne rangée.
  const wrongStudents: string[] = [];
  const lineDetails: GapDetail[] = [];
  const studentIds = new Set([...students.map((row) => row.id), ...payments.map((row) => String(row.studentId ?? "")), ...storedStudent.keys()]);
  studentIds.delete("");
  for (const studentId of studentIds) {
    const expected = studentLine({ schoolId, schoolYearId, studentId, student: studentById.get(studentId), feeTypes, payments: payments.filter((row) => row.studentId === studentId) });
    const stored = storedStudent.get(studentId) as LineContribution | undefined;
    if (same(stored, expected)) continue;
    wrongStudents.push(studentId);
    lineDetails.push(...gapDetails(`students/${studentId}`, stored, expected, currency));
  }
  const wrongOperations: { kind: "expense" | "cashInflow"; collection: string; id: string }[] = [];
  const operationsOf = (kind: "expense" | "cashInflow", collection: string, rows: Row[]) => {
    const ids = new Set([...rows.map((row) => row.id), ...[...storedOperation.keys()].filter((name) => name.startsWith(`${collection}/`)).map((name) => name.split("/")[1]!)]);
    for (const id of ids) {
      const expected = operationLine(kind, rows.find((row) => row.id === id), schoolId, schoolYearId);
      const stored = storedOperation.get(`${collection}/${id}`) as LineContribution | undefined;
      if (same(stored, expected)) continue;
      wrongOperations.push({ kind, collection, id });
      lineDetails.push(...gapDetails(`${collection}/${id}`, stored, expected, currency));
    }
  };
  operationsOf("expense", "expenses", expenses);
  operationsOf("cashInflow", "cashInflows", cashInflows);
  // Noté AVANT d'écrire : une correction interrompue laisse toujours sa trace.
  logDetails(scope, "fiches", fix, lineDetails);
  if (fix) {
    await inBatches(wrongStudents, 10, async (studentId) => { await recomputeStudentLine(db, { schoolId, schoolYearId, studentId }); });
    await inBatches(wrongOperations, 10, async (op) => { await recomputeOperationLine(db, op.kind, op.collection, op.id, { schoolId, schoolYearId }); });
  }

  // 2. Compteurs de l'école et de ses jours = somme exacte des lignes. Correction dans UNE transaction qui relit les lignes :
  //    une fonction qui écrit en même temps attend ou fait recommencer, aucun paiement n'est perdu ni compté deux fois.
  const base = `${schoolId}__${schoolYearId}`;
  const linesQuery = (collection: string) => db.collection(collection).where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId);
  const dayQuery = db.collection(SUMMARY_PATHS.day).where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId);
  let counterGaps = 0;
  let toCheck = 0;
  // Remplacés à chaque essai de la transaction : un essai recommencé n'est pas noté deux fois.
  let counterDetails: GapDetail[] = [];
  let markRemoved = false;
  const run = async (tx?: FirebaseFirestore.Transaction) => {
    const read = (query: FirebaseFirestore.Query) => (tx ? tx.get(query) : query.get());
    const [lineA, lineB, summary, dayDocs] = await Promise.all([read(linesQuery(SUMMARY_PATHS.studentLines)), read(linesQuery(SUMMARY_PATHS.operationLines)),
      tx ? tx.get(db.doc(`${SUMMARY_PATHS.school}/${base}`)) : db.doc(`${SUMMARY_PATHS.school}/${base}`).get(), read(dayQuery)]);
    const expected = expectedCounters([...lineA.docs, ...lineB.docs].map(withId));
    const stored = summary.exists ? summary.data()! : undefined;
    const gaps: { path: string; data: Record<string, unknown> }[] = [];
    const yearGap = !sameCounters(stored?.c as Counters | undefined, expected.year);
    if (yearGap || (fix && stored?.aVerifier)) {
      // Correction : compteurs exacts ; la marque « à vérifier » est retirée car toute l'école vient d'être recomptée.
      const rest: Record<string, unknown> = { ...(stored ?? {}) };
      delete rest.aVerifier;
      gaps.push({ path: `${SUMMARY_PATHS.school}/${base}`, data: { ...rest, schoolId, schoolYearId, calcVersion: SUMMARY_CALC_VERSION, c: clean(expected.year), names: expected.names, controleAt: new Date().toISOString() } });
    }
    markRemoved = fix && Boolean(stored?.aVerifier);
    const storedDays = new Map(dayDocs.docs.map((doc) => [String(doc.get("day")), doc.data()]));
    counterDetails = gapDetails(`${SUMMARY_PATHS.school}/${base}`, { c: (stored?.c ?? {}) as Counters, d: Object.fromEntries([...storedDays].map(([day, row]) => [day, (row.c ?? {}) as Counters])) },
      { c: expected.year, d: expected.days }, currency);
    let dayGaps = 0;
    for (const day of new Set([...storedDays.keys(), ...Object.keys(expected.days)])) {
      if (!sameCounters(storedDays.get(day)?.c as Counters | undefined, expected.days[day] ?? {})) {
        dayGaps += 1;
        gaps.push({ path: `${SUMMARY_PATHS.day}/${base}__${day}`, data: { ...(storedDays.get(day) ?? {}), schoolId, schoolYearId, day, calcVersion: SUMMARY_CALC_VERSION, c: clean(expected.days[day] ?? {}) } });
      }
    }
    toCheck = Number(expected.year[JSON.stringify(["err"])] ?? 0) + (stored?.aVerifier ? 1 : 0);
    counterGaps = (yearGap ? 1 : 0) + dayGaps;
    if (tx && gaps.length > 450) throw new Error(`Trop d'écarts de compteurs pour une seule correction (${gaps.length}) : à corriger par le script.`);
    if (tx) for (const gap of gaps) tx.set(db.doc(gap.path), gap.data);
  };
  if (fix) await db.runTransaction((tx) => run(tx)); else await run();
  logDetails(scope, "totaux", fix, counterDetails);
  if (markRemoved) logger.warn("Contrôle des résumés : marque « à vérifier » retirée, école recomptée.", scope);
  const result = { ecole: schoolId, annee: schoolYearId, lignes: studentIds.size + expenses.length + cashInflows.length,
    ecartsLignes: wrongStudents.length + wrongOperations.length, ecartsCompteurs: counterGaps, aVerifier: toCheck, corrige: fix };
  if (result.ecartsLignes || result.ecartsCompteurs || result.aVerifier) logger.warn("Contrôle des résumés : écart ou fiche à vérifier.", result);
  return result;
}

/** Écoles à contrôler : actives, avec une année active lisible (comme le remplissage). */
export async function schoolsToCheck(db: Firestore) {
  const rows: { schoolId: string; schoolYearId: string; nom: string; monnaie: string }[] = [];
  for (const doc of (await db.collection("schools").get()).docs) {
    const yearId = doc.get("activeSchoolYearId");
    if (["deleted", "deleting", "inactive"].includes(String(doc.get("status"))) || typeof yearId !== "string" || !yearId) continue;
    rows.push({ schoolId: doc.id, schoolYearId: yearId, nom: String(doc.get("name") ?? ""), monnaie: String(doc.get("currency") ?? "") });
  }
  return rows;
}

export async function dailyCheck(db: Firestore, budgetMs = 25 * 60_000) {
  const started = Date.now();
  const fix = (await db.doc("summaryControl/dailyCheck").get()).get("corriger") === true;
  const schools = await schoolsToCheck(db);
  const results: SchoolCheck[] = [];
  for (const { schoolId, schoolYearId, nom, monnaie } of schools) {
    if (Date.now() - started > budgetMs) break;
    try {
      results.push(await checkSchoolYear(db, schoolId, schoolYearId, fix, { nom, monnaie }));
    } catch (error) {
      logger.error("Contrôle des résumés : école non contrôlée.", { ecole: schoolId, nom, annee: schoolYearId, raison: error instanceof Error ? error.message : String(error) });
    }
  }
  const report = {
    mode: fix ? "correction" : "lecture seule", ecoles: schools.length, controlees: results.length,
    ecartsLignes: results.reduce((sum, row) => sum + row.ecartsLignes, 0), ecartsCompteurs: results.reduce((sum, row) => sum + row.ecartsCompteurs, 0),
    fichesAVerifier: results.reduce((sum, row) => sum + row.aVerifier, 0), dureeSecondes: Math.round((Date.now() - started) / 1000),
  };
  logger.info("Contrôle quotidien des résumés : rapport.", report);
  if (report.controlees < report.ecoles) logger.error("Contrôle quotidien des résumés : incomplet (temps dépassé).", report);
  return { report, results };
}

/** Chaque nuit à 2 h (Kinshasa). Une erreur n'est pas relancée : le contrôle du lendemain repasse tout. */
export const onSummaryDailyCheck = onSchedule({ region: "europe-west1", schedule: "0 2 * * *", timeZone: "Africa/Kinshasa", timeoutSeconds: 1800, memory: "1GiB", retryCount: 0 },
  async () => { await dailyCheck(getFirestore()); });
