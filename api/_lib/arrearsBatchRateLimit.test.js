import { beforeEach, describe, expect, it, vi } from "vitest";

// Correction A (16/12/2026) : le filtre « Arriérés ≥ / < » du Contrôle lit les arriérés par paquets de 50 élèves.
// Cause de la boucle « Les arriérés n'ont pas pu être chargés » : 15 demandes par minute seulement pour cette
// lecture ; au-delà (plus de 750 élèves, ou un deuxième calcul dans la minute) le serveur refusait (429).
// Le compteur ci-dessous reprend la règle du vrai limiteur (une fenêtre d'une minute par personne et par action).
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
import { API_RATE_LIMITS } from "./rateLimit.js";

async function call(action) {
  const response = { statusCode: 0, body: "", headers: {}, setHeader(name, value) { this.headers[name] = value; }, end(value) { this.body = value; } };
  await handler({ method: "POST", headers: { authorization: "Bearer essai" }, body: { action, schoolYearId: "annee", studentIds: ["e1"] } }, response);
  return { status: response.statusCode, body: JSON.parse(response.body), retryAfter: response.headers["Retry-After"] };
}

beforeEach(() => { state.counts.clear(); state.done.length = 0; });

describe("lecture des arriérés par paquets (filtre « Arriérés » du Contrôle)", () => {
  it("accepte 60 paquets par minute (3 000 élèves) : une école de 800 élèves (16 paquets) passe en entier", async () => {
    expect(API_RATE_LIMITS.FINANCE_CREATE.limit).toBe(60);
    const answers = [];
    for (let i = 0; i < 16; i += 1) answers.push((await call("list-arrears-batch")).status);
    expect(answers).toEqual(Array(16).fill(200));
    expect(state.done).toHaveLength(16);
  });

  it("garde une limite : la 61e demande de la minute est refusée avec le délai d'attente", async () => {
    for (let i = 0; i < 60; i += 1) expect((await call("list-arrears-batch")).status).toBe(200);
    const refused = await call("list-arrears-batch");
    expect(refused).toMatchObject({ status: 429, retryAfter: "60", body: { code: "resource-exhausted", retryAfter: 60 } });
    expect(state.done).toHaveLength(60);
  });

  it("avant la correction, la même règle à 15 par minute refusait le 16e paquet (preuve de la cause)", async () => {
    // « list-arrears » (fiche d'un seul élève) garde 15 par minute : on y voit l'ancien comportement du filtre.
    const answers = [];
    for (let i = 0; i < 16; i += 1) answers.push((await call("list-arrears")).status);
    expect(answers.slice(0, 15)).toEqual(Array(15).fill(200));
    expect(answers[15]).toBe(429);
  });
});
