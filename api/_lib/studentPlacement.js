// Option et sous-classe obligatoires côté serveur (11/12/2026).
// Appelé seulement quand un élève est inscrit ou que sa classe change : un élève déjà mal placé
// n'est jamais bloqué pour le reste (paiements, notes, présences, nom, téléphone…).
import { studentPlacementError } from "../../src/utils/studentPlacement.js";

export const PLACEMENT_REQUIRED_CODE = "placement-required";

/** Lit les classes utiles (sous-classes de la classe parent, ou classes de l'année si la référence manque)
 * dans la transaction, puis refuse si l'option ou la sous-classe manque. */
export async function assertStudentPlacement(transaction, db, student) {
  const classId = typeof student?.classId === "string" ? student.classId.trim() : "";
  let classes;
  if (classId) {
    const [parentSnapshot, childrenSnapshot] = await Promise.all([
      transaction.get(db.doc(`classes/${classId}`)),
      transaction.get(db.collection("classes").where("parentClassId", "==", classId)),
    ]);
    classes = [
      ...(parentSnapshot.exists ? [{ ...parentSnapshot.data(), id: classId }] : []),
      ...childrenSnapshot.docs.map((snapshot) => ({ ...snapshot.data(), id: snapshot.id })),
    ];
  } else {
    const snapshot = await transaction.get(db.collection("classes")
      .where("schoolId", "==", student.schoolId).where("schoolYearId", "==", student.schoolYearId));
    classes = snapshot.docs.map((item) => ({ ...item.data(), id: item.id }));
  }
  const error = studentPlacementError(classes, student);
  if (error) throw Object.assign(new Error(error.message), { statusCode: 400, code: PLACEMENT_REQUIRED_CODE });
}
