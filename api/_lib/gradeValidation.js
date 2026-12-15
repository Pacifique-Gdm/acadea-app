import { createHash } from "node:crypto";
import { GradingApiError } from "./teacherGrading.js";
import { NO_TITULAR_MESSAGE, knownClassSection, loadClassTitular } from "./classTitular.js";

// Validation des cotes avant publication (décision de Pacifique, accord écrit du 15/12/2026).
// - C'est le TITULAIRE de la classe qui valide, dans toutes les écoles (avant : le Préfet, s'il y en avait un).
// - Sans titulaire, la publication est refusée : « Désignez d'abord un titulaire pour cette classe. »
// - La validation est rangée dans `gradeValidations`, écrite et lue par le serveur seulement
//   (la règle générale « tout refusé » de firestore.rules la couvre déjà : aucune règle ne change).
// - Elle porte l'empreinte des résultats de la classe pour la période : si une cote change après
//   la validation, une nouvelle validation est demandée.
// - Une ancienne validation faite par un Préfet (sans `validatedAs`) ne suffit plus.

const digest = (value) => createHash("sha256").update(value).digest("hex");

export const validationId = (schoolId, schoolYearId, classId, slot) => `grade_validation_${digest(JSON.stringify([schoolId, schoolYearId, classId, slot]))}`;

/** Empreinte des résultats de la période (élèves, cotes, pourcentages, rangs). */
export function reportFingerprint(report, slot) {
  const rows = report.students.map((row) => [
    row.student.id,
    report.courses.map((course) => [course.key, row.scores[course.key]?.[slot] ?? null, row.maxima[course.key]?.[slot] ?? null, row.statuses[course.key]?.[slot] ?? null]),
    row.evaluations[slot]?.complete === true, row.evaluations[slot]?.percentage ?? null, row.evaluations[slot]?.rank ?? null,
  ]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  return digest(JSON.stringify(rows));
}

/**
 * Cours de la classe pour la période. Un cours est encodé quand chaque élève concerné a une cote
 * (avec sa cote maximale) ou est noté absent.
 */
export function courseProgress(report, slot) {
  return report.courses.map((course) => {
    const concerned = report.students.filter((row) => row.scores[course.key]);
    return {
      key: course.key, classId: course.classId, subjectId: course.subjectId, name: course.name,
      encoded: concerned.length > 0 && concerned.every((row) => {
        const status = row.statuses[course.key]?.[slot];
        return status === "absent" || (status === "graded" && typeof row.scores[course.key][slot] === "number" && typeof row.maxima[course.key]?.[slot] === "number");
      }),
    };
  });
}

/** État de la validation pour la période : `validated` seulement si les résultats n'ont pas changé depuis. */
export function validationState(record, fingerprint) {
  if (!record || record.status !== "validated" || record.validatedAs !== "titular") return { validated: false, stale: false };
  const stale = record.fingerprint !== fingerprint;
  return { validated: !stale, stale, validatedAt: record.validatedAt, validatedBy: record.validatedBy };
}

/** Refus serveur de la publication : à appeler dans la transaction de publication. `schoolClass` porte son `id`. */
export async function assertPublicationValidated({ db, schoolId, schoolYearId, schoolClass, slot, report }) {
  const section = await knownClassSection(db, schoolClass);
  if (!(await loadClassTitular(db, schoolId, schoolYearId, schoolClass, section))) throw new GradingApiError(409, "titular-required", NO_TITULAR_MESSAGE);
  const snapshot = await db.doc(`gradeValidations/${validationId(schoolId, schoolYearId, schoolClass.id, slot)}`).get();
  const state = validationState(snapshot.exists ? snapshot.data() : null, reportFingerprint(report, slot));
  if (state.stale) throw new GradingApiError(409, "validation-required", "Les cotes ont changé depuis la validation du titulaire : une nouvelle validation est nécessaire avant la publication.");
  if (!state.validated) throw new GradingApiError(409, "validation-required", "Le titulaire doit d'abord valider les cotes de cette classe pour cette période.");
}
