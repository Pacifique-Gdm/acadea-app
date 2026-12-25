import type { SchoolClassRecord } from "./schoolSubclasses";

// 25/12/2026 : l'Accueil est retiré de la page quand on change d'onglet ; sa liste des classes repartait donc de zéro à chaque
// retour (seule carte dans ce cas : les autres lisent les données gardées par App). La dernière liste reçue reste ici, pour
// une seule école et une seule année ; l'abonnement la remplace en silence. Vidée à chaque fin de session (deviceCleanup).
export type SchoolClassesSnapshot = { scope: string; items: SchoolClassRecord[] };
const EMPTY: SchoolClassesSnapshot = { scope: "", items: [] };
let last = EMPTY;

export function lastSchoolClasses() {
  return last;
}

export function keepSchoolClasses(snapshot: SchoolClassesSnapshot) {
  last = snapshot;
  return snapshot;
}

export function clearSchoolClassesMemory() {
  last = EMPTY;
}
