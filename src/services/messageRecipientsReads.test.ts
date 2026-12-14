import { describe, expect, it } from "vitest";
// @ts-expect-error The Vercel helper is intentionally implemented in JavaScript.
import { allowedRecipientRoles, listAllowedMessageRecipients, normalizedMessagingRole } from "../../api/_lib/messageRecipients.js";

// Lot lectures 2, étape 5 : l'ouverture de Messages ne lit plus tous les comptes de l'école, parents compris.
type Data = Record<string, unknown>;

/** Faux Firestore qui compte chaque document lu (plusieurs `where`, opérateur `in`). */
function countingDb(values: Map<string, Data>) {
  const read: string[] = [];
  const snap = (path: string) => ({ path, id: path.split("/").at(-1) ?? "", exists: values.has(path), data: () => values.get(path) });
  const query = (name: string, filters: Array<[string, string, unknown]>) => ({
    where: (field: string, operator: string, value: unknown) => query(name, [...filters, [field, operator, value]]),
    get: async () => {
      const docs = [...values.keys()]
        .filter((path) => path.startsWith(`${name}/`) && path.split("/").length === 2)
        .filter((path) => filters.every(([field, operator, value]) => operator === "in" ? (value as unknown[]).includes(values.get(path)?.[field]) : values.get(path)?.[field] === value))
        .map(snap);
      read.push(...docs.map((doc) => doc.path));
      return { docs };
    },
  });
  return {
    read,
    parentAccountsRead: () => read.filter((path) => path.startsWith("users/") && values.get(path)?.role === "parent").length,
    db: {
      doc: (path: string) => ({ path, get: async () => { read.push(path); return snap(path); } }),
      getAll: async (...refs: Array<{ path: string }>) => refs.map((ref) => { read.push(ref.path); return snap(ref.path); }),
      collection: (name: string) => query(name, []),
    },
  };
}

const school = "school-a", year = "year-1";
function seeded() {
  const values = new Map<string, Data>();
  values.set(`schools/${school}`, { status: "active", activeSchoolYearId: year });
  values.set(`schoolYears/${year}`, { schoolId: school, status: "active" });
  const users: Record<string, Data> = {
    admin: { name: "Admin", role: "school_admin" },
    legacyAdmin: { name: "Ancien admin", role: "admin" },
    cashier: { name: "Caissier", role: "cashier" },
    secretary: { name: "Secrétaire", role: "secretary" },
    discipline: { name: "Discipline", role: "discipline_director", sectionIds: ["Maternelle", "Primaire", "CTEB", "Secondaire"] },
    study: { name: "Études", role: "study_director", sectionIds: ["Maternelle", "Primaire", "CTEB", "Secondaire"] },
    teacher: { name: "Enseignant", role: "teacher", sectionIds: ["Maternelle", "Primaire", "CTEB", "Secondaire"] },
    pedagogical: { name: "Conseiller pédagogique", role: "pedagogical_advisor", sectionIds: ["Maternelle", "Primaire", "CTEB", "Secondaire"] },
    orientation: { name: "Conseiller d'orientation", role: "orientation_advisor", sectionIds: ["Maternelle", "Primaire", "CTEB", "Secondaire"] },
    parent1: { name: "Parent Un", role: "parent", parentId: "p1" },
    parent2: { name: "Parent Deux", role: "parent", parentId: "p2" },
    parent3: { name: "Parent Trois", role: "parent", parentId: "p3" },
    parentInactive: { name: "Parent inactif", role: "parent", parentId: "p4", status: "inactive" },
    cashierInactive: { name: "Caissier inactif", role: "cashier", active: false },
  };
  for (const [id, data] of Object.entries(users)) values.set(`users/${id}`, { schoolId: school, status: "active", ...data });
  values.set("users/otherSchool", { name: "Autre école", role: "parent", schoolId: "school-b", status: "active" });
  values.set("users/otherAdmin", { name: "Autre admin", role: "school_admin", schoolId: "school-b", status: "active" });
  return values;
}

/** Liste attendue : la même règle qu'avant le lot (tous les comptes de l'école, filtrés). */
function previousList(values: Map<string, Data>, uid: string, role: string, withParents: boolean) {
  const allowed = allowedRecipientRoles(role) as Set<string>;
  return [...values].filter(([path, data]) => path.startsWith("users/") && data.schoolId === school && path !== `users/${uid}`
      && data.active !== false && data.status !== "inactive" && allowed.has(normalizedMessagingRole(data.role))
      && (withParents || data.role !== "parent"))
    .map(([path, data]) => ({ uid: path.slice(6), name: String(data.name), role: normalizedMessagingRole(data.role) }))
    .sort((first, second) => first.name.localeCompare(second.name, "fr"));
}

const caller = (values: Map<string, Data>, uid: string) => ({ uid, role: normalizedMessagingRole(values.get(`users/${uid}`)?.role), schoolId: school, profile: values.get(`users/${uid}`) });

describe("lot lectures 2 — Messages : seuls les comptes utiles sont lus", () => {
  it.each(["admin", "teacher", "pedagogical", "orientation"])("%s ne lit aucun compte « parent » (il n'en a pas besoin)", async (uid) => {
    const values = seeded();
    const { db, parentAccountsRead } = countingDb(values);
    const recipients = await listAllowedMessageRecipients(db, caller(values, uid), year);
    expect(parentAccountsRead()).toBe(0);
    expect(recipients).toEqual(previousList(values, uid, caller(values, uid).role, false));
  });

  it("un Parent ne lit aucun compte « parent » et reçoit les mêmes personnels qu'avant", async () => {
    const values = seeded();
    values.set("users/parent-caller", { name: "Parent appelant", role: "parent", parentId: "p9", schoolId: school, status: "active" });
    const { db, parentAccountsRead } = countingDb(values);
    const recipients = await listAllowedMessageRecipients(db, { uid: "parent-caller", role: "parent", schoolId: school }, "");
    expect(parentAccountsRead()).toBe(0);
    expect(recipients).toEqual(previousList(values, "parent-caller", "parent", false));
  });

  it.each(["secretary", "cashier", "discipline", "study"])("%s reçoit exactement la même liste qu'avant, parents compris", async (uid) => {
    const values = seeded();
    const { db } = countingDb(values);
    const recipients = await listAllowedMessageRecipients(db, caller(values, uid), year);
    const expected = previousList(values, uid, caller(values, uid).role, true);
    expect(recipients).toEqual(expected);
    expect(expected.filter((item) => item.role === "parent").map((item) => item.uid).sort()).toEqual(["parent1", "parent2", "parent3"]);
  });

  it("le compte d'Administrateur à l'ancien nom (« admin ») reste proposé", async () => {
    const values = seeded();
    const { db } = countingDb(values);
    const recipients = await listAllowedMessageRecipients(db, caller(values, "secretary"), year);
    expect(recipients).toContainEqual({ uid: "legacyAdmin", name: "Ancien admin", role: "school_admin" });
  });

  it("un Administrateur lit beaucoup moins de comptes qu'avant (personnel seulement)", async () => {
    const values = seeded();
    for (let index = 0; index < 200; index += 1) values.set(`users/parent-${index}`, { name: `Parent ${index}`, role: "parent", parentId: `px${index}`, schoolId: school, status: "active" });
    const { db, read } = countingDb(values);
    await listAllowedMessageRecipients(db, caller(values, "admin"), year);
    const usersRead = read.filter((path) => path.startsWith("users/")).length;
    expect(usersRead).toBeLessThan(15); // avant : plus de 215 comptes lus
  });
});
