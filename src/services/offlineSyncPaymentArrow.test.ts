import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

// PR 330 (demande de Pacifique) : la flèche ↻ renvoie seulement les paiements hors ligne refusés par le RÉSEAU,
// ou par une erreur passagère (5xx, accusé incomplet), avec le même numéro interne. Refus de montant ou de règle :
// jamais renvoyé, « Montrez-le à l'Administrateur ».
const mocks = vi.hoisted(() => ({ token: vi.fn(), inspect: vi.fn(), transition: vi.fn() }));
vi.mock("../firebase", () => ({ auth: { currentUser: { uid: "caisse" } } }));
vi.mock("./auth", () => ({ getCurrentFirebaseIdToken: mocks.token }));
vi.mock("./offlineQueue", () => ({ inspectOfflineOperations: mocks.inspect, transitionOfflineOperation: mocks.transition }));
vi.mock("../config/apiUrl", () => ({ resolveApiUrl: (path: string) => path }));
import { paymentFailureStatus, SHOW_ADMIN, syncOfflineOperations } from "./offlineSync";

const scope = { userId: "caisse", schoolId: "ecole", schoolYearId: "annee" };
const operationId = "1f2e3d4c-5b6a-4789-8abc-def012345678";
let status = "LOCAL_PENDING";
const payment = () => ({ id: operationId, kind: "payment_proposal", status, attempts: 0, createdAt: "2026-12-15T08:00:00Z",
  expiresAt: "2999-01-01T00:00:00Z", payload: { studentId: "eleve", feeTypeId: "frais", amount: 125.35, currency: "USD", expectedFeeAmount: 1000 } });
const accepted = () => new Response(JSON.stringify({ payment: { id: "paiement-1", receiptNumber: "2026-0001", schoolId: "ecole",
  schoolYearId: "annee", studentId: "eleve", currency: "USD" } }), { status: 200 });

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("navigator", { onLine: true });
  status = "LOCAL_PENDING";
  mocks.token.mockResolvedValue("jeton-fictif");
  mocks.inspect.mockImplementation(async () => ({ operations: [payment()], unreadableCount: 0 }));
  mocks.transition.mockImplementation(async (_scope: unknown, _id: string, next: string) => { status = next; });
});

const steps = () => mocks.transition.mock.calls.map((call) => call[2]);
const lastMessage = () => String(mocks.transition.mock.calls.at(-1)?.[3] ?? "");
const sentIds = (fetchMock: { mock: { calls: unknown[][] } }) => fetchMock.mock.calls.map((call) => (JSON.parse(String((call[1] as RequestInit).body)) as { clientRequestId: string }).clientRequestId);

