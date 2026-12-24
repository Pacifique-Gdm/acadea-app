import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { matriculeMatches, terminalNumber } from "../utils/terminalNumber";
import { personnelMatricule, personnelMatriculeMap } from "../services/personnel";
import { personnelMatchesSearch } from "../modules/menu/PersonnelDrawerContent";

// 19/12/2026 (demande de Pacifique) : tout nouveau compte du personnel reçoit son matricule PER-NNNNNN à la
// création (compteur de l'école, une seule transaction), et le « Numéro pour le terminal » = matricule sans tirets.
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
const account = (role: string, extra: Record<string, unknown> = {}) => ({ role, gender: "M", schoolId: "school-1", schoolYearId: "year-1", name: "Naomie KAPINGA NTUMBA",
  email: `${role}-${Math.random()}@example.invalid`, password: "0991234567", phone: "0991234567", sectionIds: ["Maternelle"], ...extra });
const snapshotOf = (path: string) => { const data = store.get(path); return { exists: Boolean(data), data: () => data }; };
const counterPath = "schools/school-1/counters/personnelMatricules";

describe("matricule du personnel donné à la création", () => {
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

  it.each(["teacher", "cashier", "secretary", "study_director", "discipline_director", "pedagogical_advisor", "orientation_advisor", "school_admin"])("%s : matricule attribué, compteur avancé, gardé sur le compte et la fiche", async (role) => {
    const res = response();
    await provisionSchoolAccount(request(account(role, role === "study_director" ? { studyFunction: "nursery_director" } : {})), res);
    expect(res.statusCode).toBe(200);
    expect(store.get(counterPath)).toMatchObject({ lastNumber: 133 });
    expect(store.get("personnelProfiles/created-1")).toMatchObject({ id: "created-1", personnelId: "created-1", schoolId: "school-1", matricule: "PER-000133" });
    expect(store.get("users/created-1")).toMatchObject({ role, matricule: "PER-000133" });
    expect((res.body?.user as Record<string, unknown>).matricule).toBe("PER-000133");
  });

  it("plusieurs créations en même temps : jamais deux fois le même numéro", async () => {
    await Promise.all(["teacher", "cashier", "secretary", "teacher", "teacher"].map((role) => provisionSchoolAccount(request(account(role)), response())));
    const matricules = [...store.entries()].filter(([path]) => path.startsWith("personnelProfiles/")).map(([, data]) => data.matricule);
    expect(matricules).toHaveLength(5);
    expect(new Set(matricules).size).toBe(5);
    expect([...matricules].sort()).toEqual(["PER-000133", "PER-000134", "PER-000135", "PER-000136", "PER-000137"]);
    expect(store.get(counterPath)).toMatchObject({ lastNumber: 137 });
  });

  it("école sans compteur : le premier compte reçoit PER-000001", async () => {
    store.delete(counterPath);
    const res = response();
    await provisionSchoolAccount(request(account("teacher")), res);
    expect(res.statusCode).toBe(200);
    expect(store.get("users/created-1")).toMatchObject({ matricule: "PER-000001" });
  });

  it("un parent ne reçoit jamais de matricule du personnel et le compteur ne bouge pas", async () => {
    const res = response();
    await provisionSchoolAccount(request(account("parent", { sectionIds: [] })), res);
    expect(res.statusCode).toBe(200);
    expect(store.get(counterPath)).toEqual({ lastNumber: 132 });
    expect([...store.keys()].some((path) => path.startsWith("personnelProfiles/"))).toBe(false);
    expect(JSON.stringify(res.body)).not.toContain("PER-");
  });

  it("élève, Coordination et Super admin : aucun matricule du personnel dans leurs fichiers de création", () => {
    for (const file of ["api/manage-coordination.js", "api/_lib/coordinationAdministrators.js", "api/manage-school.js"]) {
      const source = readFileSync(file, "utf8");
      expect(source, file).not.toContain("personnelMatricules");
      expect(source, file).not.toContain("allocatePersonnelMatricule");
    }
    const server = readFileSync("api/provision-school-account.js", "utf8");
    const staffBlock = server.slice(server.indexOf('if (role === "school_admin" || role === "cashier"'), server.indexOf("const status = body.status === \"inactive\""));
    expect(staffBlock).toContain("allocatePersonnelMatricule");
    const parentBlock = server.slice(server.indexOf("const status = body.status === \"inactive\""), server.indexOf("} catch (error) {", server.indexOf("const status = body.status === \"inactive\"")));
    expect(parentBlock).not.toContain("matricule");
  });

  it("si l'écriture du compte échoue, la fiche est effacée et le numéro n'est jamais redonné", async () => {
    mocks.db.batch.mockImplementationOnce(() => ({ create: vi.fn(), set: vi.fn(), update: vi.fn(), delete: vi.fn(), commit: vi.fn().mockRejectedValue(new Error("panne")) }));
    await provisionSchoolAccount(request(account("teacher")), response());
    expect(store.has("personnelProfiles/created-1")).toBe(false);
    expect(store.get(counterPath)).toMatchObject({ lastNumber: 133 });
    const res = response();
    await provisionSchoolAccount(request(account("teacher")), res);
    expect(store.get("users/created-2")).toMatchObject({ matricule: "PER-000134" });
  });
});

