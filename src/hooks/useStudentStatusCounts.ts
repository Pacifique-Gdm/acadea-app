import { useEffect, useState } from "react";
import type { StudentStatusCounts } from "../services/studentPagination";

/** Nombres affichés à côté de chaque choix du filtre de statut. Ils ne sont recalculés que lorsque les
 * AUTRES filtres changent (classe, option, recherche…) : passer de « Filles » à « Actifs » ne relit rien. */
export function useStudentStatusCounts(key: string, load: () => Promise<StudentStatusCounts>) {
  const [counts, setCounts] = useState<{ key: string; value: StudentStatusCounts } | null>(null);
  useEffect(() => {
    let active = true;
    void load().then((value) => { if (active) setCounts({ key, value }); }).catch(() => { if (active) setCounts(null); });
    return () => { active = false; };
    // `load` change à chaque rendu ; seule la clé des autres filtres décide d'un nouveau comptage.
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return counts?.key === key ? counts.value : null;
}

const labels = { all: "Tous", active: "Actifs", archived: "Archivés", girls: "Filles", boys: "Garçons" } as const;
export type StudentStatusChoice = keyof typeof labels;
export const studentStatusChoices = Object.keys(labels) as StudentStatusChoice[];
export const studentStatusLabel = (choice: StudentStatusChoice, counts: StudentStatusCounts | null) =>
  counts ? `${labels[choice]} (${counts[choice]})` : labels[choice];
// 23/12/2026 (Pacifique, « Sexe obligatoire ») : l'ancienne alerte orange « élèves actifs sans sexe » est remplacée par
// le message « sexe à vérifier » (components/ui/SexToVerifyMark.tsx).
