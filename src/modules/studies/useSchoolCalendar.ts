import { useEffect, useState } from "react";
import type { AppUser } from "../../types";
import type { SchoolCalendar } from "./schoolCalendar";
import { subscribeSchoolCalendar } from "./schoolCalendarService";
import { useLoadRetry } from "../../hooks/useLoadRetry";
import { loadErrorMessage } from "../../utils/refreshErrors";

export function useSchoolCalendar(user: AppUser, schoolId: string, schoolYearId: string | undefined) {
  const [state, setState] = useState<{ schoolYearId?: string; calendar?: SchoolCalendar; loading: boolean; error: string }>({ loading: true, error: "" });
  const { token: loadRetryToken, retry } = useLoadRetry(Boolean(state.schoolYearId === schoolYearId && state.error));
  useEffect(() => {
    setState({ schoolYearId, loading: true, error: "" });
    if (!schoolYearId) { setState({ schoolYearId, loading: false, error: "" }); return; }
    try {
      return subscribeSchoolCalendar({ user, schoolId, schoolYearId,
        onData: (calendar) => setState({ schoolYearId, calendar, loading: false, error: "" }),
        onError: (error) => setState({ schoolYearId, loading: false, error: loadErrorMessage(error) }),
      });
    } catch (error) { setState({ schoolYearId, loading: false, error: loadErrorMessage(error) }); return; }
  }, [user, schoolId, schoolYearId, loadRetryToken]);
  return state.schoolYearId === schoolYearId ? { ...state, retry } : { loading: true, error: "", retry };
}
