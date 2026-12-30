type Pauses = readonly { name?: string; ranges: readonly { section: string | null; from: string; to: string }[] }[];
export function shortDay(date: string): string;
export function longDay(date: string): string;
export function dayBefore(date: string): string;
export function pauseAtDeparture<T extends Pauses[number]>(pauses: readonly T[] | undefined, sections: readonly string[], date: string): T | null;
export function departureOutsidePause(pauses: Pauses | undefined, sections: readonly string[], date: string): string;
export function proposedDeparture(today: string, pauses?: Pauses, sections?: readonly string[]): string;
export function departureError(date: string, today: string, yearEnd?: string): string;
