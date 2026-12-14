import { formatCurrencyMoney } from "../utils/currency";
import { toMoneyMinor } from "../utils/money";
import type { OfflineOperation, OfflineScope } from "./offlineQueue";
import { listOfflineOperations, queueOfflineOperation, removeSettledOnlinePayment, transitionOfflineOperation } from "./offlineQueue";

/**
 * Garde-fou du double paiement (14/12/2026, demande de Pacifique).
 *
 * Un paiement en ligne est gardé sur l'appareil AVANT son envoi, avec son numéro interne et son contenu exact.
 * Sans réponse du serveur, il reste gardé (même après fermeture ou rechargement) ; il est vérifié avec le MÊME numéro :
 * le serveur rend le paiement déjà enregistré, ou l'enregistre une seule fois. D'ici là, la même saisie
 * (même élève, même frais, même montant) ne peut pas partir avec un autre numéro, en ligne comme hors ligne.
 */
export type OnlinePaymentRequest = { schoolYearId: string; studentId?: string; formerStudentId?: string; feeTypeId: string;
  debtSchoolYearId?: string; amount: number; note?: string; clientRequestId: string };
export type PaymentGuardContext = { userId: string; schoolId: string; studentName?: string; feeName?: string; currency?: "CDF" | "USD";
  /** Pour le bon provisoire, si la réponse se perd. */
  className?: string; cashierName?: string; schoolName?: string; schoolYearName?: string };
export type GuardedPaymentPayload = { studentId: string; feeTypeId: string; amount: number; currency?: "CDF" | "USD";
  studentName?: string; feeName?: string; className?: string; cashierName?: string; schoolName?: string; schoolYearName?: string; request?: OnlinePaymentRequest };
type Operation = OfflineOperation<GuardedPaymentPayload>;

/** La liste locale a changé : le panneau la relit, sans envoyer tout de suite. */
export const OPERATIONS_CHANGED_EVENT = "acadea:offline-operations-changed";
/** Un paiement resté sans réponse a été vérifié tout seul ; `detail` : numéros internes concernés et reçu officiel. */
export const PAYMENT_VERIFIED_EVENT = "acadea:online-payment-verified";
export type PaymentVerifiedDetail = { requestIds: string[]; receiptNumber: string; payment: unknown };

const WAITING: readonly OfflineOperation["status"][] = ["LOCAL_PENDING", "SYNCING", "RETRYABLE_ERROR"];
const ALREADY_VERIFIED_WINDOW_MS = 24 * 60 * 60 * 1000;
/** Numéro saisi à l'écran → numéro du paiement gardé qui est réellement envoyé à sa place. */
const aliases = new Map<string, string>();
/** Paiements vérifiés tout seuls et déjà signalés une fois au Caissier lors d'une saisie identique. */
const reported = new Set<string>();
const sending = new Set<string>();

const minor = (value: unknown) => { try { return toMoneyMinor(Number(value)); } catch { return Number.NaN; } };

export function samePayment(left: GuardedPaymentPayload, right: GuardedPaymentPayload): boolean {
  return left.studentId === right.studentId && left.feeTypeId === right.feeTypeId && minor(left.amount) === minor(right.amount)
    && (!left.currency || !right.currency || left.currency === right.currency);
}

/** « KABEYA Marie, 20,00 $ » ; seulement ce que l'on connaît. */
export function paymentSummary(payload: GuardedPaymentPayload): string {
  const amount = payload.currency ? formatCurrencyMoney(Number(payload.amount), payload.currency) : "";
  return [payload.studentName?.trim(), amount].filter(Boolean).join(", ");
}

const between = (payload: GuardedPaymentPayload) => { const value = paymentSummary(payload); return value ? ` (${value})` : ""; };

export function waitingPaymentMessage(operation: Pick<Operation, "payload">): string {
  return operation.payload.request
    ? `Ce paiement${between(operation.payload)} a déjà été envoyé et attend sa vérification. Ne le saisissez pas une deuxième fois : Acadéa le vérifie tout seul dès que la connexion revient.`
    : `Ce paiement${between(operation.payload)} est déjà gardé sur cet appareil et attend son envoi. Ne le saisissez pas une deuxième fois.`;
}

