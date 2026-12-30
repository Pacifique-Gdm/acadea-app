import { useEffect, useState } from "react";
import { subscribeToSchoolClasses } from "../services/schoolSubclasses";
import { keepSchoolClasses, lastSchoolClasses, type SchoolClassesSnapshot } from "../services/schoolClassesMemory";
import type { SchoolClassRecord } from "../types";

const NONE: SchoolClassRecord[] = [];

/** Classes de l'école et de l'année affichées, pour écrire la lettre de sous-classe dans « Classe » (studentClassLabel).
 *  Même lecture et même mémoire que l'Accueil ; jamais les classes d'une autre école ou d'une autre année.
 *  Si la lecture échoue, le nom de classe s'affiche simplement sans la lettre. */
export function useSchoolClasses(schoolId = "", schoolYearId = "") {
  const scope = `${schoolId}::${schoolYearId}`;
  const [snapshot, setSnapshot] = useState<SchoolClassesSnapshot>(lastSchoolClasses);
  useEffect(() => {
    if (!schoolId || !schoolYearId) return undefined;
    return subscribeToSchoolClasses(schoolId, schoolYearId, (items) => setSnapshot(keepSchoolClasses({ scope, items })), () => undefined);
  }, [schoolId, schoolYearId, scope]);
  return snapshot.scope === scope ? snapshot.items : NONE;
}
