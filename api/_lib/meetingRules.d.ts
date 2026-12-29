export type MeetingWhen = { date: string; startTime: string; endTime: string };
type Hours = Pick<MeetingWhen, "startTime" | "endTime">;
/** Seulement ce qui a changé ; `{}` : le titre ou les enseignants. */
export type MeetingPrevious = Partial<MeetingWhen> & { place?: string };
type Marked = MeetingWhen & { status: string; place?: string; previous?: MeetingPrevious | null };
export function validTime(value: unknown): value is string;
export function hoursText(hours: Hours): string;
export function dayText(date: string): string;
export function whenText(meeting: MeetingWhen): string;
export function overlaps(left: Hours, right: Hours): boolean;
export function meetingOver(meeting: Pick<MeetingWhen, "date" | "endTime">, now: { date: string; time: string }): boolean;
export function meetingMark(meeting: Marked): "" | "cancelled" | "changed";
export function previousTexts(meeting: Marked): { date?: string; hours?: string; place?: string };
