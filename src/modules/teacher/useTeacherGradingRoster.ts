import { useCallback, useEffect, useState } from "react";
import type { PedagogicalAssignment } from "../studies/studyTypes";
import { loadTeacherGradingRoster, type TeacherGradingData } from "./teacherGradingService";
import { userFacingError } from "../../utils/userFacingError";
import { useLoadRetry } from "../../hooks/useLoadRetry";

/**
 * Lot lectures 2 : la liste des élèves était relue toutes les 30 s (≈ 50 lectures par appel). Elle est
 * maintenant relue au retour sur l'écran, après un enregistrement (`reload`), et sinon toutes les 5 minutes.
 */
export const TEACHER_ROSTER_REFRESH_MS = 5 * 60_000;

export function useTeacherGradingRoster(assignment: PedagogicalAssignment | undefined, schoolId: string, schoolYearId: string) {
  const [roster, setRoster] = useState<{ assignmentId: string; students: TeacherGradingData["students"] }>();
  const [error, setError] = useState("");
  const { token: loadRetryToken, retry } = useLoadRetry(Boolean(error));
  const [reloadToken, setReloadToken] = useState(0);
  const reload = useCallback(() => setReloadToken((value) => value + 1), []);

  useEffect(() => {
    if (!assignment) return;
    let active = true;
    let inFlight = false;
    const refreshRoster = async () => {
      if (!active || inFlight || document.visibilityState === "hidden") return;
      inFlight = true;
      try {
        const next = await loadTeacherGradingRoster({ schoolId, schoolYearId, assignmentId: assignment.id, classId: assignment.classId, subjectId: assignment.subjectId });
        if (active) { setRoster(next); setError(""); }
      } catch (cause) {
        if (active) setError(userFacingError(cause, "Actualisation des élèves impossible."));
      } finally { inFlight = false; }
    };
    void refreshRoster();
    const interval = window.setInterval(() => void refreshRoster(), TEACHER_ROSTER_REFRESH_MS);
    const onVisibilityChange = () => { if (document.visibilityState === "visible") void refreshRoster(); };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => { active = false; window.clearInterval(interval); document.removeEventListener("visibilitychange", onVisibilityChange); };
  }, [assignment, schoolId, schoolYearId, loadRetryToken, reloadToken]);

  return { roster, error, retry, reload };
}
