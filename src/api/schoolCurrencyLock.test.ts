import { beforeEach, describe, expect, it, vi } from "vitest";
import { FieldValue } from "firebase-admin/firestore";

const mocks = vi.hoisted(() => ({
  verifyIdToken: vi.fn(),
  documentGet: vi.fn(),
  yearsGet: vi.fn(),
  paymentsGet: vi.fn(),
  expensesGet: vi.fn(),
  inflowsGet: vi.fn(),
  deleteSchoolCompletely: vi.fn(),
  batchUpdate: vi.fn(),
  batchSet: vi.fn(),
  batchDelete: vi.fn(),
  batchCommit: vi.fn(),
  readPlatformStats: vi.fn(),
  cachedSchoolSearchEntries: vi.fn(),
}));

vi.mock("../../api/_lib/firebaseAdmin.js", () => ({
  initAdmin: () => ({
    auth: { verifyIdToken: mocks.verifyIdToken },
    db: {
      doc: (path: string) => ({ path, get: () => mocks.documentGet(path) }),
      collection: (name: string) => name === "schoolYears"
        ? { where: () => ({ get: mocks.yearsGet }) }
        : name === "payments" ? { where: () => ({ get: mocks.paymentsGet }) }
        : name === "expenses" ? { where: () => ({ get: mocks.expensesGet }) }
        : name === "cashInflows" ? { where: () => ({ get: mocks.inflowsGet }) }
        : { doc: () => ({ id: "audit-school-update" }) },
      batch: () => ({ update: mocks.batchUpdate, set: mocks.batchSet, delete: mocks.batchDelete, commit: mocks.batchCommit }),
    },
    bucket: {},
  }),
  firebaseAdminPublicError: () => ({ code: "internal", message: "Service indisponible.", correlationId: "acadea-test" }),
}));
vi.mock("../../api/_lib/schoolDeletion.js", () => ({ deleteSchoolCompletely: mocks.deleteSchoolCompletely }));
vi.mock("../../api/_lib/platformStats.js", () => ({ readPlatformStats: mocks.readPlatformStats }));
vi.mock("../../api/_lib/schoolSearchIndex.js", async (importOriginal) => ({ ...(await importOriginal<Record<string, unknown>>()), cachedSchoolSearchEntries: mocks.cachedSchoolSearchEntries }));
vi.mock("../../api/_lib/rateLimit.js", () => ({
  API_RATE_LIMITS: { SCHOOL_DELETE: {}, SCHOOL_ADMIN: {} },
  enforceApiRateLimit: vi.fn(),
  sendRateLimitError: () => false,
}));

// @ts-expect-error API JavaScript handler has no declaration file.
import handler from "../../api/manage-school.js";

function response() {
  return { statusCode: 0, body: {} as Record<string, unknown>, setHeader: vi.fn(), end(value: string) { this.body = JSON.parse(value); } };
}

function request(body: Record<string, unknown>) {
  return { method: "POST", headers: { authorization: "Bearer test-token" }, body };
}

// @ts-expect-error Module JavaScript sans déclaration de types.
import { YEAR_CURRENCY_LOCKED_MESSAGE } from "../../api/manage-school.js";

const change = (currency: string) => request({ action: "change-currency", schoolId: "school-a", schoolYearId: "year-active", currency, confirmation: "CHANGER LA DEVISE" });
const op = (data: Record<string, unknown>) => ({ id: String(data.id ?? "op"), data: () => data });

