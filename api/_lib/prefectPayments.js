import { GradingApiError } from "./teacherGrading.js";
import { emptyPrefectScope, prefectScopedStudents, requirePrefect, sectionInScope } from "./prefectDashboard.js";
import { listScopedStudentArrearsBatch } from "./financialTransactions.js";

// Lot P4 (Préfet d'études) : situation des paiements de SES sections, SANS AUCUN MONTANT.
// Le serveur réutilise le calcul des arriérés de la caisse (prises en charge déduites, années passées comprises) :
//  - « Soldé » = plus rien à payer ; « Reste à payer » = un reste supérieur à 0 (aucune date limite n'existe) ;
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

/** Calcul pur. `totals` : identifiant d'élève → { USD, CDF } (reste à payer), absent = non calculé. */
export function computePrefectPayments({ sections, wholeSchool = false, students, totals }) {
  const allowed = new Set(sections), scope = { sections, wholeSchool };
  const byClass = new Map();
  for (const student of students) {
    if (!sectionInScope(scope, student.section) || (student.status ?? "ACTIVE") !== "ACTIVE" || student.deletedAt) continue;
    const className = String(student.className ?? "").trim() || "Sans classe";
    const row = byClass.get(className) ?? { className, students: 0, settled: 0, remaining: 0, unknown: 0 };
    row.students += 1;
    const total = totals[student.id];
    if (!total || ![total.USD, total.CDF].every((value) => Number.isFinite(value) && value >= 0)) row.unknown += 1;
    else if (total.USD > 0 || total.CDF > 0) row.remaining += 1;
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
  const totals = {};
  // Un paquet à la fois : même calcul que la caisse, en lecture seule.
  for (const part of chunks(students.map((student) => student.id), BATCH)) {
    try {
      Object.assign(totals, (await arrearsLoader({ db, studentIds: part, schoolIds: [schoolId] })).totals ?? {});
    } catch {
      // Paquet non calculé : ses élèves restent « non calculés », jamais « soldés ».
    }
  }
  return computePrefectPayments({ sections, wholeSchool, students, totals });
}
