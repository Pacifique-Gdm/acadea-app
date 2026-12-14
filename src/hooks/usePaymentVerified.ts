import { useEffect, useRef } from "react";
import { PAYMENT_VERIFIED_EVENT, type PaymentVerifiedDetail } from "../services/onlinePaymentGuard";

export const verifiedPaymentMessage = (receiptNumber: string) => `Paiement vérifié et enregistré une seule fois${receiptNumber ? ` : reçu ${receiptNumber}` : ""}.`;

/** Prévient l'écran qu'un paiement resté sans réponse a été vérifié tout seul (garde-fou du double paiement). */
export function usePaymentVerified(onVerified: (detail: PaymentVerifiedDetail) => void) {
  const latest = useRef(onVerified);
  useEffect(() => { latest.current = onVerified; });
  useEffect(() => {
    const listener = (event: Event) => latest.current((event as CustomEvent<PaymentVerifiedDetail>).detail);
    window.addEventListener(PAYMENT_VERIFIED_EVENT, listener);
    return () => window.removeEventListener(PAYMENT_VERIFIED_EVENT, listener);
  }, []);
}
