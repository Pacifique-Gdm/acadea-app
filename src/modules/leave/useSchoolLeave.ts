import { useCallback, useEffect, useState } from "react";
import { requestSchoolLeave, type SchoolLeaveView } from "../../services/provisioning";
import { canUseFirestoreData } from "../../services/firestoreData";

/** Pauses et congés, lus par le serveur (chaque rôle reçoit seulement ce qu'il peut voir). Relu par la flèche ↻ de l'en-tête. */
export function useSchoolLeave(schoolId: string, { withClasses = false, refreshToken = 0 }: { withClasses?: boolean; refreshToken?: number } = {}) {
  const [state, setState] = useState<{ view?: SchoolLeaveView; error?: unknown }>({});
  const load = useCallback(async () => {
    if (!canUseFirestoreData()) return;
    try { setState({ view: await requestSchoolLeave(schoolId, withClasses ? { withClasses } : {}) }); }
    catch (error) { setState((current) => ({ ...current, error })); }
  }, [schoolId, withClasses]);
  useEffect(() => { void load(); }, [load, refreshToken]);
  return { ...state, retry: load };
}
