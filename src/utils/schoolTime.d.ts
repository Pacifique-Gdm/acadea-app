export const DEFAULT_SCHOOL_TIME_ZONE: string;
export function hourText(value: string | undefined | null): string;
export function hourRangeText(start: string | undefined | null, end: string | undefined | null): string;
export function dateHourText(value: string | undefined | null, timeZone?: string): string;
export function alreadyDoneText(verb: string, author?: { name?: string; functionLabel?: string; at?: string; timeZone?: string }): string;
