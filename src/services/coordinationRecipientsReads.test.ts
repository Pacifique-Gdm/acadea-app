import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Lot lectures 2, étape 5 : le Message de la Coordination lit le personnel d'abord, les parents seulement si besoin.
type Data = Record<string, unknown>;
const state = vi.hoisted(() => ({ values: new Map<string, Record<string, unknown>>(), read: [] as string[], batches: [] as unknown[] }));

function query(name: string, filters: Array<[string, string, unknown]>, max = Infinity, after = ""): Record<string, unknown> {
  return {
    where: (field: string, operator: string, value: unknown) => query(name, [...filters, [field, operator, value]], max, after),
    limit: (count: number) => query(name, filters, count, after),
    startAfter: (doc: { id: string }) => query(name, filters, max, doc.id),
    get: async () => {
      const docs = [...state.values.keys()]
        .filter((path) => path.startsWith(`${name}/`) && path.split("/").length === 2)
        .filter((path) => filters.every(([field, operator, value]) => operator === "in" ? (value as unknown[]).includes(state.values.get(path)?.[field]) : state.values.get(path)?.[field] === value))
        .map((path) => ({ id: path.slice(name.length + 1), path, exists: true, data: () => state.values.get(path) }))
        .sort((first, second) => first.id.localeCompare(second.id))
        .filter((doc) => !after || doc.id > after)
        .slice(0, max);
      state.read.push(...docs.map((doc) => doc.path));
      return { docs };
    },
  };
}

vi.mock("../../api/_lib/firebaseAdmin.js", () => ({
  initAdmin: () => ({
    auth: {},
    db: {
      collection: (name: string) => query(name, []),
      doc: (path: string) => ({ id: path.split("/").at(-1), path, get: async () => ({ exists: state.values.has(path), id: path.split("/").at(-1), data: () => state.values.get(path) }) }),
      getAll: async (...refs: Array<{ path: string }>) => refs.map((ref) => ({ id: ref.path.split("/").at(-1), exists: state.values.has(ref.path), data: () => state.values.get(ref.path) })),
      batch: () => { const batch = { set: vi.fn(), create: vi.fn(), commit: vi.fn(async () => undefined) }; state.batches.push(batch); return batch; },
    },
  }),
}));
vi.mock("../../api/_lib/rateLimit.js", () => ({ API_RATE_LIMITS: { MESSAGE_RECIPIENTS: {}, SCHOOL_MESSAGE: {} }, enforceApiRateLimit: vi.fn(), sendRateLimitError: () => false }));
vi.mock("../../api/_lib/coordination.js", () => ({
  chunks: (values: string[], size = 30) => Array.from({ length: Math.ceil(values.length / size) }, (_, index) => values.slice(index * size, (index + 1) * size)),
  coordinationHttpError: (statusCode: number, code: string, message: string) => Object.assign(new Error(message), { statusCode, code }),
  requireActiveCoordinationActor: vi.fn(async () => ({ uid: "coord", role: "coordination_admin", coordinationId: "coord-a", profile: { name: "Coordinateur" } })),
  resolveCoordinationSchoolScope: vi.fn(async () => ["school-a", "school-b"]),
}));

// @ts-expect-error The Vercel handler is implemented in JavaScript.
import handler from "../../api/coordination-message-recipients.js";

function seed() {
  state.values = new Map<string, Data>();
  state.read = [];
  state.batches = [];
  for (const schoolId of ["school-a", "school-b"]) {
    state.values.set(`schools/${schoolId}`, { activeSchoolYearId: `year-${schoolId}` });
    state.values.set(`users/${schoolId}-admin`, { name: `Admin ${schoolId}`, role: "school_admin", schoolId, status: "active" });
    state.values.set(`users/${schoolId}-legacy`, { name: `Ancien admin ${schoolId}`, role: "admin", schoolId, status: "active" });
    state.values.set(`users/${schoolId}-cashier`, { name: `Caissier ${schoolId}`, role: "cashier", schoolId, status: "active" });
    state.values.set(`users/${schoolId}-teacher`, { name: `Enseignant ${schoolId}`, role: "teacher", schoolId, status: "active" });
    state.values.set(`users/${schoolId}-advisor`, { name: `Conseiller ${schoolId}`, role: "pedagogical_advisor", schoolId, status: "active" });
    for (let index = 0; index < 40; index += 1) state.values.set(`users/${schoolId}-parent-${String(index).padStart(2, "0")}`, { name: `Parent ${index} ${schoolId}`, role: "parent", schoolId, status: "active" });
  }
}

async function get(query: Record<string, string>) {
  const res = { statusCode: 0, body: {} as { recipients?: Array<{ uid: string; role: string }> }, setHeader: vi.fn(), end(value: string) { this.body = JSON.parse(value); } };
  await handler({ method: "GET", headers: { authorization: "Bearer jeton" }, query }, res);
  return res;
}
const parentsRead = () => state.read.filter((path) => state.values.get(path)?.role === "parent").length;

beforeEach(seed);

describe("lot lectures 2 — Message de la Coordination : parents lus seulement si le groupe est choisi", () => {
  it("le personnel est lu sans aucun compte « parent »", async () => {
    const res = await get({ group: "staff" });
    expect(res.statusCode).toBe(200);
    expect(parentsRead()).toBe(0);
    expect(res.body.recipients?.map((item) => item.role).sort()).toEqual(["cashier", "cashier", "school_admin", "school_admin", "school_admin", "school_admin", "teacher", "teacher"]);
  });

  it("le groupe « Parents » ne lit que les parents", async () => {
    const res = await get({ group: "parents" });
    expect(res.body.recipients).toHaveLength(80);
    expect(res.body.recipients?.every((item) => item.role === "parent")).toBe(true);
    expect(state.read.length).toBe(80);
  });

  it("personnel + parents = exactement la liste complète d'avant (réponse par défaut inchangée)", async () => {
    const all = (await get({})).body.recipients ?? [];
    const staff = (await get({ group: "staff" })).body.recipients ?? [];
    const parents = (await get({ group: "parents" })).body.recipients ?? [];
    const byUid = (items: Array<{ uid: string }>) => [...items].sort((first, second) => first.uid.localeCompare(second.uid));
    expect(byUid([...staff, ...parents])).toEqual(byUid(all));
    expect(all).toHaveLength(88);
  });

  it("l'envoi « Tous les administrateurs » ne lit aucun parent", async () => {
    const res = { statusCode: 0, body: {} as Record<string, unknown>, setHeader: vi.fn(), end(value: string) { this.body = JSON.parse(value); } };
    await handler({ method: "POST", headers: { authorization: "Bearer jeton", "x-idempotency-key": "cle-1" }, body: { audience: { role: "school_admin" }, subject: "Objet", body: "Texte" } }, res);
    expect(res.statusCode).toBe(200);
    expect(res.body.recipientCount).toBe(4);
    expect(parentsRead()).toBe(0);
  });

  it("l'écran charge le personnel, puis les parents seulement quand le groupe « Parents » est choisi", () => {
    const screen = readFileSync(new URL("../modules/coordination/CoordinationMessage.tsx", import.meta.url), "utf8");
    expect(screen).toContain('loadCoordinationRecipients(schoolId, "staff")');
    expect(screen).toContain('const wantsParents = selectedRole === "parent";');
    expect(screen).toContain('if (!wantsParents || loadedParentsKey === parentsKey) return undefined;');
    expect(screen).toContain('loadCoordinationRecipients(schoolId, "parents")');
  });
});
