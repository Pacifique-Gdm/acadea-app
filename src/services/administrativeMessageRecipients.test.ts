import { describe, expect, it, vi } from "vitest";
// @ts-expect-error The Vercel helper is intentionally implemented in JavaScript.
import { allowedRecipientRoles, listAllowedMessageRecipients, messagingSenderIdentity } from "../../api/_lib/messageRecipients.js";
// @ts-expect-error The Vercel endpoint is intentionally implemented in JavaScript.
import { resolveRecipients } from "../../api/send-school-message.js";

const profiles = {
  admin: { name: "Admin A", role: "school_admin", schoolId: "school-a", status: "active" },
  cashier: { name: "Caissier A", role: "cashier", schoolId: "school-a", status: "active" },
  secretary1: { name: "Secretaire A1", role: "secretary", schoolId: "school-a", status: "active" },
  secretary2: { name: "Secretaire A2", role: "secretary", schoolId: "school-a", status: "active" },
  discipline: { name: "Discipline A", role: "discipline_director", schoolId: "school-a", status: "active" },
  study: { name: "Études A", role: "study_director", schoolId: "school-a", status: "active" },
  inactive: { name: "Inactif", role: "secretary", schoolId: "school-a", status: "inactive" },
  external: { name: "Admin B", role: "school_admin", schoolId: "school-b", status: "active" },
};

function database() {
  return {
    doc: (path: string) => ({
      id: path.split("/").pop() ?? "",
      get: vi.fn(async () => ({ exists: false, data: () => undefined })),
    }),
    getAll: vi.fn(async (...references: Array<{ id: string }>) => references.map((reference) => ({
      id: reference.id,
      exists: Boolean(profiles[reference.id as keyof typeof profiles]),
      data: () => profiles[reference.id as keyof typeof profiles],
    }))),
    // Lot lectures 2 : accepte plusieurs `where` à la suite et l'opérateur `in` (comme `memoryDb` de prefectMessages.test.js).
    collection: vi.fn(() => {
      const query = (filters: Array<[string, string, unknown]>) => ({
        where: vi.fn((field: string, operator: string, value: unknown) => query([...filters, [field, operator, value]])),
        get: vi.fn(async () => ({
          docs: Object.entries(profiles)
            .filter(([, profile]) => filters.every(([field, operator, value]) => operator === "in" ? (value as unknown[]).includes((profile as Record<string, unknown>)[field]) : (profile as Record<string, unknown>)[field] === value))
            .map(([id, profile]) => ({ id, data: () => profile })),
        })),
      });
      return query([]);
    }),
  };
}

function scopedDirectoryDatabase() {
  const collections: Record<string, Record<string, Record<string, unknown>>> = {
    users: {
      discipline: { name: "Discipline", role: "discipline_director", schoolId: "school-a", status: "active" },
      parentPrimary: { name: "Parent Primaire", role: "parent", parentId: "parent-primary", schoolId: "school-a", status: "active" },
      parentHumanities: { name: "Parent Humanités", role: "parent", parentId: "parent-humanities", schoolId: "school-a", status: "active" },
      parentLegacy: { name: "Parent Legacy", role: "parent", parentId: "parent-legacy", schoolId: "school-a", status: "active" },
    },
    students: {
      studentPrimary: { schoolId: "school-a", schoolYearId: "year-a", section: "primary", parentId: "parent-primary" },
      studentHumanities: { schoolId: "school-a", schoolYearId: "year-a", section: "humanities", parentId: "parent-humanities" },
      studentLegacy: { schoolId: "school-a", schoolYearId: "year-a", section: "primary" },
    },
    parents: {
      "parent-primary": { schoolId: "school-a", studentIds: ["studentPrimary"] },
      "parent-humanities": { schoolId: "school-a", studentIds: ["studentHumanities"] },
      "parent-legacy": { schoolId: "school-a", studentIds: ["studentLegacy"] },
    },
  };
  return {
    doc: (path: string) => ({ id: path.split("/").pop() ?? "", get: vi.fn(async () => ({ exists: false, data: () => undefined })) }),
    collection: (name: string) => {
      const filters: Array<[string, unknown]> = [];
      const builder = {
        where: (field: string, _operator: string, value: unknown) => { filters.push([field, value]); return builder; },
        get: vi.fn(async () => ({
          docs: Object.entries(collections[name] ?? {})
            .filter(([, value]) => filters.every(([field, expected]) => value[field] === expected))
            .map(([id, value]) => ({ id, data: () => value })),
        })),
      };
      return builder;
    },
  };
}