describe("paiement hors ligne et flèche ↻", () => {
  it("refus du réseau puis réponse perdue : renvoyé avec le même numéro, une seule confirmation", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(accepted());
    await syncOfflineOperations(scope);
    expect(status).toBe("RETRYABLE_ERROR");
    await syncOfflineOperations(scope);
    expect(status).toBe("RETRYABLE_ERROR");
    await syncOfflineOperations(scope);
    expect(status).toBe("SERVER_CONFIRMED");
    expect(sentIds(fetchMock)).toEqual([operationId, operationId, operationId]);
    expect(steps().filter((step) => step === "SERVER_CONFIRMED")).toHaveLength(1);
  });

  it("deux appuis en même temps : un seul envoi", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => accepted());
    await Promise.all([syncOfflineOperations(scope), syncOfflineOperations(scope)]);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("jeton de connexion impossible à obtenir : rien n'est parti, le paiement attend", async () => {
    mocks.token.mockRejectedValue(new Error("Hors connexion"));
    const fetchMock = vi.spyOn(globalThis, "fetch");
    await syncOfflineOperations(scope);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(status).toBe("RETRYABLE_ERROR");
  });

  it("refus pour le montant : arrêté, jamais renvoyé, consigne pour l'Administrateur", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ code: "failed-precondition", error: "Le montant dépasse le reste à payer." }), { status: 400 }));
    await syncOfflineOperations(scope);
    expect(status).toBe("REJECTED");
    expect(lastMessage()).toBe(`Le montant dépasse le reste à payer. ${SHOW_ADMIN}`);
    await syncOfflineOperations(scope);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("date de saisie refusée par le serveur (PR 325) : la consigne n'est écrite qu'une fois", async () => {
    const refused = `Ce paiement n'a pas été enregistré : la date de saisie est dans le futur. ${SHOW_ADMIN}`;
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ code: "offline-date-refused", error: refused }), { status: 409 }));
    await syncOfflineOperations(scope);
    expect(status).toBe("CONFLICT");
    expect(lastMessage()).toBe(refused);
  });

  it("erreur 5xx passagère : renvoyée avec le même numéro, une seule confirmation", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("", { status: 502 })).mockResolvedValueOnce(accepted());
    await syncOfflineOperations(scope);
    expect(status).toBe("RETRYABLE_ERROR");
    expect(lastMessage()).not.toContain(SHOW_ADMIN);
    await syncOfflineOperations(scope);
    expect(status).toBe("SERVER_CONFIRMED");
    expect(sentIds(fetchMock)).toEqual([operationId, operationId]);
  });

  it("accusé incomplet : renvoyé avec le même numéro, aucun reçu avant l'accusé complet", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ payment: { id: "paiement-1" } }), { status: 200 }))
      .mockResolvedValueOnce(accepted());
    await syncOfflineOperations(scope);
    expect(status).toBe("RETRYABLE_ERROR");
    expect(steps()).not.toContain("SERVER_CONFIRMED");
    await syncOfflineOperations(scope);
    expect(status).toBe("SERVER_CONFIRMED");
    expect(sentIds(fetchMock)).toEqual([operationId, operationId]);
    expect(steps().filter((step) => step === "SERVER_CONFIRMED")).toHaveLength(1);
  });

  it("paiement en ligne resté sans réponse (PR 329) : ↻ renvoie le même contenu et le même numéro ; réseau coupé au renouvellement du jeton : il attend, la session n'est pas déclarée perdue", async () => {
    const request = { schoolYearId: "annee", studentId: "eleve", feeTypeId: "frais", amount: 125.35, clientRequestId: operationId };
    status = "RETRYABLE_ERROR";
    mocks.inspect.mockImplementation(async () => ({ operations: [{ ...payment(), online: true, createdAt: new Date().toISOString(), payload: { ...payment().payload, request } }], unreadableCount: 0 }));
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => accepted());
    mocks.token.mockRejectedValueOnce(Object.assign(new Error("Réseau coupé"), { code: "auth/network-request-failed" }));
    expect(await syncOfflineOperations(scope)).toBe("DONE");
    expect(status).toBe("RETRYABLE_ERROR");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await syncOfflineOperations(scope)).toBe("DONE");
    expect(status).toBe("SERVER_CONFIRMED");
    expect(JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body))).toEqual({ action: "create-payment", ...request });
  });

  it("tri des refus d'un paiement", () => {
    expect(paymentFailureStatus({})).toBe("RETRYABLE_ERROR");
    expect(paymentFailureStatus({ status: 401 })).toBe("RETRYABLE_ERROR");
    expect(paymentFailureStatus({ status: 429 })).toBe("RETRYABLE_ERROR");
    expect(paymentFailureStatus({ status: 500 })).toBe("RETRYABLE_ERROR");
    expect(paymentFailureStatus({ status: 403 })).toBe("REJECTED");
    expect(paymentFailureStatus({ status: 409 })).toBe("CONFLICT");
  });

  it("la flèche ↻ lance seulement l'envoi habituel, pour ce qui attend ou a été refusé par le réseau", () => {
    const panel = readFileSync("src/components/offline/OfflineQueuePanel.tsx", "utf8");
    expect(panel).toContain('item.status === "LOCAL_PENDING" || item.status === "RETRYABLE_ERROR"');
    expect(panel).toContain("const sendFromArrow = useCallback(() => sync(), [sync]);");
    expect(panel).toContain("useLoadFailure(waitingToSend ?");
    expect(panel).toContain("await syncOfflineOperations(stableScope, refresh)");
  });

  it("l'avis hors ligne est posé sous l'en-tête : il ne cache jamais la flèche ↻", () => {
    const panel = readFileSync("src/components/offline/OfflineQueuePanel.tsx", "utf8");
    expect(panel).toContain('className="fixed left-3 right-3 top-[4.5rem] z-[80]');
    expect(panel).not.toContain("right-3 top-4 z-[80]");
    // Avec le bandeau du site d'essai, il descend d'autant : la croix du tiroir ouvert reste libre.
    expect(panel).toContain("data-offline-notice");
    expect(readFileSync("src/styles.css", "utf8")).toContain("body:has([data-environment-banner]) [data-offline-notice] { top: 7rem; }");
  });
});
