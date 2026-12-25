import { useTrackLoading } from "../../components/ui/loadFailures";
import { useEffect, useMemo, useState } from "react";
import type { AppUser } from "../../types";
import { scopeTeacherPortalData, type TeacherPortalData } from "./teacherPortalData";
import { subscribeToTeacherPortalData } from "./teacherPortalService";
import { useLoadRetry } from "../../hooks/useLoadRetry";
import { loadErrorMessage } from "../../utils/refreshErrors";

const emptyData: TeacherPortalData = { assignments: [], subjects: [], classes: [], rooms: [], periods: [], entries: [], loading: true, error: "" };

export function applyTeacherSnapshot(current: TeacherPortalData, teacher: TeacherPortalData["teacher"]): TeacherPortalData {
  return { ...current, teacher, ...(teacher ? { error: "" } : {}) };
}

/** Horaire, affectations et classes arrivent chacun de leur côté : le chargement n'est fini que lorsque les trois sont là.
 * Avant (25/12/2026), l'horaire seul suffisait : l'Accueil montrait un instant un faux « 0 » et « Aucune affectation ». */
export function teacherReadyGate(onComplete: () => void) {
  const waiting = new Set(["horaire", "affectations", "classes"]);
  return (part: "horaire" | "affectations" | "classes") => { if (waiting.delete(part) && !waiting.size) onComplete(); };
}

export function useTeacherPortalData(user: AppUser, schoolId: string, schoolYearId: string, refreshToken = 0) {
  // 25/12/2026 : la fiche dit pour quelle école et quelle année elle est ; jamais les cours d'une autre année, même un instant.
  const key = `${user.id}:${schoolId}:${schoolYearId}`;
  const [stored, setData] = useState<TeacherPortalData & { key?: string }>(emptyData);
  const data = stored.key === key ? stored : emptyData;
  const { token: loadRetryToken, retry } = useLoadRetry(Boolean(data.error));
  useTrackLoading(data.loading);
  useEffect(() => {
    setData({ ...emptyData, key });
    if (!schoolYearId) { setData({ ...emptyData, key, loading: false }); return; }
    const arrived = teacherReadyGate(() => setData((current) => ({ ...current, loading: false })));
    try {
      return subscribeToTeacherPortalData({ user, schoolId, schoolYearId,
        onTeacher: (teacher) => setData((current) => applyTeacherSnapshot(current, teacher)),
        onTimetable: (activeTimetable) => setData((current) => ({ ...current, activeTimetable })),
        onPublishedSections: (publishedSections) => setData((current) => ({ ...current, publishedSections })),
        onAssignments: (assignments) => { setData((current) => ({ ...current, assignments })); arrived("affectations"); },
        onSubjects: (subjects) => setData((current) => ({ ...current, subjects })),
        onClasses: (classes) => { setData((current) => ({ ...current, classes })); arrived("classes"); },
        onRooms: (rooms) => setData((current) => ({ ...current, rooms })),
        onPeriods: (periods) => setData((current) => ({ ...current, periods })),
        onEntries: (entries) => setData((current) => ({ ...current, entries })),
        onReady: () => arrived("horaire"),
        onError: (error) => setData((current) => ({ ...current, loading: false, error: loadErrorMessage(error) })),
      });
    } catch (error) { setData((current) => ({ ...current, loading: false, error: loadErrorMessage(error) })); return undefined; }
  }, [key, refreshToken, schoolId, schoolYearId, user, loadRetryToken]);
  return useMemo(() => ({ ...scopeTeacherPortalData(user, data), retry }), [data, retry, user]);
}
