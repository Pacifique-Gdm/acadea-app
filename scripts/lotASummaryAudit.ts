// Lot A — consigne 3 de Pacifique (5/12/2026) : contrôle en LECTURE SEULE de toutes les fiches existantes.
//   TOKEN=$(gcloud auth print-access-token) npx tsx scripts/lotASummaryAudit.ts <acadea-staging|acadea-production>
// Lit UNE fois élèves, paiements, frais, dépenses, entrées de caisse, écoles et années (≈ 6 220 lectures en production le
// 5/12), les passe dans la logique des 5 fonctions (mêmes calculs, sans Firestore) et compte les fiches qui feraient une
// erreur, avec la raison. AUCUNE écriture : ce script n'appelle jamais set, update, delete ni de transaction.
// Aucun montant n'est affiché ni enregistré : seulement des identifiants de fiche et des raisons.
import { mkdirSync, writeFileSync } from "node:fs";
import { Firestore } from "@google-cloud/firestore";
import { GoogleAuth, OAuth2Client } from "google-auth-library";
import { operationLine, studentLine } from "../functions/src/summaries/summaryMath";

const [projectId] = process.argv.slice(2);
if (!["acadea-staging", "acadea-production"].includes(projectId ?? "")) throw new Error("Projet : acadea-staging ou acadea-production.");
if (!process.env.TOKEN) throw new Error("Lancez d'abord : TOKEN=$(gcloud auth print-access-token)");
const authClient = new OAuth2Client({ quotaProjectId: projectId });
authClient.setCredentials({ access_token: process.env.TOKEN });
const db = new Firestore({ projectId, preferRest: true, auth: new GoogleAuth({ projectId, authClient }) });
type Row = { id: string } & Record<string, unknown>;
const SAFE_ID = /^[A-Za-z0-9_-]{1,160}$/;
const safe = (...ids: unknown[]) => ids.every((id) => typeof id === "string" && SAFE_ID.test(id));
const out = "diagnostics/lot-a-controle";
mkdirSync(out, { recursive: true });

let reads = 0;
const load = async (collection: string) => {
  const docs = (await db.collection(collection).get()).docs.map((doc) => ({ id: doc.id, ...doc.data() }) as Row);
  reads += docs.length;
  return docs;
};
try {
  const [students, payments, feeTypes, expenses, cashInflows, schools, years] = await Promise.all(
    ["students", "payments", "feeTypes", "expenses", "cashInflows", "schools", "schoolYears"].map(load));
  const problems: { fiche: string; raison: string; ecole: string; annee: string }[] = [];
  const note = (fiche: string, raison: string, ecole: unknown = "", annee: unknown = "") => problems.push({ fiche, raison, ecole: String(ecole ?? ""), annee: String(annee ?? "") });

  // Fiches mises de côté par les fonctions faute d'école ou d'année lisible.
  for (const [collection, rows] of [["students", students], ["payments", payments], ["feeTypes", feeTypes], ["expenses", expenses], ["cashInflows", cashInflows]] as const) {
    for (const row of rows) if (!safe(row.schoolId, row.schoolYearId)) note(`${collection}/${row.id}`, "école ou année illisible : mise de côté (jamais comptée)", row.schoolId, row.schoolYearId);
  }
  for (const row of payments) if (safe(row.schoolId, row.schoolYearId) && !safe(row.studentId)) note(`payments/${row.id}`, "élève illisible : mise de côté (jamais comptée)", row.schoolId, row.schoolYearId);

  // Lignes d'élève : chaque (école, année, élève) touché par une fiche d'élève ou un paiement.
  const feesByYear = new Map<string, Row[]>();
  for (const fee of feeTypes) feesByYear.set(`${fee.schoolId}__${fee.schoolYearId}`, [...(feesByYear.get(`${fee.schoolId}__${fee.schoolYearId}`) ?? []), fee]);
  const paymentsByStudent = new Map<string, Row[]>();
  for (const pay of payments) paymentsByStudent.set(`${pay.schoolId}__${pay.studentId}`, [...(paymentsByStudent.get(`${pay.schoolId}__${pay.studentId}`) ?? []), pay]);
  const studentById = new Map(students.map((row) => [row.id, row]));
  const scopes = new Map<string, { schoolId: string; schoolYearId: string; studentId: string }>();
  const addScope = (schoolId: unknown, schoolYearId: unknown, studentId: unknown) => {
    if (safe(schoolId, schoolYearId, studentId)) scopes.set(`${schoolId}__${schoolYearId}__${studentId}`, { schoolId: schoolId as string, schoolYearId: schoolYearId as string, studentId: studentId as string });
  };
  for (const row of students) addScope(row.schoolId, row.schoolYearId, row.id);
  for (const row of payments) { addScope(row.schoolId, row.schoolYearId, row.studentId); if (row.collectionSchoolYearId !== undefined) addScope(row.schoolId, row.collectionSchoolYearId, row.studentId); }
  let lines = 0;
  for (const scope of scopes.values()) {
    lines += 1;
    const line = studentLine({ ...scope, student: studentById.get(scope.studentId), feeTypes: feesByYear.get(`${scope.schoolId}__${scope.schoolYearId}`) ?? [],
      payments: paymentsByStudent.get(`${scope.schoolId}__${scope.studentId}`) ?? [] });
    if (line.e) note(line.e.fiche, line.e.raison, scope.schoolId, scope.schoolYearId);
  }
  for (const [kind, collection, rows] of [["expense", "expenses", expenses], ["cashInflow", "cashInflows", cashInflows]] as const) {
    for (const row of rows) {
      if (!safe(row.schoolId, row.schoolYearId)) continue;
      lines += 1;
      const line = operationLine(kind, row, row.schoolId as string, row.schoolYearId as string);
      if (line.e) note(line.e.fiche, line.e.raison, row.schoolId, row.schoolYearId);
      if (line.c[JSON.stringify(["exq"])]) note(`${collection}/${row.id}`, "ancienne dépense sans monnaie : l'école garde le calcul actuel", row.schoolId, row.schoolYearId);
    }
  }
  const unique = [...new Map(problems.map((item) => [`${item.fiche}|${item.raison}`, item])).values()];
  const byReason = Object.entries(unique.reduce<Record<string, number>>((acc, item) => ({ ...acc, [item.raison]: (acc[item.raison] ?? 0) + 1 }), {})).map(([raison, fiches]) => ({ raison, fiches }));
  const report = { projet: projectId, date: new Date().toISOString(), lectures: reads, fiches: { eleves: students.length, paiements: payments.length, frais: feeTypes.length, depenses: expenses.length, entrees: cashInflows.length, ecoles: schools.length, annees: years.length },
    lignesCalculees: lines, fichesQuiFeraientUneErreur: unique.length, ecolesConcernees: new Set(unique.map((item) => item.ecole)).size, parRaison: byReason, detail: unique };
  writeFileSync(`${out}/controle-${projectId}-${report.date.slice(0, 10)}.json`, JSON.stringify(report, null, 2));
  console.log(`${reads} lectures ; ${lines} lignes calculées ; ${unique.length} fiche(s) qui feraient une erreur, dans ${report.ecolesConcernees} école(s).`);
  console.table(byReason);
  console.log("AUCUNE écriture faite. Détail (identifiants seulement, aucun montant) :", `${out}/controle-${projectId}-${report.date.slice(0, 10)}.json`);
} finally {
  await db.terminate();
}
