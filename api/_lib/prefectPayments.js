import { GradingApiError } from "./teacherGrading.js";
import { emptyPrefectScope, prefectScopedStudents, requirePrefect, sectionInScope } from "./prefectDashboard.js";
import { feeAppliesToHistoricalStudent, listScopedStudentArrearsBatch } from "./financialTransactions.js";
import { supportBalance } from "./socialSupportMath.js";
import { toMoneyMinor } from "./money.js";

// Lot P4 (Préfet d'études) : situation des paiements de SES sections, SANS AUCUN MONTANT.
// Le serveur additionne, pour chaque élève, deux calculs existants (Pacifique, 14/12/2026) :
//  - l'année EN COURS : même calcul que l'Administrateur (frais de l'élève, prises en charge déduites, frais par frais) ;
//  - les ARRIÉRÉS des années passées : même calcul que la caisse. Un arriéré est payé sur son ancienne année,
//    il n'est donc jamais compté deux fois.
//  - « Soldé » = plus rien à payer du tout (année en cours ET arriérés) ; « Reste à payer » = un reste supérieur à 0 ;
//  - « non calculé » = le calcul a échoué pour ce paquet d'élèves (jamais compté comme soldé).
// Il ne renvoie que des nombres et des pourcentages par classe : ni montant, ni nom d'élève.
// Aucune règle de sécurité ne change : le Préfet ne lit toujours pas les paiements lui-même.
const BATCH = 50;
const text = (value, label) => {
  if (typeof value !== "string" || !value.trim()) throw new GradingApiError(400, "invalid-argument", `${label} invalide.`);
  return value.trim();
};
const serialize = (snapshot) => snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
const chunks = (values, size) => Array.from({ length: Math.ceil(values.length / size) }, (_, index) => values.slice(index * size, index * size + size));
const percent = (part, total) => total ? Math.round(part / total * 100) : null;

/**
 * Reste à payer de l'année EN COURS, en centimes, frais par frais comme l'Administrateur
 * (`getStudentFeeSummaries` : `supportBalance(...).remaining`, un frais payé en trop ne compense pas un autre).
 * Lève une erreur si un montant est incohérent : l'élève sera alors « non calculé ».
 */
export function currentYearRemainingMinor(student, fees, payments) {
  let total = 0;
  for (const fee of fees) {
    if (fee.schoolId !== student.schoolId || fee.schoolYearId !== student.schoolYearId || !feeAppliesToHistoricalStudent(fee, student)) continue;
    total += toMoneyMinor(supportBalance(student, fee, payments).remaining);
    if (!Number.isSafeInteger(total)) throw new Error("Total trop élevé.");
  }
  return total;
}

/**
 * Calcul pur. `totals` : identifiant d'élève → { USD, CDF } (arriérés des années passées) ;
 * `current` : identifiant d'élève → reste à payer de l'année en cours en centimes. Absent = non calculé.
 */
export function computePrefectPayments({ sections, wholeSchool = false, students, totals, current = {} }) {
  const allowed = new Set(sections), scope = { sections, wholeSchool };
  const byClass = new Map();
  for (const student of students) {
    if (!sectionInScope(scope, student.section) || (student.status ?? "ACTIVE") !== "ACTIVE" || student.deletedAt) continue;
    const className = String(student.className ?? "").trim() || "Sans classe";
    const row = byClass.get(className) ?? { className, students: 0, settled: 0, remaining: 0, unknown: 0 };
    row.students += 1;
    const total = totals[student.id], thisYear = current[student.id];
    if (!total || ![total.USD, total.CDF].every((value) => Number.isFinite(value) && value >= 0)
      || !Number.isSafeInteger(thisYear) || thisYear < 0) row.unknown += 1;
    else if (total.USD > 0 || total.CDF > 0 || thisYear > 0) row.remaining += 1;
    else row.settled += 1;
    byClass.set(className, row);
  }
  const classes = [...byClass.values()].map((row) => {
    const known = row.settled + row.remaining;
    return { ...row, settledRate: percent(row.settled, known), remainingRate: percent(row.remaining, known) };
  }).sort((a, b) => a.className.localeCompare(b.className, "fr", { numeric: true }));
  const settled = classes.reduce((sum, row) => sum + row.settled, 0), remaining = classes.reduce((sum, row) => sum + row.remaining, 0);
  return { sections: [...allowed], classes, overall: { students: classes.reduce((sum, row) => sum + row.students, 0), settled, remaining,
    unknown: classes.reduce((sum, row) => sum + row.unknown, 0), settledRate: percent(settled, settled + remaining) } };
}

export async function loadPrefectPayments({ db, caller, body, arrearsLoader = listScopedStudentArrearsBatch }) {
  const schoolId = text(body.schoolId, "École"), schoolYearId = text(body.schoolYearId, "Année scolaire");
  const scope = await requirePrefect(db, caller, schoolId, schoolYearId);
  const { sections, wholeSchool } = scope;
  if (emptyPrefectScope(scope)) return computePrefectPayments({ sections, students: [], totals: {} });
  const scoped = (name) => db.collection(name).where("schoolId", "==", schoolId).where("schoolYearId", "==", schoolYearId);
  const students = (await prefectScopedStudents(scoped, scope))
    .filter((student) => (student.status ?? "ACTIVE") === "ACTIVE" && !student.deletedAt);
  const totals = {}, current = {};
  // Frais de l'année en cours (lus une fois). Illisibles : aucun élève n'est calculé, donc aucun n'est « soldé ».
  let fees = null;
  try {
    fees = serialize(await scoped("feeTypes").get());
  } catch {
    fees = null;
  }
  const byId = new Map(students.map((student) => [student.id, student]));
  // Un paquet à la fois, en lecture seule.
  for (const part of chunks(students.map((student) => student.id), BATCH)) {
    try {
      Object.assign(totals, (await arrearsLoader({ db, studentIds: part, schoolIds: [schoolId] })).totals ?? {});
    } catch {
      // Paquet non calculé : ses élèves restent « non calculés », jamais « soldés ».
    }
    if (!fees) continue;
    let payments;
    try {
      payments = (await Promise.all(chunks(part, 30).map((ids) => db.collection("payments").where("studentId", "in", ids).get()))).flatMap(serialize)
        .filter((payment) => payment.schoolId === schoolId && payment.schoolYearId === schoolYearId);
    } catch {
      continue;
    }
    for (const id of part) {
      try {
        current[id] = currentYearRemainingMinor(byId.get(id), fees, payments.filter((payment) => payment.studentId === id));
      } catch {
        // Montant incohérent : élève « non calculé ».
      }
    }
  }
  return computePrefectPayments({ sections, wholeSchool, students, totals, current });
}
