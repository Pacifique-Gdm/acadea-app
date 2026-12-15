import { collection, onSnapshot, query, where, type Firestore } from "@firebase/firestore";
import { coordinationSchoolBatches } from "./coordinationSchoolBatches";

/** Rechargement du Dashboard. Solution 1 : si l'appelant fournit aussi « forSchools », un vrai
 * changement venu d'écoles connues ne relit que ces écoles ; sinon (ou au moindre doute) on
 * appelle le rechargement habituel, qui relit tout. */
export type CoordinationDashboardReload = ((hadRealChange: boolean) => Promise<void>) & { forSchools?: (schoolIds: string[]) => Promise<void> };

/** Invalidate the existing read model only after server-confirmed changes.
 * Queries retain the same school scope and rules access-call budget. */
export function subscribeCoordinationDashboardUpdates(database: Firestore, schoolIds: string[], isDelegate: boolean,
  reload: (hadRealChange: boolean) => Promise<void>, onError: (cause?: unknown) => void, activeYears?: Readonly<Record<string, string>>,
  onReady?: () => void, targets: "rows" | "summaries" = "rows") {
  // Lot 19 : la première réponse confirmée de chaque écoute ne contient que les données déjà
  // présentes ; seules les réponses suivantes sont de vrais changements (hadRealChange).
  let stopped = false, running = false, dirty = false, realChange = false;
  // Solution 1 : écoles qui ont vraiment changé depuis la dernière relecture. « everything » = au
  // moindre doute (année changée, écoute sans école connue, réponse en retard), on relit tout.
  let changedSchools = new Set<string>(), everything = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = async () => {
    timer = undefined;
    if (stopped || running) return;
    running = true;
    try {
      while (dirty && !stopped) {
        dirty = false;
        const hadRealChange = realChange;
        const schools = hadRealChange && !everything && changedSchools.size ? [...changedSchools] : undefined;
        realChange = false; everything = false; changedSchools = new Set();
        const forSchools = (reload as CoordinationDashboardReload).forSchools;
        try { await (schools && forSchools ? forSchools(schools) : reload(hadRealChange)); } catch (cause) { if (!stopped) onError(cause); }
      }
    } finally { running = false; }
  };
  const changed = (real: boolean, schoolId?: string) => {
    if (stopped) return;
    dirty = true;
    if (real) { realChange = true; if (schoolId) changedSchools.add(schoolId); else everything = true; }
    if (!running && timer === undefined) timer = setTimeout(() => void flush(), 300);
  };
  const stops: Array<() => void> = [];
  // Lot « lectures » (solution 3) : onReady est appelé une fois, quand chaque écoute a reçu sa
  // première réponse du serveur. Le chargement fait APRÈS ce moment contient tout ce que ces
  // premières réponses contenaient ; les réponses suivantes sont les seuls vrais changements.
  // Au moindre doute (une écoute en erreur, ou pas de réponse après 15 s), onReady part quand
  // même et toute première réponse arrivée plus tard compte comme un vrai changement.
  let waitingFirstAnswers = 0, ready = !onReady, lateFirstAnswerIsChange = false;
  let readyTimer: ReturnType<typeof setTimeout> | undefined;
  const fireReady = (sure: boolean) => {
    if (ready || stopped) return;
    ready = true;
    if (!sure) lateFirstAnswerIsChange = true;
    if (readyTimer !== undefined) clearTimeout(readyTimer);
    onReady?.();
  };
  const watch = (schoolId?: string) => {
    let initialSeen = false;
    waitingFirstAnswers++;
    return (snapshot: { metadata: { fromCache: boolean; hasPendingWrites: boolean }; docChanges: () => unknown[] }) => {
      if (snapshot.metadata.fromCache) return;
      const initial = !initialSeen;
      initialSeen = true;
      if (!snapshot.metadata.hasPendingWrites && snapshot.docChanges().length) changed(!initial || lateFirstAnswerIsChange, initial ? undefined : schoolId);
      if (initial && --waitingFirstAnswers === 0) fireReady(true);
    };
  };
  const failed = (cause?: unknown) => { if (stopped) return; fireReady(false); onError(cause); };
  const listen = (target: ReturnType<typeof query>, schoolId?: string) => stops.push(onSnapshot(target, { includeMetadataChanges: true }, watch(schoolId), failed));
  const stopAll = () => { stopped = true; dirty = false; if (timer !== undefined) clearTimeout(timer); if (readyTimer !== undefined) clearTimeout(readyTimer); stops.forEach(stop => stop()); };
  if (onReady) readyTimer = setTimeout(() => fireReady(false), 15_000);
  if (activeYears) {
    // Lot 11 : par école, seulement l'année active (et les arriérés encaissés cette année).
    for (const schoolId of schoolIds) {
      const yearId = activeYears[schoolId];
      listen(query(collection(database, "schoolYears"), where("schoolId", "==", schoolId)));
      if (!yearId) continue;
      if (targets === "summaries") {
        // Lot A, choix A : le résumé de l'école change à chaque paiement, dépense, entrée, élève ou frais ;
        // 1 fiche écoutée par école au lieu de toutes ses opérations. Les arriérés encaissés restent écoutés.
        listen(query(collection(database, "schoolSummaries"), where("schoolId", "==", schoolId), where("schoolYearId", "==", yearId)), schoolId);
        listen(query(collection(database, "payments"), where("schoolId", "==", schoolId), where("collectionSchoolYearId", "==", yearId)), schoolId);
        continue;
      }
      // Solution 1 : ces écoutes disent QUELLE école a changé ; l'écoute des années (ci-dessus) non : tout est relu.
      for (const name of ["students", "feeTypes", "payments", "expenses", "cashInflows"]) listen(query(collection(database, name), where("schoolId", "==", schoolId), where("schoolYearId", "==", yearId)), schoolId);
      listen(query(collection(database, "payments"), where("schoolId", "==", schoolId), where("collectionSchoolYearId", "==", yearId)), schoolId);
    }
    if (!waitingFirstAnswers) fireReady(true);
    return stopAll;
  }
  for (const ids of coordinationSchoolBatches(schoolIds, isDelegate)) {
    for (const name of ["students", "feeTypes", "payments", "expenses", "cashInflows", "schoolYears"]) {
      stops.push(onSnapshot(query(collection(database, name), where("schoolId", "in", ids)), { includeMetadataChanges: true }, watch(), failed));
    }
  }
  if (!waitingFirstAnswers) fireReady(true);
  return stopAll;
}

/** Lot A, choix A : écoute du Dashboard en mode résumés (interrupteur de bascule posé pour toutes les écoles). */
export function subscribeCoordinationSummaryUpdates(database: Firestore, schoolIds: string[], reload: (hadRealChange: boolean) => Promise<void>,
  onError: (cause?: unknown) => void, activeYears: Readonly<Record<string, string>>, onReady?: () => void) {
  return subscribeCoordinationDashboardUpdates(database, schoolIds, false, reload, onError, activeYears, onReady, "summaries");
}
