import { beforeEach, describe, expect, it, vi } from "vitest";

// Correction A (16/12/2026) : la limite de la lecture des arriérés par paquets RESTE à 15 par minute.
// Mesure sur le site d'essai (195 élèves) : l'ancien écran envoyait 24 demandes en 32 s (9 refusées) ;
// le nouveau en envoie au plus 11 par minute, sans refus. La plus grande école réelle (589 élèves) = 12 paquets.
// Le compteur ci-dessous reprend la règle du vrai limiteur : une fenêtre d'une minute par compte, école et action.
const { state } = vi.hoisted(() => ({ state: { counts: new Map(), done: [] } }));
vi.mock("./firebaseAdmin.js", () => ({ initAdmin: () => ({ auth: {}, db: {} }) }));
vi.mock("./activeUser.js", () => ({
  verifyActorIdToken: async () => ({ uid: "admin-a", role: "school_admin", schoolId: "school-a" }),
  requireActiveApiUser: async () => ({ uid: "admin-a", role: "school_admin", schoolId: "school-a" }),
}));
vi.mock("./rateLimit.js", async (original) => {
  const real = await original();
  return { ...real, enforceApiRateLimit: async ({ actorId, schoolId, action, limit }) => {
    const key = `${actorId}|${schoolId}|${action}`;
    const count = state.counts.get(key) ?? 0;
    if (count >= limit) throw new real.HttpRateLimitError(60);
    state.counts.set(key, count + 1);
  } };
});
vi.mock("./financialTransactions.js", async (original) => ({ ...await original(), authorizeFinancialCaller: (caller) => caller,
  listStudentArrearsBatch: async ({ body }) => { state.done.push(body.action); return { totals: {} }; },
  listStudentArrears: async ({ body }) => { state.done.push(body.action); return { debts: [], settled: [] }; } }));
vi.mock("./maintenanceAuth.js", () => ({ verifyMaintenanceCaller: async () => undefined }));

import handler from "../manage-financial-transaction.js";

async function call(action) {
  const response = { statusCode: 0, body: "", headers: {}, setHeader(name, value) { this.headers[name] = value; }, end(value) { this.body = value; } };
  await handler({ method: "POST", headers: { authorization: "Bearer essai" }, body: { action, schoolYearId: "annee", studentIds: ["e1"] } }, response);
  return { status: response.statusCode, body: JSON.parse(response.body), retryAfter: response.headers["Retry-After"] };
}

beforeEach(() => { state.counts.clear(); state.done.length = 0; });

describe("lecture des arriérés par paquets (filtre « Arriérés » du Contrôle)", () => {
  it("garde 15 paquets par minute : la plus grande école réelle (589 élèves, 12 paquets) passe en entier", async () => {
    const answers = [];
    for (let i = 0; i < 12; i += 1) answers.push((await call("list-arrears-batch")).status);
    expect(answers).toEqual(Array(12).fill(200));
  });

  it("le 16e paquet de la minute est refusé avec le délai d'attente (60 s), que l'écran respecte", async () => {
    for (let i = 0; i < 15; i += 1) expect((await call("list-arrears-batch")).status).toBe(200);
    const refused = await call("list-arrears-batch");
    expect(refused).toMatchObject({ status: 429, retryAfter: "60", body: { code: "resource-exhausted", retryAfter: 60 } });
    expect(state.done).toHaveLength(15);
  });

  it("compteur séparé par action : la fiche d'un élève (« list-arrears ») n'est pas privée par le filtre", async () => {
    for (let i = 0; i < 15; i += 1) await call("list-arrears-batch");
    expect((await call("list-arrears")).status).toBe(200);
    expect([...state.counts.keys()].sort()).toEqual(["admin-a|school-a|finance.list-arrears", "admin-a|school-a|finance.list-arrears-batch"]);
  });
});
