import { meetingMark } from "../../../api/_lib/meetingRules.js";
import type { MyMeeting } from "../../services/staffMeetings";
import { MARK_LABEL } from "./meetingView";

export function MeetingMark({ meeting }: { meeting: MyMeeting }) {
  const mark = meetingMark(meeting);
  if (!mark) return null;
  return <span className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-bold ${mark === "cancelled" ? "border-red-200 bg-red-50 text-red-800" : "border-amber-200 bg-amber-50 text-amber-900"}`}>{MARK_LABEL[mark]}</span>;
}
