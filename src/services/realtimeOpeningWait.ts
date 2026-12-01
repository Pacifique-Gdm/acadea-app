// Lot lectures 3, étape 4 : à l'ouverture Administrateur / Caissier (et au changement d'année),
// les données financières ne sont plus lues deux fois (lecture directe PUIS écoutes). Seules les
// écoutes les lisent ; les chiffres sont « confirmés » quand CHAQUE écoute a reçu une réponse du
// serveur pour cette année (jamais depuis le cache, jamais avec une écriture en attente : les
// écoutes ignorent déjà ces réponses). Même garantie qu'avant, mêmes délais (15 s).
export const OPENING_REALTIME_SOURCES = ["students", "parents", "feeTypes", "payments", "expenses", "cashInflows"] as const;
export type OpeningRealtimeSource = typeof OPENING_REALTIME_SOURCES[number];
export const OPENING_CONFIRMATION_TIMEOUT_MS = 15000;

export function createRealtimeOpeningWait({ schoolYearId, onConfirmed, onTimeout, timeoutMs = OPENING_CONFIRMATION_TIMEOUT_MS }: {
  schoolYearId: string;
  /** Toutes les écoutes ont répondu (late = après le délai de 15 s). */
  onConfirmed: (late: boolean) => void;
  /** Délai dépassé : écoutes qui n'ont pas encore répondu. */
  onTimeout: (missing: OpeningRealtimeSource[], durationMs: number) => void;
  timeoutMs?: number;
}) {
  const started = Date.now();
  const missing = new Set<OpeningRealtimeSource>(OPENING_REALTIME_SOURCES);
  let finished = false, timedOut = false;
  const timer = globalThis.setTimeout(() => {
    if (finished) return;
    timedOut = true;
    onTimeout([...missing], Date.now() - started);
  }, timeoutMs);
  return {
    /** Une écoute a reçu une réponse confirmée du serveur pour l'année `year`. */
    note(source: string, year: string) {
      if (finished || year !== schoolYearId || !missing.has(source as OpeningRealtimeSource)) return;
      missing.delete(source as OpeningRealtimeSource);
      if (missing.size) return;
      finished = true;
      globalThis.clearTimeout(timer);
      onConfirmed(timedOut);
    },
    stop() { finished = true; globalThis.clearTimeout(timer); },
    missing: () => [...missing],
  };
}
export type RealtimeOpeningWait = ReturnType<typeof createRealtimeOpeningWait>;
