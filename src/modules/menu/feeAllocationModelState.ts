import { useCallback, useEffect, useRef, useState } from "react";
import { loadSchoolAllocationModel, type SchoolAllocationModel } from "../../services/feeAllocationModel";

/** Modèle de la coordination pour cette école ; `schoolId` vide (autre rôle) : rien n'est demandé. */
export function useAllocationModel(schoolId: string) {
  const [state, setState] = useState<{ schoolId: string; model: SchoolAllocationModel | null }>({ schoolId: "", model: null });
  const run = useRef(0);
  const reload = useCallback(async () => {
    const current = ++run.current;
    if (!schoolId) return;
    // En cas d'erreur, aucune carte : le reste de la répartition reste utilisable.
    const model = await loadSchoolAllocationModel(schoolId).catch(() => null);
    if (current === run.current) setState({ schoolId, model });
  }, [schoolId]);
  useEffect(() => { const runs = run; void reload(); return () => { runs.current++; }; }, [reload]);
  // checked : la réponse est arrivée (ou rien n'est à demander) ; l'écran attend pour ne pas faire descendre ses boutons.
  return { checked: !schoolId || state.schoolId === schoolId, model: schoolId && state.schoolId === schoolId ? state.model : null, reload };
}
