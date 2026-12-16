import type { Payment, Student } from "../types";
import type { ArrearsTotals } from "../utils/arrearsFilter";
import { loadStudentArrearsBatch } from "./financialTransactions";

export type ArrearsStudent = Pick<Student, "id" | "schoolId" | "schoolYearId" | "financialSupport">;
export type ArrearsPayment = Pick<Payment, "id" | "amount" | "studentId" | "currentStudentId" | "schoolYearId">;

const paymentRow = ({ id, amount, studentId, currentStudentId, schoolYearId }: ArrearsPayment) => [id, amount, studentId ?? "", currentStudentId ?? "", schoolYearId ?? ""];
const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);

/** Empreinte de chaque élève : sa fiche financière et ses paiements connus. Un paiement qu'on ne peut rattacher
 * à aucun élève de la liste change l'empreinte de TOUS les élèves, par prudence. (Reprise de l'ancienne mémoire
 * des arriérés de l'Accueil, supprimée le 16/12/2026 : l'Accueil ne calcule plus aucun arriéré.) */
export function arrearsFingerprints(students: readonly ArrearsStudent[], payments: readonly ArrearsPayment[]) {
  const ids = new Set(students.map((student) => student.id));
  const owned = new Map<string, ArrearsPayment[]>();
  const unmatched: ArrearsPayment[] = [];
  for (const payment of payments) {
    const owners = [payment.currentStudentId, payment.studentId].filter((id, index, all): id is string => Boolean(id) && ids.has(id as string) && all.indexOf(id) === index);
    if (!owners.length) unmatched.push(payment);
    for (const owner of owners) owned.set(owner, [...(owned.get(owner) ?? []), payment]);
  }
  const unmatchedPrint = JSON.stringify([...unmatched].sort(byId).map(paymentRow));
  return new Map(students.map((student) => [student.id, JSON.stringify([
    student.id, student.schoolId, student.schoolYearId, student.financialSupport ?? null,
    [...(owned.get(student.id) ?? [])].sort(byId).map(paymentRow), unmatchedPrint,
  ])]));
}

/** Filtre « Arriérés ≥ / < » de l'onglet Contrôle (Administrateur de l'école, Caissier).
 *
 * Avant : chaque calcul redemandait TOUS les élèves au serveur (une demande par paquet de 50), à chaque
 * paiement reçu en temps réel et à chaque relance ; le serveur refusait au-delà de son budget de demandes
 * et la relance repartait de zéro : message « Les arriérés n'ont pas pu être chargés » en boucle.
 *
 * Maintenant :
 * - chaque total vérifié par le serveur est gardé en mémoire de la page avec l'empreinte de l'élève
 *   (fiche financière et paiements connus) : seuls les élèves dont l'empreinte a changé sont redemandés ;
 * - un paquet réussi est gardé même si un paquet suivant échoue : la relance reprend là où elle s'était arrêtée ;
 * - un refus « trop de demandes » (429) attend le délai donné par le serveur puis redemande le même paquet ;
 * - toute autre erreur remonte telle quelle (jamais un total inventé, jamais 0 à la place d'un inconnu).
 * Aucun stockage sur l'appareil : rien ne survit à un rechargement de la page. */

export type ControlArrearsLoader = (schoolYearId: string, studentIds: string[]) => Promise<ArrearsTotals>;

const BATCH_SIZE = 50;
/** Refus « trop de demandes » attendus au plus pour un même paquet avant d'abandonner. */
const MAX_RATE_LIMIT_WAITS = 3;
const MAX_WAIT_MS = 60_000;
const MAX_ENTRIES = 20_000;
/** Durée de vie d'un total gardé : un paiement d'arriéré fait ailleurs n'est pas toujours dans les paiements
 * connus de la page (empreinte inchangée) ; au-delà d'une minute, le total est redemandé au serveur. Les
 * relances proches (15 s, 30 s, 60 s) gardent ainsi le progrès déjà fait. */
export const CONTROL_ARREARS_MAX_AGE_MS = 60_000;

const cache = new Map<string, { fingerprint: string; at: number; totals: { USD: number; CDF: number } }>();
const cacheKey = (scope: string, schoolYearId: string, studentId: string) => `${scope}\u001f${schoolYearId}\u001f${studentId}`;

function rateLimitWaitMs(error: unknown) {
  if (typeof error !== "object" || error === null || (error as { status?: unknown }).status !== 429) return undefined;
  const seconds = Number((error as { retryAfter?: unknown }).retryAfter);
  return Math.min(MAX_WAIT_MS, Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds * 1000) : MAX_WAIT_MS);
}

/** Totaux déjà connus pour exactement ces données (affichage immédiat), ou undefined s'il faut demander au serveur. */
export function peekControlArrearsTotals(input: { scope: string; schoolYearId: string; students: readonly ArrearsStudent[]; payments: readonly ArrearsPayment[]; now?: () => number }) {
  const prints = arrearsFingerprints(input.students, input.payments);
  const now = (input.now ?? Date.now)();
  const totals: ArrearsTotals = {};
  for (const student of input.students) {
    const entry = cache.get(cacheKey(input.scope, input.schoolYearId, student.id));
    if (!entry || entry.fingerprint !== prints.get(student.id) || now - entry.at > CONTROL_ARREARS_MAX_AGE_MS) return undefined;
    totals[student.id] = { ...entry.totals };
  }
  return totals;
}

export async function loadControlArrearsTotals(input: {
  scope: string;
  schoolYearId: string;
  students: readonly ArrearsStudent[];
  payments: readonly ArrearsPayment[];
  isCancelled?: () => boolean;
  loader?: ControlArrearsLoader;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}): Promise<ArrearsTotals | undefined> {
  const { scope, schoolYearId, students, payments } = input;
  const loader = input.loader ?? loadStudentArrearsBatch;
  const sleep = input.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const now = input.now ?? Date.now;
  const cancelled = () => input.isCancelled?.() === true;
  const prints = arrearsFingerprints(students, payments);
  const unique = [...new Map(students.map((student) => [student.id, student])).values()];
  const totals: ArrearsTotals = {};
  const startedAt = now();
  const stale: string[] = [];
  for (const student of unique) {
    const entry = cache.get(cacheKey(scope, schoolYearId, student.id));
    if (entry && entry.fingerprint === prints.get(student.id) && startedAt - entry.at <= CONTROL_ARREARS_MAX_AGE_MS) totals[student.id] = { ...entry.totals };
    else stale.push(student.id);
  }

  for (let offset = 0; offset < stale.length; offset += BATCH_SIZE) {
    if (cancelled()) return undefined;
    const ids = stale.slice(offset, offset + BATCH_SIZE);
    let values: ArrearsTotals | undefined;
    for (let waits = 0; !values; waits += 1) {
      try {
        values = await loader(schoolYearId, ids);
      } catch (error) {
        const wait = rateLimitWaitMs(error);
        if (wait === undefined || waits >= MAX_RATE_LIMIT_WAITS) throw error;
        await sleep(wait);
        if (cancelled()) return undefined;
      }
    }
    for (const id of ids) {
      const print = prints.get(id);
      const value = values[id];
      if (print === undefined || !value) throw new Error("Réponse des arriérés incomplète.");
      cache.delete(cacheKey(scope, schoolYearId, id));
      cache.set(cacheKey(scope, schoolYearId, id), { fingerprint: print, at: now(), totals: { USD: value.USD, CDF: value.CDF } });
      totals[id] = { USD: value.USD, CDF: value.CDF };
    }
    while (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
  }
  if (cancelled()) return undefined;
  return totals;
}

export function clearControlArrearsTotals() {
  cache.clear();
}
