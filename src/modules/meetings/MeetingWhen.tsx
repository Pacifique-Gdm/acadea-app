import { dayText, hoursText, previousTexts } from "../../../api/_lib/meetingRules.js";
import type { MyMeeting } from "../../services/staffMeetings";

/** Date, heure et lieu ; sous chaque élément changé : « Avant : … » (Pacifique, 29/12/2026). */
export function MeetingWhen({ meeting }: { meeting: MyMeeting }) {
  const before = previousTexts(meeting), old = (text?: string) => text && <span className="block font-normal text-slate-600" data-meeting-before>Avant : {text}</span>;
  const place = meeting.place || (before.place ? "Sans lieu" : "");
  // Grille : la marque invisible de fin de texte (textesJustifies.css) ne fait pas une ligne vide.
  return <p data-texte-non className="grid min-w-0 gap-0.5 break-words"><b>{dayText(meeting.date)}</b>{old(before.date)}
    <span className="block whitespace-nowrap font-semibold" data-meeting-hour>{hoursText(meeting)}</span>{old(before.hours)}
    {place && <span className="block">{place}</span>}{old(before.place)}</p>;
}
