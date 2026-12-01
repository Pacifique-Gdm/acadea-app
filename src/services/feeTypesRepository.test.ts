import { beforeEach, describe, expect, it, vi } from "vitest";
import { canDeleteFeeType, deleteFeeType } from "./feeTypesRepository";
import type { AppUser, FeeType } from "../types";

// Lot « Frais jamais baissés » (accord de Pacifique, 1/12/2026) : la suppression
// passe par le serveur (action delete-fee-type) au lieu d'effacer le document directement.
vi.mock("./auth", () => ({ getCurrentFirebaseIdToken: vi.fn(async () => "jeton-essai") }));
vi.mock("../config/apiUrl", () => ({ resolveApiUrl: (path: string) => path }));

const fee: FeeType = { id: "fee-a", schoolId: "school-a", schoolYearId: "year-a", name: "Minerval", amount: 100 };
const admin = { id: "admin-a", role: "school_admin", schoolId: "school-a", status: "active" } as AppUser;
const fetchMock = vi.fn();
describe("suppression persistante d'un type de frais", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ feeTypeId: "fee-a", audit: { id: "audit-a" }, idempotent: false }) });
    vi.stubGlobal("fetch", fetchMock);
  });

  it("autorise uniquement l'administrateur actif de la même école", () => {
    expect(canDeleteFeeType(admin, fee)).toBe(true);
    expect(canDeleteFeeType({ ...admin, schoolId: "school-b" }, fee)).toBe(false);
    expect(canDeleteFeeType({ ...admin, status: "inactive" }, fee)).toBe(false);
    expect(canDeleteFeeType({ ...admin, role: "cashier" }, fee)).toBe(false);
  });

  it("supprime réellement le document feeTypes ciblé", async () => {
    await expect(deleteFeeType(admin, fee)).resolves.toEqual({ audit: { id: "audit-a" } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/manage-financial-transaction");
    expect(JSON.parse(init.body)).toMatchObject({ action: "delete-fee-type", schoolYearId: "year-a", feeTypeId: "fee-a" });
  });

  it("n'écrit rien pour une autre école", async () => {
    await expect(deleteFeeType({ ...admin, schoolId: "school-b" }, fee)).rejects.toThrow("non autorisée");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
