import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getToken: vi.fn() }));
vi.mock("./auth", () => ({ getCurrentFirebaseIdToken: mocks.getToken }));

import { classifyError, ERROR_MESSAGES, SERVER_MESSAGES, userFacingError } from "../utils/userFacingError";
import { createPaymentTransaction, deleteFinancialTransaction, loadStudentArrears } from "./financialTransactions";
import { createPersonnelPayment } from "./personnelPayroll";
import { failureKind, isRetryableFailure } from "./requestFailure";
import { hasWriteInProgress } from "./serverRequest";
import { forgetInternetWitness } from "../utils/internetWitness";

// 14/12/2026 : le téléphone d'une caissière atteignait la base (Google) mais pas le site d'Acadéa.
const payment = { schoolYearId: "year-a", studentId: "student-a", feeTypeId: "fee-a", amount: 20, clientRequestId: "request-payment-001" };
const unreachable = () => Promise.reject(new TypeError("Failed to fetch"));
const isProbe = (url: unknown) => String(url).endsWith("/version.json");
let server: ReturnType<typeof vi.fn>;
/** Réponses séparées pour la petite vérification (/version.json) et pour l'opération (/api/…). */
function answer(probe: () => Promise<unknown>, api: () => Promise<unknown>) {
  server = vi.fn((url: unknown) => (isProbe(url) ? probe() : api()));
  vi.stubGlobal("fetch", server);
}
const sent = () => server.mock.calls.filter(([url]) => !isProbe(url)).length;
const reachable = () => Promise.resolve(new Response("{}"));
const json = (body: unknown, status = 200) => () => Promise.resolve(new Response(JSON.stringify(body), { status }));
const shown = (operation: Promise<unknown>) => operation.then(() => "réussi", (error: unknown) => userFacingError(error, "Repli"));

