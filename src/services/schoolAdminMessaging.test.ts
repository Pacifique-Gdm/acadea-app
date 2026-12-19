import { describe, expect, it, vi } from "vitest";
// @ts-expect-error Le module serveur est écrit en JavaScript.
import { allowedRecipientRoles, listAllowedMessageRecipients } from "../../api/_lib/messageRecipients.js";
// @ts-expect-error Le point d'entrée Vercel est écrit en JavaScript.
import { resolveRecipients } from "../../api/send-school-message.js";
import { canReplyToMessage, isSchoolAdminToSchoolAdmin } from "../utils/messageReplies";

/*
 * 9/12/2026 : messagerie entre Administrateurs. Une école peut avoir plusieurs Administrateurs ; chacun écrit aux AUTRES
 * Administrateurs de SA propre école et leur répond. Jamais à lui-même, jamais à une autre école.
 */
const profiles: Record<string, Record<string, unknown>> = {
  adminA1: { name: "Admin A1", role: "school_admin", schoolId: "school-a", status: "active" },
  adminA2: { name: "Admin A2", role: "school_admin", schoolId: "school-a", status: "active" },
  legacyA3: { name: "Ancien admin A3", role: "admin", schoolId: "school-a", status: "active" },
  inactiveA4: { name: "Admin inactif A4", role: "school_admin", schoolId: "school-a", status: "inactive" },
  cashierA: { name: "Caissier A", role: "cashier", schoolId: "school-a", status: "active" },
  adminB: { name: "Admin B", role: "school_admin", schoolId: "school-b", status: "active" },
};

function database() {
  return {
    doc: (path: string) => ({ id: path.split("/").pop() ?? "", get: vi.fn(async () => ({ exists: false, data: () => undefined })) }),
    getAll: vi.fn(async (...references: Array<{ id: string }>) => references.map((reference) => ({
      id: reference.id, exists: Boolean(profiles[reference.id]), data: () => profiles[reference.id],
    }))),
    collection: vi.fn(() => {
      const query = (filters: Array<[string, string, unknown]>) => ({
        where: vi.fn((field: string, operator: string, value: unknown) => query([...filters, [field, operator, value]])),
        get: vi.fn(async () => ({
          docs: Object.entries(profiles)
            .filter(([, profile]) => filters.every(([field, operator, value]) => operator === "in" ? (value as unknown[]).includes(profile[field]) : profile[field] === value))
            .map(([id, profile]) => ({ id, data: () => profile })),
        })),
      });
      return query([]);
    }),
  };
}

const ids = (recipients: Array<{ uid: string }>) => recipients.map((item) => item.uid).sort();

describe("messagerie entre Administrateurs de la même école", () => {
  it("un Administrateur peut écrire au rôle Administrateur", () => {
    expect(allowedRecipientRoles("school_admin").has("school_admin")).toBe(true);
    expect(allowedRecipientRoles("admin").has("school_admin")).toBe(true);
  });

  it("liste les AUTRES Administrateurs actifs de sa propre école, jamais lui-même ni une autre école", async () => {
    const recipients = await listAllowedMessageRecipients(database(), { uid: "adminA1", role: "school_admin", schoolId: "school-a" });
    const admins = recipients.filter((item: { role: string }) => item.role === "school_admin");
    expect(ids(admins)).toEqual(["adminA2", "legacyA3"]);
    expect(ids(recipients)).not.toContain("adminA1");
    expect(ids(recipients)).not.toContain("adminB");
    expect(ids(recipients)).not.toContain("inactiveA4");
  });

  it("l'Administrateur de l'autre école ne voit aucun Administrateur de l'école A", async () => {
    const recipients = await listAllowedMessageRecipients(database(), { uid: "adminB", role: "school_admin", schoolId: "school-b" });
    expect(recipients).toEqual([]);
  });

  it("le serveur accepte l'envoi à un Administrateur de la même école et refuse une autre école ou un compte inactif", async () => {
    const db = database();
    const caller = { uid: "adminA1", role: "school_admin", schoolId: "school-a" };
    await expect(resolveRecipients(db, caller, ["school_admin"], ["adminA2"], "year-a")).resolves.toHaveLength(1);
    await expect(resolveRecipients(db, caller, ["school_admin"], ["legacyA3"], "year-a")).resolves.toHaveLength(1);
    await expect(resolveRecipients(db, caller, ["school_admin"], ["adminB"], "year-a")).rejects.toMatchObject({ code: "invalid-recipient" });
    await expect(resolveRecipients(db, caller, ["school_admin"], ["adminA2", "adminB"], "year-a")).rejects.toMatchObject({ code: "invalid-recipient" });
    await expect(resolveRecipients(db, caller, ["school_admin"], ["inactiveA4"], "year-a")).rejects.toMatchObject({ code: "invalid-recipient" });
  });

  it("les autres rôles gardent leurs destinataires (le Caissier n'est pas changé)", () => {
    expect([...allowedRecipientRoles("cashier")].sort()).toEqual(["discipline_director", "parent", "school_admin", "secretary", "study_director", "teacher"]);
  });
});

describe("« Répondre » entre Administrateurs", () => {
  const message = { senderId: "adminA2", senderRole: "school_admin" as const, recipientIds: ["adminA1"], schoolId: "school-a" };

  it("l'Administrateur destinataire de la même école peut répondre", () => {
    expect(canReplyToMessage(message, { id: "adminA1", role: "school_admin", schoolId: "school-a" })).toBe(true);
    expect(isSchoolAdminToSchoolAdmin(message, { role: "school_admin", schoolId: "school-a" })).toBe(true);
  });

  it("jamais depuis une autre école, ni sans être destinataire, ni à son propre message", () => {
    expect(canReplyToMessage(message, { id: "adminA1", role: "school_admin", schoolId: "school-b" })).toBe(false);
    expect(canReplyToMessage(message, { id: "adminA1", role: "school_admin" })).toBe(false);
    expect(canReplyToMessage(message, { id: "adminA3", role: "school_admin", schoolId: "school-a" })).toBe(false);
    expect(canReplyToMessage({ ...message, senderId: "adminA1" }, { id: "adminA1", role: "school_admin", schoolId: "school-a" })).toBe(false);
  });

  // 17/12/2026 (demande de Pacifique) : « Répondre » sur tout message reçu d'une vraie personne. Le Caissier répond
  // donc à l'Administrateur de SA école (il a déjà le droit de lui écrire), jamais depuis une autre école.
  it("un message d'Administrateur à un autre rôle de la même école permet la réponse normale, jamais d'une autre école", () => {
    expect(isSchoolAdminToSchoolAdmin(message, { role: "cashier", schoolId: "school-a" })).toBe(false);
    expect(canReplyToMessage({ ...message, recipientIds: ["cashierA"] }, { id: "cashierA", role: "cashier", schoolId: "school-a" })).toBe(true);
    expect(canReplyToMessage({ ...message, recipientIds: ["cashierA"] }, { id: "cashierA", role: "cashier", schoolId: "school-b" })).toBe(false);
  });
});