describe("numéro pour le terminal et recherche", () => {
  it("numéro pour le terminal = matricule sans tirets", () => {
    expect(terminalNumber("PER-000006")).toBe("PER000006");
    expect(terminalNumber("ACD-27-0162")).toBe("ACD270162");
    expect(terminalNumber(" per-000006 ")).toBe("PER000006");
    expect(terminalNumber(undefined)).toBe("");
  });

  it("la recherche retrouve le matricule avec ou sans tirets", () => {
    expect(matriculeMatches("PER-000006", "PER-000006")).toBe(true);
    expect(matriculeMatches("PER000006", "PER-000006")).toBe(true);
    expect(matriculeMatches("per000006", "PER-000006")).toBe(true);
    expect(matriculeMatches("000006", "PER-000006")).toBe(true);
    expect(matriculeMatches("PER000007", "PER-000006")).toBe(false);
    expect(matriculeMatches("", "PER-000006")).toBe(false);
    const teacher = { name: "KAPINGA Naomie", phone: "0991234567", email: "naomie@example.invalid", matricule: "PER-000006" };
    expect(personnelMatchesSearch(teacher, "PER000006")).toBe(true);
    expect(personnelMatchesSearch(teacher, "PER-000006")).toBe(true);
    expect(personnelMatchesSearch(teacher, "kapinga")).toBe(true);
    expect(personnelMatchesSearch(teacher, "PER000099")).toBe(false);
    expect(personnelMatchesSearch(teacher, "")).toBe(true);
  });

  it("matricule pris sur le compte ou sur la fiche (comptes déjà numérotés)", () => {
    const map = personnelMatriculeMap([{ id: "u1", personnelId: "u1", matricule: "PER-000001" }, { id: "u2" }]);
    expect(map).toEqual({ u1: "PER-000001" });
    expect(personnelMatricule({ id: "u1" }, map)).toBe("PER-000001");
    expect(personnelMatricule({ id: "u3", matricule: "PER-000003" }, map)).toBe("PER-000003");
    expect(personnelMatricule({ id: "u4" }, map)).toBe("");
  });

  it("affichage : liste, fiche, PDF du personnel et fiche/liste élève montrent le numéro pour le terminal", () => {
    expect(readFileSync("src/modules/menu/PersonnelDrawerContent.tsx", "utf8")).toContain("<TerminalNumberLine matricule={item.matricule} />");
    expect(readFileSync("src/components/personnel/TerminalNumberLine.tsx", "utf8")).toContain("Numéro pour le terminal :");
    expect(readFileSync("src/components/personnel/PersonnelProfileReadOnly.tsx", "utf8")).toContain('["Numéro pour le terminal", terminalNumber(matricule)]');
    const pdf = readFileSync("src/utils/personnelPdf.ts", "utf8");
    expect(pdf).toContain('{ header: "Matricule", render: (item) => item.matricule || "-" }');
    expect(pdf).toContain('label: "Numéro pour le terminal"');
    expect(readFileSync("src/components/students/StudentDetailPage.tsx", "utf8")).toContain("Numéro pour le terminal : ");
    expect(readFileSync("src/modules/students/StudentsModule.tsx", "utf8")).toContain("N° terminal : {terminalNumber(student.matricule)}");
  });
});
