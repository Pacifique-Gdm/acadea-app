// F2 : alerte du téléphone d'une réunion. La date et l'heure seulement, au seul enseignant convoqué, jamais après la réunion.
import { describe, expect, it, vi } from "vitest";
import { handlePersonalNotification, personalEvent, personalText, recipientAllowed } from "./personalNotification.js";
import { isOperationalNotification } from "./resolveOperationalRecipients.js";

const body = "Rappel : vous avez une réunion demain, Jeudi 17/12/2026, 13 h 00 – 14 h 30.";
const notice = { type: "staff_meeting", schoolId: "a", recipientUserId: "daniel", title: "Réunion demain", body };
describe("alerte d'une réunion", () => {
  it("part au seul compte écrit dessus, par une seule des deux fonctions d'envoi", () => {
    expect(personalEvent(notice)).toBe("staff_meeting");
    expect(personalEvent({ ...notice, recipientUserId: undefined })).toBeNull();
    expect(isOperationalNotification({ ...notice, id: "n" })).toBe(false);
  });
  it("montre le texte du serveur, sans rien y ajouter", () => {
    expect(personalText("staff_meeting", null, { schoolName: "C.S Fictif", studentFirstName: "Mireille" } as never, { ...notice, meetingTitle: "Conseil secret" })).toEqual({ title: "Réunion demain", body });
  });
  it("jamais à une autre école ni à un compte fermé", () => {
    expect(recipientAllowed({ id: "daniel", role: "teacher", schoolId: "a" }, notice)).toBe(true);
    expect(recipientAllowed({ id: "daniel", role: "teacher", schoolId: "b" }, notice)).toBe(false);
    expect(recipientAllowed({ id: "daniel", role: "teacher", schoolId: "a", status: "inactive" }, notice)).toBe(false);
  });
  it("jamais après l'heure limite, ni sans heure limite", async () => {
    const send = vi.fn();
    for (const sendBefore of [new Date(Date.now() - 1000).toISOString(), undefined]) expect(await handlePersonalNotification("n", { ...notice, sendBefore }, {} as never, { sendEachForMulticast: send } as never)).toEqual({ status: "ignored" });
    expect(send).not.toHaveBeenCalled();
  });
});
