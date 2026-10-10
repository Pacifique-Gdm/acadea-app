import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createPersonnelPayment, listPayroll } from "./personnelPayroll.js";
import { PAYROLL_WRITES_SUSPENDED } from "./payrollRollbackMode.js";

const caller = { uid: "cashier-a", role: "cashier", schoolId: "school-a" };
const body = {
  action: "create-personnel-payment", schoolYearId: "year-a", beneficiaryId: "worker-a",
  kind: "advance", paidAt: "2026-10-09", amount: 100, recoveries: [], deduction: 0,
  deductionReason: "", cnss: 0, tax: 0, description: "", clientRequestId: "rollback-request-0001",
};
const hash = createHash("sha256").update(`${caller.uid}:${caller.schoolId}:personnel:${body.clientRequestId}`).digest("hex");
const fingerprint = createHash("sha256").update(JSON.stringify(body)).digest("hex");

function fakeDb(prior?: Record<string, unknown>) {
  const values = new Map<string, Record<string, unknown>>([
    ["schools/school-a", { status: "active" }],
    ["schoolYears/year-a", { schoolId: "school-a", status: "active" }],
    ["users/cashier-a", { role: "cashier", schoolId: "school-a" }],
    ["personnelProfiles/worker-a", { kind: "service", schoolId: "school-a", name: "Employé A" }],
    ["personnelPayments/existing-a", { schoolId: "school-a", beneficiaryId: "worker-a", kind: "salary", paidAt: "2026-09-30" }],
    ["expenses/existing-a", { schoolId: "school-a", personnelPaymentId: "existing-a", amount: 100 }],
    ["auditLogs/existing-a", { schoolId: "school-a", resourceId: "existing-a" }],
  ]);
  if (prior) values.set(`personnelPaymentIdempotency/${hash}`, prior);
  let writes = 0;
  const snapshot = (path: string) => ({ exists: values.has(path), data: () => values.get(path) });
  const db = {
    doc: (path: string) => ({ path, id: path.split("/").at(-1), get: async () => snapshot(path) }),
    collection: (name: string) => ({ where: (field: string, _operator: string, value: unknown) => ({
      get: async () => ({ docs: [...values].filter(([path, data]) => path.startsWith(`${name}/`) && data[field] === value)
        .map(([path, data]) => ({ id: path.split("/").at(-1), data: () => data })) }),
    }) }),
    runTransaction: async (operation: (tx: { get: (ref: { path: string }) => Promise<ReturnType<typeof snapshot>>; create: () => void; update: () => void }) => Promise<unknown>) => operation({
      get: async (ref) => snapshot(ref.path),
      create: () => { writes += 1; },
      update: () => { writes += 1; },
    }),
  };
  return { db, values, get writes() { return writes; } };
}

describe("artefact local de rollback de la paie", () => {
  it("suspend les trois nouvelles écritures sans toucher aux dépenses, audits ou historiques", async () => {
    expect(PAYROLL_WRITES_SUSPENDED).toBe(true);
    const state = fakeDb();
    const before = [...state.values];
    for (const kind of ["advance", "bonus", "salary"]) {
      await expect(createPersonnelPayment({ db: state.db, caller, body: {
        ...body, kind, ...(kind === "advance" ? {} : { periodMonth: 9, periodYear: 2026 }),
      } })).rejects.toMatchObject({ status: 409, code: "failed-precondition" });
    }
    expect(state.writes).toBe(0);
    expect([...state.values]).toEqual(before);
    const history = await listPayroll({ db: state.db, caller, body: { action: "list-personnel-payments", beneficiaryId: "worker-a" } });
    expect(history.payments).toHaveLength(1);
  });

  it("préserve la réponse idempotente antérieure et refuse une réutilisation différente", async () => {
    const state = fakeDb({ fingerprint, result: { payment: { id: "existing-a" } } });
    await expect(createPersonnelPayment({ db: state.db, caller, body })).resolves.toEqual({ payment: { id: "existing-a" }, idempotent: true });
    await expect(createPersonnelPayment({ db: state.db, caller, body: { ...body, amount: 101 } })).rejects.toMatchObject({ status: 409, code: "conflict" });
    expect(state.writes).toBe(0);
  });

  it("conserve la frontière des rôles et des établissements", async () => {
    const state = fakeDb();
    await expect(createPersonnelPayment({ db: state.db, caller: { ...caller, role: "parent" }, body })).rejects.toMatchObject({ status: 403 });
    await expect(listPayroll({ db: state.db, caller: { ...caller, schoolId: "school-b" }, body: { action: "list-personnel-payments", beneficiaryId: "worker-a" } })).rejects.toMatchObject({ status: 404 });
    expect(state.writes).toBe(0);
  });
});
