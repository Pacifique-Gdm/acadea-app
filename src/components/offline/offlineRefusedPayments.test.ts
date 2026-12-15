import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { alreadyVerifiedMessage } from "../../services/onlinePaymentGuard";
import { ErrorNotice } from "../ui/ErrorNotice";
import { formatCurrencyMoney } from "../../utils/currency";
import { refusedPaymentsNoticeKey } from "./offlineIntervention";
import { paymentDetails, refusedPayments, refusedPaymentsLabel } from "./offlinePaymentNotices";

describe("compteur des paiements refusés et liste détaillée (14/12/2026)", () => {
  it("compte seulement les paiements refusés, singulier et pluriel justes", () => {
    const row = (status: string, kind = "payment_proposal") => ({ kind, status, createdAt: "2026-12-14T10:00:00Z" }) as never;
    expect(refusedPayments([row("CONFLICT"), row("REJECTED"), row("RETRYABLE_ERROR"), row("SERVER_CONFIRMED"), row("REJECTED", "grade")])).toHaveLength(2);
    expect(refusedPaymentsLabel(1)).toBe("1 paiement refusé");
    expect(refusedPaymentsLabel(2)).toBe("2 paiements refusés");
  });
  it("l'avis se retire après lecture seulement pour des paiements refusés, et revient à chaque nouveau refus", () => {
    const row = (id: string, status: string, kind = "payment_proposal") => ({ id, kind, status }) as never;
    const base = { operations: [row("a", "REJECTED"), row("b", "SERVER_CONFIRMED")], unreadableCount: 0, authRequired: false };
    const read = refusedPaymentsNoticeKey(base);
    expect(read).not.toBe("");
    expect(refusedPaymentsNoticeKey({ ...base, operations: [...base.operations, row("c", "CONFLICT")] })).not.toBe(read);
    expect(refusedPaymentsNoticeKey({ ...base, operations: [...base.operations, row("c", "REJECTED", "student_enrollment")] })).toBe("");
    expect(refusedPaymentsNoticeKey({ ...base, operations: [] })).toBe("");
    const waiting = { ...base, operations: [...base.operations, row("c", "RETRYABLE_ERROR")] };
    expect(refusedPaymentsNoticeKey({ ...waiting, authRequired: true })).toBe("");
    expect(refusedPaymentsNoticeKey({ ...waiting, syncError: "échec" })).toBe("");
    // Plus rien à envoyer : une session ou un envoi en échec ne remet pas l'avis devant les boutons.
    expect(refusedPaymentsNoticeKey({ ...base, authRequired: true, syncError: "échec" })).toBe(read);
    expect(refusedPaymentsNoticeKey({ ...base, readError: "lecture" })).toBe("");
    expect(refusedPaymentsNoticeKey({ ...base, unreadableCount: 1 })).toBe("");
    const panel = readFileSync(new URL("./OfflineQueuePanel.tsx", import.meta.url), "utf8");
    expect(panel).toContain("{(needsIntervention ? !refusalsRead : notice) && !open && <Notice");
    expect(panel).toContain("{refusedPaymentCount > 0 && <button");
  });
  it("« déjà enregistré » : aucun bouton « Réessayer », qui enregistrerait un deuxième paiement", () => {
    const payload = { studentId: "s", feeTypeId: "f", amount: 75.05, currency: "CDF", studentName: "GAMMA" } as never;
    const now = Date.parse("2026-12-15T10:00:00Z");
    const operations = [{ id: "deja-vu", kind: "payment_proposal", online: true, status: "SERVER_CONFIRMED", createdAt: "2026-12-15T09:00:00Z", receiptNumber: "REC-2026-0003", payload }] as never;
    const message = alreadyVerifiedMessage(operations, payload, now);
    expect(message).toContain("est déjà enregistré : reçu REC-2026-0003");
    const html = (error: string) => renderToStaticMarkup(createElement(ErrorNotice, { error, onRetry: () => undefined }));
    expect(html(message)).toContain("déjà enregistré");
    expect(html(message)).not.toContain("Réessayer");
    // Connexion coupée : « Réessayer » reste, il renvoie le même numéro interne.
    expect(html("La connexion a coupé avant la réponse.")).toContain("Réessayer");
  });
  it("montre l'élève et le montant ; ancienne saisie sans nom : nom de la liste préchargée", () => {
    const payload = { studentId: "s", feeTypeId: "f", amount: 12.5, currency: "USD" };
    expect(paymentDetails({ ...payload, studentName: "KABEYA Grâce", feeName: "Minerval" })).toEqual({ student: "KABEYA Grâce", amount: formatCurrencyMoney(12.5, "USD"), fee: "Minerval" });
    expect(paymentDetails(payload, { students: [{ id: "s", name: "ILUNGA Paul" }], fees: [{ id: "f", name: "Inscription" }] })).toMatchObject({ student: "ILUNGA Paul", fee: "Inscription" });
    expect(paymentDetails(payload).student).toBe("Nom de l'élève indisponible");
  });
  it("les deux formulaires de paiement en ligne passent par le garde-fou du double paiement", () => {
    const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
    expect(read("../../modules/control/ControlModule.tsx")).toMatch(/await createPaymentTransaction\([\s\S]{0,500}\{ userId: user\.id, schoolId: school\.id/);
    expect(read("../finance/FormerStudentPaymentForm.tsx")).toMatch(/await createFormerStudentPaymentTransaction\([\s\S]{0,300}\{ userId, schoolId: school\.id/);
  });
});