export const UNCERTAIN_PAYMENT_MESSAGE = "La connexion a coupé avant la réponse. Ce paiement est gardé sur cet appareil : Acadéa le vérifie tout seul dès que la connexion revient, et il ne sera compté qu'une seule fois. Ne le saisissez pas une deuxième fois.";

/** Paiement parti sans réponse : gardé sur l'appareil, vérifié avec le même numéro. */
export class UncertainPaymentError extends Error {
  readonly code = "acadea/unconfirmed";
  constructor(cause?: unknown) { super(UNCERTAIN_PAYMENT_MESSAGE, { cause }); this.name = "UncertainPaymentError"; }
}

/**
 * Saisie identique à un paiement vérifié tout seul depuis moins de 24 h : dite UNE fois au Caissier, avec le reçu.
 * S'il s'agit d'un vrai deuxième paiement, il confirme en appuyant encore une fois.
 */
export function alreadyVerifiedMessage(operations: readonly Operation[], payload: GuardedPaymentPayload, now = Date.now()): string {
  const verified = operations.find((item) => item.kind === "payment_proposal" && item.online && item.status === "SERVER_CONFIRMED"
    && !reported.has(item.id) && now - Date.parse(item.createdAt) < ALREADY_VERIFIED_WINDOW_MS && samePayment(item.payload, payload));
  if (!verified) return "";
  reported.add(verified.id);
  return `Ce paiement${between(verified.payload)} est déjà enregistré${verified.receiptNumber ? ` : reçu ${verified.receiptNumber}` : ""}. Si l'élève verse une deuxième fois le même montant, appuyez encore une fois sur « Enregistrer ».`;
}

export function findWaitingPayment(operations: readonly Operation[], payload: GuardedPaymentPayload): Operation | undefined {
  return operations.find((item) => item.kind === "payment_proposal" && !item.replacedBy && WAITING.includes(item.status) && samePayment(item.payload, payload));
}

/** Contenu envoyé à nouveau : strictement le même ; le jour d'origine n'est ajouté que si l'on a changé de jour. */
export function resentPaymentRequest(request: OnlinePaymentRequest, createdAt: string, now = Date.now()): OnlinePaymentRequest & { recoveredAt?: string } {
  return createdAt.slice(0, 10) === new Date(now).toISOString().slice(0, 10) ? request : { ...request, recoveredAt: createdAt };
}

type Outcome = "refused" | "notProcessed" | "uncertain";
/** Ce que l'on sait d'un envoi en échec : refus certain, jamais traité, ou incertain. Dans le doute : incertain. */
export function paymentFailureOutcome(error: unknown): Outcome {
  const { status, code } = (error ?? {}) as { status?: unknown; code?: unknown };
  if (code === "acadea/notSaved" || (typeof code === "string" && code.startsWith("auth/"))) return "notProcessed";
  if (typeof status !== "number") return "uncertain";
  if ([401, 403, 425, 429].includes(status) || code === "cash-balance-conflict") return "notProcessed";
  return status >= 400 && status < 500 && status !== 408 ? "refused" : "uncertain";
}

/** Un seul envoi à la fois pour un même paiement, tous onglets confondus ; `null` si `skip` et déjà en cours. */
export async function withPaymentLock<T>(id: string, skip: boolean, task: () => Promise<T>): Promise<T | null> {
  if (typeof navigator !== "undefined" && "locks" in navigator) {
    return navigator.locks.request(`acadea-payment-${id}`, skip ? { ifAvailable: true } : {}, async (lock) => lock ? task() : null);
  }
  if (skip && sending.has(id)) return null;
  sending.add(id);
  try { return await task(); } finally { sending.delete(id); }
}

/** Même verrou que la saisie hors ligne : deux saisies identiques ne passent jamais en même temps. */
export function withPaymentEntryLock<T>(userId: string, task: () => Promise<T>): Promise<T> {
  return typeof navigator !== "undefined" && "locks" in navigator
    ? navigator.locks.request(`acadea-offline-draft-${userId}`, { mode: "exclusive" }, task) as Promise<T>
    : task();
}

