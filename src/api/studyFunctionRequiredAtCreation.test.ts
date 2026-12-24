import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

// 01/12/2026 (maquette validée par Pacifique) : fonction obligatoire à la CRÉATION d'un compte de la Direction
// des études. Les comptes existants, « Modifier » et les droits de chaque fonction ne changent pas.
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
const account = (extra: Record<string, unknown> = {}) => ({ role: "study_director", gender: "M", schoolId: "school-1", schoolYearId: "year-1", name: "Naomie KAPINGA NTUMBA",
  email: "naomie@example.invalid", password: "0991234567", phone: "0991234567", sectionIds: ["Maternelle"], ...extra });

describe("fonction obligatoire à la création (Direction des études)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.verifyIdToken.mockResolvedValue({ uid: "admin-1", role: "school_admin", schoolId: "school-1" });
    mocks.auth.createUser.mockResolvedValue({ uid: "created-user" });
    mocks.auth.setCustomUserClaims.mockResolvedValue(undefined);
    mocks.db.batch.mockReturnValue({ create: vi.fn(), set: vi.fn(), update: vi.fn(), delete: vi.fn(), commit: vi.fn().mockResolvedValue(undefined) });
    mocks.db.runTransaction.mockImplementation(async (operation: (transaction: unknown) => Promise<unknown>) => operation({ get: (reference: { get: () => Promise<unknown> }) => reference.get(), create: vi.fn(), set: vi.fn(), update: vi.fn() }));
    mocks.db.collection.mockImplementation(() => ({
      doc: vi.fn(() => ({ id: "audit-test", create: vi.fn(), set: vi.fn().mockResolvedValue(undefined) })),
      where: vi.fn(() => ({ where: vi.fn(() => ({ get: vi.fn().mockResolvedValue({ docs: [], empty: true }) })), get: vi.fn().mockResolvedValue({ docs: [], empty: true }) })),
    }));
    mocks.db.doc.mockImplementation((path: string) => ({
      path,
      get: vi.fn().mockResolvedValue(path === "schools/school-1"
        ? { exists: true, data: () => ({ id: "school-1", schoolType: "mixte" }) }
        : path === "users/admin-1"
          ? { exists: true, data: () => ({ id: "admin-1", role: "school_admin", schoolId: "school-1", status: "active", active: true }) }
          : path === "schoolYears/year-1"
            ? { exists: true, data: () => ({ id: "year-1", schoolId: "school-1", status: "active" }) }
            : { exists: false }),
      create: vi.fn(), set: vi.fn().mockResolvedValue(undefined), update: vi.fn().mockResolvedValue(undefined), delete: vi.fn().mockResolvedValue(undefined),
    }));
  });

  it("refuse un compte de la Direction des études sans fonction, sans rien créer", async () => {
    const res = response();
    await provisionSchoolAccount(request(account()), res);
    expect(res.statusCode).toBe(400);
    expect(res.body).toMatchObject({ error: "La fonction est obligatoire pour la Direction des études." });
    expect(mocks.auth.createUser).not.toHaveBeenCalled();
    expect(mocks.db.batch).not.toHaveBeenCalled();
  });

  it("crée le compte quand la fonction est choisie, et enregistre cette fonction", async () => {
    const res = response();
    await provisionSchoolAccount(request(account({ studyFunction: "nursery_director" })), res);
    expect(res.statusCode).toBe(200);
    const batch = mocks.db.batch.mock.results[0]?.value;
    expect(batch.create).toHaveBeenCalledWith(expect.objectContaining({ path: "users/created-user" }), expect.objectContaining({ role: "study_director", studyFunction: "nursery_director" }));
  });

  it("les autres rôles n'ont pas de fonction à choisir", async () => {
    const res = response();
    await provisionSchoolAccount(request(account({ role: "cashier", email: "caisse@example.invalid", sectionIds: ["Maternelle"] })), res);
    expect(res.statusCode).toBe(200);
  });

  it("écran : case vide « Choisir la fonction », bouton grisé et « À compléter : Fonction »", () => {
    const menu = readFileSync("src/modules/menu/MenuModule.tsx", "utf8");
    expect(menu).toContain('useState<StudyFunction | "">("")');
    expect(menu).toContain('<option value="">Choisir la fonction</option>');
    expect(menu).toContain("À compléter : Fonction");
    expect(menu).toContain("schoolUserSubmitting || advisorNeedsSection || studyFunctionMissing ||");
  });

  it("ne touche ni à « Modifier » ni aux droits des fonctions", () => {
    const server = readFileSync("api/provision-school-account.js", "utf8");
    const update = server.slice(server.indexOf('if (action === "update-personnel") {'), server.indexOf("const archive = action === \"archive-personnel\";"));
    expect(update).not.toContain("studyFunction");
    expect(readFileSync("src/modules/menu/PersonnelDrawerContent.tsx", "utf8")).not.toContain("studyFunction }");
  });
});