beforeEach(() => {
  forgetInternetWitness();
  mocks.getToken.mockResolvedValue("jeton-fictif");
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("navigator", { onLine: true });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("paiement quand le serveur d'Acadéa ne répond pas à cet appareil", () => {
  it("serveur injoignable : aucun paiement n'est envoyé, et le message le dit", async () => {
    answer(unreachable, unreachable);
    expect(await shown(createPaymentTransaction(payment))).toBe(SERVER_MESSAGES.notSaved);
    expect(sent()).toBe(0);
  });

  it("serveur muet : après 15 secondes, rien n'est envoyé non plus", async () => {
    vi.useFakeTimers();
    server = vi.fn((_url: unknown, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    }));
    vi.stubGlobal("fetch", server);
    const message = shown(createPaymentTransaction(payment));
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await message).toBe(SERVER_MESSAGES.notSaved);
    expect(sent()).toBe(0);
  });

  it("réponse perdue après l'envoi : ne dit jamais « rien n'est enregistré », et n'envoie qu'une fois", async () => {
    answer(reachable, unreachable);
    const message = await shown(createPaymentTransaction(payment));
    expect(message).toBe(SERVER_MESSAGES.unconfirmed);
    expect(message).not.toMatch(/rien n'est enregistré/i);
    expect(message).toMatch(/vérifiez l'historique avant de recommencer/);
    expect(sent()).toBe(1);
  });

  it("réponse coupée en route ou délai dépassé chez l'hébergeur : incertain aussi", async () => {
    answer(reachable, () => Promise.resolve(new Response('{"payment":{"id"', { status: 200 })));
    expect(await shown(createPaymentTransaction(payment))).toBe(SERVER_MESSAGES.unconfirmed);
    answer(reachable, () => Promise.resolve(new Response("<html>504</html>", { status: 504 })));
    expect(await shown(deleteFinancialTransaction({ kind: "payment", transactionId: "p", reason: "Erreur", clientRequestId: "request-delete-01" }))).toBe(SERVER_MESSAGES.unconfirmed);
  });

  it("le paiement du personnel suit la même règle", async () => {
    const salary = { schoolYearId: "year-a", beneficiaryId: "b", kind: "salary", paidAt: "2026-12-14", amount: 10, recoveries: [], deduction: 0,
      deductionReason: "", cnss: 0, tax: 0, description: "", clientRequestId: "request-salary-001" } as Parameters<typeof createPersonnelPayment>[0];
    answer(unreachable, unreachable);
    expect(await shown(createPersonnelPayment(salary))).toBe(SERVER_MESSAGES.notSaved);
    answer(reachable, unreachable);
    expect(await shown(createPersonnelPayment(salary))).toBe(SERVER_MESSAGES.unconfirmed);
  });

  it("aucun de ces échecs d'enregistrement n'est relancé tout seul", async () => {
    for (const probe of [unreachable, reachable]) {
      answer(probe, unreachable);
      const error = await createPaymentTransaction(payment).catch((cause: unknown) => cause);
      expect(isRetryableFailure(failureKind(error))).toBe(false);
    }
  });
});

describe("nouvel essai après une réponse perdue", () => {
  it("serveur injoignable au deuxième essai : ne dit pas « rien n'est enregistré » pour cette même demande", async () => {
    const uncertain = { ...payment, clientRequestId: "request-perdue-001" };
    answer(reachable, unreachable);
    await shown(createPaymentTransaction(uncertain));
    answer(unreachable, unreachable);
    expect(await shown(createPaymentTransaction(uncertain))).toBe(SERVER_MESSAGES.unconfirmed);
    expect(sent()).toBe(0);
  });
});

describe("numéro de version", () => {
  it("accompagne chaque demande d'argent ; un refus affiche la consigne et réveille le bandeau", async () => {
    const dispatch = vi.fn();
    vi.stubGlobal("dispatchEvent", dispatch);
    const refusal = "Mettez à jour Acadéa avant d'encaisser. Cette demande n'a pas été enregistrée.";
    answer(reachable, json({ error: refusal, code: "update-required" }, 425));
    const error = await createPaymentTransaction(payment).catch((cause: unknown) => cause);
    expect(userFacingError(error, "Repli")).toBe(refusal);
    expect(classifyError(error)).toBe("update");
    expect(dispatch).toHaveBeenCalledTimes(1);
    const [, init] = server.mock.calls.find(([url]) => !isProbe(url)) as [string, RequestInit];
    expect(init.headers).toMatchObject({ "X-Acadea-Version": "1.0.0-test" });
  });
});

describe("ce qui ne change pas", () => {
  it("paiement accepté : envoyé une seule fois, avec la même demande", async () => {
    answer(reachable, json({ payment: { id: "payment-a" } }));
    await expect(createPaymentTransaction(payment)).resolves.toEqual({ id: "payment-a" });
    expect(sent()).toBe(1);
    const [, init] = server.mock.calls.find(([url]) => !isProbe(url)) as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ action: "create-payment", ...payment });
  });

  it("refus de droits et refus métier gardent leur message", async () => {
    answer(reachable, json({ error: "Accès refusé à cette école.", code: "permission-denied" }, 403));
    expect(await shown(createPaymentTransaction(payment))).toBe("Accès refusé à cette école.");
    answer(reachable, json({ error: "Missing or insufficient permissions.", code: "permission-denied" }, 403));
    expect(await shown(createPaymentTransaction(payment))).toBe(ERROR_MESSAGES.permission);
  });

  it("sans Internet (Google ne répond pas non plus) : le message de connexion reste, et rien n'est envoyé", async () => {
    mocks.getToken.mockRejectedValue(Object.assign(new Error("Firebase: Error (auth/network-request-failed)."), { code: "auth/network-request-failed" }));
    answer(unreachable, unreachable);
    expect(await shown(createPaymentTransaction(payment))).toBe(ERROR_MESSAGES.network);
    expect(sent()).toBe(0);
  });

  it("lecture des arriérés : message du serveur, sans parler d'enregistrement ; pas de vérification en plus", async () => {
    answer(reachable, unreachable);
    const error = await loadStudentArrears({ schoolYearId: "year-a", studentId: "student-a" }).catch((cause: unknown) => cause);
    expect(userFacingError(error, "Repli")).toBe(SERVER_MESSAGES.unreachable);
    expect(classifyError(error)).toBe("server");
    expect(isRetryableFailure(failureKind(error))).toBe(true);
    expect(server).toHaveBeenCalledTimes(1);
  });

  it("signale l'envoi en cours, pour ne jamais recharger l'écran à ce moment-là", async () => {
    let finish!: (value: Response) => void;
    answer(reachable, () => new Promise((resolve) => { finish = resolve; }));
    const saving = createPaymentTransaction(payment);
    expect(hasWriteInProgress()).toBe(true);
    await vi.waitFor(() => expect(sent()).toBe(1));
    finish(new Response(JSON.stringify({ payment: { id: "payment-a" } })));
    await saving;
    expect(hasWriteInProgress()).toBe(false);
  });
});
