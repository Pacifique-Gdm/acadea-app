import { describe, expect, it } from "vitest";
import { refusedPaymentMessage, stalePaymentsMessage, waitingPayments, waitingPaymentsLabel } from "./offlinePaymentNotices";
import { requestPersistentOfflineStorage } from "../../services/offlineStoragePersist";
import { offlineCaptureLabel } from "../../utils/pdf";

const NOW = Date.parse("2026-12-15T10:00:00.000Z");
const row = (status: string, hoursAgo: number, kind = "payment_proposal") => ({ kind, status, createdAt: new Date(NOW - hoursAgo * 3_600_000).toISOString() }) as never;

describe("paiements hors ligne : textes du Caissier (14/12/2026)", () => {
  it("compteur « en attente d'envoi » : seulement les paiements pas encore envoyés, singulier et pluriel justes", () => {
    const rows = [row("LOCAL_PENDING", 1), row("RETRYABLE_ERROR", 2), row("SYNCING", 0), row("SERVER_CONFIRMED", 3), row("REJECTED", 3), row("LOCAL_PENDING", 1, "grade")];
    expect(waitingPayments(rows)).toHaveLength(3);
    expect(waitingPaymentsLabel(1)).toBe("1 paiement en attente d'envoi");
    expect(waitingPaymentsLabel(3)).toBe("3 paiements en attente d'envoi");
  });

  it("message 24 h : rien avant 24 h, singulier puis pluriel après", () => {
    expect(stalePaymentsMessage([row("LOCAL_PENDING", 23)], NOW)).toBe("");
    expect(stalePaymentsMessage([row("LOCAL_PENDING", 25), row("SERVER_CONFIRMED", 40)], NOW)).toBe("1 paiement n'est pas encore envoyé depuis hier : connectez-vous à Internet.");
    expect(stalePaymentsMessage([row("LOCAL_PENDING", 25), row("RETRYABLE_ERROR", 30)], NOW)).toBe("2 paiements ne sont pas encore envoyés depuis hier : connectez-vous à Internet.");
  });

  it("paiement refusé : toujours « Ce paiement n'a pas été enregistré … Montrez-le à l'Administrateur. »", () => {
    const server = "Ce paiement n'a pas été enregistré : la date de saisie est dans le futur (vérifiez la date du téléphone). Montrez-le à l'Administrateur.";
    expect(refusedPaymentMessage(server)).toBe(server);
    expect(refusedPaymentMessage("Le montant du frais a changé depuis la proposition locale.")).toBe("Ce paiement n'a pas été enregistré : le montant du frais a changé depuis la proposition locale. Montrez-le à l'Administrateur.");
    // La flèche ↻ (PR 330) écrit déjà la consigne dans le motif gardé : elle ne paraît qu'une fois.
    expect(refusedPaymentMessage("Le montant dépasse le reste à payer. Montrez-le à l'Administrateur.")).toBe("Ce paiement n'a pas été enregistré : le montant dépasse le reste à payer. Montrez-le à l'Administrateur.");
    expect(refusedPaymentMessage(undefined)).toBe("Ce paiement n'a pas été enregistré : le serveur l'a refusé. Montrez-le à l'Administrateur.");
  });

  it("stockage durable : demandé au téléphone ; refus = UN seul avertissement par compte", async () => {
    const memory = new Map<string, string>();
    const memo = { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => { memory.set(key, value); } };
    let asked = 0;
    const refuses = { persisted: async () => false, persist: async () => { asked += 1; return false; } };
    expect(await requestPersistentOfflineStorage("cashier-a", refuses, memo)).toContain("Envoyez vos paiements dès que possible");
    expect(await requestPersistentOfflineStorage("cashier-a", refuses, memo)).toBe("");
    expect(asked).toBe(2);
    expect(await requestPersistentOfflineStorage("cashier-a", { persisted: async () => false, persist: async () => true }, new Map() as never)).toBe("");
    expect(await requestPersistentOfflineStorage("cashier-b", undefined, memo)).toContain("connectez-vous à Internet");
  });

  it("reçu : « Saisi hors ligne le … à … » seulement pour un paiement saisi hors ligne", () => {
    expect(offlineCaptureLabel({ offlineProposal: true, proposedAt: "2026-12-14T16:05:00.000Z" })).toMatch(/^Saisi hors ligne le 14\/12\/2026 à\u00a0\d{2}\u00a0h\u00a005$/);
    expect(offlineCaptureLabel({})).toBe("");
    expect(offlineCaptureLabel({ offlineProposal: true, proposedAt: null })).toBe("");
  });
});
