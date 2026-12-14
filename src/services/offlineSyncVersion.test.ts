import { afterEach, expect, it, vi } from "vitest";

// Version minimum : un encaissement préparé hors connexion n'est jamais perdu quand la copie est trop ancienne.
const mocks = vi.hoisted(() => ({ inspect: vi.fn(), transition: vi.fn() }));
vi.mock("../firebase", () => ({ auth: { currentUser: { uid: "caisse" } } }));
vi.mock("./auth", () => ({ getCurrentFirebaseIdToken: async () => "jeton-fictif" }));
vi.mock("./offlineQueue", () => ({ inspectOfflineOperations: mocks.inspect, transitionOfflineOperation: mocks.transition }));
import { syncOfflineOperations } from "./offlineSync";
afterEach(() => vi.unstubAllGlobals());

it("refus « Mettez à jour » : le brouillon de paiement reste en attente, et le numéro de version est envoyé", async () => {
  mocks.inspect.mockResolvedValue({ unreadableCount: 0, operations: [{ id: "op-1", kind: "payment_proposal", status: "LOCAL_PENDING", createdAt: "2026-12-14T08:00:00Z",
    expiresAt: "2999-01-01T00:00:00Z", payload: { studentId: "e", feeTypeId: "f", amount: 10, currency: "USD", expectedFeeAmount: 100 } }] });
  const request = vi.fn(async () => new Response(JSON.stringify({ error: "Mettez à jour Acadéa avant d'encaisser.", code: "update-required" }), { status: 425 }));
  vi.stubGlobal("fetch", request);
  await syncOfflineOperations({ userId: "caisse", schoolId: "s", schoolYearId: "y" });
  expect(mocks.transition.mock.calls.map((call) => call[2])).toEqual(["SYNCING", "RETRYABLE_ERROR"]);
  expect((request.mock.calls as unknown as [string, RequestInit][])[0][1].headers).toMatchObject({ "X-Acadea-Version": "1.0.0-test" });
});
