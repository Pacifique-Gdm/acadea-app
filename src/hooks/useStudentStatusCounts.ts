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
/** Place à garder dans la barre pour le nombre, qui arrive après le libellé (Pacifique, 25/12/2026) : quatre chiffres. */
export const studentStatusReserve = (choice: StudentStatusChoice) => `${labels[choice]} (0000)`;
// 23/12/2026 (Pacifique, « Sexe obligatoire ») : l'ancienne alerte orange « élèves actifs sans sexe » est remplacée par
// un message, retiré à son tour le 24/12/2026 (Pacifique).
