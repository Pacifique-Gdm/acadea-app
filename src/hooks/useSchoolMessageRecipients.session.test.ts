import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
vi.mock("../firebase", () => ({ db: undefined }));
import { fetchSchoolMessageRecipients, forgetAllMessageRecipients, noteSchoolStaffSignal, peekSchoolMessageRecipients, recipientsAreFresh, recipientsMemoryKey, schoolStaffSignal } from "./useSchoolMessageRecipients";
import { readStaffChildrenRefresh, requestStaffChildrenRefresh } from "../services/staffChildren";
import { coordinationRecipientKey, coordinationRecipientMemory } from "../modules/coordination/coordinationRecipientMemory";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const list = [{ uid: "a1", name: "Administrateur fictif", role: "school_admin" as const }];

describe("Petit lot « Message » : destinataires gardés en mémoire pendant la session", () => {
  it("une fois lue, la liste est fraîche (0 lecture au retour) jusqu'à l'appui sur ↻", async () => {
    forgetAllMessageRecipients();
    const key = recipientsMemoryKey("u1", "ecole-1", "annee-1");
    expect(recipientsAreFresh(key, readStaffChildrenRefresh())).toBe(false);
    await fetchSchoolMessageRecipients(key, "annee-1", async () => list);
    expect(recipientsAreFresh(key, readStaffChildrenRefresh())).toBe(true);
    requestStaffChildrenRefresh();
    expect(recipientsAreFresh(key, readStaffChildrenRefresh())).toBe(false);
    // Pendant la relecture demandée par ↻, la liste gardée reste affichée (pas de blocs flous).
    expect(peekSchoolMessageRecipients(key)).toEqual(list);
  });

  it("un vrai changement du personnel relit la liste ; la même empreinte ne relit rien", async () => {
    forgetAllMessageRecipients();
    const key = recipientsMemoryKey("u1", "ecole-1", "annee-1");
    await fetchSchoolMessageRecipients(key, "annee-1", async () => list);
    const load = vi.fn(async () => [...list, { uid: "c2", name: "Nouveau caissier fictif", role: "cashier" as const }]);
    const before = schoolStaffSignal([{ id: "a1", role: "school_admin", name: "Admin", schoolId: "ecole-1" }], "ecole-1");
    expect(noteSchoolStaffSignal(key, before, "annee-1", load)).toBe(false);
    expect(noteSchoolStaffSignal(key, before, "annee-1", load)).toBe(false);
    const after = schoolStaffSignal([{ id: "a1", role: "school_admin", name: "Admin", schoolId: "ecole-1" }, { id: "c2", role: "cashier", name: "Caissier", schoolId: "ecole-1" }, { id: "x", role: "cashier", name: "Autre école", schoolId: "ecole-2" }], "ecole-1");
    expect(after).not.toContain("Autre école");
    expect(noteSchoolStaffSignal(key, after, "annee-1", load)).toBe(true);
    await vi.waitFor(() => expect(peekSchoolMessageRecipients(key)).toHaveLength(2));
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("changement de compte : tout est oublié, et une réponse arrivée après n'est pas gardée", async () => {
    forgetAllMessageRecipients();
    const key = recipientsMemoryKey("u1", "ecole-1", "annee-1");
    coordinationRecipientMemory.set(coordinationRecipientKey("ecole-1", "staff", 0), [{ uid: "s", name: "Fictif", role: "cashier", schoolId: "ecole-1" }]);
    let finish: (value: typeof list) => void = () => undefined;
    const late = fetchSchoolMessageRecipients(key, "annee-1", () => new Promise((resolve) => { finish = resolve; }));
    forgetAllMessageRecipients();
    finish(list);
    await late;
    expect(peekSchoolMessageRecipients(key)).toBeNull();
    expect(coordinationRecipientMemory.peek(coordinationRecipientKey("ecole-1", "staff", 0))).toBeUndefined();
    // La clé contient le compte et l'école : un autre compte ou une autre école ne lit jamais cette liste.
    expect(recipientsMemoryKey("u2", "ecole-1", "annee-1")).not.toBe(key);
    expect(recipientsMemoryKey("u1", "ecole-2", "annee-1")).not.toBe(key);
  });

  it("les écrans ne relisent plus à chaque ouverture ni à chaque changement de choix", () => {
    const hook = read("./useSchoolMessageRecipients.ts");
    expect(hook).toContain("if (!enabled || recipientsAreFresh(key, refresh)) return undefined;");
    expect(hook).toContain("if (!db || currentWatch?.key === key) return;");
    expect(hook).not.toContain("void reload();\n  }, [key, reload]);");
    expect(read("../modules/parent/ParentPortal.tsx")).toContain("if (recipientsAreFresh(parentRecipientsKey, headerRefresh)) return undefined;");
    const coordination = read("../modules/coordination/CoordinationMessage.tsx");
    expect(coordination).toContain("const kept = coordinationRecipientMemory.peek(staffKey);");
    expect(coordination).toContain('coordinationRecipientMemory.peek(memoryKey)');
    expect(read("../modules/platform/PlatformMessages.tsx")).toContain("peekPlatformRecipientPage(role, text, 0)");
    expect(read("../modules/messages/MessagesModule.tsx")).toContain("useSchoolStaffChangeSignal(user, school.id, year.id, data.users);");
    expect(read("../App.tsx")).toContain("usePrefetchSchoolMessageRecipients(user, school?.id, selectedYearId);");
  });
});
