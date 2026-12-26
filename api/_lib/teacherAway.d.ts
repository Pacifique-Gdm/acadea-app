type AwayCard = { kind?: string; personId: string; from: string; to: string | null; startTime?: string; endTime?: string };
export type AwayReason = "leave" | "unavailable" | "";
export const AWAY_LABEL: Readonly<{ leave: string; unavailable: string }>;
export function schoolWeekDate(today: string, dayOfWeek: string): string | null;
export function teacherAway(cards: AwayCard[] | undefined, personId: string | undefined, date: string | null, hours?: { startTime?: string | null; endTime?: string | null }): AwayReason;