describe("annuaire des administratifs", () => {
  it.each([
    ["admin", "school_admin", ["cashier", "discipline", "secretary1", "secretary2", "study"]],
    ["cashier", "cashier", ["admin", "discipline", "secretary1", "secretary2", "study"]],
    ["discipline", "discipline_director", ["admin", "cashier", "secretary1", "secretary2", "study"]],
    ["secretary1", "secretary", ["admin", "cashier", "discipline", "study"]],
  ])("retourne a %s les autres administratifs actifs de son ecole", async (uid, role, expected) => {
    const recipients = await listAllowedMessageRecipients(database(), { uid, role, schoolId: "school-a" });
    expect(recipients.filter((item: { role: string }) => item.role !== "parent").map((item: { uid: string }) => item.uid).sort()).toEqual(expected);
    expect(recipients.map((item: { uid: string }) => item.uid)).not.toContain(uid);
    expect(recipients.map((item: { uid: string }) => item.uid)).not.toContain("external");
    expect(recipients.map((item: { uid: string }) => item.uid)).not.toContain("inactive");
    expect(recipients.every((item: Record<string, unknown>) => Object.keys(item).sort().join(",") === "name,role,uid")).toBe(true);
  });

  it("accepte plusieurs destinataires valides et refuse un identifiant falsifie", async () => {
    const db = database();
    await expect(resolveRecipients(db, { role: "school_admin", schoolId: "school-a" }, ["cashier", "secretary"], ["cashier", "secretary1"], "year-a")).resolves.toHaveLength(2);
    await expect(resolveRecipients(db, { role: "school_admin", schoolId: "school-a" }, ["school_admin"], ["external"], "year-a")).rejects.toMatchObject({ code: "invalid-recipient" });
  });

  it("construit le snapshot minimal de l'expediteur depuis le profil serveur", () => {
    expect(messagingSenderIdentity({ role: "admin", profile: { name: "Paul Kanku" } })).toEqual({ senderName: "Paul Kanku", senderRole: "school_admin" });
    expect(messagingSenderIdentity({ role: "secretary", profile: {} })).toEqual({ senderName: "Utilisateur administratif", senderRole: "secretary" });
  });

  it("limite les parents des Directeurs à leur périmètre de sections et conserve les liaisons legacy", async () => {
    const recipients = await listAllowedMessageRecipients(scopedDirectoryDatabase(), {
      uid: "discipline",
      role: "discipline_director",
      schoolId: "school-a",
      profile: { sectionIds: ["primary"] },
    }, "year-a");
    expect(recipients.filter((item: { role: string }) => item.role === "parent").map((item: { uid: string }) => item.uid).sort()).toEqual([
      "parentLegacy",
      "parentPrimary",
    ]);
  });

  it.each([
    ["school_admin", ["school_admin", "cashier", "secretary", "discipline_director", "study_director", "teacher", "parent", "coordination_admin", "sub_coordination_admin", "pedagogical_advisor", "orientation_advisor"]],
    ["cashier", ["school_admin", "secretary", "discipline_director", "study_director", "teacher", "parent"]],
    ["secretary", ["school_admin", "cashier", "discipline_director", "study_director", "teacher", "parent"]],
    ["discipline_director", ["school_admin", "cashier", "secretary", "study_director", "teacher", "parent"]],
    ["study_director", ["school_admin", "cashier", "discipline_director", "secretary", "teacher", "parent", "pedagogical_advisor", "orientation_advisor"]],
  ])("preserve la matrice de destinataires de %s", (role, expected) => {
    expect([...allowedRecipientRoles(role)].sort()).toEqual([...expected].sort());
  });
});
