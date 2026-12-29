// « Mes réunions » sur l'Accueil de l'enseignant (maquette R4) : seulement les siennes, à venir ou du jour.
import { useCallback, useEffect, useState } from "react";
import { UsersRound } from "lucide-react";
import { dayText, hoursText, previousText } from "../../../api/_lib/meetingRules.js";
import { DashboardCard } from "../../components/ui/DashboardCard";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { LoadingSkeleton } from "../../components/ui/Skeleton";
import { canUseFirestoreData } from "../../services/firestoreData";
import { requestMyMeetings, type MyMeeting } from "../../services/staffMeetings";
import { MeetingMark } from "./MeetingMark";

/** courses : ses cours à la date et à l'heure de la réunion, lus dans son horaire déjà affiché. */
export function MyMeetingsList({ meetings, courses }: { meetings: MyMeeting[]; courses: (meeting: MyMeeting) => string[] }) {
  if (!meetings.length) return <p className="text-sm text-slate-500">Aucune réunion prévue.</p>;
  return <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3" data-my-meetings>{meetings.map((meeting) => {
    const cancelled = meeting.status === "cancelled", before = cancelled ? "" : previousText(meeting), busy = cancelled ? [] : courses(meeting);
    return <article key={meeting.id} className="grid min-w-0 content-start gap-1 rounded border border-slate-200 p-3 text-sm text-slate-600" data-my-meeting={meeting.id}>
      <div className="flex min-w-0 items-start justify-between gap-2"><h3 className={`min-w-0 ${cancelled ? "line-through" : ""}`}>{meeting.title}</h3><MeetingMark meeting={meeting} /></div>
      <p data-texte-non className="grid min-w-0 break-words">{dayText(meeting.date)}<span className="block whitespace-nowrap font-semibold text-ink" data-meeting-hour>{hoursText(meeting)}</span>{before && <span className="block">Avant : {before}</span>}{meeting.place && <span className="block">{meeting.place}</span>}</p>
      {busy.length > 0 && <p data-texte-non className="break-words font-semibold text-amber-900">Vous avez cours à cette heure : {busy.join(" ; ")}.</p>}
    </article>;
  })}</div>;
}

export function MyMeetingsCard({ schoolId, refreshToken = 0, courses }: { schoolId: string; refreshToken?: number; courses: (meeting: MyMeeting) => string[] }) {
  const [state, setState] = useState<{ meetings?: MyMeeting[]; error?: unknown }>({});
  const load = useCallback(async () => {
    if (!canUseFirestoreData()) { setState({ meetings: [] }); return; }
    try { setState({ meetings: (await requestMyMeetings(schoolId)).meetings }); }
    catch (error) { setState((current) => ({ ...current, error })); }
  }, [schoolId]);
  useEffect(() => { void load(); }, [load, refreshToken]);
  return <DashboardCard title="Mes réunions" icon={UsersRound}>
    {Boolean(state.error) && <ErrorNotice error={state.error} load="Vos réunions n'ont pas pu être chargées" onRetry={load} />}
    {state.meetings ? <MyMeetingsList meetings={state.meetings} courses={courses} /> : !state.error && <LoadingSkeleton label="Chargement de vos réunions…" shape="line" />}
  </DashboardCard>;
}
