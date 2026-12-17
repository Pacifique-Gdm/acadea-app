// Lot A (17/12/2026) : « Parents actifs » de la Coordination calculés par le serveur (api/manage-coordination.js,
// action « active-parent-counts »), avec la même règle que l'Accueil. La réponse ne contient que des nombres.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { activeParentCount } from "../utils/dashboardPopulationStats";
import { EXPECTED_ACTIVE_PARENTS, parentsCases } from "../utils/parentsActifsCas";

const mocks = vi.hoisted(() => ({
  auth: {},
  db: { doc: vi.fn(), collection: vi.fn() },
  actor: { uid: "coord-user", role: "coordination_admin", coordinationId: "coord-a" } as Record<string, unknown>,
  refuse: false,
  scope: ["ecole-a"],
}));

vi.mock("../../api/_lib/firebaseAdmin.js", () => ({ initAdmin: () => ({ auth: mocks.auth, db: mocks.db }), firebaseAdminPublicError: () => ({ code: "internal", message: "Service indisponible." }) }));
vi.mock("../../api/_lib/rateLimit.js", () => ({ API_RATE_LIMITS: {}, enforceApiRateLimit: vi.fn(), sendRateLimitError: () => false }));
vi.mock("../../api/_lib/coordination.js", () => {
  const coordinationHttpError = (statusCode: number, code: string, message: string) => Object.assign(new Error(message), { statusCode, code });
  return {
    coordinationHttpError,
    requireActiveCoordinator: vi.fn(),
    requireActiveCoordinationActor: vi.fn(async () => {
      if (mocks.refuse) throw coordinationHttpError(403, "permission-denied", "Action réservée à la Coordination.");
      return mocks.actor;
    }),
    resolveCoordinationSchoolScope: vi.fn(async () => mocks.scope),
  };
});

import handler from "../../api/manage-coordination.js";

type Row = { id: string } & Record<string, unknown>;
const tables: Record<string, Row[]> = { students: [], parents: [] };
const schools: Record<string, Record<string, unknown>> = {};

function query(name: string, filters: [string, unknown][] = []) {
  return {
    where: (field: string, _op: string, value: unknown) => query(name, [...filters, [field, value]]),
    select: () => query(name, filters),
    get: async () => ({ docs: tables[name].filter((row) => filters.every(([field, value]) => row[field] === value)).map(({ id, ...data }) => ({ id, data: () => data })) }),
  };
}
function response() { return { statusCode: 0, body: {} as Record<string, unknown>, setHeader: vi.fn(), end(value: string) { this.body = JSON.parse(value) as Record<string, unknown>; } }; }
function request(body: Record<string, unknown> = {}) { return { method: "POST", headers: { authorization: "Bearer jeton-essai" }, body: { action: "active-parent-counts", ...body } }; }

/** Toutes les valeurs de la réponse, en profondeur : aucune ne doit être un texte (sauf l'identifiant d'année). */
function leaves(value: unknown, path = ""): [string, unknown][] {
  if (value && typeof value === "object") return Object.entries(value).flatMap(([key, item]) => leaves(item, `${path}.${key}`));
  return [[path, value]];
}

describe("Coordination : nombre de parents actifs calculé par le serveur", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.refuse = false;
    mocks.scope = ["ecole-a"];
    tables.students = parentsCases.students.map((student) => ({ ...student } as unknown as Row));
    tables.parents = parentsCases.parents.map((parent) => ({ ...parent } as unknown as Row));
    schools["schools/ecole-a"] = { activeSchoolYearId: "annee-a" };
    mocks.db.doc.mockImplementation((path: string) => ({ get: vi.fn(async () => ({ exists: Boolean(schools[path]), data: () => schools[path] })) }));
    mocks.db.collection.mockImplementation((name: string) => query(name));
  });

  it("même nombre que l'Accueil et la fenêtre Parents / Tuteurs, avec les mêmes données", async () => {
    const res = response();
    await handler(request(), res);
    expect(res.statusCode).toBe(200);
    const counts = (res.body.counts as Record<string, Record<string, unknown>>)["ecole-a"];
    expect(counts.all).toBe(EXPECTED_ACTIVE_PARENTS);
    expect(counts.all).toBe(activeParentCount(parentsCases.parents, parentsCases.students));
    // Tous les élèves du jeu sont en « 1ère Primaire ».
    expect(counts.Primaire).toBe(EXPECTED_ACTIVE_PARENTS);
    expect(counts.Secondaire).toBe(0);
  });

  it("ne renvoie que des nombres : jamais un nom, un téléphone ou un e-mail", async () => {
    tables.parents = tables.parents.map((parent) => ({ ...parent, fullName: "Nom Secret", phone: "+243999", email: "secret@exemple.invalid" }));
    const res = response();
    await handler(request(), res);
    const text = JSON.stringify(res.body);
    expect(text).not.toContain("Nom Secret");
    expect(text).not.toContain("+243999");
    expect(text).not.toContain("secret@");
    for (const [path, value] of leaves(res.body.counts)) {
      if (path.endsWith(".schoolYearId")) expect(value).toBe("annee-a");
      else expect(typeof value, path).toBe("number");
    }
  });

  it("refuse un autre rôle que la Coordination", async () => {
    mocks.refuse = true;
    const res = response();
    await handler(request(), res);
    expect(res.statusCode).toBe(403);
    expect(res.body).not.toHaveProperty("counts");
    expect(mocks.db.collection).not.toHaveBeenCalled();
  });

  it("refuse une école hors de la coordination", async () => {
    const res = response();
    await handler(request({ schoolIds: ["ecole-a", "ecole-b"] }), res);
    expect(res.statusCode).toBe(403);
    expect(res.body).not.toHaveProperty("counts");
    expect(mocks.db.collection).not.toHaveBeenCalled();
  });
});
