// 25/12/2026 : écran Message sur une année archivée : plus jamais vide, une phrase dit pourquoi et quoi faire.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { AppData, AppUser, School, SchoolYear, UserRole } from "../../types";
import { ARCHIVED_YEAR_MESSAGE_NOTICE, MessagesModule } from "./MessagesModule";

vi.mock("../../hooks/useSchoolMessageRecipients", () => ({
  useSchoolMessageRecipients: () => ({ recipients: [], loading: false, error: "", retry: () => undefined, hasCoordination: false }),
  useSchoolStaffChangeSignal: () => undefined,
}));

const show = (role: UserRole, status: "active" | "archived") => renderToStaticMarkup(createElement(MessagesModule, {
  user: { id: "u1", role, schoolId: "e1", name: "Essai" } as AppUser, data: { users: [] } as unknown as AppData, yearData: { parents: [], students: [], messages: [] },
  school: { id: "e1", name: "École" } as School, year: { id: "a1", schoolId: "e1", name: "2025-2026", status } as SchoolYear, updateData: () => undefined, createId: (prefix) => prefix,
}));
const phrase = ARCHIVED_YEAR_MESSAGE_NOTICE.replace(/'/g, "&#x27;");

describe("écran Message d'une année archivée", () => {
  it.each(["secretary", "school_admin", "cashier", "discipline_director", "study_director"] as const)("%s : la phrase à la place du formulaire", (role) => {
    const html = show(role, "archived");
    expect(html).toContain(phrase);
    expect(html).not.toContain("Envoyer un message");
  });

  it("année active : le formulaire, sans la phrase", () => {
    const html = show("secretary", "active");
    expect(html).toContain("Envoyer un message");
    expect(html).not.toContain(phrase);
  });

  it("parent : aucune phrase du personnel", () => {
    expect(show("parent", "archived")).not.toContain(phrase);
  });
});
