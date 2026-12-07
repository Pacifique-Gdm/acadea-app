import type { Payment, Student } from "../types";

/** Fiche de l'élève d'un paiement : celle du paiement, sinon la fiche archivée d'un ancien élève. */
export function findHistoryPaymentStudent<S extends Pick<Student, "id">>(payment: Pick<Payment, "studentId" | "formerStudentId" | "currentStudentId">, studentsById: ReadonlyMap<string, S>) {
  return (payment.currentStudentId ? studentsById.get(payment.currentStudentId) : undefined)
    ?? studentsById.get(payment.studentId)
    ?? (payment.formerStudentId ? studentsById.get(payment.formerStudentId) : undefined);
}

/** Nom affiché dans les historiques du Contrôle (écran et PDF).
 * Ancien élève : « Ancien élève : NOM Prénom » ; sa fiche manque : « Ancien élève ».
 * Autre paiement sans fiche : « Élève non retrouvé ». */
export function controlHistoryStudentLabel(payment: Pick<Payment, "formerStudent">, student?: Pick<Student, "nom" | "prenom">) {
  const name = student ? `${student.nom ?? ""} ${student.prenom ?? ""}`.replace(/\s+/g, " ").trim() : "";
  if (payment.formerStudent === true) return name ? `Ancien élève : ${name}` : "Ancien élève";
  return name || "Élève non retrouvé";
}