export function announcePaymentVerified(operationId: string, receiptNumber: string, payment: unknown) {
  if (typeof window === "undefined") return;
  const requestIds = [operationId, ...[...aliases].filter(([, target]) => target === operationId).map(([id]) => id)];
  window.dispatchEvent(new CustomEvent<PaymentVerifiedDetail>(PAYMENT_VERIFIED_EVENT, { detail: { requestIds, receiptNumber, payment } }));
}
const changed = () => { if (typeof window !== "undefined") window.dispatchEvent(new Event(OPERATIONS_CHANGED_EVENT)); };

type Claim = { id: string; request: OnlinePaymentRequest & { recoveredAt?: string }; resumed: boolean; stored: boolean;
  /** Déjà refusé par le serveur lors d'une vérification : reste dans la liste (argent reçu en main). */
  refused?: boolean };

async function claim(scope: OfflineScope, request: OnlinePaymentRequest, payload: GuardedPaymentPayload): Promise<Claim> {
  const unguarded: Claim = { id: request.clientRequestId, request, resumed: false, stored: false };
  let operations: Operation[];
  // Stockage sécurisé indisponible sur cet appareil : l'envoi reste possible, comme avant.
  try { operations = await listOfflineOperations<GuardedPaymentPayload>(scope); } catch { return unguarded; }
  const resume = (item: Operation): Claim => ({ id: item.id, request: resentPaymentRequest(item.payload.request ?? request, item.createdAt), resumed: true, stored: true,
    refused: item.status === "CONFLICT" || item.status === "REJECTED" });
  // Même saisie encore à l'écran : toujours le paiement déjà envoyé, même s'il vient d'être vérifié tout seul.
  const known = operations.find((item) => item.online && item.id === (aliases.get(request.clientRequestId) ?? request.clientRequestId));
  if (known?.payload.request) return resume(known);
  const waiting = findWaitingPayment(operations, payload);
  if (waiting) {
    if (!waiting.payload.request) throw new Error(waitingPaymentMessage(waiting));
    aliases.set(request.clientRequestId, waiting.id);
    return resume(waiting);
  }
  const verified = alreadyVerifiedMessage(operations, payload);
  if (verified) throw new Error(verified);
  try {
    await queueOfflineOperation(scope, "payment_proposal", payload, request.clientRequestId);
    return { ...unguarded, stored: true };
  } catch { return unguarded; }
}

/** Envoie un paiement en ligne sous la protection du garde-fou. `send` fait l'appel au serveur, une seule fois. */
export async function sendGuardedPayment<P extends { receiptNumber?: string }>(input: OnlinePaymentRequest, context: PaymentGuardContext,
  send: (request: OnlinePaymentRequest & { recoveredAt?: string }) => Promise<P>): Promise<P & { recovered?: true }> {
  const scope: OfflineScope = { userId: context.userId, schoolId: context.schoolId, schoolYearId: input.schoolYearId };
  // Copie exacte de ce qui part sur le réseau : mêmes champs, même ordre, donc même empreinte au serveur.
  const request = JSON.parse(JSON.stringify(input)) as OnlinePaymentRequest;
  const payload: GuardedPaymentPayload = { studentId: input.formerStudentId ?? input.studentId ?? "", feeTypeId: input.feeTypeId, amount: input.amount,
    currency: context.currency, studentName: context.studentName, feeName: context.feeName, className: context.className, cashierName: context.cashierName,
    schoolName: context.schoolName, schoolYearName: context.schoolYearName, request };
  const entry = await withPaymentEntryLock(scope.userId, () => claim(scope, request, payload));
  const keep = async (error: unknown) => {
    await transitionOfflineOperation(scope, entry.id, "RETRYABLE_ERROR", UNCERTAIN_PAYMENT_MESSAGE).catch(() => undefined);
    changed();
    throw new UncertainPaymentError(error);
  };
  const settle = async () => { if (entry.stored) { await removeSettledOnlinePayment(scope, entry.id).catch(() => undefined); changed(); } };
  return await withPaymentLock(entry.id, false, async () => {
    let payment: P;
    try {
      payment = await send(entry.request);
    } catch (error) {
      if (!entry.stored) throw error;
      const outcome = paymentFailureOutcome(error);
      if (outcome === "uncertain" || (outcome === "notProcessed" && entry.resumed)) return keep(error);
      if (!entry.refused) await settle();
      throw error;
    }
    await settle();
    return entry.resumed ? { ...payment, recovered: true as const } : payment;
  }) as P & { recovered?: true };
}
