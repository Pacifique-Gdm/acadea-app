import { useTrackLoading } from "../../components/ui/loadFailures";
import { useEffect, useMemo, useState } from "react";
import type { AppUser } from "../../types";
import { scopeTeacherPortalData, type TeacherPortalData } from "./teacherPortalData";
import { subscribeToTeacherPortalData } from "./teacherPortalService";
import { useLoadRetry } from "../../hooks/useLoadRetry";
import { withPublishedHours } from "../studies/publishedHours";
import { loadErrorMessage } from "../../utils/refreshErrors";

const emptyData: TeacherPortalData = { assignments: [], subjects: [], classes: [], rooms: [], periods: [], entries: [], loading: true, error: "" };

export function applyTeacherSnapshot(current: TeacherPortalData, teacher: TeacherPortalData["teacher"]): TeacherPortalData {
  return { ...current, teacher, ...(teacher ? { error: "" } : {}) };
}

export function useTeacherPortalData(user: AppUser, schoolId: string, schoolYearId: string, refreshToken = 0) {
  const [data, setData] = useState<TeacherPortalData>(emptyData);
  const { token: loadRetryToken, retry } = useLoadRetry(Boolean(data.error));
  useTrackLoading(data.loading);
  useEffect(() => {
    setData(emptyData);
    if (!schoolYearId) { setData({ ...emptyData, loading: false }); return; }
    try {
      return subscribeToTeacherPortalData({ user, schoolId, schoolYearId,
        onTeacher: (teacher) => setData((current) => applyTeacherSnapshot(current, teacher)),
        onTimetable: (activeTimetable) => setData((current) => ({ ...current, activeTimetable })),
        onAssignments: (assignments) => setData((current) => ({ ...current, assignments })),
        onSubjects: (subjects) => setData((current) => ({ ...current, subjects })),
        onClasses: (classes) => setData((current) => ({ ...current, classes })),
        onRooms: (rooms) => setData((current) => ({ ...current, rooms })),
        onPeriods: (periods) => setData((current) => ({ ...current, periods })),
        onEntries: (entries) => setData((current) => ({ ...current, entries })),
        onReady: () => setData((current) => ({ ...current, loading: false })),
        onError: (error) => setData((current) => ({ ...current, loading: false, error: loadErrorMessage(error) })),
      });
    } catch (error) { setData((current) => ({ ...current, loading: false, error: loadErrorMessage(error) })); return undefined; }
  }, [refreshToken, schoolId, schoolYearId, user, loadRetryToken]);
  return useMemo(() => { const scoped = scopeTeacherPortalData(user, data); return { ...scoped, ...withPublishedHours(scoped.entries, scoped.periods), retry }; }, [data, retry, user]);
}
