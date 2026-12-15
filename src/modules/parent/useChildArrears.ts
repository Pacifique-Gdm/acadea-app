// « Historique des paiements » d'un enfant : arriérés gardés en mémoire pendant la session. Rouvrir la page les affiche
// tout de suite, sans lecture Firebase. Relecture seulement après un nouveau paiement (notification déjà reçue en direct)
// ou sur la flèche ↻ de l'en-tête.
import { useTrackLoading } from "../../components/ui/loadFailures";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useLoadRetry } from "../../hooks/useLoadRetry";
import { loadStudentArrears, type HistoricalDebt } from "../../services/financialTransactions";
import { readStaffChildrenRefresh, subscribeStaffChildrenRefresh } from "../../services/staffChildren";
import type { AppNotification } from "../../types";
import { createLoadCache } from "../../utils/loadCache";
import { loadErrorMessage } from "../../utils/refreshErrors";

/** Notification de paiement (ou de correction) la plus récente. Une page d'anciennes notifications ne la change pas. */
export function latestPaymentSignal(notifications: readonly Pick<AppNotification, "id" | "createdAt" | "event">[]): string {
  return notifications.reduce((latest, item) => {
    if (item.event !== "payment_recorded" && item.event !== "payment_corrected") return latest;
    const signal = `${item.createdAt}|${item.id}`;
    return signal > latest ? signal : latest;
  }, "");
}

type Entry = { debts: HistoricalDebt[]; payment: string; refresh: number };
/** La réponse gardée suffit, sauf paiement plus récent ou appui sur ↻ depuis la lecture. */
export const arrearsAreFresh = (entry: Entry | undefined, payment: string, refresh: number) => Boolean(entry && payment <= entry.payment && refresh === entry.refresh);

const cache = createLoadCache<Entry>(20);
const pending = new Map<string, Promise<void>>();

/** Fermer puis rouvrir pendant une lecture partage le même appel ; un paiement reçu entre-temps en demande un nouveau. */
export function readChildArrears(key: string, schoolYearId: string, studentId: string, payment: string, refresh: number): Promise<void> {
  if (arrearsAreFresh(cache.peek(key), payment, refresh)) return Promise.resolve();
  const name = `${key}:${payment}:${refresh}`;
  const running = pending.get(name);
  if (running) return running;
  const read = loadStudentArrears({ schoolYearId, studentId }).then(({ debts }) => {
    const known = cache.peek(key);
    // Seulement ce qui reste à payer : un frais ancien déjà soldé n'est pas un arriéré.
    // Une réponse plus ancienne, arrivée en retard, ne remplace pas une plus récente.
    if (!known || (payment >= known.payment && refresh >= known.refresh)) cache.set(key, { debts, payment, refresh });
  }).finally(() => { pending.delete(name); });
  pending.set(name, read);
  return read;
}
export const keptChildArrears = (key: string) => cache.peek(key)?.debts;

export function useChildArrears({ userId, schoolYearId, studentId, notifications }: { userId: string; schoolYearId: string; studentId?: string; notifications: readonly AppNotification[] }) {
  const key = studentId ? `${userId}:${schoolYearId}:${studentId}` : "";
  const payment = latestPaymentSignal(notifications);
  const refresh = useSyncExternalStore(subscribeStaffChildrenRefresh, readStaffChildrenRefresh, readStaffChildrenRefresh);
  const [failure, setFailure] = useState({ key: "", message: "" });
  const [, redraw] = useState(0);
  const error = key && failure.key === key ? failure.message : "";
  const { token, retry } = useLoadRetry(Boolean(error), () => setFailure({ key: "", message: "" }));

  useEffect(() => {
    if (!studentId || arrearsAreFresh(cache.peek(key), payment, refresh)) return undefined;
    let cancelled = false;
    setFailure({ key: "", message: "" });
    readChildArrears(key, schoolYearId, studentId, payment, refresh).then(() => { if (!cancelled) redraw((value) => value + 1); })
      .catch((reason) => { if (!cancelled) setFailure({ key, message: loadErrorMessage(reason) }); });
    return () => { cancelled = true; };
  }, [key, payment, refresh, schoolYearId, studentId, token]);

  const debts = key ? keptChildArrears(key) : undefined;
  useTrackLoading(Boolean(key) && !debts && !error);
  return { debts: debts ?? [], loading: Boolean(key) && !debts && !error, error, retry };
}
