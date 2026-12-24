// 23/12/2026 (Pacifique, « Sexe obligatoire ») : élèves de l'année dont le sexe a été mis « Masculin » par défaut
// (import Excel sans sexe), pour le message de l'Administrateur et du Secrétaire. Trois égalités seulement : aucun
// index composé nécessaire ; lecture permise par les règles actuelles (élèves de sa propre école).
import { collection, getDocs, limit, query, where, type Firestore } from "@firebase/firestore";
import { db } from "../firebase";
import type { Student } from "../types";
import { compareStudentsAlphabetically } from "../utils/studentSearch.js";

export const SEX_TO_VERIFY_LIMIT = 500;

const editable = (student: Student) => String(student.status ?? "ACTIVE").toUpperCase() === "ACTIVE" && !(student as { deletedAt?: unknown }).deletedAt;

export function studentsWithSexToVerifyLocally(students: readonly Student[], schoolId: string, schoolYearId: string) {
  return students.filter((student) => student.schoolId === schoolId && student.schoolYearId === schoolYearId && student.sexToVerify === true && editable(student))
    .sort(compareStudentsAlphabetically);
}

export async function listStudentsWithSexToVerify(schoolId: string, schoolYearId: string, fallback: readonly Student[]): Promise<Student[]> {
  const database = db as unknown as Firestore | undefined;
  if (!database) return studentsWithSexToVerifyLocally(fallback, schoolId, schoolYearId);
  const snapshot = await getDocs(query(collection(database, "students"), where("schoolId", "==", schoolId), where("schoolYearId", "==", schoolYearId),
    where("sexToVerify", "==", true), limit(SEX_TO_VERIFY_LIMIT)));
  return snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }) as Student).filter(editable).sort(compareStudentsAlphabetically);
}
