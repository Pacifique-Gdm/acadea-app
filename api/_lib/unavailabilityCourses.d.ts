type Hours = { requestType: "FULL_DAY" | "TIME_RANGE"; startTime?: string; endTime?: string };
export const WEEKLY: "WEEKLY";
export const SINGLE_DATE: "SINGLE_DATE";
export function recurrenceOf(request: { recurrence?: string } | undefined): "WEEKLY" | "SINGLE_DATE";
export function touchesPeriod(request: Hours, period: { startTime: string; endTime: string } | undefined): boolean;
export function coursesInRequest<T extends { teacherId: string; dayOfWeek: string; periodId: string; active?: boolean }>(input: {
  request: Hours & { requestedDate: string; teacherId: string }; entries: T[]; periods: { id: string; startTime: string; endTime: string }[];
}): T[];
export const WEEKLY_CLOSED_TEACHER: string;
export const WEEKLY_CLOSED_DIRECTOR: string;
export function publishedForTeacher(publishedSections: string[], teacherSections: string[]): boolean;
