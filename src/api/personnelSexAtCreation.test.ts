import { beforeEach, describe, expect, it, vi } from "vitest";

// 23/12/2026 (Pacifique, « Sexe obligatoire ») : création d'un compte du personnel sans sexe refusée, sans rien créer ;
// 26/12/2026 (Pacifique) : les parents aussi, aucun nouveau compte sans sexe.
const store = new Map<string, Record<string, unknown>>();
let uidCounter = 0;
const mocks = vi.hoisted(() => ({
  auth: { verifyIdToken: vi.fn(), createUser: vi.fn(), setCustomUserClaims: vi.fn(), deleteUser: vi.fn(), getUser: vi.fn(), updateUser: vi.fn(), revokeRefreshTokens: vi.fn() },
  db: { doc: vi.fn(), collection: vi.fn(), batch: vi.fn(), runTransaction: vi.fn() },
}));
vi.mock("../../api/_lib/firebaseAdmin.js", () => ({
  initAdmin: () => ({ auth: mocks.auth, db: mocks.db }),
  firebaseAdminPublicError: () => ({ code: "internal", message: "Service indisponible.", correlationId: "acadea-test" }),
}));
vi.mock("../../api/_lib/rateLimit.js", () => ({
  API_RATE_LIMITS: { PROVISION_SCHOOL: {}, PROVISION_ACCOUNT: {}, PROVISION_DESTRUCTIVE: {} },
  enforceApiRateLimit: vi.fn(),
  sendRateLimitError: () => false,
}));

import provisionSchoolAccount from "../../api/provision-school-account.js";

type JsonResponse = { statusCode: number; body?: Record<string, unknown>; setHeader: ReturnType<typeof vi.fn>; end: (value: string) => void };
const response = (): JsonResponse => ({ statusCode: 0, setHeader: vi.fn(), end(value) { this.body = JSON.parse(value) as Record<string, unknown>; } });
const request = (body: Record<string, unknown>) => ({ method: "POST", headers: { authorization: "Bearer diagnostic-token" }, body });
const account = (role: string, extra: Record<string, unknown> = {}) => ({ role, schoolId: "school-1", schoolYearId: "year-1", name: "Naomie KAPINGA NTUMBA",
  email: `${role}-${Math.random()}@example.invalid`, password: "0991234567", phone: "0991234567", sectionIds: ["Maternelle"], ...extra });
const snapshotOf = (path: string) => { const data = store.get(path); return { exists: Boolean(data), data: () => data }; };
const counterPath = "schools/school-1/counters/personnelMatricules";
const MESSAGE = "Le Sexe est obligatoire : choisissez Masculin ou Féminin.";

describe("création d'un compte : sexe obligatoire pour tous les rôles", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    store.clear();
    uidCounter = 0;
    store.set("schools/school-1", { id: "school-1", schoolType: "mixte", status: "active" });
    store.set("users/admin-1", { id: "admin-1", role: "school_admin", schoolId: "school-1", status: "active", active: true });
    store.set("schoolYears/year-1", { id: "year-1", schoolId: "school-1", status: "active" });
    store.set(counterPath, { lastNumber: 132 });
    mocks.auth.verifyIdToken.mockResolvedValue({ uid: "admin-1", role: "school_admin", schoolId: "school-1" });
    mocks.auth.createUser.mockImplementation(async () => ({ uid: `created-${++uidCounter}` }));
    mocks.auth.setCustomUserClaims.mockResolvedValue(undefined);
    mocks.db.batch.mockImplementation(() => {
      const writes: Array<[string, Record<string, unknown>]> = [];
      return { create: vi.fn((ref: { path: string }, data: Record<string, unknown>) => writes.push([ref.path, data])), set: vi.fn(), update: vi.fn(), delete: vi.fn(),
        commit: vi.fn(async () => { writes.forEach(([path, data]) => store.set(path, data)); }) };
    });
    // Transaction en série : chaque opération lit puis écrit le compteur, comme Firestore.
    let queue = Promise.resolve();
    mocks.db.runTransaction.mockImplementation((operation: (transaction: unknown) => Promise<unknown>) => {
      const run = queue.then(() => operation({
        get: async (ref: { path: string }) => snapshotOf(ref.path),
        set: (ref: { path: string }, data: Record<string, unknown>, options?: { merge?: boolean }) => store.set(ref.path, options?.merge ? { ...store.get(ref.path), ...data } : data),
        create: (ref: { path: string }, data: Record<string, unknown>) => { if (store.has(ref.path)) throw Object.assign(new Error("existe"), { code: "already-exists" }); store.set(ref.path, data); },
        update: (ref: { path: string }, data: Record<string, unknown>) => store.set(ref.path, { ...store.get(ref.path), ...data }),
      }));
      queue = run.then(() => undefined, () => undefined);
      return run;
    });
    mocks.db.collection.mockImplementation(() => ({
      doc: vi.fn(() => ({ id: "audit-test", path: "auditLogs/audit-test", create: vi.fn(), set: vi.fn().mockResolvedValue(undefined) })),
      where: vi.fn(() => ({ where: vi.fn(() => ({ get: vi.fn().mockResolvedValue({ docs: [], empty: true }) })), get: vi.fn().mockResolvedValue({ docs: [], empty: true }) })),
    }));
    mocks.db.doc.mockImplementation((path: string) => ({
      path,
      get: vi.fn(async () => snapshotOf(path)),
      create: vi.fn(), set: vi.fn().mockResolvedValue(undefined), update: vi.fn().mockResolvedValue(undefined), delete: vi.fn(async () => { store.delete(path); }),
    }));
  });

  it.each(["teacher", "cashier", "secretary", "school_admin"])("%s sans sexe : refusé, aucun compte ni fiche créés, compteur inchangé", async (role) => {
    const before = new Map(store);
    const res = response();
    await provisionSchoolAccount(request(account(role)), res);
    expect(res.statusCode).toBe(400);
    expect(res.body?.error).toBe(MESSAGE);
    expect(mocks.auth.createUser).not.toHaveBeenCalled();
    expect(store).toEqual(before);
  });

  it("parent sans sexe : refusé, rien n'est créé (création complète vérifiée par provisioningApi.test.ts)", async () => {
    const before = new Map(store);
    const res = response();
    await provisionSchoolAccount(request(account("parent", { sectionIds: [] })), res);
    expect(res.statusCode).toBe(400);
    expect(res.body?.error).toBe(MESSAGE);
    expect(mocks.auth.createUser).not.toHaveBeenCalled();
    expect(store).toEqual(before);
  });

  it("avec le sexe choisi : compte créé, sexe enregistré", async () => {
    const res = response();
    await provisionSchoolAccount(request(account("teacher", { gender: "F" })), res);
    expect(res.statusCode).toBe(200);
    expect(store.get("users/created-1")).toMatchObject({ gender: "F" });
  });
});
