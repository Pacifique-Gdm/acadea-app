// Lot A — cœur partagé du remplissage, du contrôle quotidien et de l'essai du bloc 1 (scripts lancés par la session mère).
// Lit les vraies fiches d'une école, reconstruit ses lignes de résumé (même calcul que la fonction serveur) et compare
// au centime le résumé rangé avec le calcul actuel du Dashboard. N'écrit QUE dans les 4 collections de résumés.
import { FieldValue, type DocumentData, type Firestore } from "@google-cloud/firestore";
import {
  SUMMARY_PATHS, lineWrites, operationLine, studentLine, summaryView, type LineContribution, type SummaryWrite,
} from "../functions/src/summaries/summaryMath";
import { buildCoordinationDashboardStats } from "../src/utils/coordinationDashboardStats";
import { resolveSchoolYearCurrency } from "../src/utils/currency";
import { getClassSection } from "../src/utils/studentClasses";
import type { CashInflow, Expense, FeeType, Payment, School, SchoolYear, Student } from "../src/types";

/** `onlySchool` : une seule école ; `prefix` : seulement les écoles dont l'identifiant commence ainsi (essai). */
export function summaryCore(db: Firestore, { onlySchool, prefix }: { onlySchool?: string; prefix?: string } = {}) {
  const SECTIONS = ["all", "Maternelle", "Primaire", "CTEB", "Secondaire"] as const;
  type Row = { id: string } & Record<string, unknown>;
  const withId = (snapshot: { id: string; data(): DocumentData | undefined }): Row => ({ id: snapshot.id, ...(snapshot.data() ?? {}) });
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  async function inBatches<T>(items: T[], size: number, run: (item: T) => Promise<void>) {
    for (let start = 0; start < items.length; start += size) await Promise.all(items.slice(start, start + size).map(run));
  }
  async function all(collection: string, filters: [string, unknown][]) {
    let query: FirebaseFirestore.Query = db.collection(collection);
    for (const [field, value] of filters) query = query.where(field, "==", value);
    return (await query.get()).docs.map(withId);
  }

  /** Écoles concernées : actives, avec une année active lisible. */
  async function schools() {
    const docs = onlySchool ? [await db.doc(`schools/${onlySchool}`).get()] : (await db.collection("schools").get()).docs;
    const rows: { school: School; year: SchoolYear }[] = [];
    for (const doc of docs) {
      const school = withId(doc) as unknown as School;
      if (prefix && !doc.id.startsWith(prefix)) continue;
    if (!doc.exists || ["deleted", "deleting", "inactive"].includes(String((school as unknown as Row).status)) || !school.activeSchoolYearId) continue;
      const yearDoc = await db.doc(`schoolYears/${school.activeSchoolYearId}`).get();
      if (!yearDoc.exists || yearDoc.get("schoolId") !== school.id) continue;
      rows.push({ school, year: withId(yearDoc) as unknown as SchoolYear });
    }
    return rows;
  }

  /** Les vraies fiches de l'année active de l'école (mêmes lectures que le Dashboard actuel). */
  async function source(school: School, year: SchoolYear) {
    const [students, feeTypes, own, collected, expenses, cashInflows] = await Promise.all([
      all("students", [["schoolId", school.id], ["schoolYearId", year.id]]), all("feeTypes", [["schoolId", school.id], ["schoolYearId", year.id]]),
      all("payments", [["schoolId", school.id], ["schoolYearId", year.id]]), all("payments", [["schoolId", school.id], ["collectionSchoolYearId", year.id]]),
      all("expenses", [["schoolId", school.id], ["schoolYearId", year.id]]), all("cashInflows", [["schoolId", school.id], ["schoolYearId", year.id]]),
    ]);
    const payments = [...new Map([...own, ...collected].map((payment) => [payment.id, payment])).values()];
    return { students, feeTypes, payments, expenses, cashInflows };
  }

  function applyWrites(tx: FirebaseFirestore.Transaction, writes: SummaryWrite[]) {
    for (const write of writes) {
      const ref = db.doc(write.path);
      if (write.kind === "delete") tx.delete(ref);
      else if (write.kind === "set") tx.set(ref, write.data);
      else tx.set(ref, { ...write.fields, c: Object.fromEntries(Object.entries(write.increments).map(([name, value]) => [name, FieldValue.increment(value)])) }, { merge: true });
    }
  }

  /** Même transaction que la fonction serveur : ligne, fiche de l'élève et ses paiements relus ensemble. */
  // Frais relus DANS la transaction, comme la fonction serveur : un frais changé pendant le remplissage fait recommencer.
  async function rebuildStudent(schoolId: string, schoolYearId: string, studentId: string) {
    const linePath = `${SUMMARY_PATHS.studentLines}/${schoolId}__${schoolYearId}__${studentId}`;
    await db.runTransaction(async (tx) => {
      const [line, student, payments, fees] = await Promise.all([tx.get(db.doc(linePath)), tx.get(db.doc(`students/${studentId}`)),
        tx.get(db.collection("payments").where("schoolId", "==", schoolId).where("studentId", "==", studentId)),
        tx.get(db.collection("feeTypes").where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId))]);
      const next = studentLine({ schoolId, schoolYearId, studentId, student: student.exists ? withId(student) : undefined, feeTypes: fees.docs.map(withId), payments: payments.docs.map(withId) });
      applyWrites(tx, lineWrites(linePath, { schoolId, schoolYearId }, { studentId }, line.exists ? line.data() as LineContribution : undefined, next, new Date().toISOString()));
    });
  }
  async function rebuildOperation(kind: "expense" | "cashInflow", collection: string, id: string, schoolId: string, schoolYearId: string) {
    const linePath = `${SUMMARY_PATHS.operationLines}/${collection}__${id}__${schoolId}__${schoolYearId}`;
    await db.runTransaction(async (tx) => {
      const [line, operation] = await Promise.all([tx.get(db.doc(linePath)), tx.get(db.doc(`${collection}/${id}`))]);
      const next = operationLine(kind, operation.exists ? withId(operation) : undefined, schoolId, schoolYearId);
      applyWrites(tx, lineWrites(linePath, { schoolId, schoolYearId }, { operation: collection, operationId: id }, line.exists ? line.data() as LineContribution : undefined, next, new Date().toISOString()));
    });
  }

  /** Reconstruit toutes les lignes de l'école, y compris celles qui existent déjà (élève effacé depuis…). */
  async function rebuildSchool(school: School, year: SchoolYear, data: Awaited<ReturnType<typeof source>>) {
    const existing = await all(SUMMARY_PATHS.studentLines, [["schoolId", school.id], ["schoolYearId", year.id]]);
    const studentIds = [...new Set([...data.students.map((row) => row.id), ...data.payments.map((row) => String(row.studentId)), ...existing.map((row) => String(row.studentId))])].filter(Boolean);
    await inBatches(studentIds, 10, (studentId) => rebuildStudent(school.id, year.id, studentId));
    const operations = await all(SUMMARY_PATHS.operationLines, [["schoolId", school.id], ["schoolYearId", year.id]]);
    const expenseIds = new Set([...data.expenses.map((row) => row.id), ...operations.filter((row) => row.operation === "expenses").map((row) => String(row.operationId))]);
    const inflowIds = new Set([...data.cashInflows.map((row) => row.id), ...operations.filter((row) => row.operation === "cashInflows").map((row) => String(row.operationId))]);
    await inBatches([...expenseIds], 10, (id) => rebuildOperation("expense", "expenses", id, school.id, year.id));
    await inBatches([...inflowIds], 10, (id) => rebuildOperation("cashInflow", "cashInflows", id, school.id, year.id));
    return studentIds.length + expenseIds.size + inflowIds.size;
  }

  type Comparison = { status: "juste" | "ecart" | "calcul-actuel"; details: unknown[] };
  /** Résumé rangé ↔ calcul actuel du Dashboard, au centime, toutes sections et chaque section. */
  async function compare(school: School, year: SchoolYear, data: Awaited<ReturnType<typeof source>>): Promise<Comparison> {
    const summary = (await db.doc(`${SUMMARY_PATHS.school}/${school.id}__${year.id}`).get()).data();
    const currency = resolveSchoolYearCurrency(year, school);
    const model = { students: data.students as unknown as Student[], feeTypes: data.feeTypes as unknown as FeeType[], payments: data.payments as unknown as Payment[],
      expenses: data.expenses as unknown as Expense[], cashInflows: data.cashInflows as unknown as CashInflow[], personnel: [], schoolYears: [year] };
    const details: unknown[] = [];
    for (const section of SECTIONS) {
      const view = summaryView([{ schoolId: school.id, currency, year: (summary?.c ?? {}) as Record<string, number>, names: summary?.names }],
        { sectionOf: (className) => getClassSection(className as Student["className"]), section });
      // Ligne illisible (date, montant) ou dépense sans monnaie : l'école reste au calcul actuel (pas un écart).
      if (view.needsFullCalculation) return { status: "calcul-actuel", details: [{ section, raison: "ligne illisible ou dépense sans monnaie" }] };
      const actual = buildCoordinationDashboardStats([school], model, { referenceSchoolYear: year.name, section });
      const pick = (stats: { totalStudents: number; totalClasses: number; totalParents: number; totalGirls: number; totalBoys: number }) =>
        ({ eleves: stats.totalStudents, classes: stats.totalClasses, parents: stats.totalParents, filles: stats.totalGirls, garcons: stats.totalBoys });
      const money = (groups: { currency: string; official: number; reduction: number; expected: number; paid: number; expenses: number; cashInflows: number; remaining: number; overpaid?: number; recoveryRate: number; formerPaid?: number; unknownCurrencyCount?: number; feeProgressRows: { name: string; expected: number; paid: number; official?: number; reduction?: number }[] }[]) =>
        [...groups].sort((a, b) => a.currency.localeCompare(b.currency)).map((group) => ({
          monnaie: group.currency, officiel: group.official, reduction: group.reduction, prevu: group.expected, encaisse: group.paid, depenses: group.expenses,
          entrees: group.cashInflows, reste: group.remaining, tropPercu: group.overpaid ?? 0, taux: group.recoveryRate, anciens: group.formerPaid ?? 0, inconnues: group.unknownCurrencyCount ?? 0,
          frais: group.feeProgressRows.map((row) => [row.name.trim().toLocaleLowerCase("fr"), row.official ?? 0, row.reduction ?? 0, row.expected, row.paid]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
        }));
      const expected = { ...pick(actual), argent: money(actual.financialGroups) };
      const got = { ...pick(view), argent: money(view.financialGroups) };
      if (JSON.stringify(expected) !== JSON.stringify(got)) details.push({ section, calculActuel: expected, resume: got });
    }
    return { status: details.length ? "ecart" : "juste", details };
  }

  return { schools, source, rebuildSchool, compare, wait };
}