describe("Une école = une seule monnaie (5/12/2026) : la monnaie de l'année ne change plus après une opération", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verifyIdToken.mockResolvedValue({ uid: "super-1", role: "super_admin", email: "super@test" });
    mocks.documentGet.mockImplementation(async (path: string) => path === "schools/school-a"
      ? { exists: true, id: "school-a", data: () => ({ id: "school-a", status: "active", activeSchoolYearId: "year-active", currency: "USD" }) }
      : { exists: true, id: "year-active", data: () => ({ id: "year-active", schoolId: "school-a", status: "active", currency: "USD" }) });
    mocks.yearsGet.mockResolvedValue({ docs: [
      { id: "year-old", ref: { path: "schoolYears/year-old" }, data: () => ({ schoolId: "school-a", status: "archived", currency: "USD" }) },
      { id: "year-active", ref: { path: "schoolYears/year-active" }, data: () => ({ schoolId: "school-a", status: "active", currency: "USD" }) },
    ] });
    mocks.paymentsGet.mockResolvedValue({ docs: [] });
    mocks.expensesGet.mockResolvedValue({ docs: [] });
    mocks.inflowsGet.mockResolvedValue({ docs: [] });
    mocks.batchCommit.mockResolvedValue(undefined);
  });

  it("accepte le changement quand l'année active n'a aucune opération (même si une ANCIENNE année en a)", async () => {
    mocks.paymentsGet.mockResolvedValue({ docs: [op({ id: "p-old", schoolYearId: "year-old", currency: "USD", amount: 100.01 })] });
    const res = response();
    await handler(change("CDF"), res);
    expect(res.statusCode).toBe(200);
    expect(mocks.batchCommit).toHaveBeenCalledOnce();
  });

  it.each([
    ["un paiement", "paymentsGet", { schoolYearId: "year-active", currency: "USD", amount: 0.01 }],
    ["l'encaissement d'un arriéré", "paymentsGet", { schoolYearId: "year-old", collectionSchoolYearId: "year-active", currency: "USD", amount: 12.5 }],
    ["une dépense", "expensesGet", { schoolYearId: "year-active", currency: "USD", amount: 3.33 }],
    ["un salaire (dépense liée à la paie)", "expensesGet", { schoolYearId: "year-active", currency: "USD", amount: 250, personnelPaymentId: "pay-1" }],
    ["une entrée de caisse", "inflowsGet", { schoolYearId: "year-active", currency: "USD", amount: 40 }],
  ] as const)("refuse le changement quand l'année active a %s, en français simple, sans rien écrire", async (_label, source, data) => {
    mocks[source].mockResolvedValue({ docs: [op(data)] });
    const res = response();
    await handler(change("CDF"), res);
    expect(res.statusCode).toBe(409);
    expect(res.body).toMatchObject({ code: "year-currency-locked", error: YEAR_CURRENCY_LOCKED_MESSAGE, affectedCount: 1 });
    expect(String(res.body.error)).not.toMatch(/devise|réconciliation/i);
    expect(mocks.batchUpdate).not.toHaveBeenCalled();
    expect(mocks.batchCommit).not.toHaveBeenCalled();
  });

  it("garder la même monnaie reste possible (rien ne change pour les opérations)", async () => {
    mocks.paymentsGet.mockResolvedValue({ docs: [op({ schoolYearId: "year-active", currency: "USD", amount: 10 })] });
    const res = response();
    await handler(change("USD"), res);
    expect(res.statusCode).toBe(200);
  });

  it("anciennes données sans monnaie : le blocage existant passe en premier", async () => {
    mocks.expensesGet.mockResolvedValue({ docs: [op({ schoolId: "school-a", schoolYearId: "year-active", amount: 100 })] });
    const res = response();
    await handler(change("CDF"), res);
    expect(res.statusCode).toBe(409);
    expect(res.body.code).toBe("currency-reconciliation-required");
    expect(mocks.batchCommit).not.toHaveBeenCalled();
  });

  it("coupure réseau pendant la lecture des entrées de caisse : rien n'est écrit", async () => {
    mocks.inflowsGet.mockRejectedValue(Object.assign(new Error("unavailable"), { code: 14 }));
    const res = response();
    await handler(change("CDF"), res);
    expect(res.statusCode).toBeGreaterThanOrEqual(500);
    expect(mocks.batchCommit).not.toHaveBeenCalled();
  });
});
