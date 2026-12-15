import { collection, getDocs, limit, query, where, type Firestore } from "@firebase/firestore";
import { db } from "../firebase";

/** Une des anciennes années a-t-elle au moins un élève ? Une seule fiche lue par année ; en cas de doute (réseau), oui. */
export async function hasStudentsToPass(schoolId: string, yearIds: string[]): Promise<boolean> {
  const database = db as unknown as Firestore | undefined;
  if (!database) return true;
  try {
    const found = await Promise.all(yearIds.map((yearId) => getDocs(query(collection(database, "students"),
      where("schoolId", "==", schoolId), where("schoolYearId", "==", yearId), limit(1)))));
    return found.some((snapshot) => !snapshot.empty || snapshot.metadata.fromCache);
  } catch {
    return true;
  }
}
