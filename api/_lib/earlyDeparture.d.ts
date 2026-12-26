/** Départ anticipé montré à l'écran ; le motif n'existe que pour un départ noté à la main. */
export type EarlyDeparture = { time: string; source: "terminal" | "manual"; reason: string | null };
export declare const DEPARTURE_REASONS: readonly string[];
export declare const OTHER_REASON: string;
export declare const DEPARTURE_REASON_MAX: number;
export declare function departureLabel(departure: Pick<EarlyDeparture, "time" | "reason">): string;
export declare function departuresText(departures: readonly Pick<EarlyDeparture, "time" | "reason">[] | null | undefined): string;
export declare function checkManualDeparture(input: { time: string; reason: string; other?: string }): { time: string; reason: string; error?: undefined } | { error: string; time?: undefined; reason?: undefined };
