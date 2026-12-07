import { collection, doc, documentId, getDoc, getDocs, query, where, type Firestore } from "@firebase/firestore";
import { db } from "../firebase";
import type { Payment, Student } from "../types";

/** Fiches à lire pour nommer les paiements d'un historique : l'élève du paiement et,
 * pour un ancien élève, sa fiche archivée (`formerStudentId`). */
export function historyPaymentStudentIds(payments: readonly Pick<Payment, "studentId" | "formerStudentId">[]) {
  return [...new Set(payments.flatMap((payment) => [payment.studentId, payment.formerStudentId]).filter((id): id is string => typeof id === "string" && id.length > 0))];
}

async function readOneStudent(schoolId: string, studentId: string): Promise<Student | null> {
  if (!db) return null;
  try {
    const snapshot = await getDoc(doc(db as unknown as Firestore, "students", studentId));
    if (!snapshot.exists()) return null;
    const student = { id: snapshot.id, ...snapshot.data() } as Student;
    return student.schoolId === schoolId ? student : null;
  } catch (cause) {
    // Fiche absente ou illisible : seul ce nom manque, l'historique reste affiché.
    console.warn(`Historique du contrôle : fiche d'élève ${studentId} illisible.`, cause);
    return null;
  }
}

/** Lit les fiches d'élèves d'une école par paquets de 30. Si un paquet échoue (par exemple
 * une fiche qui n'existe plus), il est relu fiche par fiche : seuls les noms concernés
 * manquent, jamais tout l'historique. L'erreur d'origine est gardée dans la console. */
export async function readSchoolStudentsByIds(schoolId: string, ids: readonly string[]): Promise<Student[]> {
  if (!db || !ids.length) return [];
  const chunks = Array.from({ length: Math.ceil(ids.length / 30) }, (_, i) => ids.slice(i * 30, i * 30 + 30));
  const results = await Promise.all(chunks.map(async (chunk) => {
    try {
      const snapshot = await getDocs(query(collection(db as unknown as Firestore, "students"), where("schoolId", "==", schoolId), where(documentId(), "in", chunk)));
      return snapshot.docs.map((item) => ({ id: item.id, ...item.data() } as Student));
    } catch (cause) {
      console.error(`Historique du contrôle : lecture groupée des élèves de l'école ${schoolId} refusée, relecture fiche par fiche.`, cause);
      return (await Promise.all(chunk.map((id) => readOneStudent(schoolId, id)))).filter((student): student is Student => Boolean(student));
    }
  }));
  return results.flat();
}
