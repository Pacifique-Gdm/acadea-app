import { collection, getDocs, query, where } from "firebase/firestore";
import { db } from "../firebase";
import type { AppUser, ParentProfile, Student } from "../types";

/** Noms transmis au serveur d'Acadéa, qui les cache avant l'envoi à l'IA puis les remet dans la réponse. */
export interface AiKnownNames { students: string[]; teachers: string[]; parents: string[] }
export interface AiKnownPeople { students: Student[]; parents: ParentProfile[] }

const nameParts = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/\p{L}{2,}/gu) ?? [];
export const studentAiName = (student: Pick<Student, "nom" | "postnom" | "prenom">) => [student.nom, student.postnom, student.prenom].filter(Boolean).join(" ");

/** Seulement les personnes dont une partie du nom est dans le texte : les autres noms ne quittent pas l'écran. */
export function namesInTexts(names: string[], texts: string[]) {
  const present = new Set(texts.flatMap(nameParts));
  return [...new Set(names)].filter((name) => nameParts(name).some((part) => present.has(part)));
}

// Une seule lecture par compte, école et année, gardée jusqu'à la fermeture de la page.
const teacherNames = new Map<string, Promise<string[]>>();
function loadTeacherNames(user: AppUser, schoolId: string, schoolYearId: string) {
  const key = `${user.id}|${schoolId}|${schoolYearId}`;
  const known = teacherNames.get(key);
  if (known) return known;
  if (!db) return Promise.reject(new Error("Base indisponible."));
  const loading = getDocs(query(collection(db, "teachers"), where("schoolId", "==", schoolId), where("schoolYearId", "==", schoolYearId)))
    .then((snapshot) => {
      // Sans réseau, la base répond une liste vide gardée sur l'appareil : ne pas la retenir.
      if (snapshot.metadata?.fromCache && snapshot.docs.length === 0) throw new Error("Liste des enseignants indisponible.");
      return snapshot.docs.map((item) => String(item.data().fullName ?? ""));
    });
  teacherNames.set(key, loading);
  loading.catch(() => teacherNames.delete(key));
  return loading;
}

export async function secretaryAiKnownNames(user: AppUser, schoolId: string, schoolYearId: string, people: AiKnownPeople, texts: string[]): Promise<AiKnownNames> {
  const teachers = await loadTeacherNames(user, schoolId, schoolYearId)
    .catch(() => { throw new Error("Les noms à cacher n’ont pas pu être chargés. Rien n’a été envoyé à l’IA."); });
  return { students: namesInTexts(people.students.map(studentAiName), texts), teachers: namesInTexts(teachers, texts), parents: namesInTexts(people.parents.map((parent) => parent.fullName ?? ""), texts) };
}
