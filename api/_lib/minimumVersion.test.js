import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Version minimum pour enregistrer de l'argent : interrupteur ÉTEINT par défaut, essayé ici dans les deux positions.
const { state, run } = vi.hoisted(() => {
  const state = { policy: { enforced: false, minimum: "1.74.4" }, done: [] };
  const run = (name) => async ({ body }) => { state.done.push(body.action); return { fait: name, action: body.action }; };
  return { state, run };
});
vi.mock("./minimumVersionPolicy.js", () => ({ MINIMUM_VERSION_POLICY: state.policy }));
vi.mock("./firebaseAdmin.js", () => ({ initAdmin: () => ({ auth: {}, db: {} }) }));
vi.mock("./activeUser.js", () => ({
  verifyActorIdToken: async () => ({ uid: "cashier-a", role: "cashier", schoolId: "school-a" }),
  requireActiveApiUser: async () => ({ uid: "cashier-a", role: "cashier", schoolId: "school-a" }),
}));
vi.mock("./rateLimit.js", () => ({ API_RATE_LIMITS: { FINANCE_CREATE: {}, FINANCE_MUTATE: {} }, enforceApiRateLimit: async () => undefined, sendRateLimitError: () => false }));
vi.mock("./financialTransactions.js", async (original) => ({ ...await original(), authorizeFinancialCaller: (caller) => caller,
  executeFinancialOperation: run("argent"), listStudentArrears: run("lecture"), listStudentArrearsBatch: run("lecture") }));
vi.mock("./personnelPayroll.js", () => ({ createPersonnelPayment: run("paie"), updatePersonnelPayment: run("paie"), listPayroll: run("lecture") }));
vi.mock("./maintenanceAuth.js", () => ({ verifyMaintenanceCaller: async () => undefined }));
vi.mock("./feeAllocationMaintenance.js", () => ({ runAllocationMaintenance: async () => ({ fait: "maintenance" }), runAllocationNightlyCheck: async () => ({ fait: "contrôle" }) }));

import handler from "../manage-financial-transaction.js";
import { isBelowVersion, MONEY_WRITE_ACTIONS, UPDATE_REQUIRED_MESSAGE } from "./minimumVersion.js";
import { isTechnicalText } from "../../src/utils/userFacingError";

async function call(action, version, headers = {}) {
  const response = { statusCode: 0, body: "", setHeader() {}, end(value) { this.body = value; } };
  await handler({ method: "POST", headers: { authorization: "Bearer essai", ...(version === undefined ? {} : { "x-acadea-version": version }), ...headers },
    body: { action, clientRequestId: "demande-fictive-0001" } }, response);
  return { status: response.statusCode, body: JSON.parse(response.body) };
}
const reads = ["list-arrears", "list-arrears-batch", "list-cash-balance", "list-payroll-cash-balance", "list-payroll-personnel", "list-personnel-payments", "list-own-payroll"];

beforeEach(() => { state.policy.enforced = false; state.done.length = 0; });

describe("interrupteur éteint (réglage livré)", () => {
  it("est bien livré éteint", () => {
    expect(readFileSync(new URL("./minimumVersionPolicy.js", import.meta.url), "utf8")).toMatch(/enforced: false, minimum: "\d+\.\d+\.\d+"/);
  });
  it.each([...MONEY_WRITE_ACTIONS])("%s : même réponse sans numéro, avec un vieux numéro ou un numéro à jour", async (action) => {
    const answers = [await call(action), await call(action, "1.16.8"), await call(action, "1.99.0"), await call(action, "n'importe quoi")];
    for (const answer of answers) expect(answer).toEqual({ status: 200, body: { fait: action.includes("personnel") ? "paie" : "argent", action } });
    expect(state.done).toHaveLength(4);
  });
});

describe("interrupteur allumé", () => {
  beforeEach(() => { state.policy.enforced = true; });

  it.each([...MONEY_WRITE_ACTIONS])("%s : refusé à une copie ancienne ou sans numéro, rien n'est enregistré", async (action) => {
    for (const version of [undefined, "", "inconnue", "1.16.8", "1.56.1", "1.74.3"]) {
      expect(await call(action, version)).toEqual({ status: 425, body: { error: UPDATE_REQUIRED_MESSAGE, code: "update-required" } });
    }
    expect(state.done).toEqual([]);
    for (const version of ["1.74.4", "1.100.0", "2.0.0"]) expect((await call(action, version)).status).toBe(200);
    expect(state.done).toHaveLength(3);
  });

  it.each(reads)("%s : la lecture reste permise à toutes les copies", async (action) => {
    expect(await call(action)).toEqual({ status: 200, body: { fait: "lecture", action } });
  });

  it("les tâches de maintenance programmées ne sont pas touchées", async () => {
    expect((await call("fee-allocation-maintenance", undefined, { "x-acadea-maintenance": "1" })).body).toEqual({ fait: "maintenance" });
    expect((await call("fee-allocation-nightly-check", undefined, { "x-acadea-maintenance": "1" })).body).toEqual({ fait: "contrôle" });
  });
});

describe("rien d'oublié", () => {
  it("toute action d'argent du serveur qui n'est pas une lecture est dans la liste", () => {
    const source = readFileSync(new URL("../manage-financial-transaction.js", import.meta.url), "utf8");
    const listed = [...source.matchAll(/\[("(?:create-personnel-payment|create-payment)"[^\]]+)\]\.includes\(requestedAction\)/g)]
      .flatMap((match) => [...match[1].matchAll(/"([^"]+)"/g)].map((name) => name[1])).filter((name) => !/^(list|search)-/.test(name));
    expect([...new Set(listed)].sort()).toEqual([...MONEY_WRITE_ACTIONS].sort());
  });
  it("compare les numéros, pas les textes", () => {
    expect(isBelowVersion("1.9.0", "1.74.4")).toBe(true);
    expect(isBelowVersion("1.74.10", "1.74.4")).toBe(false);
    expect(isBelowVersion("10.0.0", "9.9.9")).toBe(false);
  });
  it("le texte du refus s'affiche tel quel, même dans une ancienne copie", () => {
    expect(UPDATE_REQUIRED_MESSAGE).toMatch(/^Mettez à jour Acadéa avant d'encaisser/);
    expect(UPDATE_REQUIRED_MESSAGE.length).toBeLessThanOrEqual(220);
    expect(isTechnicalText(UPDATE_REQUIRED_MESSAGE)).toBe(false);
  });
});
