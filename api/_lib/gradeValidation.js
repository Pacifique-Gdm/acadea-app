import { createHash } from "node:crypto";
import { GradingApiError } from "./teacherGrading.js";
import { knownClassSection, loadClassTitular } from "./classTitular.js";

// Validation des cotes avant publication (décision de Pacifique, accord écrit du 15/12/2026).
// - C'est le TITULAIRE de la classe qui valide, dans toutes les écoles (avant : le Préfet, s'il y en avait un).
// - Classe SANS titulaire (décision de Pacifique, choix B) : le Directeur de la section ou le Préfet valide à sa place.
//   La validation porte sa propre marque (`validatedAs: "direction"`). Dès qu'un titulaire est nommé, elle ne compte
//   plus pour une nouvelle publication : lui seul valide.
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

export const TITULAR_MARK = "titular";
export const DIRECTION_MARK = "direction";
/** Marque attendue : celle du titulaire s'il y en a un, sinon celle de la Direction des études. */
export const expectedMark = (titular) => titular ? TITULAR_MARK : DIRECTION_MARK;

/** État de la validation pour la période : `validated` seulement si les résultats n'ont pas changé depuis. */
export function validationState(record, fingerprint, mark = TITULAR_MARK) {
  if (!record || record.status !== "validated" || record.validatedAs !== mark) return { validated: false, stale: false };
  const stale = record.fingerprint !== fingerprint;
  return { validated: !stale, stale, validatedAt: record.validatedAt, validatedBy: record.validatedBy, ...(mark === DIRECTION_MARK ? { withoutTitular: true } : {}) };
}

/** Refus serveur de la publication : à appeler dans la transaction de publication. `schoolClass` porte son `id`. */
export async function assertPublicationValidated({ db, schoolId, schoolYearId, schoolClass, slot, report }) {
  const section = await knownClassSection(db, schoolClass);
  const titular = await loadClassTitular(db, schoolId, schoolYearId, schoolClass, section);
  const snapshot = await db.doc(`gradeValidations/${validationId(schoolId, schoolYearId, schoolClass.id, slot)}`).get();
  const state = validationState(snapshot.exists ? snapshot.data() : null, reportFingerprint(report, slot), expectedMark(titular));
  if (state.stale) throw new GradingApiError(409, "validation-required", "Les cotes ont changé depuis la validation : une nouvelle validation est nécessaire avant la publication.");
  if (!state.validated && !titular) throw new GradingApiError(409, "validation-required", "Cette classe n'a pas de titulaire : validez d'abord les cotes de cette période, ou désignez un titulaire.");
  if (!state.validated) throw new GradingApiError(409, "validation-required", "Le titulaire doit d'abord valider les cotes de cette classe pour cette période.");
}
