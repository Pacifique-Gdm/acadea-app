import { describe, expect, it } from "vitest";
import { recordOwnPasswordChange } from "./userAccountAdmin.js";

// 13/12/2026 : changer son propre mot de passe n'est jamais bloqué par la section, quel que soit le rôle.
function fakeDb(users: Record<string, Record<string, unknown>>) {
  const writes: Record<string, unknown>[] = [];
  let counter = 0;
  const ref = (path: string) => ({
    path, id: path.split("/").pop(),
    get: async () => ({ exists: path in users || path.startsWith("schools/"), data: () => users[path] ?? { activeSchoolYearId: "y" } }),
    create: async (data: Record<string, unknown>) => { writes.push(data); },
  });
  const db = {
    doc: ref,
    collection: (name: string) => ({
      doc: (id?: string) => ref(`${name}/${id ?? `auto-${++counter}`}`),
      where: () => ({ limit: () => ({ get: async () => ({ empty: true, docs: [] }) }), get: async () => ({ empty: true, docs: [] }) }),
    }),
  };
  return { db, writes };
}

describe("changement de son propre mot de passe sans section", () => {
  const now = Date.parse("2026-12-13T12:00:00Z");
  const auth = { getUser: async () => ({ tokensValidAfterTime: new Date(now - 60_000).toUTCString() }) };
  for (const role of ["cashier", "teacher", "secretary", "study_director"]) {
    it(`${role} sans section : la trace est écrite`, async () => {
      const { db, writes } = fakeDb({ [`users/${role}-1`]: { schoolId: "school-a", role, name: "Compte essai", status: "active" } });
      await expect(recordOwnPasswordChange({ auth, db, caller: { uid: `${role}-1`, role, schoolId: "school-a" }, nowMs: now })).resolves.toEqual({ recorded: true });
      expect(writes[0]).toMatchObject({ resourceId: `${role}-1`, metadata: { byOwner: true, changes: "mot de passe" } });
    });
  }
});
